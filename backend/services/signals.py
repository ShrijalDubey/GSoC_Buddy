"""
Computes repo responsiveness, file blast radius, issue staleness, difficulty, and first-PR confidence.
"""
import json
import logging
import math
import re
import statistics
from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import nullcontext
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from backend.db import get_db_connection
from backend.services.difficulty import score_issue_v2

logger = logging.getLogger("gsoc_buddy.signals")

# Issues with an assignee untouched for 60+ days are treated as available again.
STALENESS_THRESHOLD_DAYS = 60

# Base weights for first-PR confidence (sum to 1.00):
W1_DIFFICULTY = 0.35   # Lower difficulty issues are safer starting points for new contributors.
W2_MAPPING = 0.45      # Confident file mappings help beginners locate where to edit quickly.
W3_BLAST = 0.10        # Lower file centrality reduces risk of breaking core modules.
W4_SIGNALS = 0.10      # Clarity, labels, reactions, and maintainer authorship round out readiness.

# Fine-grained signal adjustments (bounded to stay within 0..1):
REACTIONS_MAX_BOOST = 0.04      # Mild boost for community-wanted issues, capped to avoid popularity bias.
MAINTAINER_AUTHOR_BOOST = 0.04  # Issues opened by OWNER/MEMBER/COLLABORATOR are usually clearer.
HELP_WANTED_BOOST = 0.04        # Maintainers explicitly tagged the issue as open for external help.
BODY_QUALITY_BOOST = 0.05       # Code blocks, tracebacks, or reproduction steps make issues actionable.
SHORT_BODY_PENALTY = 0.12       # Very short or empty descriptions (<80 chars) carry high ambiguity risk.
UNCLEAR_BODY_PENALTY = 0.05     # Brief descriptions (<150 chars) reduce confidence slightly.
ACTIVE_ASSIGNEE_MULTIPLIER = 0.70  # Down-ranks issues already being actively worked on.
IN_PROGRESS_MULTIPLIER = 0.60      # Down-ranks issues tagged WIP / in-progress or linking an open PR.
UNMAPPED_MULTIPLIER = 0.55         # Unmapped issues rely on text signals only and rank below mapped ones.

MAINTAINER_ASSOCIATIONS = {"OWNER", "MEMBER", "COLLABORATOR"}
IN_PROGRESS_LABELS = {"in progress", "in-progress", "wip", "claimed", "pr open", "has pr"}
IN_PROGRESS_RE = re.compile(r"\b(opened a pr|draft pr|wip pr|pull request #\d+)\b", re.IGNORECASE)
BODY_REPRO_RE = re.compile(
    r"\b(steps to reproduce|how to reproduce|expected behavior|actual behavior|reproduction|expected:|actual:)\b",
    re.IGNORECASE,
)


def compute_staleness(issue: Dict[str, Any]) -> bool:
    """Returns True if the issue has assignees but has not been updated in over 60 days."""
    assignees_raw = issue.get("assignees") or "[]"
    if isinstance(assignees_raw, str):
        try:
            assignees = json.loads(assignees_raw)
        except Exception:
            assignees = []
    else:
        assignees = assignees_raw

    if not assignees:
        return False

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


def detect_likely_in_progress(labels: List[str], body: str) -> bool:
    """Cheaply checks issue labels and body text for signs of an open PR or active WIP."""
    norm_labels = {str(l).lower().strip() for l in (labels or []) if l}
    if norm_labels & IN_PROGRESS_LABELS:
        return True
    if body and IN_PROGRESS_RE.search(body):
        return True
    return False


def compute_blast_radius(
    file_paths: List[str],
    repo_id: int,
    file_cache: Optional[Dict[str, Dict[str, Any]]] = None,
) -> float:
    """Returns average centrality (0..1) of mapped files, or neutral 0.5 when unknown."""
    if not file_paths:
        return 0.5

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
                    (repo_id, path),
                ).fetchone()
                if row and row["centrality"] is not None:
                    centralities.append(row["centrality"])

    if not centralities:
        return 0.5

    avg_centrality = sum(centralities) / len(centralities)
    return min(1.0, max(0.0, avg_centrality))


