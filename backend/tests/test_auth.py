from fastapi.testclient import TestClient
from backend.main import app

client = TestClient(app, follow_redirects=False)

def test_github_callback_endpoints_exist():
    endpoints = [
        "/api/v1/auth/github/callback",
        "/api/auth/github/callback",
        "/auth/github/callback",
        "/v1/auth/github/callback",
        "/api/auth/callback",
        "/api/v1/auth/callback",
        "/auth/callback",
        "/callback",
        "/github/callback"
    ]
    for ep in endpoints:
        resp = client.get(f"{ep}?code=mock_oauth_code_test&iss=https%3A%2F%2Fgithub.com%2Flogin%2Foauth")
        assert resp.status_code == 307, f"Endpoint {ep} failed with {resp.status_code}"
        assert "localhost:5173" in resp.headers["location"]
        assert "session_id" in resp.headers.get("set-cookie", "")

def test_github_callback_with_error():
    resp = client.get("/api/v1/auth/github/callback?error=access_denied&error_description=User+denied")
    assert resp.status_code == 307
    assert "auth_error=access_denied" in resp.headers["location"]
