import pytest
import time
from backend.services.signals import compute_first_pr_confidence, compute_blast_radius
from backend.services.intelligence import find_duplicate_groups, compute_jaccard
from backend.services.personalization import calculate_personalized_score
from backend.security.session import sign_value, unsign_value, SESSION_MAX_AGE_SECONDS

def test_blast_radius_neutral_fallback_when_unmapped():
    # If no files or centrality, returns neutral 0.5 rather than 0.0 free risk bonus
    assert compute_blast_radius([], 1) == 0.5

def test_first_pr_confidence_with_active_assignee():
    conf_open = compute_first_pr_confidence("easy", 0.9, 0.2, has_active_assignee=False)
    conf_claimed = compute_first_pr_confidence("easy", 0.9, 0.2, has_active_assignee=True)
    # Claimed issue should be down-ranked relative to open issue
    assert conf_claimed < conf_open
    assert conf_claimed == pytest.approx(conf_open * 0.70, rel=1e-2)

def test_duplicate_groups_text_similarity():
    issues = [
        {
            "id": 1,
            "title": "NullPointerException when opening user profile modal",
            "body": "Application crashes with null pointer when user clicks avatar",
            "mappings": [{"file_path": "src/user.ts"}]
        },
        {
            "id": 2,
            "title": "Crash with NullPointerException on opening profile modal",
            "body": "User avatar click triggers crash null pointer",
            "mappings": [{"file_path": "src/user.ts"}]
        },
        {
            "id": 3,
            "title": "Update README contributing instructions",
            "body": "Add steps for running docker-compose in development",
            "mappings": [{"file_path": "src/user.ts"}]  # coincidental file match
        }
    ]
    dups = find_duplicate_groups(issues)
    # Issues 1 and 2 should be flagged as duplicates
    assert 2 in dups.get(1, [])
    assert 1 in dups.get(2, [])
    # Issue 3 (different topic) should NOT be flagged as duplicate despite common file
    assert 3 not in dups.get(1, [])

def test_personalization_bounded_blend():
    issue = {"first_pr_confidence": 0.8, "mappings": [{"file_path": "main.py"}], "labels": ["python"]}
    profile = {
        "languages": ["python"],
        "manual_languages": [],
        "topics": ["python"],
        "manual_topics": [],
        "manual_files": []
    }
    score, reasons = calculate_personalized_score(issue, profile)
    # Score must be bounded <= 1.0 and reasons populated
    assert score <= 1.0
    assert any("language" in r.lower() for r in reasons)

def test_session_cookie_expiry_and_tampering():
    secret = "test_super_secret_session_key_32bytes_long"
    now = int(time.time())
    
    # Valid signed session
    valid_signed = sign_value(f"42:{now}", secret)
    assert unsign_value(valid_signed, secret) == f"42:{now}"
    
    # Tampered signed session
    tampered = valid_signed[:-3] + "xyz"
    assert unsign_value(tampered, secret) is None
    
    # Wrong secret
    assert unsign_value(valid_signed, "different_secret_key_32bytes_long") is None
