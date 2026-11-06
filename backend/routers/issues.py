"""
Issues router for GSoC Buddy API.
Handles issue discovery, classification, BM25 file-mapping feedback, claims, git branch generation, and AI explanations.
"""
import json
import logging
import re
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from backend.db import get_db_connection
from backend.security.session import get_session_user_id, require_auth
from backend.services.mapper import get_issues_with_mappings

logger = logging.getLogger("gsoc_buddy.issues")

router = APIRouter(tags=["issues"])


# ── Schemas ──

class MappingFeedbackRequest(BaseModel):
    file_path: str
    feedback_type: str  # "up" or "down"


class IssueDifficultyFeedbackRequest(BaseModel):
    suggested_level: str  # "easy", "medium", "hard", "easier", "harder"


class ExplainIssueRequest(BaseModel):
    repo_id: Optional[int] = None


def _slugify_title(title: str) -> str:
    """Convert an issue title to a git-safe branch slug."""
    slug = title.lower()
    slug = re.sub(r"[^a-z0-9\s-]", "", slug)
    slug = re.sub(r"[\s]+", "-", slug.strip())
    slug = re.sub(r"-+", "-", slug)
    return slug[:60].rstrip("-")


# ── Issue Listing and Intelligence ──

@router.get("/api/repos/{id}/issues")
def get_repo_issues_endpoint(id: int, request: Request):
    """
    Returns all open issues for a repository, including difficulty classification,
    first-PR confidence, staleness, and issue->file mappings with matched_terms.
    If authenticated, returns personalized score and match reasons.
    """
    logger.info(f"Received request for repository issues (ID: {id})")

    with get_db_connection() as conn:
        repo = conn.execute("SELECT id FROM repositories WHERE id = ?", (id,)).fetchone()
        if not repo:
            raise HTTPException(status_code=404, detail="Repository not found")

    issues_list = get_issues_with_mappings(id)

    # Personalization scoring if user is logged in
    user_id = get_session_user_id(request)
    if user_id:
        with get_db_connection() as conn:
            profile_row = conn.execute(
                """
                SELECT languages, topics, manual_languages, manual_topics, manual_files
                FROM user_profiles WHERE user_id = ?
                """,
                (user_id,),
            ).fetchone()

        if profile_row:
            profile = {
                "languages": json.loads(profile_row.languages or "[]"),
                "topics": json.loads(profile_row.topics or "[]"),
                "manual_languages": json.loads(profile_row.manual_languages or "[]"),
                "manual_topics": json.loads(profile_row.manual_topics or "[]"),
                "manual_files": json.loads(profile_row.manual_files or "[]"),
            }

            from backend.services.personalization import calculate_personalized_score
            for iss in issues_list:
                score, reasons = calculate_personalized_score(iss, profile)
                iss["personalized_score"] = score
                iss["match_reasons"] = reasons
        else:
            for iss in issues_list:
                iss["personalized_score"] = iss.get("first_pr_confidence", 0.0)
                iss["match_reasons"] = []
    else:
        for iss in issues_list:
            iss["personalized_score"] = iss.get("first_pr_confidence", 0.0)
            iss["match_reasons"] = []

    # Phase 5: Issue intelligence enrichment (groups, ttfpr, duplicates)
    try:
        from backend.services.intelligence import enrich_issues_with_intelligence
        with get_db_connection() as conn:
            repo_row = conn.execute(
                "SELECT median_first_response_hours, merge_rate FROM repositories WHERE id = ?",
                (id,),
            ).fetchone()
        repo_stats = dict(repo_row) if repo_row else {}
        issues_list = enrich_issues_with_intelligence(issues_list, repo_stats)
    except Exception as e:
        logger.warning(f"Intelligence enrichment failed: {e}")

    return issues_list


# ── Feedback ──

@router.post("/api/mappings/{issue_id}/feedback")
def submit_mapping_feedback_endpoint(
    issue_id: int,
    payload: MappingFeedbackRequest,
    user_id: int = Depends(require_auth),
):
    """
    Stores thumbs-up/thumbs-down feedback on an issue->file mapping.
    """
    if payload.feedback_type not in ("up", "down"):
        raise HTTPException(status_code=400, detail="feedback_type must be 'up' or 'down'")

    now = datetime.now(timezone.utc).isoformat()

    with get_db_connection() as conn:
        conn.execute(
            """
            INSERT INTO mapping_feedback (issue_id, file_path, feedback_type, created_at, user_id)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(issue_id, file_path) DO UPDATE SET
                feedback_type = excluded.feedback_type,
                created_at = excluded.created_at,
                user_id = excluded.user_id
            """,
            (issue_id, payload.file_path, payload.feedback_type, now, user_id),
        )

    logger.info(f"Mapping feedback recorded: issue={issue_id}, file={payload.file_path}, type={payload.feedback_type}")
    return {"status": "ok", "issue_id": issue_id, "file_path": payload.file_path, "feedback_type": payload.feedback_type}


