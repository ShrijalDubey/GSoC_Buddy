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
               assignees, is_stale, difficulty, first_pr_confidence,
               difficulty_score, difficulty_reasons, difficulty_confidence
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
        diff_str = f"Difficulty: {issue['difficulty']}"
        if issue.get("difficulty_score") is not None:
            diff_str += f" (score: {issue['difficulty_score']})"
        raw_reasons = issue.get("difficulty_reasons")
        reasons_list = json.loads(raw_reasons) if isinstance(raw_reasons, str) else (raw_reasons or [])
        reasons_line = f"Difficulty factors: {', '.join(reasons_list)}" if reasons_list else ""

        entry_lines = [
            f"### #{issue['number']} {escape_text(issue['title'])}",
            f"{diff_str} | First PR confidence: {issue['first_pr_confidence']}",
        ]
        if reasons_line:
            entry_lines.append(reasons_line)
        entry_lines.extend([
            f"Blast radius: {escape_text(item['blast_radius'])}",
            "",
            delimit_untrusted("issue_body", issue.get("body", ""), limit=2500),
            "",
            "Mapped files:",
        ])
        lines.extend(entry_lines)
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


def render_export_html(payload: Dict[str, Any]) -> str:
    repo = payload["repo"]
    scope = payload["scope"]
    setup_hint = repo.get("setup_hint", "")
    guidelines = payload.get("contribution_guidelines") or ["No contribution checklist found."]
    safety_notice = payload["untrusted_content_notice"]

    guidelines_html = "".join(f"<li>{escape_text(item)}</li>" for item in guidelines)

    issues_html = ""
    for item in payload["issues"]:
        issue = item["issue"]
        mapped_files_html = "".join(
            f"<li><code>{escape_text(mapping['file_path'])}</code> "
            f"(Confidence: {mapping['confidence']:.2f}, Term: {escape_text(mapping['matched_term'])})</li>"
            for mapping in item["mapped_files"]
        )
        neighbors_html = ""
        if item.get("graph_neighbors"):
            neighbors_html = (
                f"<p class='neighbors'><strong>Graph Neighbors:</strong> "
                + ", ".join(f"<code>{escape_text(path)}</code>" for path in item["graph_neighbors"])
                + "</p>"
            )

        body_escaped = escape_text(issue.get("body", "") or "No description.")
        body_html = (
            f"<div class='untrusted-body'><div class='notice-banner'>UNTRUSTED ISSUE CONTENT</div>"
            f"<pre>{body_escaped[:2500]}</pre></div>"
        )

        raw_reasons = issue.get("difficulty_reasons")
        reasons_list = json.loads(raw_reasons) if isinstance(raw_reasons, str) else (raw_reasons or [])
        reasons_html = f"<span>Factors: {escape_text(', '.join(reasons_list))}</span>" if reasons_list else ""

        issues_html += f"""
        <div class="issue-card">
            <h3>#{issue['number']} {escape_text(issue['title'])}</h3>
            <div class="issue-meta">
                <span class="difficulty difficulty-{issue['difficulty']}">{issue['difficulty'].upper()}</span>
                <span>Fit Confidence: {issue['first_pr_confidence']:.2f}</span>
                <span>Blast Radius: {escape_text(item['blast_radius'])}</span>
                {reasons_html}
            </div>
            {body_html}
            <h4>Mapped Files</h4>
            <ul>{mapped_files_html}</ul>
            {neighbors_html}
        </div>
        """

    html = f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>Atlo Export: {escape_text(repo['name'])}</title>
    <style>
        body {{
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
            background-color: #f8fafc;
            color: #0f1a12;
            line-height: 1.6;
            margin: 0;
            padding: 30px;
        }}
        .container {{
            max-width: 900px;
            margin: 0 auto;
            background: #ffffff;
            padding: 40px;
            border-radius: 8px;
            box-shadow: 0 4px 16px rgba(15, 26, 18, 0.05);
            border: 1px solid #e6ebe7;
        }}
        h1 {{
            font-size: 28px;
            margin-top: 0;
            color: #16a34a;
            border-bottom: 2px solid #bbf7d0;
            padding-bottom: 12px;
        }}
        h2 {{
            font-size: 20px;
            color: #15803d;
            margin-top: 30px;
            border-bottom: 1px solid #e6ebe7;
            padding-bottom: 8px;
        }}
        h3 {{
            font-size: 16px;
            margin-top: 0;
            color: #0f1a12;
        }}
        h4 {{
            font-size: 13px;
            color: #8b978f;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            margin-bottom: 8px;
        }}
        .meta-grid {{
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 16px;
            margin-bottom: 24px;
        }}
        .meta-item {{
            background: #f4fdf7;
            border: 1px solid #bbf7d0;
            padding: 12px;
            border-radius: 6px;
        }}
        .meta-lbl {{
            font-size: 11px;
            font-weight: bold;
            text-transform: uppercase;
            color: #15803d;
        }}
        .meta-val {{
            font-size: 15px;
            font-weight: 600;
        }}
        .safety-notice {{
            background: #fffbeb;
            border: 1px solid #fde68a;
            color: #92400e;
            padding: 16px;
            border-radius: 6px;
            font-size: 13px;
            margin-bottom: 24px;
        }}
        .safety-notice strong {{
            color: #b45309;
        }}
        ul {{
            padding-left: 20px;
        }}
        li {{
            margin-bottom: 6px;
        }}
        code {{
            font-family: SFMono-Regular, Consolas, "Liberation Mono", Menlo, monospace;
            background: #f1f5f2;
            padding: 2px 6px;
            border-radius: 4px;
            font-size: 13px;
        }}
        .issue-card {{
            background: #ffffff;
            border: 1px solid #e6ebe7;
            border-radius: 8px;
            padding: 24px;
            margin-bottom: 20px;
            box-shadow: 0 1px 3px rgba(15, 26, 18, 0.03);
        }}
        .issue-meta {{
            display: flex;
            gap: 12px;
            align-items: center;
            font-size: 12px;
            color: #46524a;
            margin-bottom: 16px;
        }}
        .difficulty {{
            font-weight: bold;
            padding: 2px 8px;
            border-radius: 12px;
            font-size: 11px;
        }}
        .difficulty-easy {{
            background: #dcfce7;
            color: #15803d;
        }}
        .difficulty-medium {{
            background: #fef9c3;
            color: #a16207;
        }}
        .difficulty-hard {{
            background: #fee2e2;
            color: #b91c1c;
        }}
        .untrusted-body {{
            background: #fafafa;
            border: 1px solid #e5e7eb;
            border-radius: 6px;
            margin-bottom: 16px;
            overflow: hidden;
        }}
        .notice-banner {{
            background: #ef4444;
            color: #ffffff;
            font-size: 10px;
            font-weight: bold;
            text-align: center;
            padding: 3px;
            letter-spacing: 0.1em;
        }}
        .untrusted-body pre {{
            margin: 0;
            padding: 12px;
            font-size: 12.5px;
            white-space: pre-wrap;
            word-break: break-all;
            font-family: inherit;
        }}
        .neighbors {{
            font-size: 12px;
            color: #46524a;
        }}
    </style>
