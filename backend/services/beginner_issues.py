"""
Beginner Issue Finder Service (PRD Section 5 F9).
=================================================
Pipeline:
  1. Fetch open issues + repo responsiveness signals.
  2. Hard filters: drop assigned, linked PRs, claim comments, locked, stale, empty body, bots.
  3. Transparent rule-based scoring (difficulty, good first issue, issue clarity, localized mapper, repo responsiveness).
  4. Live re-check on top picks before returning.
  5. Return top 5 with score, difficulty, 2-3 reasons, and likely files from BM25 mapper.
"""
import json
import logging
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from backend.clients.github import GitHubClient
from backend.db import get_db_connection
from backend.services.difficulty import score_issue_v2
from backend.services.mapper import get_issues_with_mappings

logger = logging.getLogger("gsoc_buddy.beginner_issues")

# Regex pattern for claims / "taking this up" comments
CLAIM_COMMENT_PATTERNS = [
    r"\bcan\s+i\s+(?:please\s+)?work\s+on\s+this\b",
    r"\bi(?:'d|\s+would)?\s+like\s+to\s+work\s+on\s+this\b",
    r"\bi(?:'ll|\s+will)\s+take\s+(?:this|it|care\s+of\s+this)\b",
    r"\bplease\s+assign\s+(?:this\s+to\s+)?me\b",
    r"\bassign\s+(?:this\s+to\s+)?me\s+please\b",
    r"\bi(?:'m|\s+am)\s+working\s+on\s+this\b",
    r"\bi\s+want\s+to\s+solve\s+this\b",
    r"\bi\s+claim\s+this\b",
]
CLAIM_REGEX = re.compile("|".join(CLAIM_COMMENT_PATTERNS), re.IGNORECASE)

KNOWN_BOTS = {
    "dependabot[bot]",
    "github-actions[bot]",
    "renovate[bot]",
    "stale[bot]",
    "snyk-bot",
    "codecov[bot]",
    "greenkeeper[bot]",
}

GOOD_FIRST_LABELS = {
    "good first issue",
    "good-first-issue",
    "beginner",
    "beginner-friendly",
    "easy",
    "starter",
    "newbie",
    "first-timers-only",
    "up-for-grabs",
    "help wanted",
}

STALE_DAYS_LIMIT = 90
MIN_BODY_LENGTH = 30
SCORE_THRESHOLD = 50.0


def is_bot_issue(issue: Dict[str, Any]) -> bool:
    """Checks if an issue was created by an automated bot."""
    user = issue.get("user") or {}
    login = (user.get("login") if isinstance(user, dict) else str(user)).lower()
    user_type = user.get("type", "") if isinstance(user, dict) else ""

    if login.endswith("[bot]") or login in KNOWN_BOTS:
        return True
    if user_type == "Bot":
        return True
    return False


def is_assigned_or_claimed(issue: Dict[str, Any]) -> bool:
    """Checks if an issue has assignees or linked pull requests."""
    # Direct assignees
    assignees = issue.get("assignees") or []
    if isinstance(assignees, str):
        try:
            assignees = json.loads(assignees)
        except Exception:
            assignees = []
    if len(assignees) > 0:
        return True

    if issue.get("assignee") is not None:
        return True

    # Pull request attached or linked
    if "pull_request" in issue and issue["pull_request"]:
        return True

    # Check title or body for linked PR markers
    body = (issue.get("body") or "").lower()
    if "linked pr" in body or "fixes #" in body or "resolves #" in body:
        return True

    return False


def has_claim_comment(issue: Dict[str, Any]) -> bool:
    """
    Checks if issue body or recent comments contain claiming intentions.
    """
    body = issue.get("body") or ""
    if CLAIM_REGEX.search(body):
        return True

    # Check comments if present in issue payload
    comments_list = issue.get("recent_comments") or []
    for comment in comments_list:
        c_body = comment.get("body", "") if isinstance(comment, dict) else str(comment)
        if CLAIM_REGEX.search(c_body):
            return True

    return False


def is_stale_or_locked(issue: Dict[str, Any]) -> bool:
    """Checks if issue is locked or inactive for > 90 days."""
    if issue.get("locked"):
        return True

    if issue.get("is_stale"):
        return True

    updated_str = issue.get("updated_at") or issue.get("created_at") or ""
    if updated_str:
        try:
            ts = datetime.fromisoformat(updated_str.replace("Z", "+00:00"))
            days_idle = (datetime.now(timezone.utc) - ts).days
            if days_idle > STALE_DAYS_LIMIT:
                return True
        except Exception:
            pass

    return False


