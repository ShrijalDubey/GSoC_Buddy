import json
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from backend.db import get_db_connection
from backend.security.sanitize import UNTRUSTED_CONTENT_NOTICE, delimit_untrusted, escape_text
from backend.services.guidelines import extract_checklist
from backend.services.signals import get_blast_radius_description


def _load_repo(repo_id: int) -> Dict[str, Any]:
    with get_db_connection() as conn:
        row = conn.execute(
            """
            SELECT id, owner, repo, median_first_response_hours, merge_rate, setup_hint
            FROM repositories WHERE id = ?
            """,
            (repo_id,),
        ).fetchone()
    if not row:
        raise ValueError("Repository not found")
    return dict(row)


def _load_graph(repo_id: int, allowed_paths: Optional[set[str]] = None) -> Dict[str, List[Dict[str, Any]]]:
    with get_db_connection() as conn:
        file_rows = conn.execute(
            "SELECT path, module, language, centrality, open_issue_count FROM files WHERE repo_id = ?",
            (repo_id,),
        ).fetchall()
        edge_rows = conn.execute(
            "SELECT source, target, type FROM edges WHERE repo_id = ?",
            (repo_id,),
        ).fetchall()

    nodes = [dict(row) for row in file_rows if allowed_paths is None or row["path"] in allowed_paths]
    edges = [
        dict(row)
        for row in edge_rows
        if allowed_paths is None or (row["source"] in allowed_paths and row["target"] in allowed_paths)
    ]
    return {"nodes": nodes, "edges": edges}


def _load_issues(repo_id: int, issue_id: Optional[int]) -> List[Dict[str, Any]]:
    query = """
        SELECT id, number, title, body, labels, comment_count, created_at, updated_at,
               assignees, is_stale, difficulty, first_pr_confidence
        FROM issues WHERE repo_id = ?
    """
    params: list[Any] = [repo_id]
    if issue_id is not None:
        query += " AND id = ?"
        params.append(issue_id)
    query += " ORDER BY first_pr_confidence DESC"

    with get_db_connection() as conn:
        issue_rows = conn.execute(query, params).fetchall()
        mapping_rows = conn.execute(
            "SELECT issue_id, file_path, confidence, matched_term FROM mappings WHERE repo_id = ?",
            (repo_id,),
        ).fetchall()

    mappings_by_issue: Dict[int, List[Dict[str, Any]]] = {}
    for row in mapping_rows:
        mappings_by_issue.setdefault(row["issue_id"], []).append(
            {
                "file_path": row["file_path"],
                "confidence": row["confidence"],
                "matched_term": row["matched_term"],
            }
        )

    issues = []
    for row in issue_rows:
        issue = dict(row)
        issue["labels"] = json.loads(issue.get("labels") or "[]")
        issue["assignees"] = json.loads(issue.get("assignees") or "[]")
        issue["is_stale"] = bool(issue.get("is_stale", 0))
        issues.append({"issue": issue, "mapped_files": mappings_by_issue.get(issue["id"], [])})
    return issues


def _neighbor_paths(repo_id: int, mapped_paths: List[str]) -> List[str]:
    if not mapped_paths:
        return []
    placeholders = ",".join("?" * len(mapped_paths))
    with get_db_connection() as conn:
        rows = conn.execute(
            f"""
            SELECT source, target FROM edges
            WHERE repo_id = ? AND (source IN ({placeholders}) OR target IN ({placeholders}))
            """,
            [repo_id] + mapped_paths + mapped_paths,
        ).fetchall()
    neighbors = set()
    mapped = set(mapped_paths)
    for row in rows:
        if row["source"] not in mapped:
            neighbors.add(row["source"])
        if row["target"] not in mapped:
            neighbors.add(row["target"])
    return sorted(neighbors)


