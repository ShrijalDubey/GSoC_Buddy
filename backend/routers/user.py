"""
User profile, preferences, repository history, and claims router for GSoC Buddy API.
"""
import datetime
import json
import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from backend.db import get_db_connection
from backend.security.encryption import decrypt_token
from backend.security.session import get_session_user_id, require_auth

logger = logging.getLogger("gsoc_buddy.user")

router = APIRouter(prefix="/api/user", tags=["user"])


# ── Schemas ──

class UserProfileUpdateRequest(BaseModel):
    manual_languages: Optional[list[str]] = None
    manual_topics: Optional[list[str]] = None
    manual_files: Optional[list[str]] = None
    domains: Optional[list[str]] = None
    experience: Optional[str] = None
    goal: Optional[str] = None
    hours_per_week: Optional[str] = None
    timeline: Optional[str] = None
    org_size: Optional[str] = None
    roles: Optional[list[str]] = None
    onboarding_completed: Optional[bool] = None


class UserRepoHistoryRequest(BaseModel):
    repo_url: str
    owner: Optional[str] = None
    repo: Optional[str] = None
    files_count: Optional[int] = None
    issues_count: Optional[int] = None


class UserPreferencesRequest(BaseModel):
    preferences: dict


# ── Profile Endpoints ──

@router.get("/profile")
def get_user_profile_endpoint(request: Request):
    """
    Retrieves the current authenticated user's skill, preference and customization profile.
    """
    user_id = get_session_user_id(request)
    if not user_id:
        raise HTTPException(status_code=401, detail="Not authenticated")

    with get_db_connection() as conn:
        profile = conn.execute(
            """
            SELECT languages, topics, manual_languages, manual_topics, manual_files,
                   domains, experience, goal, hours_per_week, timeline, org_size, roles, onboarding_completed
            FROM user_profiles WHERE user_id = ?
            """,
            (user_id,),
        ).fetchone()

    if not profile:
        return {
            "languages": [],
            "topics": [],
            "manual_languages": [],
            "manual_topics": [],
            "manual_files": [],
            "domains": [],
            "experience": "beginner",
            "goal": "gsoc",
            "hours_per_week": "5-10",
            "timeline": "3_months",
            "org_size": "any",
            "roles": ["code"],
            "onboarding_completed": False,
        }

    return {
        "languages": json.loads(profile.languages or "[]"),
        "topics": json.loads(profile.topics or "[]"),
        "manual_languages": json.loads(profile.manual_languages or "[]"),
        "manual_topics": json.loads(profile.manual_topics or "[]"),
        "manual_files": json.loads(profile.manual_files or "[]"),
        "domains": json.loads(profile.domains or "[]"),
        "experience": profile.experience or "beginner",
        "goal": profile.goal or "gsoc",
        "hours_per_week": profile.hours_per_week or "5-10",
        "timeline": profile.timeline or "3_months",
        "org_size": profile.org_size or "any",
        "roles": json.loads(profile.roles or '["code"]'),
        "onboarding_completed": bool(profile.onboarding_completed),
    }


