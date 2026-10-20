import pytest
from backend.services.intelligence import classify_issue_group, compute_jaccard, estimate_time_to_first_pr

def test_classify_issue_group_stale():
    issue = {
        "is_stale": 1,
        "labels": [],
        "body": "Normal issue body that is long enough to not need triage."
    }
    assert classify_issue_group(issue) == "stale"

def test_classify_issue_group_good_first():
    issue = {
        "is_stale": 0,
        "labels": [{"name": "good first issue"}],
        "body": "Normal issue body that is long enough to not need triage."
    }
    assert classify_issue_group(issue) == "good-first-issue"

def test_classify_issue_group_needs_triage():
    # Empty body
    issue1 = {
        "is_stale": 0,
        "labels": [],
        "body": ""
    }
    # Short body
    issue2 = {
        "is_stale": 0,
        "labels": [],
        "body": "short"
    }
    assert classify_issue_group(issue1) == "needs-triage"
    assert classify_issue_group(issue2) == "needs-triage"

def test_classify_issue_group_open():
    issue = {
        "is_stale": 0,
        "labels": [{"name": "bug"}],
        "body": "This is a normal bug report that is quite long and detailed."
    }
    assert classify_issue_group(issue) == "open"

def test_compute_jaccard():
    set_a = {"file1.py", "file2.py"}
    set_b = {"file2.py", "file3.py"}
    # intersection: {"file2.py"} (size 1)
    # union: {"file1.py", "file2.py", "file3.py"} (size 3)
    assert compute_jaccard(set_a, set_b) == pytest.approx(1/3)
    assert compute_jaccard(set(), set()) == 0.0

def test_estimate_time_to_first_pr():
    issue = {
        "difficulty": "easy",
        "first_pr_confidence": 0.8
    }
    repo_stats = {
        "median_first_response_hours": 8
    }
    # base_days = 3
    # confidence_factor = 1.0 - (0.8 * 0.5) = 0.6
    # adjusted = 3 * 0.6 = 1.8
    # latency factor for response_h < 12 is 0.85 -> 1.8 * 0.85 = 1.53 -> rounded = 2
    assert estimate_time_to_first_pr(issue, repo_stats) == "2 days"
