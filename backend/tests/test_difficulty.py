import json
import pytest
from fastapi.testclient import TestClient
from backend.services.difficulty import (
    score_issue_v2,
    score_issue,
    _find_keyword_matches,
    EASY_LABELS,
    HARD_LABELS,
    LIGHT_LABELS,
    DifficultyResult,
)
from backend.main import app


def test_easy_label_wins():
    r = score_issue_v2(["good first issue"], "Big refactor", "x" * 3000, 20)
    assert r.level == "easy"
    assert r.score == 0.0
    assert r.confidence >= 0.9
    assert any("good first issue" in reason for reason in r.reasons)


def test_comments_are_capped():
    # 50 comments should be capped at 8 comments = +4 points
    r = score_issue_v2([], "Update helper", "A normal description " * 20, 50)
    assert r.score <= 6.0
    assert any("comments (+4" in reason for reason in r.reasons)


def test_short_body_not_penalised():
    # Short body should flag is_unclear, but not add artificial difficulty points
    r = score_issue_v2([], "Fix typo in README", "typo", 0)
    assert r.level == "easy"
    assert r.is_unclear is True


def test_hard_keywords_raise_score():
    r = score_issue_v2([], "Race condition in scheduler", "deadlock under load " * 10, 3)
    assert r.level in ("medium", "hard")
    assert any("hard keywords" in reason for reason in r.reasons)


def test_keyword_word_boundaries():
    # "linker" should not match "link", "dockside" should not match "docs"
    matches = _find_keyword_matches(["link", "docs"], "use linker on dockside")
    assert matches == []

    matches2 = _find_keyword_matches(["link", "docs"], "update link in docs")
    assert sorted(matches2) == ["docs", "link"]


def test_hard_label():
    r = score_issue_v2(["breaking-change"], "Change API", "details " * 30, 2)
    assert r.level != "easy"
    assert r.score >= 6.0
    assert any("breaking-change (+6)" in reason for reason in r.reasons)


def test_light_label_discount():
    r = score_issue_v2(["documentation"], "Improve guide", "details " * 30, 2)
    assert any("label: documentation (-2)" in reason for reason in r.reasons)


def test_label_conflict_easy_wins():
    r = score_issue_v2(["good-first-issue", "refactor"], "Small cleanup", "details", 1)
    assert r.level == "easy"
    assert any("conflict" in reason for reason in r.reasons)


def test_file_signals_increase_difficulty():
    base = score_issue_v2([], "Update parser", "details " * 30, 1)
    ctx = {
        "n_files": 6,
        "n_modules": 4,
        "avg_centrality": 0.7,
        "max_loc": 1200,
        "avg_confidence": 0.85,
    }
    refined = score_issue_v2([], "Update parser", "details " * 30, 1, file_ctx=ctx)
    assert refined.score > base.score
    assert refined.confidence > base.confidence
    assert any("mapped files" in reason for reason in refined.reasons)
    assert any("spans 4 modules" in reason for reason in refined.reasons)
    assert any("highly central" in reason for reason in refined.reasons)
    assert any("large file" in reason for reason in refined.reasons)


def test_missing_inputs_do_not_crash():
    r = score_issue_v2([], "", None, 0)
    assert isinstance(r, DifficultyResult)
    assert r.level in ("easy", "medium", "hard")


def test_backwards_compatible_score_issue():
    lvl = score_issue(
        labels=["good-first-issue"],
        body="Short body",
        comment_count=0,
        title="Doc fix"
    )
    assert lvl == "easy"


def test_difficulty_feedback_endpoint():
    client = TestClient(app)
    # Authenticate first (S4 fix: endpoint now requires auth)
    login_resp = client.post("/api/auth/mock-login")
    assert login_resp.status_code == 200, f"mock-login failed: {login_resp.status_code}"
    cookies = login_resp.cookies

    # Valid feedback
    resp = client.post("/api/issues/101/difficulty-feedback", json={"suggested_level": "easier"}, cookies=cookies)
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"
    assert resp.json()["suggested_level"] == "easier"

    # Invalid feedback level (auth not required to check validation, but send cookies anyway)
    bad_resp = client.post("/api/issues/101/difficulty-feedback", json={"suggested_level": "impossible"}, cookies=cookies)
    assert bad_resp.status_code == 400


def test_gold_dataset_accuracy_and_regression():
    import os
    fixtures_path = os.path.join(os.path.dirname(__file__), "fixtures", "gold_issues_dataset.json")
    with open(fixtures_path, "r", encoding="utf-8") as f:
        gold_issues = json.load(f)

    correct = 0
    total = len(gold_issues)
    hard_as_easy = 0

    for item in gold_issues:
        res = score_issue_v2(
            labels=item.get("labels", []),
            title=item.get("title", ""),
            body=item.get("body", ""),
            comment_count=item.get("comments", 0)
        )
        if res.level == item["expected"]:
            correct += 1
        elif item["expected"] == "hard" and res.level == "easy":
            hard_as_easy += 1

    accuracy = correct / total
    assert accuracy >= 0.85, f"Gold dataset accuracy {accuracy:.2%} dropped below 85%"
    assert hard_as_easy == 0, f"Critical error: {hard_as_easy} hard issues were classified as easy"