@router.post("/profile")
def update_user_profile_endpoint(payload: UserProfileUpdateRequest, request: Request, user_id: int = Depends(require_auth)):
    """
    Updates the specified fields in the user's personalization and contributor profile.
    """
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()

    with get_db_connection() as conn:
        existing = conn.execute(
            """
            SELECT manual_languages, manual_topics, manual_files,
                   domains, experience, goal, hours_per_week, timeline, org_size, roles, onboarding_completed
            FROM user_profiles WHERE user_id = ?
            """,
            (user_id,),
        ).fetchone()

        man_langs = json.dumps(payload.manual_languages) if payload.manual_languages is not None else (existing["manual_languages"] if existing and existing["manual_languages"] else "[]")
        man_topics = json.dumps(payload.manual_topics) if payload.manual_topics is not None else (existing["manual_topics"] if existing and existing["manual_topics"] else "[]")
        man_files = json.dumps(payload.manual_files) if payload.manual_files is not None else (existing["manual_files"] if existing and existing["manual_files"] else "[]")
        doms = json.dumps(payload.domains) if payload.domains is not None else (existing["domains"] if existing and existing["domains"] else "[]")
        exp = payload.experience if payload.experience is not None else (existing["experience"] if existing and existing["experience"] else "beginner")
        goal = payload.goal if payload.goal is not None else (existing["goal"] if existing and existing["goal"] else "gsoc")
        hrs = payload.hours_per_week if payload.hours_per_week is not None else (existing["hours_per_week"] if existing and existing["hours_per_week"] else "5-10")
        tl = payload.timeline if payload.timeline is not None else (existing["timeline"] if existing and existing["timeline"] else "3_months")
        org_sz = payload.org_size if payload.org_size is not None else (existing["org_size"] if existing and existing["org_size"] else "any")
        roles = json.dumps(payload.roles) if payload.roles is not None else (existing["roles"] if existing and existing["roles"] else '["code"]')
        onboard = int(payload.onboarding_completed) if payload.onboarding_completed is not None else (int(existing["onboarding_completed"]) if existing and existing["onboarding_completed"] is not None else 0)

        if existing:
            conn.execute(
                """
                UPDATE user_profiles 
                SET manual_languages = ?, manual_topics = ?, manual_files = ?,
                    domains = ?, experience = ?, goal = ?, hours_per_week = ?, timeline = ?,
                    org_size = ?, roles = ?, onboarding_completed = ?, updated_at = ?
                WHERE user_id = ?
                """,
                (man_langs, man_topics, man_files, doms, exp, goal, hrs, tl, org_sz, roles, onboard, now, user_id),
            )
        else:
            conn.execute(
                """
                INSERT INTO user_profiles (
                    user_id, languages, topics, manual_languages, manual_topics, manual_files,
                    domains, experience, goal, hours_per_week, timeline, org_size, roles, onboarding_completed,
                    created_at, updated_at
                )
                VALUES (?, '[]', '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (user_id, man_langs, man_topics, man_files, doms, exp, goal, hrs, tl, org_sz, roles, onboard, now, now),
            )

    return {"status": "ok"}


@router.post("/profile/refresh")
def refresh_user_profile_endpoint(request: Request, user_id: int = Depends(require_auth)):
    """
    Re-scans GitHub metadata to update the user's detected skills profile.
    """
    from backend.services.personalization import derive_github_profile

    token = "mock_access_token_123"
    with get_db_connection() as conn:
        user_row = conn.execute("SELECT encrypted_access_token FROM users WHERE id = ?", (user_id,)).fetchone()
        if user_row and user_row["encrypted_access_token"]:
            try:
                token = decrypt_token(user_row["encrypted_access_token"])
            except Exception:
                token = "mock_access_token_123"

    try:
        derive_github_profile(user_id, token)
    except Exception as e:
        logger.error(f"Failed to refresh user profile: {e}", exc_info=True)

    return get_user_profile_endpoint(request)


# ── History Endpoints ──

@router.get("/history")
def get_user_history_endpoint(request: Request):
    """
    Retrieves the repository load history for the authenticated user from PostgreSQL.
    """
    user_id = get_session_user_id(request)
    if not user_id:
        raise HTTPException(status_code=401, detail="Authentication required")

    with get_db_connection() as conn:
        rows = conn.execute(
            """
            SELECT id, repo_url, owner, repo, loaded_at, files_count, issues_count
            FROM user_repo_history
            WHERE user_id = ?
            ORDER BY loaded_at DESC
            LIMIT 50
            """,
            (user_id,),
        ).fetchall()

    history = []
    for r in rows:
        history.append({
            "id": r["id"],
            "url": r["repo_url"],
            "owner": r["owner"],
            "repo": r["repo"],
            "loadedAt": r["loaded_at"],
            "filesCount": r["files_count"],
            "issuesCount": r["issues_count"],
        })
    return {"history": history}


@router.post("/history")
def add_user_history_endpoint(payload: UserRepoHistoryRequest, user_id: int = Depends(require_auth)):
    """
    Persists or updates a loaded repository in the user's history in PostgreSQL.
    """
    url = payload.repo_url.strip().rstrip("/")
    if not url:
        raise HTTPException(status_code=400, detail="Invalid repository URL")

    owner = payload.owner
    repo = payload.repo
    if not owner or not repo:
        from backend.services.ingestion import parse_github_url
        try:
            parsed_owner, parsed_repo = parse_github_url(url)
            owner = owner or parsed_owner
            repo = repo or parsed_repo
        except Exception:
            owner = owner or "unknown"
            repo = repo or "unknown"

    now = datetime.datetime.now(datetime.timezone.utc).isoformat()

    with get_db_connection() as conn:
        existing = conn.execute(
            "SELECT id, files_count, issues_count FROM user_repo_history WHERE user_id = ? AND repo_url = ?",
            (user_id, url),
        ).fetchone()

        if existing:
            f_count = payload.files_count if payload.files_count is not None else existing["files_count"]
            i_count = payload.issues_count if payload.issues_count is not None else existing["issues_count"]
            conn.execute(
                """
                UPDATE user_repo_history 
                SET loaded_at = ?, owner = ?, repo = ?, files_count = ?, issues_count = ?
                WHERE user_id = ? AND repo_url = ?
                """,
                (now, owner, repo, f_count, i_count, user_id, url),
            )
        else:
            conn.execute(
                """
                INSERT INTO user_repo_history (user_id, repo_url, owner, repo, loaded_at, files_count, issues_count)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (user_id, url, owner, repo, now, payload.files_count, payload.issues_count),
            )

    return {"status": "ok", "url": url}


