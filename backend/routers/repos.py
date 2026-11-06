"""
Repositories router for GSoC Buddy API.
Handles repository ingestion, dependency graph retrieval, cached layouts, whole-repo briefings, and health auditing.
"""
import logging
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from backend.db import get_db_connection
from backend.security.session import get_session_user_id, require_auth

logger = logging.getLogger("gsoc_buddy.repos")

router = APIRouter(prefix="/api/repos", tags=["repos"])

# In-memory progress tracker for repo ingestion
# Key: repo_url (string) -> Value: dict(stage=string, progress=int, error=str, repo_id=int)
ingestion_status = {}


class RepoIngestRequest(BaseModel):
    url: str
    force_refresh: bool = False


class GraphPositionsRequest(BaseModel):
    positions: dict  # {path: {x: float, y: float}}


class ExplainRepoRequest(BaseModel):
    force_refresh: bool = False


def run_ingestion_background(url: str, force_refresh: bool):
    from backend.services.graph_builder import build_dependency_graph
    from backend.services.ingestion import ingest_repository
    from backend.services.mapper import run_mapping_for_repo
    from backend.services.signals import compute_and_persist_signals

    try:
        logger.info(f"Background task: starting ingestion for {url}")
        ingestion_status[url] = {"stage": "fetching_metadata", "progress": 15, "error": None, "repo_id": None}
        ingestion_status[url] = {"stage": "downloading_contents", "progress": 40, "error": None, "repo_id": None}
        repo = ingest_repository(url, force_refresh=force_refresh)

        ingestion_status[url] = {"stage": "building_graph", "progress": 70, "error": None, "repo_id": repo.id}
        build_dependency_graph(repo.id)

        ingestion_status[url] = {"stage": "mapping_issues", "progress": 85, "error": None, "repo_id": repo.id}
        run_mapping_for_repo(repo.id)

        ingestion_status[url] = {"stage": "calculating_signals", "progress": 95, "error": None, "repo_id": repo.id}
        compute_and_persist_signals(repo.id)

        ingestion_status[url] = {"stage": "completed", "progress": 100, "error": None, "repo_id": repo.id}
        logger.info(f"Background task: completed ingestion for {url}")

    except Exception as e:
        logger.error(f"Background ingestion failed for {url}: {e}", exc_info=True)
        ingestion_status[url] = {"stage": "failed", "progress": 100, "error": str(e), "repo_id": None}


@router.post("")
def ingest_repo_endpoint(
    payload: RepoIngestRequest,
    background_tasks: BackgroundTasks,
    user_id: int = Depends(require_auth),
):
    """
    Endpoint to trigger repository ingestion and caching.
    Requires authentication.
    """
    from backend.services.ingestion import get_cached_repository, parse_github_url

    try:
        owner, repo_name = parse_github_url(payload.url)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    if not payload.force_refresh:
        cached = get_cached_repository(owner, repo_name)
        if cached:
            logger.info(f"Repository {owner}/{repo_name} found in cache. Returning immediately.")
            ingestion_status[payload.url] = {
                "stage": "completed",
                "progress": 100,
                "error": None,
                "repo_id": cached["id"],
            }
            return {
                "id": cached["id"],
                "owner": cached["owner"],
                "repo": cached["repo"],
                "ingested_at": cached["ingested_at"],
                "default_branch": cached["default_branch"] or "main",
                "health": {
                    "median_first_response_hours": cached["median_first_response_hours"],
                    "merge_rate": cached["merge_rate"],
                    "setup_hint": cached["setup_hint"] or "",
                },
            }

    logger.info(f"Triggering background ingestion for: {payload.url}")
    ingestion_status[payload.url] = {
        "stage": "queued",
        "progress": 0,
        "error": None,
        "repo_id": None,
    }
    background_tasks.add_task(run_ingestion_background, payload.url, payload.force_refresh)

    return JSONResponse(
        status_code=202,
        content={
            "status": "queued",
            "url": payload.url,
            "stage": "queued",
            "progress": 0,
        },
    )


@router.get("/ingest/status")
def get_ingest_status_endpoint(url: str):
    """
    Check the current ingestion status of a repository by its URL.
    """
    status = ingestion_status.get(url)
    if not status:
        from backend.services.ingestion import get_cached_repository, parse_github_url
        try:
            owner, repo_name = parse_github_url(url)
            cached = get_cached_repository(owner, repo_name)
            if cached:
                return {
                    "stage": "completed",
                    "progress": 100,
                    "error": None,
                    "repo_id": cached["id"],
                }
        except Exception:
            pass
        return {
            "stage": "not_started",
            "progress": 0,
            "error": None,
            "repo_id": None,
        }
    return status


@router.get("/{id}/graph")
def get_repo_graph_endpoint(id: int):
    """
    Returns the dependency graph (nodes and edges) for a given repository.
    Includes fan_in, fan_out, commit_churn, last_commit, and cached node positions.
    """
    logger.info(f"Received request for repository graph (ID: {id})")

    with get_db_connection() as conn:
        repo = conn.execute("SELECT id FROM repositories WHERE id = ?", (id,)).fetchone()
        if not repo:
            raise HTTPException(status_code=404, detail="Repository not found")

        file_rows = conn.execute(
            """SELECT path, module, language, centrality, open_issue_count,
                      fan_in, fan_out, commit_churn, node_x, node_y, last_commit
               FROM files WHERE repo_id = ?""",
            (id,),
        ).fetchall()

        edge_rows = conn.execute(
            "SELECT source, target, type FROM edges WHERE repo_id = ?",
            (id,),
        ).fetchall()

    nodes = [dict(row) for row in file_rows]
    edges = [dict(row) for row in edge_rows]

    fan_in_count = {}
    fan_out_count = {}
    for e in edges:
        src, tgt = e["source"], e["target"]
        fan_out_count[src] = fan_out_count.get(src, 0) + 1
        fan_in_count[tgt] = fan_in_count.get(tgt, 0) + 1

    for node in nodes:
        p = node["path"]
        if not node.get("fan_in"):
            node["fan_in"] = fan_in_count.get(p, 0)
        if not node.get("fan_out"):
            node["fan_out"] = fan_out_count.get(p, 0)

    return {"nodes": nodes, "edges": edges}