def build_export_payload(repo_id: int, scope: str = "repo", issue_id: Optional[int] = None) -> Dict[str, Any]:
    if scope not in ("repo", "issue"):
        raise ValueError("scope must be 'repo' or 'issue'")
    if scope == "issue" and issue_id is None:
        raise ValueError("issue_id is required when scope is 'issue'")

    repo = _load_repo(repo_id)
    issues = _load_issues(repo_id, issue_id if scope == "issue" else None)
    if scope == "issue" and not issues:
        raise ValueError("Issue not found")

    allowed_paths = None
    for item in issues:
        mapped_paths = [mapping["file_path"] for mapping in item["mapped_files"]]
        neighbors = _neighbor_paths(repo_id, mapped_paths) if scope == "issue" else []
        item["blast_radius"] = get_blast_radius_description(mapped_paths, repo_id)
        item["graph_neighbors"] = neighbors
        if scope == "issue":
            allowed_paths = set(mapped_paths + neighbors)

    graph = _load_graph(repo_id, allowed_paths)
    guidelines = extract_checklist(repo_id)["guidelines"]

    return {
        "repo": {
            "name": f"{repo['owner']}/{repo['repo']}",
            "language": graph["nodes"][0]["language"] if graph["nodes"] else "Unknown",
            "setup_hint": repo.get("setup_hint") or "",
            "health": {
                "median_first_response_hours": repo.get("median_first_response_hours"),
                "merge_rate": repo.get("merge_rate"),
                "setup_hint": repo.get("setup_hint") or "",
            },
        },
        "scope": scope,
        "graph": graph,
        "issues": issues,
        "contribution_guidelines": guidelines,
        "untrusted_content_notice": UNTRUSTED_CONTENT_NOTICE,
    }


def render_export_markdown(payload: Dict[str, Any]) -> str:
    repo = payload["repo"]
    lines = [
        f"# AI Context Export: {escape_text(repo['name'])}",
        "",
        f"Scope: {escape_text(payload['scope'])}",
        f"Setup: {escape_text(repo.get('setup_hint', ''))}",
        "",
        "## Safety Notice",
        escape_text(payload["untrusted_content_notice"]),
        "",
        "## Contribution Guidelines",
    ]
    guidelines = payload.get("contribution_guidelines") or ["No contribution checklist found."]
    lines.extend(f"- {escape_text(item)}" for item in guidelines)
    lines.extend(["", "## Issues"])

    for item in payload["issues"]:
        issue = item["issue"]
        lines.extend(
            [
                f"### #{issue['number']} {escape_text(issue['title'])}",
                f"Difficulty: {issue['difficulty']} | First PR confidence: {issue['first_pr_confidence']}",
                f"Blast radius: {escape_text(item['blast_radius'])}",
                "",
                delimit_untrusted("issue_body", issue.get("body", ""), limit=2500),
                "",
                "Mapped files:",
            ]
        )
        for mapping in item["mapped_files"]:
            lines.append(
                f"- {escape_text(mapping['file_path'])} "
                f"({mapping['confidence']:.2f}, matched: {escape_text(mapping['matched_term'])})"
            )
        if item["graph_neighbors"]:
            lines.append("Graph neighbors: " + ", ".join(escape_text(path) for path in item["graph_neighbors"]))
        lines.append("")

    lines.extend(
        [
            "## Graph",
            f"Nodes: {len(payload['graph']['nodes'])}",
            f"Edges: {len(payload['graph']['edges'])}",
        ]
    )
    return "\n".join(lines)


def create_share_link(repo_id: int, scope: str, issue_id: Optional[int], format_: str) -> Dict[str, str]:
    token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(hours=24)
    with get_db_connection() as conn:
        conn.execute(
            """
            INSERT INTO export_share_links (token, repo_id, scope, issue_id, format, expires_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (token, repo_id, scope, issue_id, format_, expires_at.isoformat(), now.isoformat()),
        )
    return {"token": token, "expires_at": expires_at.isoformat()}


def load_share_link(token: str) -> Dict[str, Any]:
    with get_db_connection() as conn:
        row = conn.execute(
            """
            SELECT repo_id, scope, issue_id, format, expires_at
            FROM export_share_links WHERE token = ?
            """,
            (token,),
        ).fetchone()
    if not row:
        raise ValueError("Share link not found")

    expires_at = datetime.fromisoformat(row["expires_at"])
    if expires_at <= datetime.now(timezone.utc):
        raise ValueError("Share link has expired")

    payload = build_export_payload(row["repo_id"], row["scope"], row["issue_id"])
    return {"payload": payload, "format": row["format"]}
