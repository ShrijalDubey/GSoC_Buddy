"""
Export router for GSoC Buddy API (PRD F7, Section 7).
Supports AI-consumable codebase exports, expiring share links, and student shortlist exports.
"""
import json
import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse, PlainTextResponse

from backend.db import get_db_connection
from backend.security.session import require_auth

logger = logging.getLogger("gsoc_buddy.export")

router = APIRouter(tags=["export"])


@router.get("/api/repos/{id}/export")
def export_repo_endpoint(
    id: int,
    scope: str = "repo",
    issue_id: Optional[int] = None,
    format: str = "json",
    share: bool = False,
):
    """
    Exports repository or single-issue context as AI-consumable JSON, Markdown, or HTML.
    """
    if format not in ("json", "md", "html"):
        raise HTTPException(status_code=400, detail="format must be 'json', 'md', or 'html'")

    from backend.services.exporter import (
        build_export_payload,
        create_share_link,
        render_export_html,
        render_export_markdown,
    )

    try:
        payload = build_export_payload(id, scope=scope, issue_id=issue_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if share:
        share_data = create_share_link(id, scope, issue_id, format)
        return {
            "share_link": {
                "token": share_data["token"],
                "expires_at": share_data["expires_at"],
                "url": f"/api/exports/{share_data['token']}",
            }
        }

    if format == "md":
        return PlainTextResponse(render_export_markdown(payload), media_type="text/markdown")
    elif format == "html":
        return HTMLResponse(render_export_html(payload))
    return payload


@router.get("/api/exports/{token}")
def get_shared_export_endpoint(token: str):
    """
    Resolves an expiring, read-only AI export share token.
    """
    from backend.services.exporter import (
        load_share_link,
        render_export_html,
        render_export_markdown,
    )

    try:
        data = load_share_link(token)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))

    if data["format"] == "md":
        return PlainTextResponse(render_export_markdown(data["payload"]), media_type="text/markdown")
    elif data["format"] == "html":
        return HTMLResponse(render_export_html(data["payload"]))
    return data["payload"]


@router.get("/api/user/export")
def export_user_shortlist_endpoint(
    format: str = "json",
    user_id: int = Depends(require_auth),
):
    """
    PRD F7: Export a student's shortlist (claims, profile, history) as JSON or Markdown for proposals.
    """
    if format not in ("json", "md"):
        raise HTTPException(status_code=400, detail="format must be 'json' or 'md'")

    with get_db_connection() as conn:
        user_row = conn.execute("SELECT id, login, name, email FROM users WHERE id = ?", (user_id,)).fetchone()
        profile_row = conn.execute("SELECT * FROM user_profiles WHERE user_id = ?", (user_id,)).fetchone()
        claims = conn.execute(
            """
            SELECT c.issue_id, c.repo_id, c.claimed_at,
                   i.number as issue_number, i.title as issue_title, i.difficulty,
                   r.owner as repo_owner, r.repo as repo_name
            FROM issue_claims c
            LEFT JOIN issues i ON i.id = c.issue_id AND i.repo_id = c.repo_id
            LEFT JOIN repositories r ON r.id = c.repo_id
            WHERE c.user_id = ?
            ORDER BY c.claimed_at DESC
            """,
            (user_id,),
        ).fetchall()

    export_data = {
        "user": dict(user_row) if user_row else {"id": user_id},
        "profile": dict(profile_row) if profile_row else {},
        "shortlisted_claims": [dict(c) for c in claims],
    }

    if format == "md":
        name = export_data["user"].get("name") or export_data["user"].get("login", "Student")
        lines = [
            f"# GSoC Proposal Shortlist — {name}",
            "",
            "## Claimed Issues",
        ]
        if not claims:
            lines.append("No issues claimed yet.")
        else:
            for c in claims:
                lines.append(f"- **{c.get('repo_owner')}/{c.get('repo_name')}** #{c.get('issue_number')}: {c.get('issue_title')} (Difficulty: {c.get('difficulty')})")

        lines.extend([
            "",
            "## Candidate Profile",
            f"- Experience Level: {export_data['profile'].get('experience', 'beginner')}",
            f"- Preferred Goal: {export_data['profile'].get('goal', 'gsoc')}",
            f"- Weekly Commitment: {export_data['profile'].get('hours_per_week', '5-10')} hours",
        ])
        return PlainTextResponse("\n".join(lines), media_type="text/markdown")

    return export_data
