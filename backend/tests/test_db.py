from backend.db import get_db_connection

def test_db_connection():
    with get_db_connection() as conn:
        cursor = conn.execute("SELECT 1")
        row = cursor.fetchone()
        assert row is not None
        # In SQLitecompatibility wrapper, PostgresRow wraps dict-like access
        # row[0] is not directly accessible if it's PostgresRow mapping keys.
        # But PostgresRow is a dict, so let's check its values
        assert list(row.values())[0] == 1