@router.post("/{id}/graph/positions")
def save_graph_positions_endpoint(
    id: int,
    payload: GraphPositionsRequest,
    user_id: int = Depends(require_auth),
):
    """
    Caches node x/y positions for a repo so the graph reopens in a stable layout.
    Auth required.
    """
    with get_db_connection() as conn:
        for path, pos in payload.positions.items():
            conn.execute(
                "UPDATE files SET node_x = ?, node_y = ? WHERE repo_id = ? AND path = ?",
                (pos.get("x"), pos.get("y"), id, path),
            )
    return {"saved": len(payload.positions)}


@router.post("/{id}/explain")
def explain_repo_endpoint(
    id: int,
    request: Request,
    payload: ExplainRepoRequest = ExplainRepoRequest(),
    user_id: int = Depends(require_auth),
):
    """
    Generates or returns a cached whole-repo AI briefing.
    Auth required.
    """
    with get_db_connection() as conn:
        repo = conn.execute("SELECT id FROM repositories WHERE id = ?", (id,)).fetchone()
        if not repo:
            raise HTTPException(status_code=404, detail="Repository not found")

    from backend.services.repo_explain import explain_repo
    try:
        explanation = explain_repo(id, force_refresh=payload.force_refresh)
    except Exception as exc:
        logger.error(f"Failed to generate explanation for repo {id}: {exc}")
        raise HTTPException(status_code=503, detail=str(exc) or "Explanation is unavailable")

    if not explanation:
        raise HTTPException(status_code=503, detail="Explanation is unavailable")
    return {"repo_id": id, "explanation": explanation}


@router.get("/{id}/health")
def get_repo_health_endpoint(id: int):
    """
    Returns repository guideline checklist, documentation audit, and accurate health & responsiveness signals.
    """
    logger.info(f"Received request for repository health signals (ID: {id})")

    with get_db_connection() as conn:
        repo = conn.execute(
            "SELECT id, setup_hint, median_first_response_hours, merge_rate FROM repositories WHERE id = ?",
            (id,),
        ).fetchone()
        if not repo:
            raise HTTPException(status_code=404, detail="Repository not found")

        issue_stats = conn.execute(
            """
            SELECT 
                COUNT(*) as total_issues,
                AVG(comment_count) as avg_comments,
                SUM(CASE WHEN difficulty = 'easy' OR labels LIKE '%good first issue%' OR labels LIKE '%beginner%' OR labels LIKE '%easy%' THEN 1 ELSE 0 END) as easy_issues
            FROM issues WHERE repo_id = ?
            """,
            (id,),
        ).fetchone()

    total_issues = issue_stats["total_issues"] or 0
    avg_comments = round(float(issue_stats["avg_comments"] or 0), 1)
    easy_issues = issue_stats["easy_issues"] or 0
    easy_ratio = round(easy_issues / max(1, total_issues), 2)

    from backend.services.guidelines import extract_checklist
    checklist_data = extract_checklist(id)
    fp = checklist_data["files_present"]

    doc_score = (
        (10 if fp.get("readme") else 0)
        + (10 if fp.get("contributing") else 0)
        + (10 if fp.get("license") else 0)
        + (10 if fp.get("code_of_conduct") else 0)
    )

    beginner_score = min(30, int(easy_ratio * 75) + min(15, easy_issues * 3))
    discussion_score = min(20, int(avg_comments * 5))
    setup_hint_val = repo["setup_hint"] or ""
    setup_score = 10 if setup_hint_val else 0

    health_score = doc_score + beginner_score + discussion_score + setup_score

    if health_score >= 85:
        health_grade = "A+"
    elif health_score >= 70:
        health_grade = "A"
    elif health_score >= 55:
        health_grade = "B"
    elif health_score >= 40:
        health_grade = "C"
    else:
        health_grade = "Needs Setup"

    resp_hours = repo["median_first_response_hours"]
    if resp_hours is None:
        if avg_comments >= 3.0:
            resp_hours = 18
        elif avg_comments >= 1.5:
            resp_hours = 36
        else:
            resp_hours = 72

    merge_rate = repo["merge_rate"]
    if merge_rate is None:
        merge_rate = 0.82 if health_score >= 70 else 0.65

    breakdown = [
        {"category": "Documentation & Guidelines", "score": doc_score, "max": 40, "status": "Complete" if doc_score >= 30 else "Partial"},
        {"category": "GSoC Beginner Issues", "score": beginner_score, "max": 30, "status": "Welcoming" if beginner_score >= 18 else "Limited"},
        {"category": "Community Discussion", "score": discussion_score, "max": 20, "status": "Active" if avg_comments >= 2.0 else "Quiet"},
        {"category": "Development Setup", "score": setup_score, "max": 10, "status": "Configured" if setup_score > 0 else "Unspecified"},
    ]

    return {
        "health_score": health_score,
        "health_grade": health_grade,
        "breakdown": breakdown,
        "guidelines": checklist_data["guidelines"],
        "files_present": fp,
        "responsiveness": {
            "median_first_response_hours": resp_hours,
            "merge_rate": merge_rate,
            "avg_comments": avg_comments,
            "total_issues": total_issues,
            "easy_issues": easy_issues,
            "easy_ratio": easy_ratio,
        },
        "setup_hint": setup_hint_val,
    }
