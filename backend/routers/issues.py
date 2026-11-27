"""
Issues router for GSoC Buddy API.
Handles issue discovery, stateless personalization scoring, git branch generation, and AI explanations.
"""
import json
import logging
import re
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from backend.db import get_db_connection
from backend.services.mapper import get_issues_with_mappings

logger = logging.getLogger("gsoc_buddy.issues")

router = APIRouter(tags=["issues"])


class ExplainIssueRequest(BaseModel):
    repo_id: Optional[int] = None


class ProfileScoreRequest(BaseModel):
    languages: List[str] = Field(default_factory=list)
    topics: List[str] = Field(default_factory=list)
    manual_languages: List[str] = Field(default_factory=list)
    manual_topics: List[str] = Field(default_factory=list)
    manual_files: List[str] = Field(default_factory=list)
    domains: List[str] = Field(default_factory=list)
    roles: List[str] = Field(default_factory=list)
    experience: str = "beginner"


def _slugify_title(title: str) -> str:
    """Convert an issue title to a git-safe branch slug."""
    slug = title.lower()
    slug = re.sub(r"[^a-z0-9\s-]", "", slug)
    slug = re.sub(r"[\s]+", "-", slug.strip())
    slug = re.sub(r"-+", "-", slug)
    return slug[:60].rstrip("-")


def _load_and_enrich_issues(repo_id: int, profile: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
    """Loads mapped issues for a repo, optionally applies stateless personalization, and enriches metadata."""
    with get_db_connection() as conn:
        repo = conn.execute(
            "SELECT id, median_first_response_hours, merge_rate FROM repositories WHERE id = ?",
            (repo_id,),
        ).fetchone()
        if not repo:
            raise HTTPException(status_code=404, detail="Repository not found")
        repo_stats = dict(repo)

    issues_list = get_issues_with_mappings(repo_id)

    if profile:
        from backend.services.personalization import calculate_personalized_score
        for iss in issues_list:
            score, reasons = calculate_personalized_score(iss, profile)
            iss["personalized_score"] = score
            iss["match_reasons"] = reasons
    else:
        for iss in issues_list:
            iss["personalized_score"] = iss.get("first_pr_confidence", 0.0)
            iss["match_reasons"] = []

    try:
        from backend.services.intelligence import enrich_issues_with_intelligence
        issues_list = enrich_issues_with_intelligence(issues_list, repo_stats)
    except Exception as e:
        logger.warning(f"Intelligence enrichment failed: {e}")

    return issues_list


@router.get("/api/repos/{id}/issues")
def get_repo_issues_endpoint(id: int):
    """Returns all open issues for a repository with difficulty, confidence, and file mappings."""
    return _load_and_enrich_issues(id)


@router.post("/api/repos/{id}/issues/score")
def score_repo_issues_endpoint(id: int, payload: ProfileScoreRequest):
    """Statelessly scores a repository's open issues against the caller's contributor profile."""
    return _load_and_enrich_issues(id, profile=payload.model_dump())


@router.get("/api/issues/{issue_id}/branch-name")
def get_branch_name_endpoint(issue_id: int):
    """Returns a suggested git branch name and commit message for an issue."""
    with get_db_connection() as conn:
        row = conn.execute(
            "SELECT number, title, labels FROM issues WHERE id = ?", (issue_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Issue not found")

    number = row["number"]
    title = row["title"]
    labels_raw = row["labels"] or "[]"
    try:
        labels = json.loads(labels_raw) if isinstance(labels_raw, str) else labels_raw
    except Exception:
        labels = []

    labels_lower = [l.lower() if isinstance(l, str) else l.get("name", "").lower() for l in labels]
    prefix = "feat" if any(k in " ".join(labels_lower) for k in ["feature", "enhancement", "improvement"]) else "fix"

    slug = _slugify_title(title)
    return {
        "branch_name": f"{prefix}/#{number}-{slug}",
        "commit_message": f"{prefix}: {title} (#{number})",
        "issue_number": number,
        "issue_title": title,
    }


@router.post("/api/issues/{issue_id}/explain")
def explain_issue_endpoint(
    issue_id: int,
    payload: ExplainIssueRequest = ExplainIssueRequest(),
):
    """Generates or returns a cached sandboxed LLM summary for an issue."""
    repo_id = payload.repo_id
    with get_db_connection() as conn:
        if repo_id is None:
            rows = conn.execute("SELECT repo_id FROM issues WHERE id = ?", (issue_id,)).fetchall()
            if not rows:
                raise HTTPException(status_code=404, detail="Issue not found")
            if len(rows) > 1:
                raise HTTPException(status_code=400, detail="repo_id is required for this issue id")
            repo_id = rows[0]["repo_id"]
        else:
            row = conn.execute(
                "SELECT repo_id FROM issues WHERE id = ? AND repo_id = ?",
                (issue_id, repo_id),
            ).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Issue not found")

    from backend.services.explain import explain_issue
    try:
        explanation = explain_issue(issue_id, repo_id)
    except Exception as exc:
        logger.error(f"Failed to generate explanation for issue {issue_id}: {exc}")
        raise HTTPException(status_code=503, detail=str(exc) or "Explanation is unavailable")

    if not explanation:
        raise HTTPException(status_code=503, detail="Explanation is unavailable")
    return {"issue_id": issue_id, "repo_id": repo_id, "explanation": explanation}


@router.get("/api/repos/{owner}/{repo}/beginner-issues")
def get_beginner_issues_endpoint(
    owner: str,
    repo: str,
    limit: int = 5,
    force_refresh: bool = False,
):
    """Scans open issues and returns the top beginner picks with likely BM25 file mappings."""
    from backend.services.beginner_issues import find_beginner_issues

    try:
        return find_beginner_issues(
            owner=owner,
            repo_name=repo,
            limit=limit,
            force_refresh=force_refresh,
        )
    except Exception as exc:
        logger.error(f"Error scanning beginner issues for {owner}/{repo}: {exc}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(exc))
