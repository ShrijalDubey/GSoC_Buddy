import requests
import logging
from typing import Dict, List, Any, Optional
from backend.config import settings

logger = logging.getLogger("gsoc_buddy.github_client")

class GitHubClientError(Exception):
    pass

class GitHubRateLimitError(GitHubClientError):
    def __init__(self, message: str, reset_time: Optional[int] = None):
        super().__init__(message)
        self.reset_time = reset_time

class GitHubClient:
    def __init__(self):
        self.token = settings.github_token
        self.base_url = "https://api.github.com"
        self.timeout = 10.0  # seconds

    def _get_headers(self) -> Dict[str, str]:
        headers = {
            "Accept": "application/vnd.github.v3+json",
            "User-Agent": "Atlo-App"
        }
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        return headers

    def _request(self, method: str, path: str, params: Optional[Dict[str, Any]] = None) -> Any:
        url = f"{self.base_url.rstrip('/')}/{path.lstrip('/')}"
        try:
            response = requests.request(
                method,
                url,
                headers=self._get_headers(),
                params=params,
                timeout=self.timeout
            )
            
            # Check rate limits
            remaining = response.headers.get("X-RateLimit-Remaining")
            if remaining is not None:
                logger.debug(f"GitHub API Rate Limit Remaining: {remaining}")
                
            if response.status_code == 403 or response.status_code == 429:
                # Might be a rate limit
                if remaining == "0":
                    reset_time = response.headers.get("X-RateLimit-Reset")
                    reset_val = int(reset_time) if reset_time else None
                    raise GitHubRateLimitError(
                        "GitHub API rate limit exceeded. Please try again later or add a GITHUB_TOKEN.",
                        reset_time=reset_val
                    )
            
            response.raise_for_status()
            
            # For endpoints returning JSON
            if response.status_code == 204:
                return None
            return response.json()
            
        except requests.exceptions.HTTPError as e:
            logger.error(f"HTTP error querying GitHub path {path}: {e}")
            raise GitHubClientError(f"GitHub API returned error: {e.response.status_code} - {e.response.text}")
        except requests.exceptions.RequestException as e:
            logger.error(f"Network error querying GitHub path {path}: {e}")
            raise GitHubClientError(f"GitHub API connection failed: {str(e)}")

    def get_repository(self, owner: str, repo: str) -> Dict[str, Any]:
        """Fetches repository metadata to verify existence and get default branch."""
        # SSRF / parameter check: owner and repo must be strings.
        # Safe construction since path parts are parsed/validated.
        return self._request("GET", f"repos/{owner}/{repo}")

    def get_tree(self, owner: str, repo: str, sha: str) -> Dict[str, Any]:
        """Fetches recursive tree from Git Trees API."""
        return self._request("GET", f"repos/{owner}/{repo}/git/trees/{sha}", params={"recursive": "1"})

    def get_file(self, owner: str, repo: str, path: str, ref: Optional[str] = None) -> str:
        """Fetches contents of a file."""
        # Attempt to use raw.githubusercontent.com first for speed and to bypass rate limits
        branch_or_ref = ref or "main"
        raw_url = f"https://raw.githubusercontent.com/{owner}/{repo}/{branch_or_ref}/{path}"
        try:
            headers = {}
            if self.token:
                headers["Authorization"] = f"token {self.token}"
            res = requests.get(raw_url, headers=headers, timeout=self.timeout)
            if res.status_code == 200:
                return res.text
            else:
                logger.debug(f"raw.githubusercontent.com returned status {res.status_code} for {path}. Falling back to API.")
        except Exception as e:
            logger.debug(f"Failed to fetch raw file via raw.githubusercontent.com: {e}. Falling back to API.")

        # Fallback to standard Contents API
        params = {}
        if ref:
            params["ref"] = ref
            
        # Call contents API
        data = self._request("GET", f"repos/{owner}/{repo}/contents/{path}", params=params)
        
        # GitHub contents API returns file info, including 'content' field in base64 if it's a file
        if isinstance(data, dict) and data.get("type") == "file":
            import base64
            content_b64 = data.get("content", "")
            # Content might have newlines in base64 encoding
            decoded_bytes = base64.b64decode(content_b64.replace("\n", ""))
            try:
                return decoded_bytes.decode("utf-8")
            except UnicodeDecodeError:
                return decoded_bytes.decode("latin-1", errors="replace")
                
        raise GitHubClientError(f"Path {path} is not a file or could not be decoded.")

    def list_issues(self, owner: str, repo: str, max_issues: int = 300) -> List[Dict[str, Any]]:
        """Lists open issues for a repository with pagination up to max_issues."""
        all_issues: List[Dict[str, Any]] = []
        page = 1
        per_page = 100

        while len(all_issues) < max_issues:
            params = {
                "state": "open",
                "per_page": per_page,
                "page": page,
                "sort": "updated",
                "direction": "desc",
            }
            batch = self._request("GET", f"repos/{owner}/{repo}/issues", params=params)
            if not isinstance(batch, list) or not batch:
                break

            all_issues.extend(batch)
            if len(batch) < per_page:
                break
            page += 1

        # Ensure newcomer-friendly issues are included even if not recently active
        seen_ids = {iss["id"] for iss in all_issues if isinstance(iss, dict) and "id" in iss}
        if len(all_issues) < max_issues:
            for label in ("good first issue", "help wanted"):
                if len(all_issues) >= max_issues:
                    break
                try:
                    extra = self._request(
                        "GET",
                        f"repos/{owner}/{repo}/issues",
                        params={"state": "open", "labels": label, "per_page": 30}
                    )
                    if isinstance(extra, list):
                        for iss in extra:
                            if isinstance(iss, dict) and iss.get("id") not in seen_ids:
                                seen_ids.add(iss["id"])
                                all_issues.append(iss)
                                if len(all_issues) >= max_issues:
                                    break
                except Exception as e:
                    logger.debug(f"Optional fetch for {label} issues failed: {e}")

        return all_issues[:max_issues]

    def search_repositories(self, query: str) -> Dict[str, Any]:
        """Searches repositories matching a query."""
        params = {
            "q": query,
            "sort": "stars",
            "order": "desc",
            "per_page": 20
        }
        return self._request("GET", "search/repositories", params=params)
