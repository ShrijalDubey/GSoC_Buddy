"""
Ingests and syncs GitHub repositories: fetches metadata, files, issues, and responsiveness
outside DB transactions, then writes scored results atomically without wiping user claims.
"""
import json
import logging
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional

from backend.clients.github import GitHubClient
from backend.config import settings
from backend.db import get_db_connection
from backend.models import RepoHealth, Repository
from backend.security.validation import parse_github_url
from backend.services.difficulty import score_issue_v2
from backend.services.graph_builder import build_dependency_graph
from backend.services.mapper import run_mapping_for_repo
from backend.services.signals import (
    compute_and_persist_signals,
    compute_staleness,
    fetch_repo_responsiveness,
)

logger = logging.getLogger("gsoc_buddy.ingestion")

# In-memory tracking for truncation flags and full-reconcile counters per repo ID
_repo_ingest_meta: Dict[int, Dict[str, Any]] = {}
_sync_counts: Dict[int, int] = {}

EXCLUDED_PATH_PARTS = {
    ".git", ".github", ".next", ".nuxt", ".pytest_cache", ".venv",
    "__pycache__", "build", "coverage", "dist", "node_modules", "target",
    "vendor", "third_party", "thirdparty", "external", "pods", "testdata",
    "fixtures", "__snapshots__", "generated", "__generated__", "site-packages", ".yarn",
}

EXCLUDED_SUFFIXES = (
    ".min.js", ".map", ".lock", ".snap", "_pb2.py", ".pb.go", "-lock.json",
    ".png", ".jpg", ".jpeg", ".svg", ".gif", ".ico", ".woff", ".woff2", ".pdf",
    ".zip", ".tar.gz", ".exe", ".dll", ".so", ".dylib", ".bin",
)

SOURCE_PRIORITY_DIRS = ("src/", "app/", "lib/", "backend/", "frontend/", "packages/", "components/")


def get_module_name(path: str) -> str:
    parts = [p for p in path.split("/") if p]
    return parts[0] if len(parts) > 1 else "root"


def get_language_from_path(path: str) -> str:
    ext = path.split(".")[-1].lower() if "." in path else ""
    mapping = {
        "py": "Python", "js": "JavaScript", "jsx": "JavaScript",
        "ts": "TypeScript", "tsx": "TypeScript", "go": "Go",
        "rs": "Rust", "cpp": "C++", "cc": "C++", "c": "C",
        "h": "C/C++", "java": "Java", "rb": "Ruby", "php": "PHP",
        "cs": "C#", "swift": "Swift", "kt": "Kotlin", "sh": "Shell",
        "md": "Markdown", "html": "HTML", "css": "CSS",
        "json": "JSON", "yml": "YAML", "yaml": "YAML",
    }
    return mapping.get(ext, "Unknown")


def should_keep_file(path: str) -> bool:
    path_lower = path.lower()
    if path_lower.endswith(EXCLUDED_SUFFIXES):
        return False
    parts = {part.lower() for part in path.split("/")}
    return not parts.intersection(EXCLUDED_PATH_PARTS)


def is_guideline_file(path: str) -> bool:
    name = path.lower()
    return (
        "contributing.md" in name or "contributing.txt" in name or
        "code_of_conduct.md" in name or "code_of_conduct.txt" in name or
        "security.md" in name or "security.txt" in name or
        "pull_request_template.md" in name or "pr_template.md" in name
    )


def infer_setup_hint(paths: List[str]) -> str:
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
    path = file_item["path"]
    lang = get_language_from_path(path)
    is_guide = is_guideline_file(path)
    is_source = lang in ("Python", "JavaScript", "TypeScript", "Go")
    in_source_dir = path.startswith(SOURCE_PRIORITY_DIRS)

    if is_guide:
        bucket = 0
    elif is_source and in_source_dir:
        bucket = 1
    elif is_source:
        bucket = 2
    else:
        bucket = 3

    return (bucket, path.count("/"), path)


def get_cached_repository(owner: str, repo: str) -> Optional[Dict[str, Any]]:
    """Fetches repository metadata and stored issue count from the database."""
    with get_db_connection() as conn:
        row = conn.execute(
            "SELECT * FROM repositories WHERE owner = ? AND repo = ?",
            (owner, repo),
        ).fetchone()
        if not row:
            return None
        data = dict(row)
        cnt_row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM issues WHERE repo_id = ?",
            (data["id"],),
        ).fetchone()
        stored_count = int(cnt_row["cnt"]) if cnt_row else 0
        meta = _repo_ingest_meta.get(data["id"], {})
        data["open_issue_count"] = stored_count
        data["issues_truncated"] = bool(
            meta.get("issues_truncated") or stored_count >= settings.max_issues_per_repo
        )
        return data


