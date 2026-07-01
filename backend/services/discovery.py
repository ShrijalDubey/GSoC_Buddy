import re
import logging
from datetime import datetime, timedelta, timezone
from typing import List, Dict, Any, Optional
from backend.clients.github import GitHubClient

logger = logging.getLogger("meridian.discovery")

# Safe input pattern: alphanumeric, hyphen, underscore, plus, space.
SAFE_FILTER_PATTERN = re.compile(r"^[a-zA-Z0-9-_\+\s]+$")

def search_repositories(
    language: Optional[str] = None,
    topic: Optional[str] = None,
    min_good_first: int = 0,
    activity: Optional[str] = None,
    size: Optional[str] = None
) -> List[Dict[str, Any]]:
    """
    Searches public repositories on GitHub based on criteria.
    Inputs are sanitized and validated to prevent query injection and SSRF (7.2).
    """
    query_parts = []
    
    # We focus on original repositories, not forks
    query_parts.append("fork:false")
    
    # 1. Language Filter
    if language:
        language = language.strip()
        if not SAFE_FILTER_PATTERN.match(language):
            raise ValueError("Invalid language filter string. Only alphanumeric, spaces, and -_+ allowed.")
        query_parts.append(f'language:"{language}"')
        
    # 2. Topic Filter
    if topic:
        topic = topic.strip()
        if not SAFE_FILTER_PATTERN.match(topic):
            raise ValueError("Invalid topic filter string. Only alphanumeric, spaces, and -_+ allowed.")
        query_parts.append(f'topic:"{topic}"')
        
    # 3. Size Filter
    if size:
        size = size.strip().lower()
        if size not in ("small", "medium", "large"):
            raise ValueError("Size must be 'small', 'medium', or 'large'")
        if size == "small":
            query_parts.append("size:<5000")  # Less than 5MB
        elif size == "medium":
            query_parts.append("size:5000..50000")  # 5MB to 50MB
        elif size == "large":
            query_parts.append("size:>50000")  # Greater than 50MB
            
    # 4. Activity Filter (Based on pushed date)
    if activity:
        activity = activity.strip().lower()
        if activity not in ("active", "inactive"):
            raise ValueError("Activity must be 'active' or 'inactive'")
        if activity == "active":
            # Pushed within last 90 days
            three_months_ago = (datetime.now(timezone.utc) - timedelta(days=90)).strftime("%Y-%m-%d")
            query_parts.append(f"pushed:>={three_months_ago}")
            
    # If looking for beginner-friendly repos, search for repos containing beginner-related topics
    if min_good_first > 0:
        # Note: We cannot query issue labels via repo search directly,
        # but searching for repos with topics like 'good-first-issue' or 'hacktoberfest' is a strong signal.
        query_parts.append("(topic:good-first-issue OR topic:first-timers-only OR topic:hacktoberfest OR \"good first issue\")")
        
    # If no core search filters are provided, default to popular repositories to show results
    if not language and not topic and min_good_first == 0:
        query_parts.append("stars:>100")
        
    query_str = " ".join(query_parts)
    logger.info(f"Constructed GitHub search query: {query_str}")
    
    client = GitHubClient()
    try:
        results = client.search_repositories(query_str)
    except Exception as e:
        logger.error(f"Failed to query GitHub search API: {e}", exc_info=True)
        return []
        
    items = results.get("items", [])
    formatted_repos = []
    
    for item in items:
        # Extract owner login and repo name safely
        owner_name = item.get("owner", {}).get("login")
        repo_name = item.get("name")
        if not owner_name or not repo_name:
            continue
            
        formatted_repos.append({
            "name": repo_name,
            "owner": owner_name,
            "description": item.get("description") or "",
            "stars": item.get("stargazers_count", 0),
            "forks": item.get("forks_count", 0),
            "language": item.get("language") or "Unknown",
            "topics": item.get("topics", []),
            "url": item.get("html_url"),
            "open_issues_count": item.get("open_issues_count", 0)
        })
        
    return formatted_repos