def compute_first_pr_confidence(
    difficulty: str,
    mapping_confidence: float,
    blast_radius: Optional[float] = None,
    has_active_assignee: bool = False,
    reactions: int = 0,
    author_association: Optional[str] = None,
    body: str = "",
    labels: Optional[List[str]] = None,
    has_mapped_files: Optional[bool] = None,
    likely_in_progress: bool = False,
) -> float:
    """
    Ranks an issue's suitability for a first PR from 0 to 1.
    Unmapped issues (has_mapped_files=False) are scored on text signals only and scaled down.
    """
    difficulty_norm_map = {"easy": 0.0, "medium": 0.5, "hard": 1.0}
    difficulty_norm = difficulty_norm_map.get(difficulty, 0.5)
    effective_blast = 0.5 if blast_radius is None else blast_radius

    # Unmapped issues should not get a free blast-radius bonus from the neutral 0.5 fallback
    blast_term = 0.0 if has_mapped_files is False else W3_BLAST * (1.0 - effective_blast)

    # Quality & readiness signals within the W4_SIGNALS budget
    signal_adj = 0.0
    if reactions and reactions > 0:
        signal_adj += min(REACTIONS_MAX_BOOST, math.log1p(reactions) * 0.015)

    if (author_association or "").upper() in MAINTAINER_ASSOCIATIONS:
        signal_adj += MAINTAINER_AUTHOR_BOOST

    norm_labels = {str(l).lower().strip() for l in (labels or []) if l}
    if "help wanted" in norm_labels or "help-wanted" in norm_labels:
        signal_adj += HELP_WANTED_BOOST

    clean_body = (body or "").strip()
    body_len = len(clean_body)
    if body_len < 80:
        signal_adj -= SHORT_BODY_PENALTY
    elif body_len < 150:
        signal_adj -= UNCLEAR_BODY_PENALTY
    elif "```" in clean_body or BODY_REPRO_RE.search(clean_body):
        signal_adj += BODY_QUALITY_BOOST

    # Baseline readiness inside W4_SIGNALS + clamped adjustments
    readiness = max(0.0, min(W4_SIGNALS + 0.08, (W4_SIGNALS * 0.5) + signal_adj))

    confidence = (
        W1_DIFFICULTY * (1.0 - difficulty_norm)
        + W2_MAPPING * mapping_confidence
        + blast_term
        + readiness
    )

    if has_mapped_files is False:
        confidence *= UNMAPPED_MULTIPLIER

    if has_active_assignee:
        confidence *= ACTIVE_ASSIGNEE_MULTIPLIER

    if likely_in_progress:
        confidence *= IN_PROGRESS_MULTIPLIER

    return round(max(0.0, min(1.0, confidence)), 4)


def _parse_iso(dt_str: Optional[str]) -> Optional[datetime]:
    if not dt_str:
        return None
    try:
        return datetime.fromisoformat(dt_str.replace("Z", "+00:00"))
    except Exception:
        return None


