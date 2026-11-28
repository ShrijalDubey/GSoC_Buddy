"""Tests for the account-free public API, rate limits, ingestion caps, and stateless scoring/export."""
from unittest.mock import patch
from fastapi.testclient import TestClient

from backend.config import settings
from backend.db import get_db_connection
from backend.main import app
from backend.clients.github import GitHubClient
from backend.services.ingestion import ingest_repository


def test_public_health_and_removed_auth_routes_return_404():
    client = TestClient(app)
    health = client.get("/health")
    assert health.status_code == 200
    assert "ai_enabled" in health.json()

    removed_routes = [
        ("GET", "/api/auth/me"),
        ("POST", "/api/auth/mock-login"),
        ("GET", "/api/user/profile"),
        ("GET", "/api/user/claims"),
        ("POST", "/api/issues/1/claim"),
        ("POST", "/api/mappings/1/feedback"),
        ("POST", "/api/issues/1/difficulty-feedback"),
    ]
    for method, path in removed_routes:
        resp = client.request(method, path)
        assert resp.status_code == 404, f"Expected 404 for {method} {path}, got {resp.status_code}"


def test_ingest_rate_limit_triggers_429():
    from fastapi import FastAPI
    from backend.security.rate_limit import RateLimitMiddleware

    mini = FastAPI()
    mini.add_middleware(RateLimitMiddleware, max_requests=120, window_seconds=60)

    @mini.post("/api/repos")
    def _dummy():
        return {"ok": True}

    client = TestClient(mini)
    orig_limit = settings.rate_limit_ingest
    settings.rate_limit_ingest = 2
    try:
        assert client.post("/api/repos").status_code == 200
        assert client.post("/api/repos").status_code == 200
        r3 = client.post("/api/repos")
        assert r3.status_code == 429
        assert "demo limit reached" in r3.json()["detail"].lower()
    finally:
        settings.rate_limit_ingest = orig_limit


def test_ingestion_caps_reject_invalid_and_oversized_repos():
    client = TestClient(app)
    bad = client.post("/api/repos", json={"url": "http://evil.example.com/a/b"})
    # 400 or 429 if bucket still warm; use ingest_repository directly for cap test
    assert bad.status_code in (400, 429)

    orig_total = settings.max_repo_total_files
    settings.max_repo_total_files = 3
    try:
        tree_payload = {
            "truncated": False,
            "tree": [{"type": "blob", "path": f"src/file_{i}.py", "size": 50} for i in range(5)],
        }
        with patch.object(GitHubClient, "get_repository", return_value={"default_branch": "main"}), \
             patch.object(GitHubClient, "get_tree", return_value=tree_payload):
            try:
                ingest_repository("https://github.com/test-cap/oversized", force_refresh=True)
                assert False, "Expected ValueError for oversized repo"
            except ValueError as exc:
                assert "size limit" in str(exc).lower()
    finally:
        settings.max_repo_total_files = orig_total


def test_stateless_personalization_and_shortlist_export():
    client = TestClient(app)
    with get_db_connection() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO repositories (id, owner, repo, ingested_at, default_branch) VALUES (9991, 'demo', 'repo', '2026-11-27T00:00:00Z', 'main')"
        )
        conn.execute(
            """
            INSERT OR IGNORE INTO issues (
                repo_id, id, number, title, body, labels, comment_count,
                created_at, updated_at, assignees, is_stale, difficulty, first_pr_confidence
            ) VALUES (9991, 999101, 1, 'Fix Python parser', 'Details', '["bug"]', 0,
                      '2026-11-27T00:00:00Z', '2026-11-27T00:00:00Z', '[]', 0, 'easy', 0.8)
            """
        )

    try:
        score_resp = client.post(
            "/api/repos/9991/issues/score",
            json={"manual_languages": ["Python"], "experience": "beginner"},
        )
        assert score_resp.status_code == 200
        issues = score_resp.json()
        assert len(issues) == 1
        assert "personalized_score" in issues[0]

        export_resp = client.post(
            "/api/export/shortlist",
            json={
                "name": "Alex",
                "profile": {"experience": "beginner", "goal": "gsoc"},
                "claims": [{"repo_owner": "demo", "repo_name": "repo", "issue_number": 1, "issue_title": "Fix Python parser", "difficulty": "easy"}],
                "format": "md",
            },
        )
        assert export_resp.status_code == 200
        assert "Alex" in export_resp.text
        assert "demo/repo" in export_resp.text
    finally:
        with get_db_connection() as conn:
            conn.execute("DELETE FROM issues WHERE repo_id = 9991")
            conn.execute("DELETE FROM repositories WHERE id = 9991")
