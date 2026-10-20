import re
import logging
from contextlib import contextmanager
from sqlalchemy import create_engine, text, Column, Integer, BigInteger, String, Float, ForeignKey, Text, UniqueConstraint, PrimaryKeyConstraint, ForeignKeyConstraint
from sqlalchemy.orm import declarative_base, sessionmaker
from backend.config import settings

logger = logging.getLogger("atlo.db")

# Set up database engine and sessionmaker targeting PostgreSQL
engine = create_engine(settings.database_url, pool_pre_ping=True)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()

# ── SQLAlchemy Models for Postgres ──

class DBRepository(Base):
    __tablename__ = 'repositories'
    
    id = Column(Integer, primary_key=True, autoincrement=True)
    owner = Column(String(255), nullable=False)
    repo = Column(String(255), nullable=False)
    ingested_at = Column(String(50), nullable=False)
    median_first_response_hours = Column(Float, nullable=True)
    merge_rate = Column(Float, nullable=True)
    setup_hint = Column(Text, nullable=True)
    vocabulary = Column(Text, nullable=True)  # JSON string
    pr_count = Column(Integer, default=0)
    issues_closed_count = Column(Integer, default=0)
    default_branch = Column(String(100), default='main')
    repo_explanation = Column(Text, nullable=True)
    
    __table_args__ = (
        UniqueConstraint('owner', 'repo', name='uq_owner_repo'),
    )

class DBFile(Base):
    __tablename__ = 'files'
    
    repo_id = Column(Integer, ForeignKey('repositories.id', ondelete='CASCADE'), nullable=False)
    path = Column(String(1024), nullable=False)
    module = Column(String(255), nullable=True)
    language = Column(String(100), nullable=True)
    content = Column(Text, nullable=True)
    centrality = Column(Float, default=0.0)
    open_issue_count = Column(Integer, default=0)
    fan_in = Column(Integer, default=0)       # number of files that import this file
    fan_out = Column(Integer, default=0)      # number of files this file imports
    commit_churn = Column(Integer, default=0) # number of commits touching this file
    node_x = Column(Float, nullable=True)     # cached graph x position
    node_y = Column(Float, nullable=True)     # cached graph y position
    last_commit = Column(String(50), nullable=True)  # ISO date of last commit

    __table_args__ = (
        PrimaryKeyConstraint('repo_id', 'path'),
    )

class DBEdge(Base):
    __tablename__ = 'edges'
    
    repo_id = Column(Integer, ForeignKey('repositories.id', ondelete='CASCADE'), nullable=False)
    source = Column(String(1024), nullable=False)
    target = Column(String(1024), nullable=False)
    type = Column(String(50), default='import', nullable=False)
    
    __table_args__ = (
        PrimaryKeyConstraint('repo_id', 'source', 'target', 'type'),
    )

class DBIssue(Base):
    __tablename__ = 'issues'
    
    repo_id = Column(Integer, ForeignKey('repositories.id', ondelete='CASCADE'), nullable=False)
    id = Column(BigInteger, nullable=False)
    number = Column(Integer, nullable=False)
    title = Column(String(512), nullable=False)
    body = Column(Text, nullable=True)
    labels = Column(Text, nullable=True)  # JSON string
    comment_count = Column(Integer, default=0)
    created_at = Column(String(50), nullable=True)
    updated_at = Column(String(50), nullable=True)
    assignees = Column(Text, nullable=True)  # JSON string
    is_stale = Column(Integer, default=0)
    difficulty = Column(String(50), default='medium')
    difficulty_score = Column(Float, nullable=True)
    difficulty_reasons = Column(Text, nullable=True)  # JSON string
    difficulty_confidence = Column(Float, nullable=True)
    difficulty_version = Column(Integer, default=2)
    reactions = Column(Integer, default=0)
    author_association = Column(String(32), nullable=True)
    first_pr_confidence = Column(Float, default=0.0)
    explanation = Column(Text, nullable=True)
    
    __table_args__ = (
        PrimaryKeyConstraint('repo_id', 'id'),
    )

class DBMapping(Base):
    __tablename__ = 'mappings'
    
    repo_id = Column(Integer, ForeignKey('repositories.id', ondelete='CASCADE'), nullable=False)
    issue_id = Column(BigInteger, nullable=False)
    file_path = Column(String(1024), nullable=False)
    confidence = Column(Float, nullable=False)
    matched_term = Column(String(255), nullable=False)
    
    __table_args__ = (
        PrimaryKeyConstraint('repo_id', 'issue_id', 'file_path'),
        ForeignKeyConstraint(
            ['repo_id', 'issue_id'],
            ['issues.repo_id', 'issues.id'],
            ondelete='CASCADE'
        ),
    )

