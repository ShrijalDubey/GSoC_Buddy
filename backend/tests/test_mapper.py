import json
from pathlib import Path
import pytest
from backend.services.mapper import (
    split_identifier,
    tokenize_issue,
    extract_stack_trace_matches,
    extract_backtick_symbols,
    combine_evidence,
    is_ignored_file,
    KeywordMapper,
    HybridMapper,
    get_mapper,
    FileIndex,
    MIN_CONFIDENCE,
)
from backend.config import settings


def test_split_identifier():
    assert split_identifier("loginHandler") == ["login", "handler"]
    assert split_identifier("parse_config") == ["parse", "config"]
    assert split_identifier("auth-service") == ["auth", "service"]
    assert split_identifier("src/api/auth.py") == ["src", "api", "auth", "py"]


def test_trailing_punctuation_matches_file():
    # Issue says "Crash in auth.py." -> should cleanly match auth.py
    tokens = tokenize_issue("There is an unhandled exception in auth.py.")
    assert "auth.py" in tokens
    assert "auth" in tokens


def test_camel_case_to_snake_case_symbol():
    # Issue mentions "loginHandler", vocabulary has symbol "login_handler"
    vocab = [
        {"term": "app/auth.py", "type": "path", "path": "app/auth.py"},
        {"term": "auth.py", "type": "filename", "path": "app/auth.py"},
        {"term": "login_handler", "type": "symbol", "path": "app/auth.py"},
    ]
    issue = {"id": 1, "title": "loginHandler fails on empty token", "body": "Details here"}
    mapper = KeywordMapper()
    results = mapper.map(issue, vocab)
    assert len(results) > 0
    assert results[0].file_path == "app/auth.py"


def test_module_only_mention_does_not_flood_files():
    # Issue says only "backend is slow" -> should NOT return all backend files
    vocab = [
        {"term": "backend", "type": "module", "path": f"backend/file_{i}.py"}
        for i in range(25)
    ]
    issue = {"id": 2, "title": "backend is slow", "body": "performance is degrading"}
    mapper = KeywordMapper()
    results = mapper.map(issue, vocab)
    # Modules do not generate candidate mappings on their own
    assert len(results) == 0


def test_ambiguity_penalty_for_shared_basename():
    # Multiple index.js files in different folders
    vocab = [
        {"term": "src/pages/index.js", "type": "path", "path": "src/pages/index.js"},
        {"term": "index.js", "type": "filename", "path": "src/pages/index.js"},
        {"term": "src/components/index.js", "type": "path", "path": "src/components/index.js"},
        {"term": "index.js", "type": "filename", "path": "src/components/index.js"},
        {"term": "src/utils/index.js", "type": "path", "path": "src/utils/index.js"},
        {"term": "index.js", "type": "filename", "path": "src/utils/index.js"},
    ]
    # Issue says "index.js broken in pages" -> pages directory context should disambiguate
    issue = {"id": 3, "title": "index.js broken in pages directory", "body": "Cannot render page"}
    mapper = HybridMapper()
    results = mapper.map(issue, vocab)

    assert len(results) > 0
    # The one with matching directory context should be ranked highest
    assert results[0].file_path == "src/pages/index.js"
    assert results[0].confidence > 0.80


def test_stack_trace_extraction():
    trace_text = """
    Traceback (most recent call last):
      File "/home/ubuntu/runner/work/src/services/payment.py", line 142, in process_charge
        raise PaymentGatewayError("connection failed")
    """
    repo_paths = {"src/services/payment.py", "src/services/user.py"}
    hits = extract_stack_trace_matches(trace_text, repo_paths)
    assert "src/services/payment.py" in hits
    assert "142" in hits["src/services/payment.py"]


def test_lockfiles_and_assets_ignored():
    assert is_ignored_file("package-lock.json") is True
    assert is_ignored_file("yarn.lock") is True
    assert is_ignored_file("assets/logo.png") is True
    assert is_ignored_file("dist/bundle.min.js") is True
    assert is_ignored_file("src/main.py") is False


