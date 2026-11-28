"""
Repositories router for GSoC Buddy API.
Handles repo ingestion, incremental issue sync, dependency graph data, briefings, and health metrics.
"""
import logging
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from backend.clients.github import GitHubRateLimitError
from backend.config import settings
from backend.db import get_db_connection

logger = logging.getLogger("gsoc_buddy.repos")

router = APIRouter(prefix="/api/repos", tags=["repos"])

# In-memory progress trackers for background ingestion and per-repo issue sync
ingestion_status: Dict[str, Dict[str, Any]] = {}
sync_status: Dict[int, Dict[str, Any]] = {}
_active_sync_repos: set[int] = set()
_sync_lock = threading.Lock()
_active_ingestions: set[str] = set()
_force_refresh_timestamps: Dict[str, float] = {}
_ingest_lock = threading.Lock()


class RepoIngestRequest(BaseModel):
    url: str
    force_refresh: bool = False


class GraphPositionsRequest(BaseModel):
    positions: dict  # {path: {x: float, y: float}}


class ExplainRepoRequest(BaseModel):
    force_refresh: bool = False


def _should_sync(ingested_at: str) -> bool:
    """Returns True when the elapsed time since ingested_at meets SYNC_INTERVAL_MINUTES."""
    if not ingested_at:
        return True
    try:
        last_dt = datetime.fromisoformat(ingested_at.replace("Z", "+00:00"))
        if last_dt.tzinfo is None:
            last_dt = last_dt.replace(tzinfo=timezone.utc)
        elapsed = datetime.now(timezone.utc) - last_dt
        return elapsed >= timedelta(minutes=settings.sync_interval_minutes)
    except Exception:
        return True


def run_ingestion_background(url: str, force_refresh: bool):
    from backend.services.ingestion import ingest_repository

    def _progress(stage: str, progress: int):
        ingestion_status[url] = {"stage": stage, "progress": progress, "error": None, "repo_id": None}

    try:
        logger.info(f"Background task: starting ingestion for {url}")
        _progress("fetching_metadata", 10)
        repo = ingest_repository(url, force_refresh=force_refresh, progress_cb=_progress)
        ingestion_status[url] = {"stage": "completed", "progress": 100, "error": None, "repo_id": repo.id}
        logger.info(f"Background task: completed ingestion for {url}")
    except Exception as e:
        logger.error(f"Background ingestion failed for {url}: {e}", exc_info=True)
        ingestion_status[url] = {"stage": "failed", "progress": 100, "error": str(e), "repo_id": None}
    finally:
        with _ingest_lock:
            _active_ingestions.discard(url.lower())


def run_sync_background(repo_id: int):
    from backend.services.ingestion import sync_repository_issues

    try:
        logger.info(f"Background task: starting issue sync for repo ID {repo_id}")
        summary = sync_repository_issues(repo_id)
        sync_status[repo_id] = {"stage": "completed", "error": None, "summary": summary}
        logger.info(f"Background task: completed issue sync for repo ID {repo_id}: {summary}")
    except GitHubRateLimitError as e:
        logger.warning(f"Background sync rate-limited for repo ID {repo_id}: {e}")
        sync_status[repo_id] = {
            "stage": "failed",
            "error": str(e),
            "reset_time": e.reset_time,
            "summary": None,
        }
    except Exception as e:
        logger.error(f"Background sync failed for repo ID {repo_id}: {e}", exc_info=True)
        sync_status[repo_id] = {"stage": "failed", "error": str(e), "summary": None}
    finally:
        with _sync_lock:
            _active_sync_repos.discard(repo_id)


def try_start_sync(repo_id: int, background_tasks: BackgroundTasks) -> bool:
    """Acquires per-repo sync lock and queues background sync; returns False if already running."""
    with _sync_lock:
        if repo_id in _active_sync_repos:
            return False
        _active_sync_repos.add(repo_id)
        sync_status[repo_id] = {"stage": "syncing", "error": None, "summary": None}
    background_tasks.add_task(run_sync_background, repo_id)
    return True


@router.post("")
def ingest_repo_endpoint(
    payload: RepoIngestRequest,
    background_tasks: BackgroundTasks,
):
    """
    Triggers repository ingestion, or returns cached repo immediately and schedules
    a light background issue sync when SYNC_INTERVAL_MINUTES has elapsed.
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
            sync_started = False
            if _should_sync(cached.get("ingested_at")):
                sync_started = try_start_sync(cached["id"], background_tasks)
            with _sync_lock:
                sync_running = cached["id"] in _active_sync_repos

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
                "open_issue_count": cached["open_issue_count"],
                "issues_truncated": cached["issues_truncated"],
                "sync_started": sync_started,
                "sync_running": sync_running,
                "health": {
                    "median_first_response_hours": cached["median_first_response_hours"],
                    "merge_rate": cached["merge_rate"],
                    "setup_hint": cached["setup_hint"] or "",
                },
            }

    repo_key = f"{owner.lower()}/{repo_name.lower()}"
    with _ingest_lock:
        if payload.force_refresh and settings.force_refresh_cooldown_seconds > 0:
            last_refresh = _force_refresh_timestamps.get(repo_key)
            if last_refresh is not None and (time.time() - last_refresh) < settings.force_refresh_cooldown_seconds:
                remaining = int(settings.force_refresh_cooldown_seconds - (time.time() - last_refresh))
                raise HTTPException(
                    status_code=429,
                    detail=f"Refresh cooldown active. Please wait {remaining}s before force-refreshing again.",
                )

        url_key = payload.url.lower()
        if url_key not in _active_ingestions and len(_active_ingestions) >= settings.max_concurrent_ingestions:
            raise HTTPException(
                status_code=429,
                detail="Server is busy processing other repositories. Please try again in a moment.",
            )
        _active_ingestions.add(url_key)
        if payload.force_refresh:
            _force_refresh_timestamps[repo_key] = time.time()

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


@router.post("/{id}/sync")
def sync_repo_endpoint(
    id: int,
    background_tasks: BackgroundTasks,
):
    """Triggers a background incremental issue sync for an ingested repository."""
    with get_db_connection() as conn:
        repo = conn.execute("SELECT id FROM repositories WHERE id = ?", (id,)).fetchone()
        if not repo:
            raise HTTPException(status_code=404, detail="Repository not found")

    started = try_start_sync(id, background_tasks)
    if not started:
        return {"status": "already_running", "message": "sync already running", "repo_id": id}
    return {"status": "syncing", "repo_id": id}


@router.get("/{id}/sync/status")
def get_sync_status_endpoint(id: int):
    """Returns the latest background issue sync status for a repository."""
    return sync_status.get(id, {"stage": "idle", "error": None, "summary": None})


@router.get("/ingest/status")
def get_ingest_status_endpoint(url: str):
    """Check the current ingestion status of a repository by its URL."""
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
    """Returns stored file nodes (with centrality) and dependency edges for a repository."""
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
):
    """Caches node x/y positions for a repo."""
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
):
    """Generates or returns a cached whole-repo AI briefing."""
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
    """Returns repository guideline checklist, documentation audit, and real responsiveness signals (or null)."""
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

    # Never fabricate responsiveness values: return NULL when real metrics could not be computed
    resp_hours = repo["median_first_response_hours"]
    merge_rate = repo["merge_rate"]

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
