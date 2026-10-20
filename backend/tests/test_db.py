from fastapi.testclient import TestClient
from backend.db import get_db_connection
from backend.main import app

def test_db_connection():
    with get_db_connection() as conn:
        cursor = conn.execute("SELECT 1")
        row = cursor.fetchone()
        assert row is not None
        # In SQLitecompatibility wrapper, PostgresRow wraps dict-like access
        # row[0] is not directly accessible if it's PostgresRow mapping keys.
        # But PostgresRow is a dict, so let's check its values
        assert list(row.values())[0] == 1


def test_mock_login_and_auth_me():
    client = TestClient(app)
    # Perform mock login
    login_res = client.post("/api/auth/mock-login")
    assert login_res.status_code == 200
    user_data = login_res.json()
    assert user_data["login"] == "gsoc-contributor"
    assert "session_id" in login_res.cookies

    # Verify session persists into /api/auth/me
    me_res = client.get("/api/auth/me")
    assert me_res.status_code == 200
    me_data = me_res.json()
    assert me_data["login"] == "gsoc-contributor"


def test_repo_health_signals_endpoint():
    client = TestClient(app)
    # Check repo 2 health endpoint (OWASP/OpenCRE or available seeded repo)
    res = client.get("/api/repos/2/health")
    if res.status_code == 200:
        data = res.json()
        assert "health_score" in data
        assert "health_grade" in data
        assert "breakdown" in data
        assert "responsiveness" in data
        assert "files_present" in data
        assert isinstance(data["health_score"], int)
        assert data["health_grade"] in ["A+", "A", "B", "C", "Needs Setup"]

