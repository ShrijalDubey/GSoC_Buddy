"""
Issue Intelligence Service (Phase 5)
=====================================
Provides:
  - Auto-grouping: good-first-issue / stale / needs-triage
  - Duplicate detection via Jaccard similarity on mapped file paths
  - Time-to-first-PR estimate from historical data and signals
"""
import logging
from datetime import datetime, timezone
from typing import List, Dict, Any, Optional
from backend.db import get_db_connection

logger = logging.getLogger("gsoc_buddy.intelligence")

# ── Auto-group constants ──────────────────────────────────────────────────────

GOOD_FIRST_LABELS = {
    "good first issue", "good-first-issue", "beginner", "beginner-friendly",
    "easy", "starter", "newbie", "first-timers-only", "up-for-grabs",
}
NEEDS_TRIAGE_LABELS = {
    "needs-triage", "needs triage", "triage", "needs-investigation",
    "needs-info", "waiting-for-author",
}
STALE_DAYS = 90          # issues not updated in 90 days
DUPLICATE_THRESHOLD = 0.5  # Jaccard similarity to flag as potential duplicate


def classify_issue_group(issue: Dict[str, Any]) -> str:
    """
    Returns one of: 'good-first-issue', 'stale', 'needs-triage', or 'open'.
    Priority order: stale > good-first-issue > needs-triage > open
    """
    # Staleness check
    if issue.get("is_stale"):
        return "stale"

    updated_str = issue.get("updated_at") or issue.get("created_at") or ""
    if updated_str:
        try:
            ts = datetime.fromisoformat(updated_str.replace("Z", "+00:00"))
            age_days = (datetime.now(timezone.utc) - ts).days
            if age_days > STALE_DAYS:
                return "stale"
        except Exception:
            pass

    # Label-based classification
    labels_raw = issue.get("labels") or []
    if isinstance(labels_raw, str):
        import json
        try:
            labels_raw = json.loads(labels_raw)
        except Exception:
            labels_raw = []

    labels_lower = {(l.get("name") if isinstance(l, dict) else l).lower() for l in labels_raw if l}

    if labels_lower & GOOD_FIRST_LABELS:
        return "good-first-issue"
    if labels_lower & NEEDS_TRIAGE_LABELS:
        return "needs-triage"

    # No-body or no-mappings → needs triage
    if not issue.get("body") or len((issue.get("body") or "").strip()) < 20:
        return "needs-triage"

    return "open"


def compute_jaccard(set_a: set, set_b: set) -> float:
    """Jaccard similarity between two sets."""
    if not set_a and not set_b:
        return 0.0
    inter = len(set_a & set_b)
    union = len(set_a | set_b)
    return inter / union if union > 0 else 0.0


def extract_issue_text_tokens(issue: Dict[str, Any]) -> set:
    """Extracts lowercase word tokens (min length 3) from issue title and body."""
    import re
    title = issue.get("title") or ""
    body = issue.get("body") or ""
    text = f"{title} {title} {body}".lower()
    return set(re.findall(r"[a-z0-9_\-]{3,}", text))


def find_duplicate_groups(issues: List[Dict[str, Any]]) -> Dict[int, List[int]]:
    """
    Computes text token and file path similarity between issues.
    Avoids false positives from unrelated issues sharing a common folder,
    while catching true duplicate reports.
    """
    file_sets: Dict[int, set] = {}
    text_sets: Dict[int, set] = {}
    for iss in issues:
        paths = {m["file_path"] for m in (iss.get("mappings") or [])}
        file_sets[iss["id"]] = paths
        text_sets[iss["id"]] = extract_issue_text_tokens(iss)

    ids = [iss["id"] for iss in issues]
    duplicates: Dict[int, List[int]] = {}

    for i in range(len(ids)):
        for j in range(i + 1, len(ids)):
            a, b = ids[i], ids[j]
            file_sim = compute_jaccard(file_sets.get(a, set()), file_sets.get(b, set()))
            text_sim = compute_jaccard(text_sets.get(a, set()), text_sets.get(b, set()))

            # Require text evidence alongside or instead of file overlap
            is_dup = (
                text_sim >= 0.55 or
                (text_sim >= 0.30 and file_sim >= 0.40) or
                (file_sim >= 0.60 and text_sim >= 0.20)
            )
            if is_dup:
                duplicates.setdefault(a, []).append(b)
                duplicates.setdefault(b, []).append(a)

    return duplicates


def estimate_time_to_first_pr(issue: Dict[str, Any], repo_stats: Dict[str, Any]) -> Optional[str]:
    """
    Estimates time-to-first-PR as a human-readable string based on:
    - issue difficulty
    - first_pr_confidence
    - median_first_response_hours from repo stats
    """
    confidence = issue.get("first_pr_confidence") or 0.0
    difficulty = issue.get("difficulty") or "medium"
    median_response_h = repo_stats.get("median_first_response_hours") or 0

    # Base days by difficulty
    base_days = {"easy": 3, "medium": 10, "hard": 25}.get(difficulty, 10)

    # Adjust by confidence (higher confidence = simpler/better defined = quicker)
    confidence_factor = 1.0 - (confidence * 0.5)  # 0.5 to 1.0 multiplier
    adjusted_days = base_days * confidence_factor

    # Add repo response latency factor (if repo is slow to respond, PRs take longer)
    if median_response_h > 72:  # > 3 days
        adjusted_days *= 1.3
    elif median_response_h < 12:
        adjusted_days *= 0.85

    days = round(adjusted_days)

    if days <= 1:
        return "< 1 day"
    if days <= 5:
        return f"{days} days"
    if days <= 14:
        return f"{days // 7}–{(days // 7) + 1} weeks"
    return f"{days // 7}+ weeks"


def enrich_issues_with_intelligence(
    issues: List[Dict[str, Any]],
    repo_stats: Dict[str, Any],
) -> List[Dict[str, Any]]:
    """
    Mutates each issue dict in-place to add:
      - group: 'good-first-issue' | 'stale' | 'needs-triage' | 'open'
      - ttfpr: estimated time-to-first-PR string
      - duplicate_ids: list of similar issue IDs
    """
    duplicate_map = find_duplicate_groups(issues)

    for iss in issues:
        iss["group"] = classify_issue_group(iss)
        iss["ttfpr"] = estimate_time_to_first_pr(iss, repo_stats)
        iss["duplicate_ids"] = duplicate_map.get(iss["id"], [])

    return issues