def fetch_repo_responsiveness(client, owner: str, repo: str) -> Dict[str, Any]:
    """
    Fetches real merge rate from ~50 closed PRs and median first-response hours
    from up to 30 recent issues with comments. Returns None for metrics without enough data.
    """
    merge_rate: Optional[float] = None
    median_first_response_hours: Optional[float] = None
    pr_count = 0
    issues_closed_count = 0

    try:
        closed_pulls = client.list_closed_pulls(owner, repo, per_page=50)
        pr_count = len(closed_pulls)
        if pr_count > 0:
            merged_count = sum(1 for pr in closed_pulls if pr.get("merged_at"))
            merge_rate = round(merged_count / pr_count, 4)
    except Exception as e:
        logger.warning(f"Could not fetch closed pulls for {owner}/{repo}: {e}")

    try:
        recent_issues = client.list_recent_issues_for_response(owner, repo, per_page=60)
        issues_closed_count = sum(1 for iss in recent_issues if iss.get("state") == "closed")
        commented_issues = [iss for iss in recent_issues if (iss.get("comments") or 0) > 0][:30]

        def _first_response_hours(issue_item: Dict[str, Any]) -> Optional[float]:
            num = issue_item.get("number")
            created_dt = _parse_iso(issue_item.get("created_at"))
            author = ((issue_item.get("user") or {}).get("login") or "").lower()
            if not num or not created_dt:
                return None
            try:
                comments = client.list_issue_comments(owner, repo, num, per_page=20)
            except Exception:
                return None

            for c in comments:
                c_user = ((c.get("user") or {}).get("login") or "").lower()
                c_dt = _parse_iso(c.get("created_at"))
                if c_dt and c_user and c_user != author:
                    delta_hours = (c_dt - created_dt).total_seconds() / 3600.0
                    if delta_hours >= 0:
                        return delta_hours
            return None

        response_hours: List[float] = []
        if commented_issues:
            with ThreadPoolExecutor(max_workers=min(8, len(commented_issues))) as executor:
                futures = [executor.submit(_first_response_hours, iss) for iss in commented_issues]
                for fut in as_completed(futures):
                    val = fut.result()
                    if val is not None:
                        response_hours.append(val)

        # Require at least 3 samples before reporting a median
        if len(response_hours) >= 3:
            median_first_response_hours = round(statistics.median(response_hours), 2)
    except Exception as e:
        logger.warning(f"Could not compute median first-response hours for {owner}/{repo}: {e}")

    return {
        "merge_rate": merge_rate,
        "median_first_response_hours": median_first_response_hours,
        "pr_count": pr_count,
        "issues_closed_count": issues_closed_count,
    }


def update_repo_responsiveness(
    repo_id: int,
    merge_rate: Optional[float] = None,
    median_first_response_hours: Optional[float] = None,
    pr_count: int = 0,
    issues_closed_count: int = 0,
    conn=None,
):
    """Stores real responsiveness metrics (or NULL when unavailable) into repositories."""
    with (nullcontext(conn) if conn is not None else get_db_connection()) as db_conn:
        db_conn.execute(
            """
            UPDATE repositories
            SET merge_rate = ?, median_first_response_hours = ?, pr_count = ?, issues_closed_count = ?
            WHERE id = ?
            """,
            (merge_rate, median_first_response_hours, pr_count, issues_closed_count, repo_id),
        )


