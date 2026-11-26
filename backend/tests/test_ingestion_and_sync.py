"""
Tests for issue pagination, atomic claim-preserving ingestion, scoring signals,
honest NULL health values, and incremental/reconcile background sync.
"""
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from backend.clients.github import GitHubClient, GitHubClientError, GitHubRateLimitError
from backend.db import get_db_connection
from backend.main import app
from backend.routers import repos as repos_router
from backend.services.ingestion import ingest_repository, sync_repository_issues
from backend.services.signals import compute_first_pr_confidence


def _make_gh_issue(issue_id: int, number: int, title: str, body: str = "", state: str = "open",
                   labels=None, assignees=None, comments: int = 0, reactions: int = 0,
                   author_association: str = "NONE", updated_at: str = "2026-11-20T12:00:00Z"):
    return {
        "id": issue_id,
        "number": number,
        "title": title,
        "body": body,
        "state": state,
        "labels": [{"name": l} for l in (labels or [])],
        "assignees": [{"login": a} for a in (assignees or [])],
        "comments": comments,
        "reactions": {"total_count": reactions},
        "author_association": author_association,
        "created_at": "2026-11-01T10:00:00Z",
        "updated_at": updated_at,
    }


def _cleanup_repo(owner: str, repo: str):
    with get_db_connection() as conn:
        row = conn.execute(
            "SELECT id FROM repositories WHERE owner = ? AND repo = ?",
            (owner, repo),
        ).fetchone()
        if row:
            conn.execute("DELETE FROM repositories WHERE id = ?", (row["id"],))


def test_list_issues_pagination_pr_skip_and_cap():
    """250 items mixing PRs and issues across 3 pages: skips PRs, fetches all real issues, honors cap."""
    # Page 1: 100 items (40 PRs, 60 real issues)
    page1 = [
        {"id": i, "number": i, "pull_request": {"url": "..."}} if i % 5 < 2 else _make_gh_issue(i, i, f"Issue {i}")
        for i in range(1, 101)
    ]
    # Page 2: 100 items (30 PRs, 70 real issues)
    page2 = [
        {"id": i, "number": i, "pull_request": {"url": "..."}} if i % 10 < 3 else _make_gh_issue(i, i, f"Issue {i}")
        for i in range(101, 201)
    ]
    # Page 3: 50 items (10 PRs, 40 real issues)
    page3 = [
        {"id": i, "number": i, "pull_request": {"url": "..."}} if i % 5 == 0 else _make_gh_issue(i, i, f"Issue {i}")
        for i in range(201, 251)
    ]

    expected_real = sum(1 for item in page1 + page2 + page3 if "pull_request" not in item)
    client = GitHubClient()

    def fake_raw(method, path, params=None):
        p = (params or {}).get("page", 1)
        if p == 1:
            return page1, {"Link": '<https://api.github.com/x?page=2>; rel="next"'}
        if p == 2:
            return page2, {"Link": '<https://api.github.com/x?page=3>; rel="next"'}
        return page3, {}

    with patch.object(client, "_request_raw", side_effect=fake_raw):
        res = client.list_issues("org", "repo", max_issues=500)
        assert len(res["issues"]) == expected_real
        assert res["truncated"] is False
        assert all("pull_request" not in iss for iss in res["issues"])

        # Cap smaller than total real issues marks truncated=True
        capped = client.list_issues("org", "repo", max_issues=80)
        assert len(capped["issues"]) == 80
        assert capped["truncated"] is True


