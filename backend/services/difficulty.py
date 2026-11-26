"""
Scores GitHub issue difficulty using labels, text keywords, comment count, and mapped code complexity.
"""
import re
import logging
from dataclasses import dataclass, field
from typing import List, Dict, Any, Optional

logger = logging.getLogger("gsoc_buddy.difficulty")

# --- Constants & Thresholds ---
EASY_T: float = 0.5    # score <= 0.5 -> easy (requires easy label, light label, or easy keywords)
MEDIUM_T: float = 5.0  # 0.5 < score <= 5.0 -> medium; > 5.0 -> hard

EASY_LABELS = {
    "good first issue",
    "good-first-issue",
    "easy",
    "beginner",
    "beginner-friendly",
    "first-timers-only",
    "low-hanging-fruit",
    "starter",
    "newbie",
    "up-for-grabs",
}

HARD_LABELS = {
    "hard",
    "difficult",
    "complex",
    "advanced",
    "breaking change",
    "breaking-change",
    "architecture",
    "rfc",
    "design",
    "needs design",
    "security",
    "performance",
    "concurrency",
    "refactor",
    "epic",
}

LIGHT_LABELS = {
    "documentation",
    "docs",
    "typo",
    "cleanup",
    "chore",
    "style",
}

HARD_KEYWORDS = [
    "race condition",
    "deadlock",
    "memory leak",
    "concurrency",
    "thread safe",
    "performance regression",
    "architecture",
    "rewrite",
    "migrate",
    "migration",
    "breaking change",
    "cve",
    "vulnerability",
    "segfault",
    "refactor",
    "backwards compat",
    "design doc",
]

EASY_KEYWORDS = [
    "typo",
    "spelling",
    "readme",
    "documentation",
    "docs",
    "rename",
    "comment",
    "log message",
    "error message",
    "wording",
    "link",
    "broken link",
]


@dataclass
class DifficultyResult:
    level: str  # "easy" | "medium" | "hard"
    score: float
    reasons: List[str] = field(default_factory=list)
    confidence: float = 0.5
    is_unclear: bool = False


def _find_keyword_matches(keywords: List[str], text: str) -> List[str]:
    """Finds whole-word keyword matches using regex word boundaries."""
    if not text:
        return []
    matches = []
    for kw in keywords:
        pattern = rf"\b{re.escape(kw)}\b"
        if re.search(pattern, text, re.IGNORECASE):
            matches.append(kw)
    return matches


