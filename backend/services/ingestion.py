import json
import logging
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional
from backend.config import settings
from backend.db import get_db_connection
from backend.clients.github import GitHubClient
from backend.security.validation import parse_github_url
from backend.models import Repository, RepoHealth
from backend.services.difficulty import score_issue

logger = logging.getLogger("meridian.ingestion")

def get_module_name(path: str) -> str:
    """Helper to derive top-level directory/module name from path."""
    parts = [p for p in path.split("/") if p]
    if len(parts) > 1:
        return parts[0]
    return "root"

def get_language_from_path(path: str) -> str:
    """Simple extension-based language detection."""
    ext = path.split(".")[-1].lower() if "." in path else ""
    mapping = {
        "py": "Python",
        "js": "JavaScript",
        "jsx": "JavaScript",
        "ts": "TypeScript",
        "tsx": "TypeScript",
        "go": "Go",
        "rs": "Rust",
        "cpp": "C++",
        "cc": "C++",
        "c": "C",
        "h": "C/C++",
        "java": "Java",
        "rb": "Ruby",
        "php": "PHP",
        "cs": "C#",
        "swift": "Swift",
        "kt": "Kotlin",
        "sh": "Shell",
        "md": "Markdown",
        "html": "HTML",
        "css": "CSS",
        "json": "JSON",
        "yml": "YAML",
        "yaml": "YAML",
    }
    return mapping.get(ext, "Unknown")

def is_guideline_file(path: str) -> bool:
    """Checks if the file name matches contribution guidelines, CoC, or templates."""
    name = path.lower()
    return (
        "contributing.md" in name or "contributing.txt" in name or
        "code_of_conduct.md" in name or "code_of_conduct.txt" in name or
        "security.md" in name or "security.txt" in name or
        "pull_request_template.md" in name or "pr_template.md" in name
    )

def infer_setup_hint(paths: List[str]) -> str:
    """Infers a short setup hint from common repository setup files."""
    lower_paths = {path.lower() for path in paths}
    filenames = {path.split("/")[-1] for path in lower_paths}
    hints = []

    if "docker-compose.yml" in lower_paths or "docker-compose.yaml" in lower_paths:
        hints.append("Docker Compose")
    elif "dockerfile" in filenames:
        hints.append("Docker")

    if "package.json" in lower_paths:
        hints.append("Node")
    if "requirements.txt" in lower_paths or "pyproject.toml" in lower_paths:
        hints.append("Python")
    if "go.mod" in lower_paths:
        hints.append("Go")
    if "cargo.toml" in lower_paths:
        hints.append("Rust")

    return " + ".join(hints) if hints else "Standard repository setup"

def get_cached_repository(owner: str, repo: str) -> Optional[Dict[str, Any]]:
    """Fetches a repository metadata from database cache if exists."""
    with get_db_connection() as conn:
        row = conn.execute(
            "SELECT * FROM repositories WHERE owner = ? AND repo = ?",
            (owner, repo)
        ).fetchone()
        if row:
            return dict(row)
    return None

