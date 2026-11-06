"""
Tests for Phase 2: Beginner Issue Finder (PRD Section 5 F9).
"""
import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.services.beginner_issues import (
    hard_filters_pass,
    is_assigned_or_claimed,
    is_bot_issue,
    has_claim_comment,
    is_stale_or_locked,
    score_beginner_issue,
    find_beginner_issues,
)


@pytest.fixture
def auth_client():
    client = TestClient(app)
    resp = client.post("/api/auth/mock-login")
    assert resp.status_code == 200
    return client


# ── Hard Filters Unit Tests ──

def test_hard_filter_drops_assigned_issue():
    issue = {
        "title": "Fix doc typo",
        "body": "There is a typo in section 3 of the documentation.",
        "assignees": [{"login": "contributor1"}],
        "user": {"login": "dev1"},
    }
    assert is_assigned_or_claimed(issue) is True
    passed, reason = hard_filters_pass(issue)
    assert passed is False
    assert "assigned" in reason.lower()


def test_hard_filter_drops_pull_request():
    issue = {
        "title": "Fix bug in parser",
        "body": "Fixes bug in parsing engine when input is empty.",
        "pull_request": {"url": "https://api.github.com/repos/org/repo/pulls/10"},
        "user": {"login": "dev1"},
    }
    assert is_assigned_or_claimed(issue) is True
    passed, reason = hard_filters_pass(issue)
    assert passed is False


def test_hard_filter_drops_claim_comment():
    claims = [
        "Can I work on this?",
        "Can I please work on this issue?",
        "I would like to work on this",
        "I'll take this",
        "Please assign this to me",
        "I am working on this",
    ]
    for c in claims:
        issue = {
            "title": "Add test case",
            "body": f"Please add tests. Comment: {c}",
            "user": {"login": "dev1"},
        }
        assert has_claim_comment(issue) is True, f"Failed to detect claim: {c}"
        passed, reason = hard_filters_pass(issue)
        assert passed is False


def test_hard_filter_drops_bot_created_issue():
    bots = ["dependabot[bot]", "github-actions[bot]", "renovate[bot]", "snyk-bot"]
    for bot in bots:
        issue = {
            "title": "Bump dependency",
            "body": "Automated security bump to latest release version.",
            "user": {"login": bot},
        }
        assert is_bot_issue(issue) is True
        passed, reason = hard_filters_pass(issue)
        assert passed is False
        assert "bot" in reason.lower()


def test_hard_filter_drops_stale_and_locked_issues():
    locked_issue = {
        "title": "Ancient thread",
        "body": "This issue is very old and closed to comments.",
        "locked": True,
        "user": {"login": "dev1"},
    }
    passed, _ = hard_filters_pass(locked_issue)
    assert passed is False

    stale_issue = {
        "title": "Old idle issue",
        "body": "This has been sitting here untouched for six months.",
        "updated_at": "2020-01-01T00:00:00Z",
        "user": {"login": "dev1"},
    }
    passed, _ = hard_filters_pass(stale_issue)
    assert passed is False


def test_hard_filter_drops_too_short_body():
    short_issue = {
        "title": "Bug",
        "body": "Broken.",  # 7 chars < 30
        "user": {"login": "dev1"},
    }
    passed, reason = hard_filters_pass(short_issue)
    assert passed is False
    assert "short" in reason.lower()


def test_hard_filter_allows_valid_beginner_issue():
    valid_issue = {
        "title": "Update README installation command for Python 3.12",
        "body": "The installation instructions refer to an older version. Steps to reproduce: run pip install. Expected: instructions match current setup.",
        "assignees": [],
        "user": {"login": "community_member"},
        "locked": False,
        "updated_at": "2026-11-01T00:00:00Z",
    }
    passed, reason = hard_filters_pass(valid_issue)
    assert passed is True
    assert reason is None


# ── Scoring Unit Tests ──