def compute_and_persist_signals(
    repo_id: int,
    issue_ids: Optional[List[int]] = None,
    conn=None,
):
    """
    Runs difficulty scoring, staleness, blast-radius, and first-PR confidence for a repo
    (or a specific subset of issue_ids during incremental sync).
    """
    logger.info(f"Computing signals and scoring issues for repository ID {repo_id}...")

    with (nullcontext(conn) if conn is not None else get_db_connection()) as db_conn:
        file_rows = db_conn.execute(
            "SELECT path, module, centrality, content FROM files WHERE repo_id = ?",
            (repo_id,),
        ).fetchall()

        if issue_ids is not None:
            if not issue_ids:
                return
            placeholders = ",".join("?" for _ in issue_ids)
            issue_rows = db_conn.execute(
                f"""
                SELECT id, title, body, labels, comment_count, assignees, updated_at,
                       reactions, author_association
                FROM issues WHERE repo_id = ? AND id IN ({placeholders})
                """,
                (repo_id, *issue_ids),
            ).fetchall()
            mapping_rows = db_conn.execute(
                f"SELECT issue_id, file_path, confidence FROM mappings WHERE repo_id = ? AND issue_id IN ({placeholders})",
                (repo_id, *issue_ids),
            ).fetchall()
        else:
            issue_rows = db_conn.execute(
                """
                SELECT id, title, body, labels, comment_count, assignees, updated_at,
                       reactions, author_association
                FROM issues WHERE repo_id = ?
                """,
                (repo_id,),
            ).fetchall()
            mapping_rows = db_conn.execute(
                "SELECT issue_id, file_path, confidence FROM mappings WHERE repo_id = ?",
                (repo_id,),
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
            reactions = int(issue_dict.get("reactions") or 0)
            author_association = issue_dict.get("author_association")

            labels_raw = issue_dict.get("labels") or "[]"
            if isinstance(labels_raw, str):
                try:
                    labels = json.loads(labels_raw)
                except Exception:
                    labels = []
            else:
                labels = labels_raw

            issue_mappings = mappings_by_issue.get(issue_id, [])

            # Weight top 3 mapped files (70/30 for 2 files, 60/25/15 for 3+)
            if issue_mappings:
                sorted_confs = sorted([m["confidence"] for m in issue_mappings], reverse=True)
                top = sorted_confs[:3]
                if len(top) == 1:
                    effective_mapping_conf = top[0]
                elif len(top) == 2:
                    effective_mapping_conf = top[0] * 0.7 + top[1] * 0.3
                else:
                    effective_mapping_conf = top[0] * 0.6 + top[1] * 0.25 + top[2] * 0.15
            else:
                effective_mapping_conf = 0.0

            mapped_paths = list({m["file_path"] for m in issue_mappings})
            has_mapped_files = len(mapped_paths) > 0
            modules_touched = {file_cache[p]["module"] for p in mapped_paths if p in file_cache}
            centralities = [file_cache[p]["centrality"] for p in mapped_paths if p in file_cache]
            locs = [file_cache[p]["loc"] for p in mapped_paths if p in file_cache]

            file_ctx = {
                "n_files": len(mapped_paths),
                "n_modules": len(modules_touched),
                "avg_centrality": sum(centralities) / len(centralities) if centralities else 0.0,
                "max_loc": max(locs) if locs else 0,
                "avg_confidence": effective_mapping_conf,
            }

            diff_res = score_issue_v2(
                labels=labels,
                title=title,
                body=body,
                comment_count=comment_count,
                file_ctx=file_ctx,
            )

            likely_in_progress = detect_likely_in_progress(labels, body)
            if likely_in_progress:
                diff_res.reasons.append("likely in progress")

            blast = compute_blast_radius(mapped_paths, repo_id, file_cache=file_cache)
            is_stale = compute_staleness(issue_dict)

            assignees_raw = issue_dict.get("assignees") or []
            if isinstance(assignees_raw, str):
                try:
                    assignees = json.loads(assignees_raw)
                except Exception:
                    assignees = []
            else:
                assignees = assignees_raw
            has_active_assignee = bool(assignees and not is_stale)

            confidence = compute_first_pr_confidence(
                diff_res.level,
                effective_mapping_conf,
                blast,
                has_active_assignee=has_active_assignee,
                reactions=reactions,
                author_association=author_association,
                body=body,
                labels=labels,
                has_mapped_files=has_mapped_files,
                likely_in_progress=likely_in_progress,
            )

            updates.append((
                confidence,
                int(is_stale),
                diff_res.level,
                diff_res.score,
                json.dumps(diff_res.reasons),
                diff_res.confidence,
                repo_id,
                issue_id,
            ))

        if updates:
            db_conn.executemany(
                """
                UPDATE issues
                SET first_pr_confidence = ?,
                    is_stale = ?,
                    difficulty = ?,
                    difficulty_score = ?,
                    difficulty_reasons = ?,
                    difficulty_confidence = ?
                WHERE repo_id = ? AND id = ?
                """,
                updates,
            )

    logger.info(f"Signals and difficulty computed for {len(updates)} issues in repo {repo_id}.")
