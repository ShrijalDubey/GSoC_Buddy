import sqlite3
import os
from contextlib import contextmanager
from backend.config import settings

@contextmanager
def get_db_connection():
    """Context manager for SQLite connection with foreign keys enabled."""
    conn = sqlite3.connect(settings.database_path, timeout=30.0)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.execute("PRAGMA journal_mode = WAL;")
        yield conn
        conn.commit()
    except Exception as e:
        conn.rollback()
        raise e
    finally:
        conn.close()

def init_db():
    """Initializes the database schema if it doesn't already exist."""
    with get_db_connection() as conn:
        # Repositories Table
        conn.execute("""
            CREATE TABLE IF NOT EXISTS repositories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                owner TEXT NOT NULL,
                repo TEXT NOT NULL,
                ingested_at TEXT NOT NULL,
                median_first_response_hours REAL,
                merge_rate REAL,
                setup_hint TEXT,
                vocabulary TEXT, -- JSON vocabulary cached for mapper
                UNIQUE(owner, repo)
            );
        """)

        # Files Table
        conn.execute("""
            CREATE TABLE IF NOT EXISTS files (
                repo_id INTEGER NOT NULL,
                path TEXT NOT NULL,
                module TEXT,
                language TEXT,
                content TEXT, -- cached content for parsing
                centrality REAL DEFAULT 0.0,
                open_issue_count INTEGER DEFAULT 0,
                PRIMARY KEY (repo_id, path),
                FOREIGN KEY (repo_id) REFERENCES repositories(id) ON DELETE CASCADE
            );
        """)

        # Add columns dynamically if DB already exists
        cursor = conn.cursor()
        
        # Check files table
        cursor.execute("PRAGMA table_info(files);")
        files_cols = [row["name"] for row in cursor.fetchall()]
        if "content" not in files_cols:
            cursor.execute("ALTER TABLE files ADD COLUMN content TEXT;")
            
        # Check repositories table
        cursor.execute("PRAGMA table_info(repositories);")
        repos_cols = [row["name"] for row in cursor.fetchall()]
        if "vocabulary" not in repos_cols:
            cursor.execute("ALTER TABLE repositories ADD COLUMN vocabulary TEXT;")
        if "pr_count" not in repos_cols:
            cursor.execute("ALTER TABLE repositories ADD COLUMN pr_count INTEGER DEFAULT 0;")
        if "issues_closed_count" not in repos_cols:
            cursor.execute("ALTER TABLE repositories ADD COLUMN issues_closed_count INTEGER DEFAULT 0;")

        # Edges Table
        conn.execute("""
            CREATE TABLE IF NOT EXISTS edges (
                repo_id INTEGER NOT NULL,
                source TEXT NOT NULL,
                target TEXT NOT NULL,
                type TEXT NOT NULL DEFAULT 'import',
                PRIMARY KEY (repo_id, source, target, type),
                FOREIGN KEY (repo_id) REFERENCES repositories(id) ON DELETE CASCADE
            );
        """)

        # Issues Table
        conn.execute("""
            CREATE TABLE IF NOT EXISTS issues (
                repo_id INTEGER NOT NULL,
                id INTEGER NOT NULL,
                number INTEGER NOT NULL,
                title TEXT NOT NULL,
                body TEXT,
                labels TEXT, -- JSON array of labels
                comment_count INTEGER DEFAULT 0,
                created_at TEXT,
                updated_at TEXT,
                assignees TEXT, -- JSON array of assignees
                is_stale INTEGER DEFAULT 0,
                difficulty TEXT DEFAULT 'easy',
                first_pr_confidence REAL DEFAULT 0.0,
                PRIMARY KEY (repo_id, id),
                FOREIGN KEY (repo_id) REFERENCES repositories(id) ON DELETE CASCADE
            );
        """)

        # Add issue columns dynamically if DB already existed before later phases
        cursor.execute("PRAGMA table_info(issues);")
        issues_cols = [row["name"] for row in cursor.fetchall()]
        if "explanation" not in issues_cols:
            cursor.execute("ALTER TABLE issues ADD COLUMN explanation TEXT;")

        # Mappings Table
        conn.execute("""
            CREATE TABLE IF NOT EXISTS mappings (
                repo_id INTEGER NOT NULL,
                issue_id INTEGER NOT NULL,
                file_path TEXT NOT NULL,
                confidence REAL NOT NULL,
                matched_term TEXT NOT NULL,
                PRIMARY KEY (repo_id, issue_id, file_path),
                FOREIGN KEY (repo_id) REFERENCES repositories(id) ON DELETE CASCADE,
                FOREIGN KEY (repo_id, issue_id) REFERENCES issues(repo_id, id) ON DELETE CASCADE
            );
        """)

        # Mapping Feedback Table
        conn.execute("""
            CREATE TABLE IF NOT EXISTS mapping_feedback (
                issue_id INTEGER NOT NULL,
                file_path TEXT NOT NULL,
                feedback_type TEXT NOT NULL, -- 'up' or 'down'
                created_at TEXT NOT NULL,
                PRIMARY KEY (issue_id, file_path)
            );
        """)

        # Expiring read-only AI export share links
        conn.execute("""
            CREATE TABLE IF NOT EXISTS export_share_links (
                token TEXT PRIMARY KEY,
                repo_id INTEGER NOT NULL,
                scope TEXT NOT NULL,
                issue_id INTEGER,
                format TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (repo_id) REFERENCES repositories(id) ON DELETE CASCADE
            );
        """)