def test_beginner_score_calculation():
    issue = {
        "title": "Add helper method for parsing dates",
        "body": "```python\ndef parse_date(): pass\n```\nHere are steps to reproduce the missing helper.",
        "labels": [{"name": "good first issue"}, {"name": "documentation"}],
        "comment_count": 1,
    }
    repo_stats = {"median_first_response_hours": 12.0, "merge_rate": 0.85}
    mapped_files = [{"file_path": "src/utils/date.py", "confidence": 0.9}]

    score, diff_level, reasons = score_beginner_issue(issue, repo_stats, mapped_files)

    assert score >= 70.0
    assert diff_level == "easy"
    assert len(reasons) >= 2
    assert any("good first issue" in r.lower() for r in reasons)
    assert any("touches 1 file" in r.lower() or "localized" in r.lower() for r in reasons)


# ── Endpoint Integration Tests ──

def test_beginner_issues_endpoint_requires_auth():
    client = TestClient(app)
    resp = client.get("/api/repos/pallets/flask/beginner-issues")
    assert resp.status_code == 401


def test_beginner_issues_endpoint_success(auth_client, monkeypatch):
    # Mock GitHubClient._request to simulate repository issues without network dependency
    mock_issues = [
        {
            "id": 1001,
            "number": 1,
            "title": "Fix typo in tutorial docs",
            "body": "The quickstart guide has a typo in step 2. Steps to reproduce: read quickstart.",
            "labels": [{"name": "good first issue"}],
            "state": "open",
            "user": {"login": "contributor"},
            "assignees": [],
            "assignee": None,
            "pull_request": None,
            "locked": False,
            "updated_at": "2026-11-04T12:00:00Z",
            "html_url": "https://github.com/test-org/test-repo/issues/1",
        },
        {
            "id": 1002,
            "number": 2,
            "title": "Already claimed issue",
            "body": "Can I work on this? I will take this issue please.",
            "labels": [{"name": "good first issue"}],
            "state": "open",
            "user": {"login": "contributor"},
            "assignees": [],
            "assignee": None,
            "locked": False,
            "updated_at": "2026-11-04T12:00:00Z",
        },
        {
            "id": 1003,
            "number": 3,
            "title": "Already assigned issue",
            "body": "A great beginner issue with clear instructions.",
            "labels": [{"name": "good first issue"}],
            "state": "open",
            "user": {"login": "contributor"},
            "assignees": [{"login": "someone"}],
            "assignee": {"login": "someone"},
            "locked": False,
            "updated_at": "2026-11-04T12:00:00Z",
        },
    ]

    from backend.clients.github import GitHubClient

    def mock_request(self, method, path, params=None):
        if "issues/1" in path:
            return mock_issues[0]
        if "issues" in path:
            return mock_issues
        return {}

    monkeypatch.setattr(GitHubClient, "_request", mock_request)

    resp = auth_client.get("/api/repos/test-org/test-repo/beginner-issues?force_refresh=true")
    assert resp.status_code == 200
    data = resp.json()

    assert data["owner"] == "test-org"
    assert data["repo"] == "test-repo"
    assert len(data["issues"]) == 1

    winner = data["issues"][0]
    assert winner["number"] == 1
    assert winner["score"] >= 50.0
    assert len(winner["reasons"]) >= 2
    assert "likely_files" in winner

    # PRD Acceptance Criteria: No assigned or claimed issue appears in results
    issue_numbers = [i["number"] for i in data["issues"]]
    assert 2 not in issue_numbers, "Claimed issue was not filtered out!"
    assert 3 not in issue_numbers, "Assigned issue was not filtered out!"


def test_beginner_issues_empty_fallback(auth_client, monkeypatch):
    # When no issue is suitable, returns clean empty response with friendly message
    from backend.clients.github import GitHubClient

    monkeypatch.setattr(GitHubClient, "_request", lambda self, m, p, params=None: [])

    resp = auth_client.get("/api/repos/empty-org/empty-repo/beginner-issues?force_refresh=true")
    assert resp.status_code == 200
    data = resp.json()
    assert data["issues"] == []
    assert data["message"] == "No good beginner issue found right now"


def test_beginner_feedback_actions(auth_client):
    # Test valid actions: up, down, solved
    for action in ("up", "down", "solved"):
        resp = auth_client.post(
            "/api/issues/1001/beginner-feedback",
            json={"action": action},
        )
        assert resp.status_code == 200
        assert resp.json()["status"] == "ok"
        assert resp.json()["action"] == action

    # Test invalid action
    bad_resp = auth_client.post(
        "/api/issues/1001/beginner-feedback",
        json={"action": "invalid_action"},
    )
    assert bad_resp.status_code == 400
