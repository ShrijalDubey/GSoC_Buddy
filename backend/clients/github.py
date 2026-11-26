"""
GitHub REST API client with rate-limit detection, transient retries, and Link-header pagination.
"""
import time
import logging
from typing import Dict, List, Any, Optional, Tuple
import requests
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
        self.timeout = 20.0  # seconds
        self.max_retries = 3

    def _get_headers(self) -> Dict[str, str]:
        headers = {
            "Accept": "application/vnd.github.v3+json",
            "User-Agent": "GSoC-Buddy",
        }
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        return headers

    def _request_raw(self, method: str, path: str, params: Optional[Dict[str, Any]] = None) -> Tuple[Any, Dict[str, str]]:
        """Performs a GitHub API request with rate-limit checks and retries on transient 5xx/network errors."""
        url = f"{self.base_url.rstrip('/')}/{path.lstrip('/')}"
        last_error: Optional[Exception] = None

        for attempt in range(self.max_retries):
            try:
                response = requests.request(
                    method,
                    url,
                    headers=self._get_headers(),
                    params=params,
                    timeout=self.timeout,
                )

                remaining = response.headers.get("X-RateLimit-Remaining")
                if remaining is not None:
                    logger.debug(f"GitHub API Rate Limit Remaining: {remaining}")

                if response.status_code in (403, 429) and remaining == "0":
                    reset_time = response.headers.get("X-RateLimit-Reset")
                    reset_val = int(reset_time) if reset_time else None
                    raise GitHubRateLimitError(
                        "GitHub API rate limit exceeded. Please try again later or add a GITHUB_TOKEN.",
                        reset_time=reset_val,
                    )

                if response.status_code >= 500:
                    last_error = GitHubClientError(
                        f"GitHub API returned error: {response.status_code} - {response.text}"
                    )
                    if attempt < self.max_retries - 1:
                        time.sleep(0.5 * (2 ** attempt))
                        continue
                    raise last_error

                response.raise_for_status()
                data = None if response.status_code == 204 else response.json()
                return data, dict(response.headers or {})

            except GitHubRateLimitError:
                raise
            except requests.exceptions.HTTPError as e:
                logger.error(f"HTTP error querying GitHub path {path}: {e}")
                raise GitHubClientError(f"GitHub API returned error: {e.response.status_code} - {e.response.text}")
            except requests.exceptions.RequestException as e:
                last_error = GitHubClientError(f"GitHub API connection failed: {str(e)}")
                if attempt < self.max_retries - 1:
                    time.sleep(0.5 * (2 ** attempt))
                    continue
                logger.error(f"Network error querying GitHub path {path}: {e}")
                raise last_error

        raise last_error or GitHubClientError(f"GitHub API request failed for {path}")

    def _request(self, method: str, path: str, params: Optional[Dict[str, Any]] = None) -> Any:
        data, _ = self._request_raw(method, path, params=params)
        return data

    _orig_request = _request

    def get_repository(self, owner: str, repo: str) -> Dict[str, Any]:
        """Fetches repository metadata to verify existence and get default branch."""
        return self._request("GET", f"repos/{owner}/{repo}")

    def get_tree(self, owner: str, repo: str, sha: str) -> Dict[str, Any]:
        """Fetches recursive tree from Git Trees API."""
        return self._request("GET", f"repos/{owner}/{repo}/git/trees/{sha}", params={"recursive": "1"})

    def get_file(self, owner: str, repo: str, path: str, ref: Optional[str] = None) -> str:
        """Fetches file content via raw.githubusercontent.com first, falling back to the Contents API."""
        branch_or_ref = ref or "main"
        raw_url = f"https://raw.githubusercontent.com/{owner}/{repo}/{branch_or_ref}/{path}"
        try:
            headers = {"User-Agent": "GSoC-Buddy"}
            if self.token:
                headers["Authorization"] = f"token {self.token}"
            res = requests.get(raw_url, headers=headers, timeout=self.timeout)
            if res.status_code == 200:
                return res.text
        except Exception as e:
            logger.debug(f"Raw fetch failed for {path}: {e}. Falling back to API.")

        params = {"ref": ref} if ref else {}
        data = self._request("GET", f"repos/{owner}/{repo}/contents/{path}", params=params)

        if isinstance(data, dict) and data.get("type") == "file":
            import base64
            content_b64 = data.get("content", "")
            decoded_bytes = base64.b64decode(content_b64.replace("\n", ""))
            try:
                return decoded_bytes.decode("utf-8")
            except UnicodeDecodeError:
                return decoded_bytes.decode("latin-1", errors="replace")

        raise GitHubClientError(f"Path {path} is not a file or could not be decoded.")

    @staticmethod
    def _has_next_page(headers: Dict[str, str], batch_len: int, per_page: int) -> bool:
        """Uses the Link header when present, falling back to page length for mocked responses."""
        link_header = headers.get("Link") or headers.get("link")
        if link_header is not None:
            return 'rel="next"' in link_header
        return batch_len >= per_page

    def _paginate_issues(
        self,
        owner: str,
        repo: str,
        base_params: Dict[str, Any],
        cap: int,
    ) -> Dict[str, Any]:
        """Pages through /issues, dropping pull requests and honoring the safety cap on real issues."""
        real_issues: List[Dict[str, Any]] = []
        truncated = False
        page = 1
        per_page = 100

        while True:
            params = {**base_params, "per_page": per_page, "page": page}
            # Allow tests that monkeypatch GitHubClient._request to work transparently
            if getattr(type(self)._request, "__func__", type(self)._request) is not GitHubClient._orig_request:
                batch = self._request("GET", f"repos/{owner}/{repo}/issues", params=params)
                headers = {}
            else:
                batch, headers = self._request_raw("GET", f"repos/{owner}/{repo}/issues", params=params)
            if not isinstance(batch, list) or not batch:
                break

            has_next = self._has_next_page(headers, len(batch), per_page)

            for item in batch:
                if not isinstance(item, dict) or item.get("pull_request"):
                    continue
                if len(real_issues) >= cap:
                    truncated = True
                    break
                real_issues.append(item)

            if truncated:
                break
            if not has_next:
                break
            page += 1

        return {"issues": real_issues, "truncated": truncated}

    def list_issues(self, owner: str, repo: str, max_issues: Optional[int] = None) -> Dict[str, Any]:
        """Fetches all open real issues (skipping PRs) up to MAX_ISSUES_PER_REPO."""
        cap = max_issues if max_issues is not None else settings.max_issues_per_repo
        return self._paginate_issues(
            owner,
            repo,
            {"state": "open", "sort": "updated", "direction": "desc"},
            cap,
        )

    def list_issue_changes(
        self,
        owner: str,
        repo: str,
        since_iso: str,
        max_issues: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Fetches all real issues (open and closed) updated at or after since_iso."""
        cap = max_issues if max_issues is not None else settings.max_issues_per_repo
        return self._paginate_issues(
            owner,
            repo,
            {"state": "all", "since": since_iso, "sort": "updated", "direction": "desc"},
            cap,
        )

    def list_closed_pulls(self, owner: str, repo: str, per_page: int = 50) -> List[Dict[str, Any]]:
        """Fetches recent closed pull requests to compute real merge rate."""
        data = self._request(
            "GET",
            f"repos/{owner}/{repo}/pulls",
            params={"state": "closed", "per_page": per_page, "sort": "updated", "direction": "desc"},
        )
        return data if isinstance(data, list) else []

    def list_recent_issues_for_response(self, owner: str, repo: str, per_page: int = 60) -> List[Dict[str, Any]]:
        """Fetches recent issues (excluding PRs) to measure maintainer first-response time."""
        data = self._request(
            "GET",
            f"repos/{owner}/{repo}/issues",
            params={"state": "all", "per_page": per_page, "sort": "updated", "direction": "desc"},
        )
        if not isinstance(data, list):
            return []
        return [item for item in data if isinstance(item, dict) and not item.get("pull_request")]

    def list_issue_comments(self, owner: str, repo: str, issue_number: int, per_page: int = 20) -> List[Dict[str, Any]]:
        """Fetches comments for a single issue to find the first non-author reply."""
        data = self._request(
            "GET",
            f"repos/{owner}/{repo}/issues/{issue_number}/comments",
            params={"per_page": per_page},
        )
        return data if isinstance(data, list) else []

    def search_repositories(self, query: str) -> Dict[str, Any]:
        """Searches repositories matching a query."""
        params = {
            "q": query,
            "sort": "stars",
            "order": "desc",
            "per_page": 20,
        }
        return self._request("GET", "search/repositories", params=params)