def test_reingestion_preserves_claims_and_rolls_back_on_failure():
    owner, repo_name = "test-phase3-org", "atomic-claims-repo"
    url = f"https://github.com/{owner}/{repo_name}"
    _cleanup_repo(owner, repo_name)

    try:
        # Ensure test user exists for FK on issue_claims
        client_api = TestClient(app)
        login_resp = client_api.post("/api/auth/mock-login")
        assert login_resp.status_code == 200
        user_id = login_resp.json()["id"]

        tree_payload = {
            "truncated": False,
            "tree": [
                {"type": "blob", "path": "src/auth.py", "size": 200},
                {"type": "blob", "path": "README.md", "size": 100},
            ],
        }
        files_content = {
            "src/auth.py": "def login_handler(user):\n    return True\n",
            "README.md": "# Test Repo\n",
        }
        initial_issues = [
            _make_gh_issue(
                910001, 1, "Fix login_handler bug",
                body="Steps to reproduce:\n```python\nlogin_handler(None)\n```\nExpected behavior: returns False",
                labels=["good first issue"],
                author_association="MEMBER",
                reactions=4,
            ),
        ]

        with patch.object(GitHubClient, "get_repository", return_value={"default_branch": "main"}), \
             patch.object(GitHubClient, "get_tree", return_value=tree_payload), \
             patch.object(GitHubClient, "get_file", side_effect=lambda o, r, p, ref=None: files_content[p]), \
             patch.object(GitHubClient, "list_issues", return_value={"issues": initial_issues, "truncated": False}), \
             patch.object(GitHubClient, "list_closed_pulls", return_value=[]), \
             patch.object(GitHubClient, "list_recent_issues_for_response", return_value=[]):

            repo_obj = ingest_repository(url, force_refresh=True)
            assert repo_obj.id is not None

            # Create a user claim on issue 910001
            with get_db_connection() as conn:
                conn.execute(
                    "INSERT INTO issue_claims (issue_id, user_id, repo_id, claimed_at) VALUES (?, ?, ?, ?)",
                    (910001, user_id, repo_obj.id, "2026-11-20T00:00:00Z"),
                )
                row_before = conn.execute(
                    "SELECT first_pr_confidence FROM issues WHERE repo_id = ? AND id = ?",
                    (repo_obj.id, 910001),
                ).fetchone()
                assert row_before["first_pr_confidence"] > 0.0

            # Force a failure in mapping step during force_refresh -> old data & claim must stay intact
            with patch("backend.services.ingestion.run_mapping_for_repo", side_effect=RuntimeError("mapping failed")):
                repos_router.run_ingestion_background(url, force_refresh=True)
                assert repos_router.ingestion_status[url]["stage"] == "failed"

            with get_db_connection() as conn:
                claim = conn.execute(
                    "SELECT * FROM issue_claims WHERE repo_id = ? AND issue_id = ?",
                    (repo_obj.id, 910001),
                ).fetchone()
                assert claim is not None
                iss_row = conn.execute(
                    "SELECT first_pr_confidence FROM issues WHERE repo_id = ? AND id = ?",
                    (repo_obj.id, 910001),
                ).fetchone()
                assert iss_row["first_pr_confidence"] == row_before["first_pr_confidence"]

            # Successful force_refresh updates repo in place and still preserves the claim
            repo_obj2 = ingest_repository(url, force_refresh=True)
            assert repo_obj2.id == repo_obj.id
            with get_db_connection() as conn:
                claim_after = conn.execute(
                    "SELECT * FROM issue_claims WHERE repo_id = ? AND issue_id = ?",
                    (repo_obj.id, 910001),
                ).fetchone()
                assert claim_after is not None
    finally:
        _cleanup_repo(owner, repo_name)


def test_scoring_signals_and_unmapped_lower_confidence():
    good_mapped = compute_first_pr_confidence(
        difficulty="easy",
        mapping_confidence=0.85,
        blast_radius=0.1,
        has_active_assignee=False,
        reactions=5,
        author_association="MEMBER",
        body="Steps to reproduce:\n```py\nfoo()\n```\nExpected behavior: works cleanly.",
        labels=["good first issue", "help wanted"],
        has_mapped_files=True,
    )
    bad_vague = compute_first_pr_confidence(
        difficulty="hard",
        mapping_confidence=0.1,
        blast_radius=0.8,
        has_active_assignee=True,
        reactions=0,
        author_association="NONE",
        body="broken",
        labels=["hard"],
        has_mapped_files=True,
    )
    good_unmapped = compute_first_pr_confidence(
        difficulty="easy",
        mapping_confidence=0.0,
        blast_radius=0.5,
        has_active_assignee=False,
        reactions=5,
        author_association="MEMBER",
        body="Steps to reproduce:\n```py\nfoo()\n```\nExpected behavior: works cleanly.",
        labels=["good first issue"],
        has_mapped_files=False,
    )

    assert good_mapped > bad_vague
    assert good_mapped > good_unmapped
    assert bad_vague < 0.2


