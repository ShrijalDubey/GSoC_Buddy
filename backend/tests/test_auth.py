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


def test_user_history_and_preferences_persistence():
    # 1. Login as test user
    login_resp = client.post("/api/auth/mock-login?login=HistoryTester")
    assert login_resp.status_code == 200
    cookies = login_resp.cookies

    # 2. History should initially be empty or a list
    hist_resp = client.get("/api/user/history", cookies=cookies)
    assert hist_resp.status_code == 200
    assert "history" in hist_resp.json()

    # 3. Add a repository to history
    add_resp = client.post(
        "/api/user/history",
        json={"repo_url": "https://github.com/torvalds/linux", "files_count": 500, "issues_count": 25},
        cookies=cookies
    )
    assert add_resp.status_code == 200

    # 4. Verify history contains the repo
    hist_resp2 = client.get("/api/user/history", cookies=cookies)
    assert hist_resp2.status_code == 200
    items = hist_resp2.json()["history"]
    matching = [item for item in items if "linux" in item["url"]]
    assert len(matching) == 1
    assert matching[0]["owner"] == "torvalds"
    assert matching[0]["repo"] == "linux"
    assert matching[0]["filesCount"] == 500

    # 5. Delete from history
    del_resp = client.delete("/api/user/history?url=https://github.com/torvalds/linux", cookies=cookies)
    assert del_resp.status_code == 200

    hist_resp3 = client.get("/api/user/history", cookies=cookies)
    assert not any("linux" in item["url"] for item in hist_resp3.json()["history"])

    # 6. Test Preferences persistence
    pref_save = client.post(
        "/api/user/preferences",
        json={"preferences": {"colorMode": "centrality", "showGraph": True, "sort": "confidence"}},
        cookies=cookies
    )
    assert pref_save.status_code == 200

    pref_get = client.get("/api/user/preferences", cookies=cookies)
    assert pref_get.status_code == 200
    assert pref_get.json()["preferences"]["colorMode"] == "centrality"
    assert pref_get.json()["preferences"]["showGraph"] is True

    # 7. Test Profile updates and refresh
    prof_save = client.post(
        "/api/user/profile",
        json={
            "manual_languages": ["Rust", "Go"],
            "manual_topics": ["Docker", "Kubernetes"],
            "manual_files": ["backend/", "core/"]
        },
        cookies=cookies
    )
    assert prof_save.status_code == 200

    prof_get = client.get("/api/user/profile", cookies=cookies)
    assert prof_get.status_code == 200
    p = prof_get.json()
    assert "Rust" in p["manual_languages"]
    assert "Docker" in p["manual_topics"]
    assert "backend/" in p["manual_files"]

    prof_refresh = client.post("/api/user/profile/refresh", cookies=cookies)
    assert prof_refresh.status_code == 200
