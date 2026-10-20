from fastapi.testclient import TestClient
from backend.main import app

client = TestClient(app, follow_redirects=False)

def test_gsoc_organizations_endpoint_all():
    resp = client.get("/api/gsoc/organizations")
    assert resp.status_code == 200
    data = resp.json()
    assert "organizations" in data
    assert data["total_count"] == 519
    assert data["count"] == 519
    assert len(data["organizations"]) == 519

    # Check structure of first org
    first = data["organizations"][0]
    assert "name" in first
    assert "slug" in first
    assert "logo_url" in first
    assert "tech_tags" in first
    assert "categories" in first
    assert "years_participated" in first
    assert "total_projects" in first

def test_gsoc_organizations_year_filter():
    resp = client.get("/api/gsoc/organizations?year=2026")
    assert resp.status_code == 200
    data = resp.json()
    assert data["count"] == 183
    for org in data["organizations"]:
        assert "2026" in org.get("years_participated", [])

def test_gsoc_organizations_query_filter():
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
    resp = client.get("/api/gsoc/organizations?category=Artificial+Intelligence")
    assert resp.status_code == 200
    data = resp.json()
    assert data["count"] > 0
    for org in data["organizations"]:
        assert any("artificial intelligence" in c.lower() for c in (org.get("categories") or []))

def test_gsoc_organizations_tech_filter():
    resp = client.get("/api/gsoc/organizations?tech=rust")
    assert resp.status_code == 200
    data = resp.json()
    assert data["count"] > 0
    for org in data["organizations"]:
        assert any("rust" in t.lower() for t in (org.get("tech_tags") or []))

def test_gsoc_organization_detail_slug():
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
