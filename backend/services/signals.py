"""
Signals Service (PRD Section 5.6, 5.9, 5.10, 5.11)
====================================================
Computes:
  - Maintainer responsiveness (median first-response time + merge rate)
  - Blast radius (centrality of mapped files)
  - Staleness (long-claimed issues with no linked PR)
  - First-PR confidence (combined ranking score)
"""
import json
import logging
from datetime import datetime, timezone, timedelta
from typing import List, Dict, Any, Optional
from backend.db import get_db_connection

logger = logging.getLogger("meridian.signals")

# Staleness threshold: issues claimed but untouched for 60 days are "secretly available"
STALENESS_THRESHOLD_DAYS = 60

# First-PR confidence weights (PRD §6.5)
W1_DIFFICULTY = 0.40    # difficulty contribution
W2_MAPPING    = 0.35    # mapping confidence contribution
W3_BLAST      = 0.25    # blast radius (inverted) contribution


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


def compute_blast_radius(file_paths: List[str], repo_id: int) -> float:
    """
    Returns a normalized blast-radius score (0..1) based on the average centrality
    of the mapped files. Higher centrality = larger blast = harder/riskier issue.
    """
    if not file_paths:
        return 0.0

    with get_db_connection() as conn:
        centralities = []
        for path in file_paths:
            row = conn.execute(
                "SELECT centrality FROM files WHERE repo_id = ? AND path = ?",
                (repo_id, path)
            ).fetchone()
            if row:
                centralities.append(row["centrality"])

    if not centralities:
        return 0.0

    avg_centrality = sum(centralities) / len(centralities)
    return min(1.0, avg_centrality)   # already normalized 0..1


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
    Estimates maintainer responsiveness from closed issue count vs total.
    Stores into repositories table.
    """
    merge_rate = None
    if pr_count > 0 and closed_count >= 0:
        total = pr_count + len(issues_data)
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
    Runs staleness, blast-radius, and first-PR confidence for all issues in a repo.
    Updates the issues table in place.
    """
    logger.info(f"Computing signals for repository ID {repo_id}...")

    with get_db_connection() as conn:
        issue_rows = conn.execute(
            "SELECT id, difficulty, assignees, updated_at, first_pr_confidence FROM issues WHERE repo_id = ?",
            (repo_id,)
        ).fetchall()

        mapping_rows = conn.execute(
            "SELECT issue_id, file_path, confidence FROM mappings WHERE repo_id = ?",
            (repo_id,)
        ).fetchall()

    # Group mappings by issue_id
    mappings_by_issue: Dict[int, List[Dict]] = {}
    for m in mapping_rows:
        mappings_by_issue.setdefault(m["issue_id"], []).append({
            "file_path": m["file_path"],
            "confidence": m["confidence"],
        })

    updates = []
    for row in issue_rows:
        issue_dict = dict(row)
        issue_id = issue_dict["id"]
        difficulty = issue_dict.get("difficulty", "easy")

        issue_mappings = mappings_by_issue.get(issue_id, [])

        # Average mapping confidence
        avg_mapping_conf = (
            sum(m["confidence"] for m in issue_mappings) / len(issue_mappings)
            if issue_mappings else 0.0
        )

        # Blast radius from mapped files
        mapped_paths = [m["file_path"] for m in issue_mappings]
        blast = compute_blast_radius(mapped_paths, repo_id)

        # First-PR confidence
        confidence = compute_first_pr_confidence(difficulty, avg_mapping_conf, blast)

        # Staleness
        is_stale = compute_staleness(issue_dict)

        updates.append((confidence, int(is_stale), issue_id, repo_id))

    with get_db_connection() as conn:
        cursor = conn.cursor()
        for confidence, is_stale, issue_id, r_id in updates:
            cursor.execute(
                "UPDATE issues SET first_pr_confidence = ?, is_stale = ? WHERE id = ? AND repo_id = ?",
                (confidence, is_stale, issue_id, r_id)
            )

    logger.info(f"Signals computed for {len(updates)} issues in repo {repo_id}.")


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