def score_issue_v2(
    labels: Optional[List[str]] = None,
    title: Optional[str] = None,
    body: Optional[str] = None,
    comment_count: int = 0,
    file_ctx: Optional[Dict[str, Any]] = None,
) -> DifficultyResult:
    """
    Computes a multi-factor difficulty score and breakdown for an issue.

    Args:
        labels: List of label strings on the issue.
        title: Issue title.
        body: Issue body text.
        comment_count: Number of comments on the issue.
        file_ctx: Optional code context dictionary containing:
            - n_files: int
            - n_modules: int
            - avg_centrality: float (0..1)
            - max_loc: int
            - avg_confidence: float (0..1)

    Returns:
        DifficultyResult with level ("easy"|"medium"|"hard"), score, reasons list,
        confidence (0..1), and is_unclear boolean flag.
    """
    reasons: List[str] = []
    score: float = 0.0

    raw_labels = labels or []
    normalized_labels = {str(l).lower().strip() for l in raw_labels if l}

    text_title = (title or "").lower()
    text_body = (body or "").lower()
    raw_body_len = len((body or "").strip())

    # Check unclear flag: short body means unclear/needs triage, NOT inherently hard
    is_unclear = raw_body_len < 150

    # Body quality signals: reproduction steps or code blocks make an issue much easier to act on
    has_code_block = bool(
        body and ("```" in body or re.search(r'File\s+"[^"]+",\s+line\s+\d+|\btraceback\b', body, re.IGNORECASE))
    )
    has_repro = bool(
        body and re.search(
            r"\b(steps to reproduce|how to reproduce|expected behavior|actual behavior|reproduction|expected:|actual:)\b",
            body,
            re.IGNORECASE,
        )
    )
    if has_repro:
        reasons.append("body has reproduction steps")
    elif has_code_block:
        reasons.append("body includes code/stack trace")

    # 1. Label hierarchy
    easy_matched = normalized_labels & EASY_LABELS
    hard_matched = normalized_labels & HARD_LABELS
    light_matched = normalized_labels & LIGHT_LABELS

    # Easy label override: maintainer designated as beginner-friendly
    if easy_matched:
        easy_name = sorted(easy_matched)[0]
        reasons.append(f"label: {easy_name}")
        if hard_matched:
            hard_name = sorted(hard_matched)[0]
            logger.info(f"Label conflict on issue: '{easy_name}' vs '{hard_name}'. Easy label takes precedence.")
            reasons.append(f"conflict: {hard_name} noted")
        return DifficultyResult(
            level="easy",
            score=0.0,
            reasons=reasons,
            confidence=0.9,
            is_unclear=is_unclear,
        )

    # Hard label adds significant points
    if hard_matched:
        hard_name = sorted(hard_matched)[0]
        score += 6.0
        reasons.append(f"label: {hard_name} (+6)")

    # Light labels (docs, typo, chore) reduce points
    if light_matched:
        light_name = sorted(light_matched)[0]
        score -= 2.0
        reasons.append(f"label: {light_name} (-2)")

    # 2. Keywords in title and body (title matches count double)
    title_hard = _find_keyword_matches(HARD_KEYWORDS, text_title)
    body_hard = _find_keyword_matches(HARD_KEYWORDS, text_body)
    hard_hits = title_hard * 2 + body_hard

    title_easy = _find_keyword_matches(EASY_KEYWORDS, text_title)
    body_easy = _find_keyword_matches(EASY_KEYWORDS, text_body)
    easy_hits = title_easy * 2 + body_easy

    if hard_hits:
        pts = min(3.0, float(len(hard_hits)))
        score += pts
        distinct_kws = list(dict.fromkeys(hard_hits))[:2]
        reasons.append(f"hard keywords: {', '.join(distinct_kws)} (+{pts:g})")

    if easy_hits:
        pts = min(2.0, float(len(easy_hits)))
        score -= pts
        distinct_kws = list(dict.fromkeys(easy_hits))[:2]
        reasons.append(f"easy keywords: {', '.join(distinct_kws)} (-{pts:g})")

    # 3. Discussion signal (capped at 8 comments = max +4)
    c_count = max(0, int(comment_count or 0))
    comment_pts = min(c_count, 8) * 0.5
    if comment_pts > 0:
        score += comment_pts
        reasons.append(f"{c_count} comments (+{comment_pts:g})")

    # 4. Long spec factor (only very long bodies indicate high complexity)
    if raw_body_len > 2500:
        score += 1.0
        reasons.append("detailed specification (+1)")

    # 5. Code-level signals when file mapping context is available (+1/+2 per complexity factor)
    confidence = 0.5  # Baseline confidence when only issue text/labels are available
    if file_ctx:
        n_files = file_ctx.get("n_files", 0)
        if n_files == 0:
            # Unmapped issues rely on text heuristics only, so mark them lower confidence
            confidence = 0.35
            reasons.append("no mapped files (text-only)")
        else:
            confidence = 0.75  # Higher confidence once mapped files and centrality are known
            if n_files >= 4:
                score += 2.0
                reasons.append(f"{n_files} mapped files (+2)")
            elif n_files >= 2:
                score += 1.0
                reasons.append(f"{n_files} mapped files (+1)")

            n_modules = file_ctx.get("n_modules", 0)
            if n_modules >= 3:
                score += 2.0
                reasons.append(f"spans {n_modules} modules (+2)")

            avg_centrality = float(file_ctx.get("avg_centrality", 0.0) or 0.0)
            if avg_centrality > 0.5:
                score += 2.0
                reasons.append("touches highly central files (+2)")
            elif avg_centrality > 0.25:
                score += 1.0
                reasons.append("touches central files (+1)")

            max_loc = int(file_ctx.get("max_loc", 0) or 0)
            if max_loc > 800:
                score += 1.0
                reasons.append(f"large file involved ({max_loc} loc) (+1)")

            avg_conf = float(file_ctx.get("avg_confidence", 1.0) or 1.0)
            if avg_conf < 0.3:
                confidence = 0.45
                reasons.append("low mapping confidence")
    elif has_repro or has_code_block:
        confidence = min(0.85, confidence + 0.1)

    # Final bucketization
    if score <= EASY_T:
        level = "easy"
    elif score <= MEDIUM_T:
        level = "medium"
    else:
        level = "hard"

    final_score = round(max(0.0, score), 2)
    return DifficultyResult(
        level=level,
        score=final_score,
        reasons=reasons,
        confidence=confidence,
        is_unclear=is_unclear,
    )


def score_issue(
    labels: List[str],
    body: str,
    comment_count: int,
    created_at_str: str = "",
    title: str = "",
) -> str:
    """
    Backwards-compatible wrapper returning 'easy', 'medium', or 'hard'.
    """
    res = score_issue_v2(labels=labels, title=title, body=body, comment_count=comment_count)
    return res.level