def test_health_endpoint_returns_null_when_no_data():
    owner, repo_name = "test-phase3-org", "null-health-repo"
    _cleanup_repo(owner, repo_name)
    try:
        with get_db_connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                INSERT INTO repositories (owner, repo, ingested_at, setup_hint, default_branch,
                                          median_first_response_hours, merge_rate)
                VALUES (?, ?, ?, '', 'main', NULL, NULL)
                """,
                (owner, repo_name, datetime.now(timezone.utc).isoformat()),
            )
            repo_id = cursor.lastrowid

        res = TestClient(app).get(f"/api/repos/{repo_id}/health")
        assert res.status_code == 200
        resp_data = res.json()["responsiveness"]
        assert resp_data["median_first_response_hours"] is None
        assert resp_data["merge_rate"] is None
    finally:
        _cleanup_repo(owner, repo_name)


def test_auto_sync_interval_changes_failures_concurrency_and_reconcile():
    owner, repo_name = "test-phase3-org", "autosync-repo"
    url = f"https://github.com/{owner}/{repo_name}"
    _cleanup_repo(owner, repo_name)

    try:
        client_api = TestClient(app)
        login_resp = client_api.post("/api/auth/mock-login")
        assert login_resp.status_code == 200
        cookies = login_resp.cookies
        user_id = login_resp.json()["id"]

        tree_payload = {
            "truncated": False,
            "tree": [{"type": "blob", "path": "src/app.py", "size": 200}],
        }
        iss_open = _make_gh_issue(920001, 1, "Bug in app_main", body="Details " * 30, labels=["good first issue"])
        iss_to_close = _make_gh_issue(920002, 2, "Old issue to close", body="Details " * 30)

        with patch.object(GitHubClient, "get_repository", return_value={"default_branch": "main"}), \
             patch.object(GitHubClient, "get_tree", return_value=tree_payload), \
             patch.object(GitHubClient, "get_file", return_value="def app_main():\n    return 1\n"), \
             patch.object(GitHubClient, "list_issues", return_value={"issues": [iss_open, iss_to_close], "truncated": False}), \
             patch.object(GitHubClient, "list_closed_pulls", return_value=[]), \
             patch.object(GitHubClient, "list_recent_issues_for_response", return_value=[]):

            repo_obj = ingest_repository(url, force_refresh=True)
            repo_id = repo_obj.id

        # Create claims on both issues
        with get_db_connection() as conn:
            conn.execute(
                "INSERT INTO issue_claims (issue_id, user_id, repo_id, claimed_at) VALUES (?, ?, ?, ?)",
                (920001, user_id, repo_id, "2026-11-20T00:00:00Z"),
            )
            conn.execute(
                "INSERT INTO issue_claims (issue_id, user_id, repo_id, claimed_at) VALUES (?, ?, ?, ?)",
                (920002, user_id, repo_id, "2026-11-20T00:00:00Z"),
            )

        # 1. Interval not reached -> no GitHub call made
        with patch.object(GitHubClient, "list_issue_changes") as mock_changes:
            r = client_api.post("/api/repos", json={"url": url}, cookies=cookies)
            assert r.status_code == 200
            assert r.json()["sync_started"] is False
            mock_changes.assert_not_called()

        # 2. Failed sync (rate limit / 500) -> old data intact and ingested_at unchanged
        old_ts = (datetime.now(timezone.utc) - timedelta(hours=7)).isoformat()
        with get_db_connection() as conn:
            conn.execute("UPDATE repositories SET ingested_at = ? WHERE id = ?", (old_ts, repo_id))

        with patch.object(GitHubClient, "list_issue_changes", side_effect=GitHubRateLimitError("rate limited", reset_time=9999999999)):
            with pytest.raises(GitHubRateLimitError):
                sync_repository_issues(repo_id)

        with patch.object(GitHubClient, "list_issue_changes", side_effect=GitHubClientError("500 error")):
            with pytest.raises(GitHubClientError):
                sync_repository_issues(repo_id)

        with get_db_connection() as conn:
            row = conn.execute("SELECT ingested_at FROM repositories WHERE id = ?", (repo_id,)).fetchone()
            assert row["ingested_at"] == old_ts
            cnt = conn.execute("SELECT COUNT(*) AS c FROM issues WHERE repo_id = ?", (repo_id,)).fetchone()["c"]
            assert cnt == 2

        # 3. Interval passed -> new issue added with real score, closed issue + claim removed, existing updated
        iss_new = _make_gh_issue(
            920003, 3, "New issue in app_main",
            body="Steps to reproduce:\n```py\napp_main()\n```\nExpected behavior: ok",
            labels=["good first issue"],
        )
        iss_closed = _make_gh_issue(920002, 2, "Old issue to close", state="closed")
        iss_changed = _make_gh_issue(
            920001, 1, "Updated title for app_main",
            body="Updated details " * 20,
            labels=["good first issue"],
            updated_at="2026-11-26T10:00:00Z",
        )

        with patch.object(GitHubClient, "list_issue_changes", return_value={"issues": [iss_new, iss_closed, iss_changed], "truncated": False}):
            summary = sync_repository_issues(repo_id)

        assert summary["added"] == 1
        assert summary["closed"] == 1
        assert summary["updated"] == 1

        with get_db_connection() as conn:
            # Closed issue and its claim are gone
            assert conn.execute("SELECT 1 FROM issues WHERE repo_id = ? AND id = ?", (repo_id, 920002)).fetchone() is None
            assert conn.execute("SELECT 1 FROM issue_claims WHERE repo_id = ? AND issue_id = ?", (repo_id, 920002)).fetchone() is None
            # Open claim survived
            assert conn.execute("SELECT 1 FROM issue_claims WHERE repo_id = ? AND issue_id = ?", (repo_id, 920001)).fetchone() is not None
            # New issue has a real score (> 0) and updated issue title persisted
            new_row = conn.execute("SELECT first_pr_confidence FROM issues WHERE repo_id = ? AND id = ?", (repo_id, 920003)).fetchone()
            assert new_row is not None and new_row["first_pr_confidence"] > 0.0
            upd_row = conn.execute("SELECT title FROM issues WHERE repo_id = ? AND id = ?", (repo_id, 920001)).fetchone()
            assert upd_row["title"] == "Updated title for app_main"

        # 4. Concurrent sync lock: if repo_id is already in _active_sync_repos, second call returns already_running
        with repos_router._sync_lock:
            repos_router._active_sync_repos.add(repo_id)
        try:
            res_dup = client_api.post(f"/api/repos/{repo_id}/sync", cookies=cookies)
            assert res_dup.status_code == 200
            assert res_dup.json()["status"] == "already_running"
        finally:
            with repos_router._sync_lock:
                repos_router._active_sync_repos.discard(repo_id)

        # 5. Full reconcile removes an issue no longer in the open list (e.g. transferred/deleted)
        with patch.object(GitHubClient, "list_issues", return_value={"issues": [iss_changed], "truncated": False}):
            rec_summary = sync_repository_issues(repo_id, force_full_reconcile=True)
        assert rec_summary["closed"] == 1  # 920003 was missing from open list
        with get_db_connection() as conn:
            assert conn.execute("SELECT 1 FROM issues WHERE repo_id = ? AND id = ?", (repo_id, 920003)).fetchone() is None
            assert conn.execute("SELECT 1 FROM issues WHERE repo_id = ? AND id = ?", (repo_id, 920001)).fetchone() is not None
    finally:
        _cleanup_repo(owner, repo_name)
