import json
import logging
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional
from backend.config import settings
from backend.db import get_db_connection
from backend.clients.github import GitHubClient
from backend.security.validation import parse_github_url
from backend.models import Repository, RepoHealth
from backend.services.difficulty import score_issue, score_issue_v2

logger = logging.getLogger("meridian.ingestion")

EXCLUDED_PATH_PARTS = {
    ".git",
    ".github",
    ".next",
    ".nuxt",
    ".pytest_cache",
    ".venv",
    "__pycache__",
    "build",
    "coverage",
    "dist",
    "node_modules",
    "target",
    "vendor",
}

SOURCE_PRIORITY_DIRS = ("src/", "app/", "lib/", "backend/", "frontend/", "packages/", "components/")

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

def should_keep_file(path: str) -> bool:
    """Drops generated/dependency paths that slow ingestion and clutter the map."""
    parts = {part.lower() for part in path.split("/")}
    return not parts.intersection(EXCLUDED_PATH_PARTS)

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

def content_fetch_priority(file_item: Dict[str, Any]) -> tuple:
    """Ranks files for the bounded content fetch budget."""
    path = file_item["path"]
    lang = get_language_from_path(path)
    is_guide = is_guideline_file(path)
    is_source = lang in ("Python", "JavaScript", "TypeScript", "Go")
    in_source_dir = path.startswith(SOURCE_PRIORITY_DIRS)
    size = file_item.get("size", 0)

    if is_guide:
        bucket = 0
    elif is_source and in_source_dir:
        bucket = 1
    elif is_source:
        bucket = 2
    else:
        bucket = 3

    # Prioritize shallow/core files over deep or arbitrarily small ones
    return (bucket, path.count("/"), path)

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
                default_branch=cached["default_branch"] or "main",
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
    files = [
        item for item in tree_items
        if item.get("type") == "blob" and should_keep_file(item.get("path", ""))
    ]
    if len(files) > settings.max_repo_files:
        raise ValueError(
            f"Repository exceeds the size limit of {settings.max_repo_files} files (has {len(files)})."
        )
        
    ingested_time = datetime.now(timezone.utc).isoformat()
    
    # 2.5. Fetch file contents outside database transaction to keep database locks brief
    file_contents = {}
    content_candidates = [
        f for f in files
        if (
            is_guideline_file(f["path"]) or
            get_language_from_path(f["path"]) in ("Python", "JavaScript", "TypeScript", "Go")
        ) and f.get("size", 0) <= settings.max_file_content_bytes
    ]
    content_fetch_paths = {
        f["path"]
        for f in sorted(content_candidates, key=content_fetch_priority)[:settings.max_content_files]
    }

    logger.info(
        "Fetching content for %s prioritized files outside database transaction...",
        len(content_fetch_paths),
    )
    for f in files:
        path = f["path"]
        lang = get_language_from_path(path)
        is_code = lang in ("Python", "JavaScript", "TypeScript", "Go")
        is_guide = is_guideline_file(path)
        
        if (is_code or is_guide) and path in content_fetch_paths:
            file_size = f.get("size", 0)
            if file_size <= settings.max_file_content_bytes:
                try:
                    logger.info(f"Fetching content for: {path}")
                    content = client.get_file(owner, repo, path, ref=default_branch)
                    file_contents[path] = content
                except Exception as e:
                    logger.warning(f"Failed to fetch content for {path}: {e}")
            else:
                logger.info(f"Skipping content fetch for large file {path} ({file_size} bytes)")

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
            INSERT INTO repositories (owner, repo, ingested_at, setup_hint, default_branch)
            VALUES (?, ?, ?, ?, ?)
            """,
            (owner, repo, ingested_time, setup_hint, default_branch)
        )
        repo_id = cursor.lastrowid
        
        logger.info("Caching %s files into database...", len(files))
        for f in files:
            path = f["path"]
            module = get_module_name(path)
            lang = get_language_from_path(path)
            content = file_contents.get(path)
            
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
        default_branch=default_branch,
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
        reactions_raw = issue.get("reactions")
        reactions_count = reactions_raw.get("total_count", 0) if isinstance(reactions_raw, dict) else 0
        author_association = issue.get("author_association")
        
        # Stage 1: Initial text-based difficulty classification
        diff_res = score_issue_v2(
            labels=labels,
            title=title,
            body=body,
            comment_count=comment_count,
        )
        
        cursor.execute(
            """
            INSERT INTO issues (
                repo_id, id, number, title, body, labels, comment_count,
                created_at, updated_at, assignees, is_stale, difficulty, first_pr_confidence,
                difficulty_score, difficulty_reasons, difficulty_confidence, difficulty_version,
                reactions, author_association
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0.0, ?, ?, ?, 2, ?, ?)
            """,
            (
                repo_id, issue_id, number, title, body, json.dumps(labels), comment_count,
                created_at, updated_at, json.dumps(assignees), diff_res.level,
                diff_res.score, json.dumps(diff_res.reasons), diff_res.confidence,
                reactions_count, author_association
            )
        )
        issue_count += 1
        
    logger.info(f"Ingested {issue_count} issues (filtered out {pr_count} pull requests).")
