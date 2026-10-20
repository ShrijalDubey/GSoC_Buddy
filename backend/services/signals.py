"""
Signals Service (PRD Section 5.6, 5.9, 5.10, 5.11)
====================================================
Computes:
  - Maintainer responsiveness (median first-response time + merge rate)
  - Blast radius (centrality of mapped files)
  - Staleness (long-claimed issues with no linked PR)
  - Two-stage difficulty refinement using code graph context
  - First-PR confidence (combined ranking score)
"""
import json
import logging
from datetime import datetime, timezone
from typing import List, Dict, Any, Optional
from backend.db import get_db_connection
from backend.services.difficulty import score_issue_v2

logger = logging.getLogger("meridian.signals")

# Staleness threshold: issues claimed but untouched for 60 days are "secretly available"
STALENESS_THRESHOLD_DAYS = 60

# First-PR confidence weights (PRD §6.5 & IMPROVE_DIFFICULTY_SCORING Option A)
# Lower W3_BLAST from 0.25 to 0.10 and allocate 0.15 to W2_MAPPING to avoid double-counting
# file centrality with the updated difficulty scorer.
W1_DIFFICULTY = 0.40    # difficulty contribution
W2_MAPPING    = 0.50    # mapping confidence contribution
W3_BLAST      = 0.10    # blast radius (inverted) contribution


def compute_staleness(issue: Dict[str, Any]) -> bool:
    """
    Returns True if the issue has assignees but hasn't been updated in >60 days.
    (PRD §5.11 — "secretly available" issues)
    """
    assignees_raw = issue.get("assignees") or "[]"
    if isinstance(assignees_raw, str):
        try:
            assignees = json.loads(assignees_raw)
        except Exception:
            assignees = []
    else:
        assignees = assignees_raw

    if not assignees:
        return False  # Not claimed, can't be stale

    updated_at_str = issue.get("updated_at")
    if not updated_at_str:
        return False

    try:
        iso_str = updated_at_str.replace("Z", "+00:00")
        updated_at = datetime.fromisoformat(iso_str)
        days_idle = (datetime.now(timezone.utc) - updated_at).days
        return days_idle > STALENESS_THRESHOLD_DAYS
    except Exception:
        return False


def compute_blast_radius(file_paths: List[str], repo_id: int, file_cache: Optional[Dict[str, Dict[str, Any]]] = None) -> float:
    """
    Returns a normalized blast-radius score (0..1) based on the average centrality
    of the mapped files. Higher centrality = larger blast = harder/riskier issue.
    Uses file_cache if provided to eliminate redundant SQL queries.
    """
    if not file_paths:
        return 0.0

    centralities = []
    if file_cache is not None:
        for path in file_paths:
            f_info = file_cache.get(path)
            if f_info and f_info.get("centrality") is not None:
                centralities.append(f_info["centrality"])
    else:
        with get_db_connection() as conn:
            for path in file_paths:
                row = conn.execute(
                    "SELECT centrality FROM files WHERE repo_id = ? AND path = ?",
                    (repo_id, path)
                ).fetchone()
                if row and row["centrality"] is not None:
                    centralities.append(row["centrality"])

    if not centralities:
        return 0.0

    avg_centrality = sum(centralities) / len(centralities)
    return min(1.0, max(0.0, avg_centrality))


def compute_first_pr_confidence(
    difficulty: str,
    mapping_confidence: float,
    blast_radius: float
) -> float:
    """
    Ranks an issue's suitability for a first PR (PRD §5.6).
    confidence = w1*(1 - difficulty_norm) + w2*mapping_confidence + w3*(1 - blast_radius_norm)
    """
    difficulty_norm_map = {"easy": 0.0, "medium": 0.5, "hard": 1.0}
    difficulty_norm = difficulty_norm_map.get(difficulty, 0.5)

    confidence = (
        W1_DIFFICULTY * (1.0 - difficulty_norm) +
        W2_MAPPING    * mapping_confidence +
        W3_BLAST      * (1.0 - blast_radius)
    )
    return round(max(0.0, min(1.0, confidence)), 4)


def update_repo_responsiveness(repo_id: int, issues_data: List[Dict[str, Any]], pr_count: int, closed_count: int):
    """
    Estimates maintainer responsiveness from closed issues and PR count.
    Stores into repositories table.
    """
    merge_rate = None
    if pr_count > 0 and closed_count >= 0:
        total = pr_count + closed_count
        if total > 0:
            merge_rate = round(closed_count / total, 4)

    with get_db_connection() as conn:
        conn.execute(
            """
            UPDATE repositories
            SET merge_rate = ?, pr_count = ?, issues_closed_count = ?
            WHERE id = ?
            """,
            (merge_rate, pr_count, closed_count, repo_id)
        )