def _extract_issue_tuple(
    repo_id: int,
    issue: Dict[str, Any],
    preserved_explanations: Optional[Dict[int, str]] = None,
) -> tuple:
    issue_id = issue["id"]
    number = issue["number"]
    title = issue["title"]
    body = issue.get("body") or ""
    labels = [l["name"] for l in issue.get("labels", []) if isinstance(l, dict) and "name" in l]
    comment_count = issue.get("comments", 0)
    created_at = issue.get("created_at")
    updated_at = issue.get("updated_at")
    assignees = [a["login"] for a in issue.get("assignees", []) if isinstance(a, dict) and "login" in a]
    reactions_raw = issue.get("reactions")
    reactions_count = reactions_raw.get("total_count", 0) if isinstance(reactions_raw, dict) else 0
    author_association = issue.get("author_association")
    explanation = (preserved_explanations or {}).get(issue_id)

    # Initial text classification before mapping + signal scoring runs inside the same transaction
    diff_res = score_issue_v2(
        labels=labels,
        title=title,
        body=body,
        comment_count=comment_count,
    )

    return (
        repo_id, issue_id, number, title, body, json.dumps(labels), comment_count,
        created_at, updated_at, json.dumps(assignees), diff_res.level,
        diff_res.score, json.dumps(diff_res.reasons), diff_res.confidence,
        reactions_count, author_association, explanation,
    )