class DBMappingFeedback(Base):
    __tablename__ = 'mapping_feedback'
    
    issue_id = Column(BigInteger, nullable=False)
    file_path = Column(String(1024), nullable=False)
    feedback_type = Column(String(10), nullable=False)
    created_at = Column(String(50), nullable=False)
    user_id = Column(BigInteger, ForeignKey('users.id', ondelete='SET NULL'), nullable=True)
    
    __table_args__ = (
        PrimaryKeyConstraint('issue_id', 'file_path'),
    )

class DBExportShareLink(Base):
    __tablename__ = 'export_share_links'
    
    token = Column(String(255), primary_key=True)
    repo_id = Column(Integer, ForeignKey('repositories.id', ondelete='CASCADE'), nullable=False)
    scope = Column(String(50), nullable=False)
    issue_id = Column(BigInteger, nullable=True)
    format = Column(String(10), nullable=False)
    expires_at = Column(String(50), nullable=False)
    created_at = Column(String(50), nullable=False)


class DBUser(Base):
    __tablename__ = 'users'
    
    id = Column(BigInteger, primary_key=True)
    login = Column(String(100), nullable=False)
    avatar_url = Column(String(500), nullable=True)
    name = Column(String(255), nullable=True)
    email = Column(String(255), nullable=True)
    encrypted_access_token = Column(Text, nullable=False)
    created_at = Column(String(50), nullable=False)
    updated_at = Column(String(50), nullable=False)


