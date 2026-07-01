import re
from urllib.parse import urlparse
from typing import Tuple

# Regex to validate standard github URLs
GITHUB_URL_PATTERN = re.compile(
    r"^https://(www\.)?github\.com/([a-zA-Z0-9-_.]+)/([a-zA-Z0-9-_.]+)(/|\.git)?$",
    re.IGNORECASE
)

def parse_github_url(url: str) -> Tuple[str, str]:
    """
    Parses and strictly validates a GitHub repository URL.
    Returns a tuple of (owner, repo) if valid.
    Raises ValueError otherwise.
    
    SSRF Protection:
    - Restricts scheme strictly to HTTPS.
    - Restricts host strictly to github.com or www.github.com.
    - Extracts owner and repo names to construct API queries rather than fetching the user URL directly.
    - Validates owner/repo characters against a strict safe set.
    """
    if not url:
        raise ValueError("URL cannot be empty")
        
    url = url.strip()
    
    # 1. Regex check
    match = GITHUB_URL_PATTERN.match(url)
    if not match:
        raise ValueError(
            "Invalid GitHub URL format. URL must match: https://github.com/owner/repo"
        )
        
    owner = match.group(2)
    repo = match.group(3)
    
    if repo.endswith(".git"):
        repo = repo[:-4]
        
    # 2. Urllib parse and check for parser mismatch
    try:
        parsed = urlparse(url)
        if parsed.scheme != "https":
            raise ValueError("Only HTTPS scheme is allowed")
            
        host = parsed.netloc.lower()
        if host not in ("github.com", "www.github.com"):
            raise ValueError("Only github.com is allowed")
            
        # Normalize path splits
        path_parts = [p for p in parsed.path.strip("/").split("/") if p]
        if len(path_parts) < 2:
            raise ValueError("URL path must contain owner and repository name")
            
        parsed_owner = path_parts[0]
        parsed_repo = path_parts[1]
        if parsed_repo.endswith(".git"):
            parsed_repo = parsed_repo[:-4]
            
        # Compare regex vs urllib parsing to ensure alignment
        if parsed_owner.lower() != owner.lower() or parsed_repo.lower() != repo.lower():
            raise ValueError("URL structure mismatch between parsers")
            
        # 3. Alphanumeric + standard delimiter validation for folder/repo safety
        safe_name_pattern = re.compile(r"^[a-zA-Z0-9-_.]+$")
        if not safe_name_pattern.match(owner) or not safe_name_pattern.match(repo):
            raise ValueError("Repository owner or name contains invalid characters")
            
        if owner in (".", "..") or repo in (".", ".."):
            raise ValueError("Invalid repository owner or name")
            
    except Exception as e:
        if not isinstance(e, ValueError):
            raise ValueError(f"Failed to parse URL: {str(e)}")
        raise e
        
    return owner, repo
