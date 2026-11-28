from pathlib import Path
from fastapi.testclient import TestClient

import backend.routers.gsoc as gsoc_router
from backend.main import app

client = TestClient(app, follow_redirects=False)

_HAS_FULL_DATASET = (
    Path(__file__).resolve().parent.parent / "data" / "gsoc_organizations_all.json"
).exists()

_SAMPLE_ORGS = [
    {
        "name": "52°North Spatial Information Research GmbH",
        "slug": "52north-spatial-information-research-gmbh",
        "logo_url": "https://example.com/logo.png",
        "tagline": "Open source geospatial software",
        "description": "Geospatial research and Python tooling.",
        "tech_tags": ["python", "java"],
        "topic_tags": ["gis", "python"],
        "categories": ["Science and Medicine"],
        "years_participated": ["2025", "2026"],
        "total_projects": 2,
        "years": {
            "2026": {
                "num_projects": 1,
                "projects_url": "https://example.com/2026",
                "projects": [{"title": "Geospatial Python Tool", "student_name": "Alex"}],
            }
        },
    },
    {
        "name": "Rust Foundation Demo",
        "slug": "rust-foundation-demo",
        "logo_url": "https://example.com/rust.png",
        "tagline": "Systems and AI tooling",
        "description": "Artificial Intelligence and Rust compilers.",
        "tech_tags": ["rust"],
        "topic_tags": ["compilers"],
        "categories": ["Artificial Intelligence"],
        "years_participated": ["2024", "2026"],
        "total_projects": 1,
        "years": {
            "2026": {
                "num_projects": 1,
                "projects_url": "https://example.com/rust-2026",
                "projects": [{"title": "Async Rust Runtime", "student_name": "Sam"}],
            }
        },
    },
]


def _ensure_orgs_loaded():
    if _HAS_FULL_DATASET:
        return True
    gsoc_router._gsoc_orgs_cache = _SAMPLE_ORGS
    gsoc_router._gsoc_orgs_summary_cache = [
        {k: v for k, v in o.items() if k != "years"} for o in _SAMPLE_ORGS
    ]
    gsoc_router._gsoc_orgs_slug_map = {o["slug"]: o for o in _SAMPLE_ORGS}
    return False


def test_gsoc_organizations_endpoint_all():
    is_full = _ensure_orgs_loaded()
    resp = client.get("/api/gsoc/organizations")
    assert resp.status_code == 200
    data = resp.json()
    assert "organizations" in data
    expected_total = 519 if is_full else len(_SAMPLE_ORGS)
    assert data["total_count"] == expected_total
    assert data["count"] == expected_total
    assert len(data["organizations"]) == expected_total

    first = data["organizations"][0]
    for key in ("name", "slug", "logo_url", "tech_tags", "categories", "years_participated", "total_projects"):
        assert key in first


def test_gsoc_organizations_year_filter():
    is_full = _ensure_orgs_loaded()
    resp = client.get("/api/gsoc/organizations?year=2026")
    assert resp.status_code == 200
    data = resp.json()
    assert data["count"] == (183 if is_full else len(_SAMPLE_ORGS))
    for org in data["organizations"]:
        assert "2026" in org.get("years_participated", [])


def test_gsoc_organizations_query_filter():
    _ensure_orgs_loaded()
    resp = client.get("/api/gsoc/organizations?q=python")
    assert resp.status_code == 200
    data = resp.json()
    assert data["count"] > 0
    for org in data["organizations"]:
        match_found = (
            "python" in (org.get("name") or "").lower()
            or "python" in (org.get("tagline") or "").lower()
            or "python" in (org.get("description") or "").lower()
            or any("python" in t.lower() for t in (org.get("tech_tags") or []))
            or any("python" in t.lower() for t in (org.get("topic_tags") or []))
        )
        assert match_found


def test_gsoc_organizations_category_filter():
    _ensure_orgs_loaded()
    resp = client.get("/api/gsoc/organizations?category=Artificial+Intelligence")
    assert resp.status_code == 200
    data = resp.json()
    assert data["count"] > 0
    for org in data["organizations"]:
        assert any("artificial intelligence" in c.lower() for c in (org.get("categories") or []))


def test_gsoc_organizations_tech_filter():
    _ensure_orgs_loaded()
    resp = client.get("/api/gsoc/organizations?tech=rust")
    assert resp.status_code == 200
    data = resp.json()
    assert data["count"] > 0
    for org in data["organizations"]:
        assert any("rust" in t.lower() for t in (org.get("tech_tags") or []))


def test_gsoc_organization_detail_slug():
    _ensure_orgs_loaded()
    resp = client.get("/api/gsoc/organizations/52north-spatial-information-research-gmbh")
    assert resp.status_code == 200
    org = resp.json()
    assert org["name"] == "52°North Spatial Information Research GmbH"
    assert "years" in org
    assert "2026" in org["years"]
    assert len(org["years"]["2026"]["projects"]) > 0
    first_proj = org["years"]["2026"]["projects"][0]
    assert "title" in first_proj
    assert "student_name" in first_proj