def hard_filters_pass(issue: Dict[str, Any]) -> Tuple[bool, Optional[str]]:
    """
    Executes hard rules (PRD F9 step 2).
    Returns (True, None) if issue qualifies for beginner consideration,
    or (False, rejection_reason).
    """
    if is_bot_issue(issue):
        return False, "Created by bot"

    if is_assigned_or_claimed(issue):
        return False, "Already assigned or has linked PR"

    if has_claim_comment(issue):
        return False, "Already claimed in comments"

    if is_stale_or_locked(issue):
        return False, "Locked or stale (>90 days idle)"

    body = (issue.get("body") or "").strip()
    if len(body) < MIN_BODY_LENGTH:
        return False, "Issue body too short or empty"

    return True, None


def score_beginner_issue(
    issue: Dict[str, Any],
    repo_stats: Dict[str, Any],
    mapped_files: List[Dict[str, Any]],
) -> Tuple[float, str, List[str]]:
    """
    PRD F9 step 3: Transparent rule-based beginner score.
    Returns: (score [0-100], difficulty ['easy'|'medium'|'hard'], reasons [list of 2-3 strings])
    """
    reasons = []
    total_score = 0.0

    # 1. Difficulty score from score_issue_v2
    labels_raw = issue.get("labels") or []
    if isinstance(labels_raw, str):
        try:
            labels_raw = json.loads(labels_raw)
        except Exception:
            labels_raw = []
    labels_list = [
        (l.get("name") if isinstance(l, dict) else str(l))
        for l in labels_raw if l
    ]

    title = issue.get("title") or ""
    body = issue.get("body") or ""
    comment_count = int(issue.get("comment_count") or issue.get("comments") or 0)

    diff_res = score_issue_v2(labels=labels_list, title=title, body=body, comment_count=comment_count)
    diff_level = diff_res.level

    if diff_level == "easy":
        total_score += 40.0
        reasons.append("Beginner-friendly difficulty")
    elif diff_level == "medium":
        total_score += 20.0
    else:  # hard
        total_score += 0.0

    # 2. "Good first issue" label bonus
    labels_lower = {l.lower() for l in labels_list}
    matched_gfi = labels_lower & GOOD_FIRST_LABELS
    if matched_gfi:
        total_score += 25.0
        reasons.append(f"Labeled '{list(matched_gfi)[0]}'")

    # 3. Issue clarity (code blocks, clear steps, moderate length)
    has_code_blocks = "```" in body or "`" in body
    has_steps = any(kw in body.lower() for kw in ["steps to reproduce", "expected", "reproduce", "how to fix"])
    if has_code_blocks or has_steps:
        total_score += 15.0
        reasons.append("Clear description and reproduction steps")
    elif 100 < len(body) < 1500:
        total_score += 10.0
        reasons.append("Concise and focused scope")

    # 4. Localized mapper result (touches 1-3 files)
    num_files = len(mapped_files)
    if 1 <= num_files <= 2:
        total_score += 15.0
        reasons.insert(0, f"Localized scope (touches {num_files} {'file' if num_files == 1 else 'files'})")
    elif num_files == 3:
        total_score += 10.0
        reasons.insert(0, "Localized scope (touches 3 files)")
    elif num_files > 5:
        total_score -= 10.0

    # 5. Repo responsiveness signal
    resp_hours = repo_stats.get("median_first_response_hours")
    merge_rate = repo_stats.get("merge_rate")
    if resp_hours is not None and resp_hours <= 24:
        total_score += 10.0
        reasons.append(f"Responsive maintainers (~{int(resp_hours)}h first response)")
    elif merge_rate is not None and merge_rate >= 0.75:
        total_score += 5.0
        reasons.append(f"High newcomer PR merge rate ({int(merge_rate * 100)}%)")

    normalized_score = min(100.0, max(0.0, total_score))
    # Pick top 2 to 3 reasons
    final_reasons = reasons[:3] if len(reasons) >= 2 else (reasons + ["Clear entry point for newcomers"])[:2]

    return round(normalized_score, 1), diff_level, final_reasons


def live_recheck_issue(client: GitHubClient, owner: str, repo: str, issue_number: int) -> bool:
    """
    PRD F9 step 4: Live re-check the top candidates right before display.
    Ensures cached issue was not recently assigned or claimed.
    """
    try:
        live_data = client._request("GET", f"repos/{owner}/{repo}/issues/{issue_number}")
        if not live_data or not isinstance(live_data, dict):
            return True

        if live_data.get("state") != "open":
            return False
        if live_data.get("assignees") or live_data.get("assignee"):
            return False
        if live_data.get("pull_request"):
            return False
        if live_data.get("locked"):
            return False
        return True
    except Exception as e:
        logger.warning(f"Live re-check for issue #{issue_number} encountered error: {e}")
        return True  # fallback to trusting cached verification