</head>
<body>
    <div class="container">
        <h1>Atlo AI Context Report</h1>
        <div class="meta-grid">
            <div class="meta-item">
                <div class="meta-lbl">Repository</div>
                <div class="meta-val">{escape_text(repo['name'])}</div>
            </div>
            <div class="meta-item">
                <div class="meta-lbl">Scope</div>
                <div class="meta-val">{escape_text(scope.upper())}</div>
            </div>
            <div class="meta-item">
                <div class="meta-lbl">Setup Hint</div>
                <div class="meta-val">{escape_text(setup_hint or "None provided")}</div>
            </div>
            <div class="meta-item">
                <div class="meta-lbl">Export Date</div>
                <div class="meta-val">{datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")}</div>
            </div>
        </div>

        <div class="safety-notice">
            <strong>Safety Notice:</strong> {escape_text(safety_notice)}
        </div>

        <h2>Contribution Checklist</h2>
        <ul>{guidelines_html}</ul>

        <h2>Issues Context</h2>
        {issues_html}

        <h2>Graph Metadata</h2>
        <p>This export includes metadata for a subgraph containing <strong>{len(payload['graph']['nodes'])}</strong> file nodes and <strong>{len(payload['graph']['edges'])}</strong> dependency links.</p>
    </div>
</body>
</html>
"""
    return html

