"""
GSoC Organizations router for GSoC Buddy API (PRD F2, Section 8).
Serves pre-cached slim list for org browsing and detailed history on slug lookup.
"""
import json
import logging
import re
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException

logger = logging.getLogger("gsoc_buddy.gsoc")

router = APIRouter(prefix="/api/gsoc", tags=["gsoc"])

_gsoc_orgs_cache = None
_gsoc_orgs_summary_cache = None
_gsoc_orgs_slug_map = {}


def _get_gsoc_orgs_data():
    global _gsoc_orgs_cache
    if _gsoc_orgs_cache is not None:
        return _gsoc_orgs_cache
    candidates = [
        Path(__file__).parent.parent / "data" / "gsoc_organizations_all.json",
        Path(__file__).parent.parent.parent / "util" / "gsoc_organizations_full.json",
        Path(__file__).parent.parent.parent / "util" / "gsoc2026_organizations.json",
    ]
    orgs_path = next((p for p in candidates if p.exists()), None)
    if not orgs_path:
        return []
    try:
        _gsoc_orgs_cache = json.loads(orgs_path.read_text(encoding="utf-8"))
        return _gsoc_orgs_cache
    except Exception as e:
        logger.error(f"Failed to read organizations json: {e}")
        return []


def _init_gsoc_cache():
    global _gsoc_orgs_cache, _gsoc_orgs_summary_cache, _gsoc_orgs_slug_map
    if _gsoc_orgs_cache is not None:
        return _gsoc_orgs_cache

    data = _get_gsoc_orgs_data()
    if not data:
        return []

    cleaned_list = []
    slug_map = {}
    for o in data:
        # Create a lightweight slim summary object
        item = dict(o)
        if "years" in item:
            item["years_summary"] = {
                y: {"num_projects": ydata.get("num_projects", 0), "projects_url": ydata.get("projects_url")}
                for y, ydata in item["years"].items()
            }
            del item["years"]
        cleaned_list.append(item)

        slug = (o.get("slug") or "").lower().strip()
        norm_slug = re.sub(r"[^a-z0-9]", "", slug)
        name_slug = re.sub(r"[^a-zA-Z0-9]+", "-", o.get("name", "")).strip("-").lower()
        norm_name = re.sub(r"[^a-z0-9]", "", (o.get("name") or "").lower())

        if slug:
            slug_map[slug] = o
        if norm_slug:
            slug_map[norm_slug] = o
        if name_slug:
            slug_map[name_slug] = o
        if norm_name:
            slug_map[norm_name] = o

    _gsoc_orgs_summary_cache = cleaned_list
    _gsoc_orgs_slug_map = slug_map
    return _gsoc_orgs_cache


@router.get("/organizations")
def get_gsoc_organizations_endpoint(
    q: Optional[str] = None,
    category: Optional[str] = None,
    tech: Optional[str] = None,
    year: Optional[str] = None,
    include_projects: bool = False,
):
    """
    Returns the list of GSoC accepted organizations across 2016-2026,
    supporting optional search query, category filter, tech filter, and year filter.
    Returns slim summaries by default to keep payload under 300 KB.
    """
    _init_gsoc_cache()
    data = _gsoc_orgs_cache or []
    if not data:
        return {"organizations": [], "total_count": 0, "count": 0}

    # Fast path for default query (no search/filter params)
    has_filters = bool(
        (year and year.lower() != "all")
        or (category and category.lower() != "all")
        or (tech and tech.lower() != "all")
        or (q and q.strip())
    )
    if not has_filters:
        if not include_projects and _gsoc_orgs_summary_cache is not None:
            return {
                "organizations": _gsoc_orgs_summary_cache,
                "total_count": len(data),
                "count": len(_gsoc_orgs_summary_cache),
            }
        return {"organizations": data, "total_count": len(data), "count": len(data)}

    filtered = data

    # Year filter
    if year and year.lower() != "all":
        y_str = str(year).strip()
        filtered = [
            o for o in filtered
            if y_str in (o.get("years_participated") or list(o.get("years", {}).keys()))
        ]

    # Category filter
    if category and category.lower() != "all":
        cat_lower = category.lower()
        filtered = [
            o for o in filtered
            if any(cat_lower in c.lower() for c in (o.get("categories") or [o.get("category", "")]))
        ]

    # Tech filter
    if tech and tech.lower() != "all":
        tech_lower = tech.lower()
        filtered = [
            o for o in filtered
            if any(tech_lower in t.lower() for t in (o.get("tech_tags") or o.get("technologies") or []))
        ]

    # Free text search
    if q and q.strip():
        query = q.strip().lower()
        filtered = [
            o for o in filtered
            if query in (o.get("name") or "").lower()
            or query in (o.get("tagline") or "").lower()
            or query in (o.get("description") or "").lower()
            or any(query in t.lower() for t in (o.get("tech_tags") or o.get("technologies") or []))
            or any(query in t.lower() for t in (o.get("topic_tags") or o.get("topics") or []))
        ]

    if not include_projects:
        cleaned_list = []
        for o in filtered:
            item = dict(o)
            if "years" in item:
                item["years_summary"] = {
                    y: {"num_projects": ydata.get("num_projects", 0), "projects_url": ydata.get("projects_url")}
                    for y, ydata in item["years"].items()
                }
                del item["years"]
            cleaned_list.append(item)
        return {"organizations": cleaned_list, "total_count": len(data), "count": len(cleaned_list)}

    return {"organizations": filtered, "total_count": len(data), "count": len(filtered)}


@router.get("/organizations/{slug}")
def get_gsoc_organization_detail_endpoint(slug: str):
    """
    Returns full details for a single GSoC organization, including all its past projects.
    """
    _init_gsoc_cache()
    if not _gsoc_orgs_cache:
        raise HTTPException(status_code=404, detail="Organizations data not found")

    slug_lower = slug.lower().strip()
    norm_slug = re.sub(r"[^a-z0-9]", "", slug_lower)

    target = _gsoc_orgs_slug_map.get(slug_lower) or _gsoc_orgs_slug_map.get(norm_slug)
    if not target:
        target = next(
            (
                o for o in _gsoc_orgs_cache
                if o.get("slug", "").lower() == slug_lower
                or re.sub(r"[^a-zA-Z0-9]+", "-", o.get("name", "")).strip("-").lower() == slug_lower
                or re.sub(r"[^a-z0-9]", "", (o.get("slug") or "").lower()) == norm_slug
                or re.sub(r"[^a-z0-9]", "", (o.get("name") or "").lower()) == norm_slug
            ),
            None,
        )

    if not target:
        raise HTTPException(status_code=404, detail=f"Organization '{slug}' not found")

    return target