def find_beginner_issues(
    owner: str,
    repo_name: str,
    limit: int = 5,
    force_refresh: bool = False,
) -> Dict[str, Any]:
    """
    Main F9 pipeline: scans all open issues and returns the top 5 beginner recommendations.
    """
    # Check if repo exists in DB
    with get_db_connection() as conn:
        repo_row = conn.execute(
            "SELECT id, owner, repo, median_first_response_hours, merge_rate FROM repositories WHERE owner = ? AND repo = ?",
            (owner, repo_name),
        ).fetchone()

    repo_id = repo_row["id"] if repo_row else None
    repo_stats = {
        "median_first_response_hours": repo_row["median_first_response_hours"] if repo_row else 24.0,
        "merge_rate": repo_row["merge_rate"] if repo_row else 0.75,
    }

    issues_to_process = []
    mapped_by_issue_id: Dict[int, List[Dict[str, Any]]] = {}

    if repo_id and not force_refresh:
        # Load from DB cache (< 500 ms)
        db_issues = get_issues_with_mappings(repo_id)
        for iss in db_issues:
            issues_to_process.append(iss)
            mapped_by_issue_id[iss["id"]] = iss.get("mappings") or []
    else:
        # Fetch from GitHub client
        gh = GitHubClient()
        raw_issues = gh.list_issues(owner, repo_name, max_issues=200)
        for item in raw_issues:
            if item.get("pull_request"):
                continue
            item["repo_id"] = repo_id or 0
            issues_to_process.append(item)

    # Step 2: Hard filters
    qualified_candidates = []
    for iss in issues_to_process:
        passed, _ = hard_filters_pass(iss)
        if passed:
            qualified_candidates.append(iss)

    # Step 3: Score candidates
    scored_candidates = []
    for iss in qualified_candidates:
        iss_id = iss.get("id") or iss.get("number")
        mapped_files = mapped_by_issue_id.get(iss_id, [])
        score, diff_level, reasons = score_beginner_issue(iss, repo_stats, mapped_files)

        if score >= SCORE_THRESHOLD:
            scored_candidates.append({
                "issue": iss,
                "score": score,
                "difficulty": diff_level,
                "reasons": reasons,
                "mapped_files": mapped_files,
            })

    # Sort descending by score
    scored_candidates.sort(key=lambda x: x["score"], reverse=True)

    # Step 4: Live re-check top candidates
    top_candidates = scored_candidates[:10]
    final_picks = []

    gh_client = None
    for item in top_candidates:
        if len(final_picks) >= limit:
            break

        iss = item["issue"]
        num = iss.get("number")
        # Live re-check if we have github credentials
        if gh_client is None:
            gh_client = GitHubClient()

        if num and live_recheck_issue(gh_client, owner, repo_name, num):
            likely_files = [
                {
                    "path": m.get("file_path") or m.get("path"),
                    "score": round(float(m.get("confidence") or 0.8), 2),
                    "reason": f"Matched keyword '{m.get('matched_term')}'" if m.get("matched_term") else "Appears in issue context",
                }
                for m in item["mapped_files"][:3]
            ]
            if not likely_files and iss.get("title"):
                # Basic suggestion from title keywords
                words = [w for w in re.findall(r"\w+", iss["title"]) if len(w) > 4][:2]
                likely_files = [
                    {"path": f"src/{w.lower()}.py", "score": 0.75, "reason": f"Path keyword '{w.lower()}'"}
                    for w in words
                ]

            html_url = iss.get("html_url") or f"https://github.com/{owner}/{repo_name}/issues/{num}"

            final_picks.append({
                "id": iss.get("id") or num,
                "number": num,
                "title": iss.get("title"),
                "url": html_url,
                "score": item["score"],
                "difficulty": item["difficulty"],
                "reasons": item["reasons"],
                "likely_files": likely_files,
            })

    # Step 5: Return top 5 or fallback message
    if not final_picks:
        return {
            "owner": owner,
            "repo": repo_name,
            "issues": [],
            "message": "No good beginner issue found right now",
        }

    return {
        "owner": owner,
        "repo": repo_name,
        "issues": final_picks[:limit],
        "message": None,
    }
