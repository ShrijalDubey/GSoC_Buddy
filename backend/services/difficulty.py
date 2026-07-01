from datetime import datetime, timezone
from typing import List

EASY_LABELS = {
    "good first issue",
    "good-first-issue",
    "easy",
    "beginner",
    "first-timers-only",
    "low-hanging-fruit",
    "starter",
    "beginner-friendly"
}

def score_issue(labels: List[str], body: str, comment_count: int, created_at_str: str) -> str:
    """
    Scores and bucketizes an issue's difficulty.
    Returns: "easy", "medium", or "hard".
    """
    # 1. Easy Label Override
    for label in labels:
        if label.lower().strip() in EASY_LABELS:
            return "easy"
            
    # 2. Base score calculation
    score = 0
    
    # Body length factor
    body = body or ""
    body_len = len(body)
    if body_len < 150:
        score += 1  # Lacks context/detail
    elif body_len > 1500:
        score += 3  # Long specification, potentially complex
        
    # Discussion / comment count factor
    score += comment_count * 2
    
    # Age factor (stale issues are usually harder to solve)
    if created_at_str:
        try:
            # Handle Z suffix for ISO datetime parsing
            iso_str = created_at_str.replace("Z", "+00:00")
            created_dt = datetime.fromisoformat(iso_str)
            current_dt = datetime.now(timezone.utc)
            delta = current_dt - created_dt
            if delta.days > 180:
                score += 1
        except Exception:
            # Fallback in case of parse issues
            pass
            
    # 3. Categorize score into buckets
    if score <= 3:
        return "easy"
    elif score <= 7:
        return "medium"
    else:
        return "hard"