@router.delete("/history")
def delete_user_history_endpoint(url: str, user_id: int = Depends(require_auth)):
    """
    Removes a repository from the user's history in PostgreSQL.
    """
    clean_url = url.strip().rstrip("/")
    with get_db_connection() as conn:
        conn.execute(
            "DELETE FROM user_repo_history WHERE user_id = ? AND repo_url = ?",
            (user_id, clean_url),
        )

    return {"status": "ok", "url": clean_url}


# ── Preferences Endpoints ──

@router.get("/preferences")
def get_user_preferences_endpoint(request: Request):
    """
    Retrieves stored UI and filter preferences for the authenticated user from PostgreSQL.
    """
    user_id = get_session_user_id(request)
    if not user_id:
        raise HTTPException(status_code=401, detail="Authentication required")

    with get_db_connection() as conn:
        row = conn.execute(
            "SELECT preferences FROM user_preferences WHERE user_id = ?",
            (user_id,),
        ).fetchone()

    if not row or not row["preferences"]:
        return {"preferences": {}}

    try:
        prefs = json.loads(row["preferences"])
    except Exception:
        prefs = {}

    return {"preferences": prefs}


@router.post("/preferences")
def update_user_preferences_endpoint(payload: UserPreferencesRequest, user_id: int = Depends(require_auth)):
    """
    Stores or updates UI and filter preferences for the authenticated user in PostgreSQL.
    """
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    pref_str = json.dumps(payload.preferences)

    with get_db_connection() as conn:
        existing = conn.execute(
            "SELECT user_id FROM user_preferences WHERE user_id = ?",
            (user_id,),
        ).fetchone()

        if existing:
            conn.execute(
                "UPDATE user_preferences SET preferences = ?, updated_at = ? WHERE user_id = ?",
                (pref_str, now, user_id),
            )
        else:
            conn.execute(
                "INSERT INTO user_preferences (user_id, preferences, updated_at) VALUES (?, ?, ?)",
                (user_id, pref_str, now),
            )

    return {"status": "ok", "preferences": payload.preferences}


# ── Claims Endpoints ──

@router.get("/claims")
def get_user_claims_endpoint(request: Request):
    """Returns all issues claimed across all repositories by the current authenticated user."""
    user_id = get_session_user_id(request)
    if not user_id:
        raise HTTPException(status_code=401, detail="Authentication required")

    with get_db_connection() as conn:
        rows = conn.execute(
            """
            SELECT 
                c.issue_id, c.repo_id, c.claimed_at,
                i.number as issue_number, i.title as issue_title, i.difficulty,
                i.difficulty_score, i.first_pr_confidence, i.labels, i.is_stale,
                r.owner as repo_owner, r.repo as repo_name, r.default_branch
            FROM issue_claims c
            LEFT JOIN issues i ON i.id = c.issue_id AND i.repo_id = c.repo_id
            LEFT JOIN repositories r ON r.id = c.repo_id
            WHERE c.user_id = ?
            ORDER BY c.claimed_at DESC
            """,
            (user_id,),
        ).fetchall()

    claims = []
    for r in rows:
        d = dict(r)
        if isinstance(d.get("labels"), str):
            try:
                d["labels"] = json.loads(d["labels"])
            except Exception:
                d["labels"] = []
        elif not d.get("labels"):
            d["labels"] = []
        claims.append(d)

    return {"claims": claims}
