"""
Export router: generates JSON/HTML/Markdown repo context exports and stateless shortlist exports.
"""
import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException
from fastapi.responses import HTMLResponse, PlainTextResponse
from pydantic import BaseModel, Field

logger = logging.getLogger("gsoc_buddy.export")

router = APIRouter(tags=["export"])


class ShortlistExportRequest(BaseModel):
    name: Optional[str] = None
    profile: Dict[str, Any] = Field(default_factory=dict)
    claims: List[Dict[str, Any]] = Field(default_factory=list)
    format: str = "json"


@router.get("/api/repos/{id}/export")
def export_repo_endpoint(
    id: int,
    scope: str = "repo",
    issue_id: Optional[int] = None,
    format: str = "json",
    share: bool = False,
):
    """Exports repository or single-issue context as JSON, Markdown, or HTML."""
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
    if format == "html":
        return HTMLResponse(render_export_html(payload))
    return payload


@router.get("/api/exports/{token}")
def get_shared_export_endpoint(token: str):
    """Resolves an expiring, read-only AI export share token."""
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
    if data["format"] == "html":
        return HTMLResponse(render_export_html(data["payload"]))
    return data["payload"]


@router.post("/api/export/shortlist")
def export_shortlist_endpoint(payload: ShortlistExportRequest):
    """Statelessly formats a contributor's local profile and claimed issues as JSON or Markdown."""
    if payload.format not in ("json", "md"):
        raise HTTPException(status_code=400, detail="format must be 'json' or 'md'")

    export_data = {
        "name": (payload.name or "").strip()[:50] or "Contributor",
        "profile": payload.profile or {},
        "shortlisted_claims": payload.claims or [],
    }

    if payload.format == "md":
        lines = [
            f"# GSoC Proposal Shortlist — {export_data['name']}",
            "",
            "## Claimed Issues",
        ]
        if not payload.claims:
            lines.append("No issues claimed yet.")
        else:
            for c in payload.claims:
                owner = c.get("repo_owner", "")
                repo_name = c.get("repo_name", "")
                num = c.get("issue_number") or c.get("issue_id", "")
                title = c.get("issue_title") or c.get("title") or "Untitled issue"
                diff = c.get("difficulty") or "unknown"
                lines.append(f"- **{owner}/{repo_name}** #{num}: {title} (Difficulty: {diff})")

        lines.extend([
            "",
            "## Contributor Profile",
            f"- Experience Level: {export_data['profile'].get('experience', 'beginner')}",
            f"- Preferred Goal: {export_data['profile'].get('goal', 'gsoc')}",
            f"- Weekly Commitment: {export_data['profile'].get('hours_per_week', '5-10')} hours",
        ])
        return PlainTextResponse("\n".join(lines), media_type="text/markdown")

    return export_data