def test_empty_results_on_irrelevant_issue():
    vocab = [
        {"term": "src/auth/jwt.py", "type": "path", "path": "src/auth/jwt.py"},
        {"term": "jwt.py", "type": "filename", "path": "src/auth/jwt.py"},
        {"term": "verify_token", "type": "symbol", "path": "src/auth/jwt.py"},
    ]
    # Text completely irrelevant to the repository
    issue = {"id": 4, "title": "Weather forecast today", "body": "Sunny with clouds"}
    mapper = HybridMapper()
    results = mapper.map(issue, vocab)
    assert results == []


def test_get_mapper_honors_setting(monkeypatch):
    monkeypatch.setattr(settings, "mapper_backend", "keyword")
    assert isinstance(get_mapper(), KeywordMapper)

    monkeypatch.setattr(settings, "mapper_backend", "hybrid")
    assert isinstance(get_mapper(), HybridMapper)


def test_bm25_file_index_search():
    file_docs = [
        {
            "path": "src/auth/login.py",
            "symbols": ["authenticate_user", "verify_password"],
            "doc": "Handles user credentials authentication and password verification",
        },
        {
            "path": "src/billing/invoice.py",
            "symbols": ["create_invoice", "calculate_tax"],
            "doc": "Generates PDF invoices and computes sales tax",
        },
    ]
    index = FileIndex(file_docs)
    results = index.search(title="Fix password verification bug", body="Authentication fails for valid user")
    assert len(results) > 0
    top_path, score, term = results[0]
    assert top_path == "src/auth/login.py"
    assert score >= MIN_CONFIDENCE


def test_evaluation_harness():
    vocab = [
        {"term": "src/auth.py", "type": "path", "path": "src/auth.py"},
        {"term": "auth.py", "type": "filename", "path": "src/auth.py"},
        {"term": "src/db.py", "type": "path", "path": "src/db.py"},
        {"term": "db.py", "type": "filename", "path": "src/db.py"},
    ]
    gold = [
        {
            "issue": {"id": 1, "title": "Fix crash in auth.py", "body": "Token parse error in auth.py"},
            "files": ["src/auth.py"],
        },
        {
            "issue": {"id": 2, "title": "Database connection pool timeout", "body": "db.py fails on connect"},
            "files": ["src/db.py"],
        },
    ]

    mapper = HybridMapper()
    hit3 = 0
    mrr = 0.0
    for g in gold:
        got = [m.file_path for m in mapper.map(g["issue"], vocab)]
        truth = set(g["files"])
        hit3 += any(f in truth for f in got[:3])
        rank = next((i + 1 for i, f in enumerate(got) if f in truth), None)
        mrr += 1.0 / rank if rank else 0.0

    assert hit3 == len(gold)
    assert mrr == float(len(gold))


def test_gold_dataset_benchmark():
    fixtures_path = Path(__file__).parent / "fixtures" / "gold_mappings_dataset.json"
    with open(fixtures_path, "r", encoding="utf-8") as f:
        dataset = json.load(f)

    mapper = HybridMapper()
    labeled = [g for g in dataset if g["files"]]
    negatives = [g for g in dataset if not g["files"]]

    hit3 = 0
    mrr = 0.0
    for g in labeled:
        got = [m.file_path for m in mapper.map(g["issue"], g["repo_vocab"])]
        truth = set(g["files"])
        if any(f in truth for f in got[:3]):
            hit3 += 1
        rank = next((i + 1 for i, f in enumerate(got) if f in truth), None)
        if rank:
            mrr += 1.0 / rank

    hit3_rate = hit3 / len(labeled)
    mrr_rate = mrr / len(labeled)

    # HybridMapper should comfortably exceed the accuracy bar on the curated gold set
    assert hit3_rate >= 0.85, f"Hit@3 too low: {hit3_rate:.2f}"
    assert mrr_rate >= 0.80, f"MRR too low: {mrr_rate:.2f}"

    # Vague or spam negative cases should produce empty results (clean thresholding)
    for g in negatives:
        got = mapper.map(g["issue"], g["repo_vocab"])
        assert len(got) == 0, f"Expected 0 matches for negative issue, got: {got}"