class DBUserProfile(Base):
    __tablename__ = 'user_profiles'
    
    user_id = Column(BigInteger, ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    languages = Column(Text, default='[]')  # JSON array
    topics = Column(Text, default='[]')     # JSON array
    manual_languages = Column(Text, default='[]') # JSON array
    manual_topics = Column(Text, default='[]')    # JSON array
    manual_files = Column(Text, default='[]')     # JSON array
    domains = Column(Text, default='[]')          # JSON array: ["web", "ml", "security", ...]
    experience = Column(String(50), default='beginner') # beginner, intermediate, experienced
    goal = Column(String(50), default='gsoc')     # gsoc, learning, portfolio, giving_back
    hours_per_week = Column(String(50), default='5-10') # <5, 5-10, 10-20, 20+
    timeline = Column(String(50), default='3_months') # 3_months, next_year, ongoing
    org_size = Column(String(50), default='any')   # small, large, any
    roles = Column(Text, default='["code"]')      # JSON array: ["code", "docs", ...]
    onboarding_completed = Column(Integer, default=0) # 0 or 1
    created_at = Column(String(50), nullable=False)
    updated_at = Column(String(50), nullable=False)


class DBIssueClaim(Base):
    """Tracks which user has claimed which issue (Phase 6 contributor workflow)."""
    __tablename__ = 'issue_claims'
    
    issue_id = Column(BigInteger, nullable=False)
    user_id  = Column(BigInteger, ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    repo_id  = Column(Integer, ForeignKey('repositories.id', ondelete='CASCADE'), nullable=False)
    claimed_at = Column(String(50), nullable=False)
    
    __table_args__ = (
        PrimaryKeyConstraint('issue_id', 'user_id'),
    )


class DBIssueDifficultyFeedback(Base):
    """Stores user feedback on issue difficulty rating."""
    __tablename__ = 'issue_difficulty_feedback'

    id = Column(Integer, primary_key=True, autoincrement=True)
    issue_id = Column(BigInteger, nullable=False)
    user_id = Column(BigInteger, ForeignKey('users.id', ondelete='SET NULL'), nullable=True)
    suggested_level = Column(String(20), nullable=False)
    created_at = Column(String(50), nullable=False)


class DBUserRepoHistory(Base):
    """Tracks repository search and load history for authenticated users."""
    __tablename__ = 'user_repo_history'

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(BigInteger, ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    repo_url = Column(String(512), nullable=False)
    owner = Column(String(255), nullable=False)
    repo = Column(String(255), nullable=False)
    loaded_at = Column(String(50), nullable=False)
    files_count = Column(Integer, nullable=True)
    issues_count = Column(Integer, nullable=True)

    __table_args__ = (
        UniqueConstraint('user_id', 'repo_url', name='uq_user_repo_history'),
    )


class DBUserPreference(Base):
    """Stores UI, visualization and filter preferences for authenticated users."""
    __tablename__ = 'user_preferences'

    user_id = Column(BigInteger, ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    preferences = Column(Text, default='{}')  # JSON string
    updated_at = Column(String(50), nullable=False)


# ── SQLite Compatibility Wrappers for PostgreSQL ──

class PostgresRow(dict):
    """Dictionary subclass simulating sqlite3.Row for dict-like and property access."""
    def __getattr__(self, name):
        try:
            return self[name]
        except KeyError:
            raise AttributeError(f"'PostgresRow' object has no attribute '{name}'")

class PostgresCursor:
    def __init__(self, session):
        self._session = session
        self._lastrowid = None
        self._rows = []
        self._index = 0

    @property
    def lastrowid(self):
        return self._lastrowid

    def execute(self, sql, params=None):
        sql_clean, param_dict = convert_sql_and_params(sql, params)
        is_insert_repo = "insert into repositories" in sql.lower()
        if is_insert_repo and "returning" not in sql_clean.lower():
            sql_clean += " RETURNING id"

        result = self._session.execute(text(sql_clean), param_dict)
        
        # Capture rows if result returns them
        if result.returns_rows:
            self._rows = list(result)
        else:
            self._rows = []
            
        self._index = 0
        
        if is_insert_repo and self._rows:
            self._lastrowid = self._rows[0][0]
        else:
            self._lastrowid = None
            
        return self

    def executemany(self, sql, seq_of_params):
        if not seq_of_params:
            return self

        sample_params = seq_of_params[0]
        if not isinstance(sample_params, (list, tuple)):
            sample_params = (sample_params,)

        sql_clean, _ = convert_sql_and_params(sql, sample_params)

        num_params = len(sample_params)
        param_dicts = []
        for params in seq_of_params:
            if not isinstance(params, (list, tuple)):
                params = (params,)
            p_dict = {f"p_{i}": params[i] for i in range(min(len(params), num_params))}
            param_dicts.append(p_dict)

        self._session.execute(text(sql_clean), param_dicts)
        self._rows = []
        self._index = 0
        self._lastrowid = None
        return self

    def fetchone(self):
        if self._index < len(self._rows):
            row = self._rows[self._index]
            self._index += 1
            return PostgresRow(row._mapping)
        return None

    def fetchall(self):
        res = [PostgresRow(row._mapping) for row in self._rows[self._index:]]
        self._index = len(self._rows)
        return res

class PostgresConnectionWrapper:
    def __init__(self, session):
        self._session = session

    def cursor(self):
        return PostgresCursor(self._session)

    def execute(self, sql, params=None):
        cursor = PostgresCursor(self._session)
        cursor.execute(sql, params)
        return cursor

    def executemany(self, sql, seq_of_params):
        cursor = PostgresCursor(self._session)
        cursor.executemany(sql, seq_of_params)
        return cursor

    def commit(self):
        self._session.commit()

    def rollback(self):
        self._session.rollback()

    def close(self):
        self._session.close()

def convert_sql_and_params(sql: str, params: tuple):
    # Convert '?' placeholders to ':p_0', ':p_1' ... and map to a dictionary
    count = 0
    new_sql = ""
    param_dict = {}
    
    if params is not None:
        if not isinstance(params, (list, tuple)):
            params = (params,)
            
        parts = sql.split('?')
        for i in range(len(parts) - 1):
            param_name = f"p_{count}"
            new_sql += parts[i] + f":{param_name}"
            if count < len(params):
                param_dict[param_name] = params[count]
            count += 1
        new_sql += parts[-1]
    else:
        new_sql = sql

    # Translate SQLite conflict clauses to Postgres standard syntax
    if "insert or ignore into" in new_sql.lower():
        new_sql = re.sub(r'(?i)insert\s+or\s+ignore\s+into', 'INSERT INTO', new_sql)
        if "on conflict" not in new_sql.lower():
            new_sql += " ON CONFLICT DO NOTHING"
            
    return new_sql, param_dict

@contextmanager
def get_db_connection():
    """Provides a thread-safe connection context manager wrapping a PostgreSQL session."""
    session = SessionLocal()
    wrapper = PostgresConnectionWrapper(session)
    try:
        yield wrapper
        session.commit()
    except Exception as e:
        session.rollback()
        raise e
    finally:
        session.close()

def init_db():
    """Initializes the database schema by generating the PostgreSQL tables."""
    Base.metadata.create_all(bind=engine)
    try:
        with engine.begin() as conn:
            migration_sqls = [
                "ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS domains TEXT DEFAULT '[]'",
                "ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS experience VARCHAR(50) DEFAULT 'beginner'",
                "ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS goal VARCHAR(50) DEFAULT 'gsoc'",
                "ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS hours_per_week VARCHAR(50) DEFAULT '5-10'",
                "ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS timeline VARCHAR(50) DEFAULT '3_months'",
                "ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS org_size VARCHAR(50) DEFAULT 'any'",
                "ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS roles TEXT DEFAULT '[\"code\"]'",
                "ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS onboarding_completed INTEGER DEFAULT 0",
            ]
            for sql in migration_sqls:
                conn.execute(text(sql))
    except Exception as e:
        logger.warning(f"user_profiles column migration check: {e}")
    logger.info("PostgreSQL database tables initialized.")