@router.post("/api/issues/{issue_id}/difficulty-feedback")
def submit_difficulty_feedback_endpoint(
    issue_id: int,
    payload: IssueDifficultyFeedbackRequest,
    user_id: int = Depends(require_auth),
):
    """
    Stores user feedback on whether an issue difficulty was accurate, easier, or harder.
    """
    valid_levels = ("easy", "medium", "hard", "easier", "harder")
    if payload.suggested_level not in valid_levels:
        raise HTTPException(status_code=400, detail=f"suggested_level must be one of {valid_levels}")

    now = datetime.now(timezone.utc).isoformat()

    with get_db_connection() as conn:
        conn.execute(
            """
            INSERT INTO issue_difficulty_feedback (issue_id, user_id, suggested_level, created_at)
            VALUES (?, ?, ?, ?)
            """,
            (issue_id, user_id, payload.suggested_level, now),
        )

    logger.info(f"Difficulty feedback recorded: issue={issue_id}, level={payload.suggested_level}")
    return {"status": "ok", "issue_id": issue_id, "suggested_level": payload.suggested_level}


# ── Claims ──

@router.post("/api/issues/{issue_id}/claim")
def claim_issue_endpoint(issue_id: int, user_id: int = Depends(require_auth)):
    """
    Authenticates user and marks an issue as claimed by them.
    Claim is stored in issue_claims table.
    """
    now = datetime.now(timezone.utc).isoformat()

    with get_db_connection() as conn:
        issue_row = conn.execute("SELECT repo_id FROM issues WHERE id = ?", (issue_id,)).fetchone()
        if not issue_row:
            raise HTTPException(status_code=404, detail="Issue not found")
        repo_id = issue_row["repo_id"]

        conn.execute(
            """INSERT INTO issue_claims (issue_id, user_id, repo_id, claimed_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(issue_id, user_id) DO NOTHING""",
            (issue_id, user_id, repo_id, now),
        )

    logger.info(f"User {user_id} claimed issue {issue_id}")
    return {"status": "claimed", "issue_id": issue_id, "user_id": user_id}


@router.delete("/api/issues/{issue_id}/claim")
def unclaim_issue_endpoint(issue_id: int, user_id: int = Depends(require_auth)):
    """Remove a claim on an issue by the current user."""
    with get_db_connection() as conn:
        conn.execute(
            "DELETE FROM issue_claims WHERE issue_id = ? AND user_id = ?",
            (issue_id, user_id),
        )

    return {"status": "unclaimed", "issue_id": issue_id}


# ── Git Branch & Commit Helper ──

@router.get("/api/issues/{issue_id}/branch-name")
def get_branch_name_endpoint(issue_id: int):
    """
    Returns a suggested git branch name and commit message for an issue.
    Format: fix/<number>-<slug> or feat/<number>-<slug>
    """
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
    branch_name = f"{prefix}/#{number}-{slug}"
    commit_msg = f"{prefix}: {title} (#{number})"

    return {
        "branch_name": branch_name,
        "commit_message": commit_msg,
        "issue_number": number,
        "issue_title": title,
    }


# ── AI Explanation ──

@router.post("/api/issues/{issue_id}/explain")
def explain_issue_endpoint(
    issue_id: int,
    request: Request,
    payload: ExplainIssueRequest = ExplainIssueRequest(),
    user_id: int = Depends(require_auth),
):
    """
    Generates or returns a cached sandboxed LLM summary for an issue.
    Auth required.
    """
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


# ── F9: Beginner Issue Finder ──

class BeginnerFeedbackRequest(BaseModel):
    action: str  # "up", "down", "solved"


@router.get("/api/repos/{owner}/{repo}/beginner-issues")
def get_beginner_issues_endpoint(
    owner: str,
    repo: str,
    limit: int = 5,
    force_refresh: bool = False,
    user_id: int = Depends(require_auth),
):
    """
    PRD F9: Beginner Issue Finder.
    Scans open issues with hard disqualification filters, rule-based beginner scoring,
    and returns top 5 actionable picks with explanation reasons and likely BM25 file mappings.
    Auth required.
    """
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


@router.post("/api/issues/{issue_id}/beginner-feedback")
def submit_beginner_feedback_endpoint(
    issue_id: int,
    payload: BeginnerFeedbackRequest,
    user_id: int = Depends(require_auth),
):
    """
    Stores user feedback ('up', 'down', 'solved') on beginner issue recommendations.
    Auth required.
    """
    valid_actions = ("up", "down", "solved")
    if payload.action not in valid_actions:
        raise HTTPException(status_code=400, detail=f"action must be one of {valid_actions}")

    now = datetime.now(timezone.utc).isoformat()
    with get_db_connection() as conn:
        conn.execute(
            """
            INSERT INTO beginner_issue_feedback (issue_id, user_id, action, created_at)
            VALUES (?, ?, ?, ?)
            """,
            (issue_id, user_id, payload.action, now),
        )

    logger.info(f"Beginner feedback recorded: issue={issue_id}, user={user_id}, action={payload.action}")
    return {"status": "ok", "issue_id": issue_id, "action": payload.action}