def compute_and_persist_signals(repo_id: int):
    """
    Runs Phase 1 two-stage difficulty scoring, staleness, blast-radius, and first-PR confidence.
    Incorporates code complexity (mapped files, modules, centrality, loc) into difficulty.
    Updates the issues table in place.
    """
    logger.info(f"Computing signals and refining difficulty for repository ID {repo_id}...")

    with get_db_connection() as conn:
        # Load all file metadata for repo once to avoid N+1 queries
        file_rows = conn.execute(
            "SELECT path, module, centrality, content FROM files WHERE repo_id = ?",
            (repo_id,)
        ).fetchall()

        issue_rows = conn.execute(
            """
            SELECT id, title, body, labels, comment_count, assignees, updated_at
            FROM issues WHERE repo_id = ?
            """,
            (repo_id,)
        ).fetchall()

        mapping_rows = conn.execute(
            "SELECT issue_id, file_path, confidence FROM mappings WHERE repo_id = ?",
            (repo_id,)
        ).fetchall()

    file_cache: Dict[str, Dict[str, Any]] = {}
    for f in file_rows:
        content = f["content"] or ""
        loc = len(content.splitlines()) if content else 0
        file_cache[f["path"]] = {
            "module": f["module"] or "root",
            "centrality": float(f["centrality"] or 0.0),
            "loc": loc,
        }

    # Group mappings by issue_id
    mappings_by_issue: Dict[int, List[Dict[str, Any]]] = {}
    for m in mapping_rows:
        mappings_by_issue.setdefault(m["issue_id"], []).append({
            "file_path": m["file_path"],
            "confidence": float(m["confidence"] or 0.0),
        })

    updates = []
    for row in issue_rows:
        issue_dict = dict(row)
        issue_id = issue_dict["id"]
        title = issue_dict.get("title") or ""
        body = issue_dict.get("body") or ""
        comment_count = issue_dict.get("comment_count") or 0

        labels_raw = issue_dict.get("labels") or "[]"
        if isinstance(labels_raw, str):
            try:
                labels = json.loads(labels_raw)
            except Exception:
                labels = []
        else:
            labels = labels_raw

        issue_mappings = mappings_by_issue.get(issue_id, [])

        # Average mapping confidence
        avg_mapping_conf = (
            sum(m["confidence"] for m in issue_mappings) / len(issue_mappings)
            if issue_mappings else 0.0
        )

        # Build file context for Stage 2 difficulty scoring
        mapped_paths = list({m["file_path"] for m in issue_mappings})
        modules_touched = {file_cache[p]["module"] for p in mapped_paths if p in file_cache}
        centralities = [file_cache[p]["centrality"] for p in mapped_paths if p in file_cache]
        locs = [file_cache[p]["loc"] for p in mapped_paths if p in file_cache]

        avg_centrality = sum(centralities) / len(centralities) if centralities else 0.0
        max_loc = max(locs) if locs else 0

        file_ctx = {
            "n_files": len(mapped_paths),
            "n_modules": len(modules_touched),
            "avg_centrality": avg_centrality,
            "max_loc": max_loc,
            "avg_confidence": avg_mapping_conf,
        }

        # Stage 2: Refined difficulty with code signals
        diff_res = score_issue_v2(
            labels=labels,
            title=title,
            body=body,
            comment_count=comment_count,
            file_ctx=file_ctx,
        )

        # Blast radius from mapped files
        blast = compute_blast_radius(mapped_paths, repo_id, file_cache=file_cache)

        # First-PR confidence
        confidence = compute_first_pr_confidence(diff_res.level, avg_mapping_conf, blast)

        # Staleness
        is_stale = compute_staleness(issue_dict)

        updates.append((
            confidence,
            int(is_stale),
            diff_res.level,
            diff_res.score,
            json.dumps(diff_res.reasons),
            diff_res.confidence,
            2,
            issue_id,
            repo_id,
        ))

    with get_db_connection() as conn:
        cursor = conn.cursor()
        for conf, stale, diff_lvl, diff_sc, diff_reasons, diff_conf, diff_ver, i_id, r_id in updates:
            cursor.execute(
                """
                UPDATE issues
                SET first_pr_confidence = ?, is_stale = ?, difficulty = ?,
                    difficulty_score = ?, difficulty_reasons = ?,
                    difficulty_confidence = ?, difficulty_version = ?
                WHERE id = ? AND repo_id = ?
                """,
                (conf, stale, diff_lvl, diff_sc, diff_reasons, diff_conf, diff_ver, i_id, r_id)
            )

    logger.info(f"Signals and difficulty computed for {len(updates)} issues in repo {repo_id}.")


def get_blast_radius_description(file_paths: List[str], repo_id: int) -> str:
    """Returns a human-readable blast radius description for the AI export."""
    if not file_paths:
        return "No files mapped for this issue."

    with get_db_connection() as conn:
        rows = conn.execute(
            "SELECT path, module, centrality, open_issue_count FROM files WHERE repo_id = ? AND path IN ({})".format(
                ",".join("?" * len(file_paths))
            ),
            [repo_id] + file_paths
        ).fetchall()

    if not rows:
        return "No centrality data available."

    # Find the most central file
    sorted_rows = sorted(rows, key=lambda r: r["centrality"], reverse=True)
    top = sorted_rows[0]
    dependents = int(top["centrality"] * 100)   # rough dependents estimate from centrality
    return f"touches {top['module']} module ({top['path']}, ~{dependents} dependents)"