def ingest_repository(url: str, force_refresh: bool = False) -> Repository:
    """
    Ingests repository files and issues from GitHub and caches in SQLite.
    Checks size limits (7.5) and validates URL (7.2).
    """
    owner, repo = parse_github_url(url)
    
    if not force_refresh:
        cached = get_cached_repository(owner, repo)
        if cached:
            logger.info(f"Repository {owner}/{repo} found in SQLite cache.")
            return Repository(
                id=cached["id"],
                owner=cached["owner"],
                repo=cached["repo"],
                ingested_at=cached["ingested_at"],
                health=RepoHealth(
                    median_first_response_hours=cached["median_first_response_hours"],
                    merge_rate=cached["merge_rate"],
                    setup_hint=cached["setup_hint"] or ""
                )
            )

    client = GitHubClient()
    logger.info(f"Fetching repo metadata for {owner}/{repo}...")
    repo_data = client.get_repository(owner, repo)
    default_branch = repo_data.get("default_branch", "main")
    
    # 1. Fetch recursive git tree
    logger.info(f"Fetching file tree for {owner}/{repo} (branch: {default_branch})...")
    tree_data = client.get_tree(owner, repo, default_branch)
    tree_items = tree_data.get("tree", [])
    
    # 2. Filter for files (blobs) only and enforce size limit
    files = [item for item in tree_items if item.get("type") == "blob"]
    if len(files) > settings.max_repo_files:
        raise ValueError(
            f"Repository exceeds the size limit of {settings.max_repo_files} files (has {len(files)})."
        )
        
    ingested_time = datetime.now(timezone.utc).isoformat()
    
    # 3. Save repo and files inside transaction
    with get_db_connection() as conn:
        cursor = conn.cursor()
        
        # Check and delete existing matching records to update
        existing = cursor.execute(
            "SELECT id FROM repositories WHERE owner = ? AND repo = ?",
            (owner, repo)
        ).fetchone()
        if existing:
            cursor.execute("DELETE FROM repositories WHERE id = ?", (existing["id"],))
            
        setup_hint = infer_setup_hint([f["path"] for f in files])

        cursor.execute(
            """
            INSERT INTO repositories (owner, repo, ingested_at, setup_hint)
            VALUES (?, ?, ?, ?)
            """,
            (owner, repo, ingested_time, setup_hint)
        )
        repo_id = cursor.lastrowid
        
        logger.info(f"Caching {len(files)} files into database...")
        for f in files:
            path = f["path"]
            module = get_module_name(path)
            lang = get_language_from_path(path)
            
            content = None
            # Fetch content for code files or contribution guidelines
            is_code = lang in ("Python", "JavaScript", "TypeScript", "Go")
            is_guide = is_guideline_file(path)
            
            if is_code or is_guide:
                file_size = f.get("size", 0)
                if file_size <= 102400:  # 100KB limit
                    try:
                        logger.info(f"Fetching content for: {path}")
                        content = client.get_file(owner, repo, path, ref=default_branch)
                    except Exception as e:
                        logger.warning(f"Failed to fetch content for {path}: {e}")
                else:
                    logger.info(f"Skipping content fetch for large file {path} ({file_size} bytes)")
            
            cursor.execute(
                """
                INSERT INTO files (repo_id, path, module, language, content, centrality, open_issue_count)
                VALUES (?, ?, ?, ?, ?, 0.0, 0)
                """,
                (repo_id, path, module, lang, content)
            )
            
        # 4. Fetch and save issues
        ingest_issues(conn, repo_id, owner, repo)
        
    return Repository(
        id=repo_id,
        owner=owner,
        repo=repo,
        ingested_at=ingested_time,
        health=RepoHealth(setup_hint=setup_hint)
    )

def ingest_issues(conn, repo_id: int, owner: str, repo: str):
    """Fetches open issues and persists them in the SQLite DB."""
    client = GitHubClient()
    logger.info(f"Fetching open issues for {owner}/{repo}...")
    issues = client.list_issues(owner, repo)
    
    cursor = conn.cursor()
    # Delete existing cached issues for this repository
    cursor.execute("DELETE FROM issues WHERE repo_id = ?", (repo_id,))
    
    pr_count = 0
    issue_count = 0
    
    for issue in issues:
        # Exclude Pull Requests (pull_request key is present on PR items in the issues payload)
        if "pull_request" in issue:
            pr_count += 1
            continue
            
        issue_id = issue["id"]
        number = issue["number"]
        title = issue["title"]
        body = issue.get("body") or ""
        labels = [l["name"] for l in issue.get("labels", []) if "name" in l]
        comment_count = issue.get("comments", 0)
        created_at = issue.get("created_at")
        updated_at = issue.get("updated_at")
        assignees = [a["login"] for a in issue.get("assignees", []) if "login" in a]
        
        # Classify issue difficulty using the difficulty service rules
        difficulty = score_issue(labels, body, comment_count, created_at)
        
        cursor.execute(
            """
            INSERT INTO issues (
                repo_id, id, number, title, body, labels, comment_count,
                created_at, updated_at, assignees, is_stale, difficulty, first_pr_confidence
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0.0)
            """,
            (
                repo_id, issue_id, number, title, body, json.dumps(labels), comment_count,
                created_at, updated_at, json.dumps(assignees), difficulty
            )
        )
        issue_count += 1
        
    logger.info(f"Ingested {issue_count} issues (filtered out {pr_count} pull requests).")
