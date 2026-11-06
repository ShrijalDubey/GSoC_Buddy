from fastapi.testclient import TestClient
from backend.db import get_db_connection
from backend.main import app

def test_db_connection():
    with get_db_connection() as conn:
        cursor = conn.execute("SELECT 1")
        row = cursor.fetchone()
        assert row is not None
        assert list(row.values())[0] == 1


def test_executemany_support():
    with get_db_connection() as conn:
        cursor = conn.cursor()
        # Test executemany on cursor
        assert hasattr(cursor, "executemany")
        # Test empty batch returns gracefully
        cursor.executemany("SELECT 1 WHERE 1 = ?", [])
        # Test executemany with multi-row parameter tuples
        cursor.executemany(
            "UPDATE files SET centrality = ? WHERE repo_id = ? AND path = ?",
            [(0.1, 99999, 'test_path_1'), (0.2, 99999, 'test_path_2')]
        )
        # Test executemany on connection wrapper
        assert hasattr(conn, "executemany")
        conn.executemany("SELECT 1 WHERE 1 = ?", [])


def test_mock_login_and_auth_me():
    client = TestClient(app)
    # Perform mock login
    login_res = client.post("/api/auth/mock-login")
    assert login_res.status_code == 200
    user_data = login_res.json()
    assert user_data["login"] == "gsoc-contributor"
    assert "gsoc_buddy_session" in login_res.cookies

    # Verify session persists into /api/auth/me
    me_res = client.get("/api/auth/me")
    assert me_res.status_code == 200
    me_data = me_res.json()
    assert me_data["login"] == "gsoc-contributor"

    # Verify user claims endpoint works with user session
    claims_res = client.get("/api/user/claims")
    assert claims_res.status_code == 200
    assert "claims" in claims_res.json()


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