def ingest_repository(
    url: str,
    force_refresh: bool = False,
    progress_cb: Optional[Callable[[str, int], None]] = None,
) -> Repository:
    """
    Fetches all repo metadata, files, open issues, and responsiveness signals from GitHub first,
    then updates the DB, builds the dependency graph, maps issues, and scores everything atomically
    in a single transaction so existing data and user claims are preserved on refresh or failure.
    """
    owner, repo = parse_github_url(url)

    if not force_refresh:
        cached = get_cached_repository(owner, repo)
        if cached:
            logger.info(f"Repository {owner}/{repo} found in cache.")
            return Repository(
                id=cached["id"],
                owner=cached["owner"],
                repo=cached["repo"],
                ingested_at=cached["ingested_at"],
                default_branch=cached["default_branch"] or "main",
                health=RepoHealth(
                    median_first_response_hours=cached["median_first_response_hours"],
                    merge_rate=cached["merge_rate"],
                    setup_hint=cached["setup_hint"] or "",
                ),
            )

    def _report(stage: str, pct: int):
        if progress_cb:
            progress_cb(stage, pct)

    client = GitHubClient()
    _report("fetching_metadata", 15)
    logger.info(f"Fetching repo metadata for {owner}/{repo}...")
    repo_data = client.get_repository(owner, repo)
    default_branch = repo_data.get("default_branch", "main")

    logger.info(f"Fetching file tree for {owner}/{repo} (branch: {default_branch})...")
    tree_data = client.get_tree(owner, repo, default_branch)
    tree_items = tree_data.get("tree", [])
    if tree_data.get("truncated"):
        logger.warning(f"Git tree for {owner}/{repo} was truncated by GitHub API.")

    files = [
        item for item in tree_items
        if item.get("type") == "blob" and should_keep_file(item.get("path", ""))
    ]
    if len(files) > settings.max_repo_total_files:
        raise ValueError(
            f"Repository exceeds the size limit: found {len(files)} files "
            f"(max allowed {settings.max_repo_total_files})."
        )
    code_files = [
        f for f in files
        if get_language_from_path(f.get("path", "")) in ("Python", "JavaScript", "TypeScript", "Go")
    ]
    if len(code_files) > settings.max_repo_files:
        raise ValueError(
            f"Repository exceeds the size limit: found {len(code_files)} analyzable source files "
            f"({len(files)} total files, max allowed {settings.max_repo_files})."
        )

    _report("downloading_contents", 35)
    file_contents: Dict[str, str] = {}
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

    def _fetch_file_content(path_to_fetch: str) -> tuple[str, Optional[str]]:
        try:
            cnt = client.get_file(owner, repo, path_to_fetch, ref=default_branch)
            return path_to_fetch, cnt
        except Exception as e:
            logger.warning(f"Failed to fetch content for {path_to_fetch}: {e}")
            return path_to_fetch, None

    if content_fetch_paths:
        with ThreadPoolExecutor(max_workers=min(8, len(content_fetch_paths))) as executor:
            futures = [executor.submit(_fetch_file_content, p) for p in content_fetch_paths]
            for fut in as_completed(futures):
                p, content = fut.result()
                if content:
                    file_contents[p] = content

    # Fetch all open issues and real responsiveness signals BEFORE opening the DB transaction
    _report("fetching_issues", 50)
    logger.info(f"Fetching all open issues for {owner}/{repo}...")
    issue_res = client.list_issues(owner, repo)
    raw_issues = issue_res["issues"] if isinstance(issue_res, dict) else issue_res
    issues_truncated = bool(issue_res.get("truncated")) if isinstance(issue_res, dict) else False

    real_issues = [iss for iss in raw_issues if isinstance(iss, dict) and not iss.get("pull_request")]
    resp_stats = fetch_repo_responsiveness(client, owner, repo)

    ingested_time = datetime.now(timezone.utc).isoformat()
    setup_hint = infer_setup_hint([f["path"] for f in files])

    # Single atomic transaction: update in place (preserving claims/feedback/history), write & score everything
    with get_db_connection() as conn:
        cursor = conn.cursor()

        existing = cursor.execute(
            "SELECT id FROM repositories WHERE owner = ? AND repo = ?",
            (owner, repo),
        ).fetchone()

        preserved_explanations: Dict[int, str] = {}
        if existing:
            repo_id = existing["id"]
            cursor.execute(
                """
                UPDATE repositories
                SET ingested_at = ?,
                    setup_hint = ?,
                    default_branch = ?,
                    merge_rate = ?,
                    median_first_response_hours = ?,
                    pr_count = ?,
                    issues_closed_count = ?
                WHERE id = ?
                """,
                (
                    ingested_time,
                    setup_hint,
                    default_branch,
                    resp_stats["merge_rate"],
                    resp_stats["median_first_response_hours"],
                    resp_stats["pr_count"],
                    resp_stats["issues_closed_count"],
                    repo_id,
                ),
            )
            exp_rows = cursor.execute(
                "SELECT id, explanation FROM issues WHERE repo_id = ? AND explanation IS NOT NULL",
                (repo_id,),
            ).fetchall()
            preserved_explanations = {r["id"]: r["explanation"] for r in exp_rows}

            # Replace files/edges/mappings/issues without deleting the repository row (preserves claims)
            cursor.execute("DELETE FROM mappings WHERE repo_id = ?", (repo_id,))
            cursor.execute("DELETE FROM issues WHERE repo_id = ?", (repo_id,))
            cursor.execute("DELETE FROM edges WHERE repo_id = ?", (repo_id,))
            cursor.execute("DELETE FROM files WHERE repo_id = ?", (repo_id,))
        else:
            cursor.execute(
                """
                INSERT INTO repositories (
                    owner, repo, ingested_at, setup_hint, default_branch,
                    merge_rate, median_first_response_hours, pr_count, issues_closed_count
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    owner,
                    repo,
                    ingested_time,
                    setup_hint,
                    default_branch,
                    resp_stats["merge_rate"],
                    resp_stats["median_first_response_hours"],
                    resp_stats["pr_count"],
                    resp_stats["issues_closed_count"],
                ),
            )
            repo_id = cursor.lastrowid

        file_records = [
            (
                repo_id,
                f["path"],
                get_module_name(f["path"]),
                get_language_from_path(f["path"]),
                file_contents.get(f["path"]),
            )
            for f in files
        ]
        if file_records:
            cursor.executemany(
                """
                INSERT INTO files (repo_id, path, module, language, content, centrality, open_issue_count)
                VALUES (?, ?, ?, ?, ?, 0.0, 0)
                """,
                file_records,
            )

        issue_records = [
            _extract_issue_tuple(repo_id, iss, preserved_explanations=preserved_explanations)
            for iss in real_issues
        ]
        if issue_records:
            cursor.executemany(
                """
                INSERT INTO issues (
                    repo_id, id, number, title, body, labels, comment_count,
                    created_at, updated_at, assignees, is_stale, difficulty, first_pr_confidence,
                    difficulty_score, difficulty_reasons, difficulty_confidence, difficulty_version,
                    reactions, author_association, explanation
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0.0, ?, ?, ?, 2, ?, ?, ?)
                """,
                issue_records,
            )

        _report("building_graph", 70)
        build_dependency_graph(repo_id, conn=conn)

        _report("mapping_issues", 85)
        run_mapping_for_repo(repo_id, conn=conn)

        _report("calculating_signals", 95)
        compute_and_persist_signals(repo_id, conn=conn)

    _repo_ingest_meta[repo_id] = {
        "open_issue_count": len(issue_records),
        "issues_truncated": issues_truncated,
    }
    logger.info(
        f"Completed atomic ingestion for {owner}/{repo}: "
        f"{len(file_records)} files, {len(issue_records)} issues (truncated={issues_truncated})."
    )

    return Repository(
        id=repo_id,
        owner=owner,
        repo=repo,
        ingested_at=ingested_time,
        default_branch=default_branch,
        health=RepoHealth(
            median_first_response_hours=resp_stats["median_first_response_hours"],
            merge_rate=resp_stats["merge_rate"],
            setup_hint=setup_hint,
        ),
    )


def sync_repository_issues(repo_id: int, force_full_reconcile: bool = False) -> Dict[str, Any]:
    """
    Incrementally syncs issues for an already-ingested repo without re-fetching files.
    Runs a full reconcile every 20th sync or after 7 days to catch deleted/transferred issues.
    """
    with get_db_connection() as conn:
        repo_row = conn.execute(
            "SELECT id, owner, repo, ingested_at FROM repositories WHERE id = ?",
            (repo_id,),
        ).fetchone()
        if not repo_row:
            raise ValueError(f"Repository {repo_id} not found")

        existing_rows = conn.execute(
            "SELECT id, updated_at, assignees, explanation FROM issues WHERE repo_id = ?",
            (repo_id,),
        ).fetchall()

    owner = repo_row["owner"]
    repo = repo_row["repo"]
    ingested_at = repo_row["ingested_at"]
    existing_by_id = {r["id"]: dict(r) for r in existing_rows}

    # Decide between incremental `since` query and periodic full reconcile
    sync_num = _sync_counts.get(repo_id, 0) + 1
    _sync_counts[repo_id] = sync_num

    is_old = False
    try:
        last_dt = datetime.fromisoformat(ingested_at.replace("Z", "+00:00"))
        is_old = (datetime.now(timezone.utc) - last_dt) >= timedelta(days=7)
    except Exception:
        is_old = True

    do_reconcile = force_full_reconcile or is_old or (sync_num % 20 == 0)

    # Do all GitHub API calls BEFORE opening the DB write transaction
    client = GitHubClient()
    if do_reconcile:
        res = client.list_issues(owner, repo)
        fetched_items = res["issues"] if isinstance(res, dict) else res
        truncated = bool(res.get("truncated")) if isinstance(res, dict) else False
    else:
        res = client.list_issue_changes(owner, repo, since_iso=ingested_at)
        fetched_items = res["issues"] if isinstance(res, dict) else res
        truncated = bool(res.get("truncated")) if isinstance(res, dict) else False

    now_iso = datetime.now(timezone.utc).isoformat()
    closed_ids: List[int] = []
    new_items: List[Dict[str, Any]] = []
    updated_items: List[Dict[str, Any]] = []

    if do_reconcile:
        # Only reconcile missing issues when the open list wasn't truncated at the safety cap
        open_by_id = {iss["id"]: iss for iss in fetched_items if not iss.get("pull_request")}
        if not truncated:
            closed_ids = [eid for eid in existing_by_id if eid not in open_by_id]
        for iid, iss in open_by_id.items():
            if iid not in existing_by_id:
                new_items.append(iss)
            elif iss.get("updated_at") != existing_by_id[iid].get("updated_at"):
                updated_items.append(iss)
    else:
        for iss in fetched_items:
            if iss.get("pull_request"):
                continue
            iid = iss["id"]
            if iss.get("state") == "closed":
                if iid in existing_by_id:
                    closed_ids.append(iid)
            else:
                if iid not in existing_by_id:
                    new_items.append(iss)
                else:
                    updated_items.append(iss)

    # Apply changes atomically in a single DB transaction
    with get_db_connection() as conn:
        cursor = conn.cursor()

        if closed_ids:
            placeholders = ",".join("?" for _ in closed_ids)
            cursor.execute(
                f"DELETE FROM mappings WHERE repo_id = ? AND issue_id IN ({placeholders})",
                (repo_id, *closed_ids),
            )
            cursor.execute(
                f"DELETE FROM issues WHERE repo_id = ? AND id IN ({placeholders})",
                (repo_id, *closed_ids),
            )

        remaining_after_close = len(existing_by_id) - len(closed_ids)
        room_left = max(0, settings.max_issues_per_repo - remaining_after_close)
        if len(new_items) > room_left:
            truncated = True
            new_items_to_insert = new_items[:room_left]
        else:
            new_items_to_insert = new_items

        if new_items_to_insert:
            new_tuples = [_extract_issue_tuple(repo_id, iss) for iss in new_items_to_insert]
            cursor.executemany(
                """
                INSERT INTO issues (
                    repo_id, id, number, title, body, labels, comment_count,
                    created_at, updated_at, assignees, is_stale, difficulty, first_pr_confidence,
                    difficulty_score, difficulty_reasons, difficulty_confidence, difficulty_version,
                    reactions, author_association, explanation
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0.0, ?, ?, ?, 2, ?, ?, ?)
                """,
                new_tuples,
            )

        for iss in updated_items:
            labels = [l["name"] for l in iss.get("labels", []) if isinstance(l, dict) and "name" in l]
            assignees = [a["login"] for a in iss.get("assignees", []) if isinstance(a, dict) and "login" in a]
            reactions_raw = iss.get("reactions")
            reactions_count = reactions_raw.get("total_count", 0) if isinstance(reactions_raw, dict) else 0
            cursor.execute(
                """
                UPDATE issues
                SET title = ?, body = ?, labels = ?, comment_count = ?,
                    assignees = ?, updated_at = ?, reactions = ?, author_association = ?
                WHERE repo_id = ? AND id = ?
                """,
                (
                    iss["title"],
                    iss.get("body") or "",
                    json.dumps(labels),
                    iss.get("comments", 0),
                    json.dumps(assignees),
                    iss.get("updated_at"),
                    reactions_count,
                    iss.get("author_association"),
                    repo_id,
                    iss["id"],
                ),
            )

        changed_open_ids = [iss["id"] for iss in new_items_to_insert] + [iss["id"] for iss in updated_items]
        if changed_open_ids:
            run_mapping_for_repo(repo_id, issue_ids=changed_open_ids, conn=conn)
            compute_and_persist_signals(repo_id, issue_ids=changed_open_ids, conn=conn)

        # Recompute is_stale on every sync for all issues that have assignees
        assigned_rows = cursor.execute(
            "SELECT id, assignees, updated_at FROM issues WHERE repo_id = ? AND assignees IS NOT NULL AND assignees != '[]'",
            (repo_id,),
        ).fetchall()
        stale_updates = []
        for r in assigned_rows:
            stale_val = int(compute_staleness(dict(r)))
            stale_updates.append((stale_val, repo_id, r["id"]))
        if stale_updates:
            cursor.executemany(
                "UPDATE issues SET is_stale = ? WHERE repo_id = ? AND id = ?",
                stale_updates,
            )

        # Recompute file open_issue_count cleanly if closed issues were deleted without changed_open_ids
        if closed_ids and not changed_open_ids:
            cursor.execute("UPDATE files SET open_issue_count = 0 WHERE repo_id = ?", (repo_id,))
            hit_rows = cursor.execute(
                "SELECT file_path, COUNT(*) AS cnt FROM mappings WHERE repo_id = ? GROUP BY file_path",
                (repo_id,),
            ).fetchall()
            if hit_rows:
                cursor.executemany(
                    "UPDATE files SET open_issue_count = ? WHERE repo_id = ? AND path = ?",
                    [(int(r["cnt"]), repo_id, r["file_path"]) for r in hit_rows],
                )

        # Commit updated timestamp ONLY after all sync operations succeed
        cursor.execute(
            "UPDATE repositories SET ingested_at = ? WHERE id = ?",
            (now_iso, repo_id),
        )

        cnt_row = cursor.execute(
            "SELECT COUNT(*) AS cnt FROM issues WHERE repo_id = ?",
            (repo_id,),
        ).fetchone()
        final_count = int(cnt_row["cnt"]) if cnt_row else 0

    _repo_ingest_meta[repo_id] = {
        "open_issue_count": final_count,
        "issues_truncated": truncated or final_count >= settings.max_issues_per_repo,
    }

    return {
        "added": len(new_items_to_insert),
        "closed": len(closed_ids),
        "updated": len(updated_items),
        "open_issue_count": final_count,
        "issues_truncated": _repo_ingest_meta[repo_id]["issues_truncated"],
        "ingested_at": now_iso,
        "reconciled": do_reconcile,
    }
