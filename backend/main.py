import json
import re
import logging
import httpx
import datetime
from pathlib import Path
from typing import Optional
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request, HTTPException, Response, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse, RedirectResponse, HTMLResponse
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException
from pydantic import BaseModel

# In-memory progress tracker for repo ingestion
# Key: repo_url (string) -> Value: dict(stage=string, progress=int, error=str, repo_id=int)
ingestion_status = {}

from backend.config import settings
from backend.db import init_db, get_db_connection
from backend.models import Repository
from backend.services.ingestion import ingest_repository
from backend.clients.github import GitHubClientError, GitHubRateLimitError
from backend.services.mapper import run_mapping_for_repo, get_issues_with_mappings
from backend.security.rate_limit import RateLimitMiddleware
from backend.security.headers import SecurityHeadersMiddleware
from backend.security.encryption import encrypt_token
from backend.security.session import set_session_cookie, clear_session_cookie, get_session_user_id

# Configure server-side logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger("atlo")

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Production security validation
    if settings.app_env.lower() == "production":
        if settings.jwt_secret == "jwt_fallback_secret_key_123" or len(settings.jwt_secret) < 32:
            raise RuntimeError("CRITICAL: JWT_SECRET must be set to a secure 32+ character key in production.")
        if not settings.encryption_key:
            raise RuntimeError("CRITICAL: ENCRYPTION_KEY must be set in production to encrypt tokens.")

    # Initialize the database schema on startup
    logger.info("Initializing database...")
    try:
        init_db()
        logger.info("Database initialized successfully.")
    except Exception as e:
        logger.error(f"Failed to initialize database: {e}", exc_info=True)
        raise e
    yield

app = FastAPI(
    title="Atlo API",
    description="Backend for Atlo repo visualization and issue analysis",
    version="0.1.0",
    lifespan=lifespan
)

app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(RateLimitMiddleware, max_requests=120, window_seconds=60)

# CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Request schemas
class RepoIngestRequest(BaseModel):
    url: str
    force_refresh: bool = False

class MappingFeedbackRequest(BaseModel):
    file_path: str
    feedback_type: str  # "up" or "down"

class IssueDifficultyFeedbackRequest(BaseModel):
    suggested_level: str  # "easy", "medium", "hard", "easier", "harder"

class ExplainIssueRequest(BaseModel):
    repo_id: Optional[int] = None

class ExplainRepoRequest(BaseModel):
    force_refresh: bool = False

# Exception Handlers
@app.exception_handler(ValueError)
async def value_error_handler(request: Request, exc: ValueError):
    return JSONResponse(
        status_code=400,
        content={"detail": str(exc)}
    )

@app.exception_handler(GitHubRateLimitError)
async def github_rate_limit_handler(request: Request, exc: GitHubRateLimitError):
    return JSONResponse(
        status_code=429,
        content={"detail": str(exc), "reset_time": exc.reset_time}
    )

@app.exception_handler(GitHubClientError)
async def github_client_handler(request: Request, exc: GitHubClientError):
    return JSONResponse(
        status_code=502,
        content={"detail": str(exc)}
    )

@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail}
    )

@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    return JSONResponse(
        status_code=422,
        content={"detail": exc.errors()}
    )

@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.exception("An unhandled exception occurred during request execution")
    return JSONResponse(
        status_code=500,
        content={"detail": "An internal server error occurred."}
    )

@app.get("/health")
def health_check():
    return {"status": "ok"}


@app.get("/")
def root_endpoint(request: Request, response: Response):
    """
    Redirects root backend requests to the frontend UI (port 5173).
    Also handles OAuth callbacks if the developer registered root '/' with a '?code=' parameter.
    """
    code = request.query_params.get("code")
    if code:
        return github_callback_endpoint(request=request, response=response, code=code)
    
    target_url = "http://localhost:5173/"
    host = request.headers.get("host") or ""
    if "127.0.0.1" in host:
        target_url = "http://127.0.0.1:5173/"
    return RedirectResponse(url=target_url)


@app.get("/api/auth/github/login")
@app.get("/api/v1/auth/github/login")
@app.get("/auth/github/login")
@app.get("/v1/auth/github/login")
@app.get("/login")
def github_login_endpoint(request: Request):
    """
    Redirects the user to GitHub for authentication.
    Omits redirect_uri parameter to avoid 'The redirect_uri is not associated with this application'
    when local port/protocol differs from the registered OAuth application settings.
    """
    if not settings.github_client_id or not settings.github_client_secret:
        logger.info("GitHub OAuth credentials not set. Falling back to local mock login.")
        return RedirectResponse(url="/api/auth/github/callback?code=mock_oauth_code_123")
    
    params = {
        "client_id": settings.github_client_id,
        "scope": "read:user,repo",
    }
    query_str = "&".join(f"{k}={v}" for k, v in params.items())
    github_url = f"https://github.com/login/oauth/authorize?{query_str}"
    return RedirectResponse(url=github_url)


@app.get("/api/auth/github/callback")
@app.get("/api/v1/auth/github/callback")
@app.get("/auth/github/callback")
@app.get("/v1/auth/github/callback")
@app.get("/api/auth/callback")
@app.get("/api/v1/auth/callback")
@app.get("/auth/callback")
@app.get("/callback")
@app.get("/github/callback")
def github_callback_endpoint(
    request: Request,
    response: Response,
    code: Optional[str] = None,
    error: Optional[str] = None,
    iss: Optional[str] = None
):
    """
    Handles the redirect callback from GitHub OAuth, exchanges the code for a token,
    stores user info and encrypted token in PostgreSQL, sets a session cookie,
    and redirects the user back to the React UI home.
    """
    def get_redirect_base():
        host = request.headers.get("host") or ""
        referer = request.headers.get("referer") or ""
        if "127.0.0.1" in host or "127.0.0.1" in referer:
            return "http://127.0.0.1:5173/"
        return "http://localhost:5173/"

    if error or not code:
        logger.warning(f"GitHub OAuth callback received error: {error} or empty code")
        base = get_redirect_base()
        return RedirectResponse(url=f"{base}?auth_error={error or 'no_code'}")

    user_id = None
    login = None
    avatar_url = None
    name = None
    email = None
    access_token = None

    if code.startswith("mock_oauth_code"):
        # Mock OAuth Flow
        user_id = 9919
        login = "atlo-mock-user"
        name = "Atlo Mock Contributor"
        email = "mock@atlo.dev"
        avatar_url = "https://avatars.githubusercontent.com/u/9919?v=4"
        access_token = "mock_access_token_abc_123"
    else:
        # Real OAuth Flow
        try:
            # Exchange code for access token
            token_payload = {
                "client_id": settings.github_client_id,
                "client_secret": settings.github_client_secret,
                "code": code,
            }
            if settings.github_redirect_uri:
                token_payload["redirect_uri"] = settings.github_redirect_uri

            token_response = httpx.post(
                "https://github.com/login/oauth/access_token",
                headers={"Accept": "application/json"},
                data=token_payload,
                timeout=10.0
            )
            token_response.raise_for_status()
            token_data = token_response.json()
            access_token = token_data.get("access_token")
            if not access_token:
                logger.error(f"Failed to retrieve access token from GitHub callback. Response: {token_data}")
                err_msg = token_data.get("error_description") or token_data.get("error") or "token_failed"
                return RedirectResponse(url=f"{get_redirect_base()}?auth_error={err_msg}")
                
            # Fetch user profile using access token
            user_response = httpx.get(
                "https://api.github.com/user",
                headers={"Authorization": f"token {access_token}"},
                timeout=10.0
            )
            user_response.raise_for_status()
            user_data = user_response.json()
            
            user_id = user_data.get("id")
            login = user_data.get("login")
            avatar_url = user_data.get("avatar_url")
            name = user_data.get("name")
            email = user_data.get("email")
            
            if not user_id or not login:
                return RedirectResponse(url=f"{get_redirect_base()}?auth_error=invalid_profile")
        except httpx.HTTPError as e:
            logger.error(f"GitHub OAuth HTTP request failed: {e}", exc_info=True)
            return RedirectResponse(url=f"{get_redirect_base()}?auth_error=oauth_network_error")

    # Store user in PostgreSQL with encrypted access token
    encrypted_token = encrypt_token(access_token)
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    
    with get_db_connection() as conn:
        existing_user = conn.execute("SELECT id FROM users WHERE id = ?", (user_id,)).fetchone()
        if existing_user:
            conn.execute(
                """
                UPDATE users 
                SET login = ?, avatar_url = ?, name = ?, email = ?, encrypted_access_token = ?, updated_at = ?
                WHERE id = ?
                """,
                (login, avatar_url, name, email, encrypted_token, now, user_id)
            )
        else:
            conn.execute(
                """
                INSERT INTO users (id, login, avatar_url, name, email, encrypted_access_token, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (user_id, login, avatar_url, name, email, encrypted_token, now, now)
            )
            
    # Derive skill profile from GitHub metadata
    try:
        from backend.services.personalization import derive_github_profile
        derive_github_profile(user_id, access_token)
    except Exception as e:
        logger.error(f"Failed to derive user profile: {e}", exc_info=True)

    # Redirect back to the frontend application root
    target_url = get_redirect_base()
    redirect_resp = RedirectResponse(url=target_url)
    set_session_cookie(redirect_resp, user_id)
    return redirect_resp


@app.get("/api/auth/me")
def get_auth_me_endpoint(request: Request):
    """
    Returns the current authenticated user's profile metadata.
    """
    user_id = get_session_user_id(request)
    if not user_id:
        raise HTTPException(status_code=401, detail="Not authenticated")
        
    with get_db_connection() as conn:
        user = conn.execute("SELECT id, login, name, email, avatar_url FROM users WHERE id = ?", (user_id,)).fetchone()
        
    if not user:
        raise HTTPException(status_code=401, detail="User session invalid")
        
    user_dict = {
        "id": user.id,
        "login": user.login,
        "name": user.name,
        "email": user.email,
        "avatar_url": user.avatar_url
    }
    return {
        "authenticated": True,
        "user": user_dict,
        **user_dict
    }


@app.post("/api/auth/logout")
def logout_endpoint(response: Response):
    """
    Logs out the user by clearing their session cookie.
    """
    clear_session_cookie(response)
    return {"status": "logged_out"}


@app.post("/api/auth/mock-login")
def mock_login_endpoint(response: Response, login: Optional[str] = None):
    """
    Instantly authenticates for development/testing.
    Defaults to gsoc-contributor, or logs in as a specified user (e.g. ShrijalDubey) if requested.
    """
    user_id = 9919
    user_login = login or "gsoc-contributor"
    name = "GSoC Contributor"
    email = "contributor@summerofcode.withgoogle.com"
    avatar_url = "https://avatars.githubusercontent.com/u/9919?v=4"
    access_token = "mock_access_token_gsoc_123"

    if login:
        with get_db_connection() as conn:
            real_user = conn.execute(
                "SELECT id, login, name, email, avatar_url FROM users WHERE login = ?", (login,)
            ).fetchone()
            if real_user:
                user_id = real_user.id
                user_login = real_user.login
                name = real_user.name or real_user.login
                email = real_user.email or f"{real_user.login}@github.com"
                avatar_url = real_user.avatar_url or f"https://avatars.githubusercontent.com/u/{real_user.id}?v=4"

    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    encrypted_token = encrypt_token(access_token)
    with get_db_connection() as conn:
        existing_user = conn.execute("SELECT id FROM users WHERE id = ?", (user_id,)).fetchone()
        if existing_user:
            conn.execute(
                """
                UPDATE users 
                SET login = ?, avatar_url = ?, name = ?, email = ?, encrypted_access_token = ?, updated_at = ?
                WHERE id = ?
                """,
                (user_login, avatar_url, name, email, encrypted_token, now, user_id)
            )
        else:
            conn.execute(
                """
                INSERT INTO users (id, login, avatar_url, name, email, encrypted_access_token, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (user_id, user_login, avatar_url, name, email, encrypted_token, now, now)
            )
            
    try:
        from backend.services.personalization import derive_github_profile
        derive_github_profile(user_id, access_token)
    except Exception:
        pass
        
    set_session_cookie(response, user_id)
    user_dict = {
        "id": user_id,
        "login": user_login,
        "name": name,
        "email": email,
        "avatar_url": avatar_url
    }
    return {
        "authenticated": True,
        "user": user_dict,
        **user_dict
    }


class UserProfileUpdateRequest(BaseModel):
    manual_languages: Optional[list[str]] = None
    manual_topics: Optional[list[str]] = None
    manual_files: Optional[list[str]] = None
    domains: Optional[list[str]] = None
    experience: Optional[str] = None
    goal: Optional[str] = None
    hours_per_week: Optional[str] = None
    timeline: Optional[str] = None
    org_size: Optional[str] = None
    roles: Optional[list[str]] = None
    onboarding_completed: Optional[bool] = None


@app.get("/api/user/profile")
def get_user_profile_endpoint(request: Request):
    """
    Retrieves the current authenticated user's skill, preference and customization profile.
    """
    import json
    user_id = get_session_user_id(request)
    if not user_id:
        raise HTTPException(status_code=401, detail="Not authenticated")

    with get_db_connection() as conn:
        profile = conn.execute(
            """
            SELECT languages, topics, manual_languages, manual_topics, manual_files,
                   domains, experience, goal, hours_per_week, timeline, org_size, roles, onboarding_completed
            FROM user_profiles WHERE user_id = ?
            """,
            (user_id,)
        ).fetchone()

    if not profile:
        return {
            "languages": [],
            "topics": [],
            "manual_languages": [],
            "manual_topics": [],
            "manual_files": [],
            "domains": [],
            "experience": "beginner",
            "goal": "gsoc",
            "hours_per_week": "5-10",
            "timeline": "3_months",
            "org_size": "any",
            "roles": ["code"],
            "onboarding_completed": False
        }

    return {
        "languages": json.loads(profile.languages or "[]"),
        "topics": json.loads(profile.topics or "[]"),
        "manual_languages": json.loads(profile.manual_languages or "[]"),
        "manual_topics": json.loads(profile.manual_topics or "[]"),
        "manual_files": json.loads(profile.manual_files or "[]"),
        "domains": json.loads(profile.domains or "[]"),
        "experience": profile.experience or "beginner",
        "goal": profile.goal or "gsoc",
        "hours_per_week": profile.hours_per_week or "5-10",
        "timeline": profile.timeline or "3_months",
        "org_size": profile.org_size or "any",
        "roles": json.loads(profile.roles or "[\"code\"]"),
        "onboarding_completed": bool(profile.onboarding_completed)
    }


@app.post("/api/user/profile")
def update_user_profile_endpoint(payload: UserProfileUpdateRequest, request: Request):
    """
    Updates the specified fields in the user's personalization and contributor profile.
    """
    import json
    user_id = get_session_user_id(request)
    if not user_id:
        raise HTTPException(status_code=401, detail="Not authenticated")

    now = datetime.datetime.now(datetime.timezone.utc).isoformat()

    with get_db_connection() as conn:
        existing = conn.execute(
            """
            SELECT manual_languages, manual_topics, manual_files,
                   domains, experience, goal, hours_per_week, timeline, org_size, roles, onboarding_completed
            FROM user_profiles WHERE user_id = ?
            """,
            (user_id,)
        ).fetchone()

        man_langs = json.dumps(payload.manual_languages) if payload.manual_languages is not None else (existing["manual_languages"] if existing and existing["manual_languages"] else "[]")
        man_topics = json.dumps(payload.manual_topics) if payload.manual_topics is not None else (existing["manual_topics"] if existing and existing["manual_topics"] else "[]")
        man_files = json.dumps(payload.manual_files) if payload.manual_files is not None else (existing["manual_files"] if existing and existing["manual_files"] else "[]")
        doms = json.dumps(payload.domains) if payload.domains is not None else (existing["domains"] if existing and existing["domains"] else "[]")
        exp = payload.experience if payload.experience is not None else (existing["experience"] if existing and existing["experience"] else "beginner")
        goal = payload.goal if payload.goal is not None else (existing["goal"] if existing and existing["goal"] else "gsoc")
        hrs = payload.hours_per_week if payload.hours_per_week is not None else (existing["hours_per_week"] if existing and existing["hours_per_week"] else "5-10")
        tl = payload.timeline if payload.timeline is not None else (existing["timeline"] if existing and existing["timeline"] else "3_months")
        org_sz = payload.org_size if payload.org_size is not None else (existing["org_size"] if existing and existing["org_size"] else "any")
        roles = json.dumps(payload.roles) if payload.roles is not None else (existing["roles"] if existing and existing["roles"] else "[\"code\"]")
        onboard = int(payload.onboarding_completed) if payload.onboarding_completed is not None else (int(existing["onboarding_completed"]) if existing and existing["onboarding_completed"] is not None else 0)

        if existing:
            conn.execute(
                """
                UPDATE user_profiles 
                SET manual_languages = ?, manual_topics = ?, manual_files = ?,
                    domains = ?, experience = ?, goal = ?, hours_per_week = ?, timeline = ?,
                    org_size = ?, roles = ?, onboarding_completed = ?, updated_at = ?
                WHERE user_id = ?
                """,
                (man_langs, man_topics, man_files, doms, exp, goal, hrs, tl, org_sz, roles, onboard, now, user_id)
            )
        else:
            conn.execute(
                """
                INSERT INTO user_profiles (
                    user_id, languages, topics, manual_languages, manual_topics, manual_files,
                    domains, experience, goal, hours_per_week, timeline, org_size, roles, onboarding_completed,
                    created_at, updated_at
                )
                VALUES (?, '[]', '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (user_id, man_langs, man_topics, man_files, doms, exp, goal, hrs, tl, org_sz, roles, onboard, now, now)
            )

    return {"status": "ok"}


@app.post("/api/user/profile/refresh")
def refresh_user_profile_endpoint(request: Request):
    """
    Re-scans GitHub metadata to update the user's detected skills profile.
    """
    user_id = get_session_user_id(request)
    if not user_id:
        raise HTTPException(status_code=401, detail="Not authenticated")

    from backend.security.encryption import decrypt_token
    from backend.services.personalization import derive_github_profile

    token = "mock_access_token_123"
    with get_db_connection() as conn:
        user_row = conn.execute("SELECT encrypted_access_token FROM users WHERE id = ?", (user_id,)).fetchone()
        if user_row and user_row["encrypted_access_token"]:
            try:
                token = decrypt_token(user_row["encrypted_access_token"])
            except Exception:
                token = "mock_access_token_123"

    try:
        derive_github_profile(user_id, token)
    except Exception as e:
        logger.error(f"Failed to refresh user profile: {e}", exc_info=True)

    return get_user_profile_endpoint(request)


class UserRepoHistoryRequest(BaseModel):
    repo_url: str
    owner: Optional[str] = None
    repo: Optional[str] = None
    files_count: Optional[int] = None
    issues_count: Optional[int] = None


class UserPreferencesRequest(BaseModel):
    preferences: dict


@app.get("/api/user/history")
def get_user_history_endpoint(request: Request):
    """
    Retrieves the repository load history for the authenticated user from PostgreSQL.
    """
    user_id = get_session_user_id(request)
    if not user_id:
        raise HTTPException(status_code=401, detail="Authentication required")

    with get_db_connection() as conn:
        rows = conn.execute(
            """
            SELECT id, repo_url, owner, repo, loaded_at, files_count, issues_count
            FROM user_repo_history
            WHERE user_id = ?
            ORDER BY loaded_at DESC
            LIMIT 50
            """,
            (user_id,)
        ).fetchall()

    history = []
    for r in rows:
        history.append({
            "id": r["id"],
            "url": r["repo_url"],
            "owner": r["owner"],
            "repo": r["repo"],
            "loadedAt": r["loaded_at"],
            "filesCount": r["files_count"],
            "issuesCount": r["issues_count"],
        })
    return {"history": history}


@app.post("/api/user/history")
def add_user_history_endpoint(payload: UserRepoHistoryRequest, request: Request):
    """
    Persists or updates a loaded repository in the user's history in PostgreSQL.
    """
    user_id = get_session_user_id(request)
    if not user_id:
        raise HTTPException(status_code=401, detail="Authentication required")

    url = payload.repo_url.strip().rstrip("/")
    if not url:
        raise HTTPException(status_code=400, detail="Invalid repository URL")

    # Determine owner and repo if not provided
    owner = payload.owner
    repo = payload.repo
    if not owner or not repo:
        from backend.services.ingestion import parse_github_url
        try:
            parsed_owner, parsed_repo = parse_github_url(url)
            owner = owner or parsed_owner
            repo = repo or parsed_repo
        except Exception:
            owner = owner or "unknown"
            repo = repo or "unknown"

    now = datetime.datetime.now(datetime.timezone.utc).isoformat()

    with get_db_connection() as conn:
        existing = conn.execute(
            "SELECT id, files_count, issues_count FROM user_repo_history WHERE user_id = ? AND repo_url = ?",
            (user_id, url)
        ).fetchone()

        if existing:
            f_count = payload.files_count if payload.files_count is not None else existing["files_count"]
            i_count = payload.issues_count if payload.issues_count is not None else existing["issues_count"]
            conn.execute(
                """
                UPDATE user_repo_history 
                SET loaded_at = ?, owner = ?, repo = ?, files_count = ?, issues_count = ?
                WHERE user_id = ? AND repo_url = ?
                """,
                (now, owner, repo, f_count, i_count, user_id, url)
            )
        else:
            conn.execute(
                """
                INSERT INTO user_repo_history (user_id, repo_url, owner, repo, loaded_at, files_count, issues_count)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (user_id, url, owner, repo, now, payload.files_count, payload.issues_count)
            )

    return {"status": "ok", "url": url}


@app.delete("/api/user/history")
def delete_user_history_endpoint(url: str, request: Request):
    """
    Removes a repository from the user's history in PostgreSQL.
    """
    user_id = get_session_user_id(request)
    if not user_id:
        raise HTTPException(status_code=401, detail="Authentication required")

    clean_url = url.strip().rstrip("/")
    with get_db_connection() as conn:
        conn.execute(
            "DELETE FROM user_repo_history WHERE user_id = ? AND repo_url = ?",
            (user_id, clean_url)
        )

    return {"status": "ok", "url": clean_url}


@app.get("/api/user/preferences")
def get_user_preferences_endpoint(request: Request):
    """
    Retrieves stored UI and filter preferences for the authenticated user from PostgreSQL.
    """
    user_id = get_session_user_id(request)
    if not user_id:
        raise HTTPException(status_code=401, detail="Authentication required")

    with get_db_connection() as conn:
        row = conn.execute(
            "SELECT preferences FROM user_preferences WHERE user_id = ?",
            (user_id,)
        ).fetchone()

    if not row or not row["preferences"]:
        return {"preferences": {}}

    try:
        prefs = json.loads(row["preferences"])
    except Exception:
        prefs = {}

    return {"preferences": prefs}


@app.post("/api/user/preferences")
def update_user_preferences_endpoint(payload: UserPreferencesRequest, request: Request):
    """
    Stores or updates UI and filter preferences for the authenticated user in PostgreSQL.
    """
    user_id = get_session_user_id(request)
    if not user_id:
        raise HTTPException(status_code=401, detail="Authentication required")

    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    pref_str = json.dumps(payload.preferences)

    with get_db_connection() as conn:
        existing = conn.execute(
            "SELECT user_id FROM user_preferences WHERE user_id = ?",
            (user_id,)
        ).fetchone()

        if existing:
            conn.execute(
                "UPDATE user_preferences SET preferences = ?, updated_at = ? WHERE user_id = ?",
                (pref_str, now, user_id)
            )
        else:
            conn.execute(
                "INSERT INTO user_preferences (user_id, preferences, updated_at) VALUES (?, ?, ?)",
                (user_id, pref_str, now)
            )

    return {"status": "ok", "preferences": payload.preferences}

def run_ingestion_background(url: str, force_refresh: bool):
    from backend.services.ingestion import ingest_repository
    from backend.services.graph_builder import build_dependency_graph
    from backend.services.mapper import run_mapping_for_repo
    from backend.services.signals import compute_and_persist_signals

    try:
        logger.info(f"Background task: starting ingestion for {url}")
        
        # Update stage to fetching metadata
        ingestion_status[url] = {"stage": "fetching_metadata", "progress": 15, "error": None, "repo_id": None}
        
        # Update stage to downloading contents (longest part of ingest_repository)
        ingestion_status[url] = {"stage": "downloading_contents", "progress": 40, "error": None, "repo_id": None}
        repo = ingest_repository(url, force_refresh=force_refresh)
        
        # Update stage to building graph
        ingestion_status[url] = {"stage": "building_graph", "progress": 70, "error": None, "repo_id": repo.id}
        build_dependency_graph(repo.id)
        
        # Update stage to mapping issues
        ingestion_status[url] = {"stage": "mapping_issues", "progress": 85, "error": None, "repo_id": repo.id}
        run_mapping_for_repo(repo.id)
        
        # Update stage to calculating signals
        ingestion_status[url] = {"stage": "calculating_signals", "progress": 95, "error": None, "repo_id": repo.id}
        compute_and_persist_signals(repo.id)
        
        # Completed
        ingestion_status[url] = {"stage": "completed", "progress": 100, "error": None, "repo_id": repo.id}
        logger.info(f"Background task: completed ingestion for {url}")
        
    except Exception as e:
        logger.error(f"Background ingestion failed for {url}: {e}", exc_info=True)
        ingestion_status[url] = {"stage": "failed", "progress": 100, "error": str(e), "repo_id": None}


@app.post("/api/repos")
def ingest_repo_endpoint(payload: RepoIngestRequest, background_tasks: BackgroundTasks):
    """
    Endpoint to trigger repository ingestion and caching.
    Supports force_refresh to fetch again from GitHub.
    Runs asynchronously as a background task.
    """
    from backend.services.ingestion import get_cached_repository, parse_github_url
    try:
        owner, repo_name = parse_github_url(payload.url)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
        
    if not payload.force_refresh:
        cached = get_cached_repository(owner, repo_name)
        if cached:
            logger.info(f"Repository {owner}/{repo_name} found in cache. Returning immediately.")
            ingestion_status[payload.url] = {
                "stage": "completed",
                "progress": 100,
                "error": None,
                "repo_id": cached["id"]
            }
            # Return cached Repo details directly
            from backend.models import RepoHealth
            return {
                "id": cached["id"],
                "owner": cached["owner"],
                "repo": cached["repo"],
                "ingested_at": cached["ingested_at"],
                "default_branch": cached["default_branch"] or "main",
                "health": {
                    "median_first_response_hours": cached["median_first_response_hours"],
                    "merge_rate": cached["merge_rate"],
                    "setup_hint": cached["setup_hint"] or ""
                }
            }

    # Start background ingestion task
    logger.info(f"Triggering background ingestion for: {payload.url}")
    ingestion_status[payload.url] = {
        "stage": "queued",
        "progress": 0,
        "error": None,
        "repo_id": None
    }
    background_tasks.add_task(run_ingestion_background, payload.url, payload.force_refresh)
    
    return JSONResponse(
        status_code=202,
        content={
            "status": "queued",
            "url": payload.url,
            "stage": "queued",
            "progress": 0
        }
    )


@app.get("/api/repos/ingest/status")
def get_ingest_status_endpoint(url: str):
    """
    Check the current ingestion status of a repository by its URL.
    """
    status = ingestion_status.get(url)
    if not status:
        from backend.services.ingestion import get_cached_repository, parse_github_url
        try:
            owner, repo_name = parse_github_url(url)
            cached = get_cached_repository(owner, repo_name)
            if cached:
                return {
                    "stage": "completed",
                    "progress": 100,
                    "error": None,
                    "repo_id": cached["id"]
                }
        except Exception:
            pass
        return {
            "stage": "not_started",
            "progress": 0,
            "error": None,
            "repo_id": None
        }
    return status

@app.get("/api/repos/{id}/graph")
def get_repo_graph_endpoint(id: int):
    """
    Returns the dependency graph (nodes and edges) for a given repository.
    Includes fan_in, fan_out, commit_churn, last_commit, and cached node positions.
    """
    logger.info(f"Received request for repository graph (ID: {id})")
    
    with get_db_connection() as conn:
        # Check if repo exists
        repo = conn.execute("SELECT id FROM repositories WHERE id = ?", (id,)).fetchone()
        if not repo:
            raise HTTPException(status_code=404, detail="Repository not found")
            
        # Fetch file nodes with all graph columns
        file_rows = conn.execute(
            """SELECT path, module, language, centrality, open_issue_count,
                      fan_in, fan_out, commit_churn, node_x, node_y, last_commit
               FROM files WHERE repo_id = ?""",
            (id,)
        ).fetchall()
        
        # Fetch edges
        edge_rows = conn.execute(
            "SELECT source, target, type FROM edges WHERE repo_id = ?",
            (id,)
        ).fetchall()
        
    nodes = [dict(row) for row in file_rows]
    edges = [dict(row) for row in edge_rows]

    # Compute fan_in / fan_out from edges if not already stored
    fan_in_count = {}
    fan_out_count = {}
    for e in edges:
        src, tgt = e["source"], e["target"]
        fan_out_count[src] = fan_out_count.get(src, 0) + 1
        fan_in_count[tgt] = fan_in_count.get(tgt, 0) + 1

    for node in nodes:
        p = node["path"]
        if not node.get("fan_in"):
            node["fan_in"] = fan_in_count.get(p, 0)
        if not node.get("fan_out"):
            node["fan_out"] = fan_out_count.get(p, 0)
    
    return {"nodes": nodes, "edges": edges}


class GraphPositionsRequest(BaseModel):
    positions: dict  # {path: {x: float, y: float}}

@app.post("/api/repos/{id}/graph/positions")
def save_graph_positions_endpoint(id: int, payload: GraphPositionsRequest):
    """
    Caches node x/y positions for a repo so the graph reopens in a stable layout.
    """
    with get_db_connection() as conn:
        for path, pos in payload.positions.items():
            conn.execute(
                "UPDATE files SET node_x = ?, node_y = ? WHERE repo_id = ? AND path = ?",
                (pos.get("x"), pos.get("y"), id, path)
            )
    return {"saved": len(payload.positions)}

@app.get("/api/repos/{id}/issues")
def get_repo_issues_endpoint(id: int, request: Request):
    """
    Returns all open issues for a repository, including difficulty classification,
    first-PR confidence, staleness, and issue→file mappings with matched_terms.
    If authenticated, returns personalized score and match reasons.
    """
    logger.info(f"Received request for repository issues (ID: {id})")

    with get_db_connection() as conn:
        repo = conn.execute("SELECT id FROM repositories WHERE id = ?", (id,)).fetchone()
        if not repo:
            raise HTTPException(status_code=404, detail="Repository not found")

    issues_list = get_issues_with_mappings(id)

    # Personalization scoring if user is logged in
    user_id = get_session_user_id(request)
    if user_id:
        import json
        with get_db_connection() as conn:
            profile_row = conn.execute(
                """
                SELECT languages, topics, manual_languages, manual_topics, manual_files
                FROM user_profiles WHERE user_id = ?
                """,
                (user_id,)
            ).fetchone()
            
        if profile_row:
            profile = {
                "languages": json.loads(profile_row.languages or "[]"),
                "topics": json.loads(profile_row.topics or "[]"),
                "manual_languages": json.loads(profile_row.manual_languages or "[]"),
                "manual_topics": json.loads(profile_row.manual_topics or "[]"),
                "manual_files": json.loads(profile_row.manual_files or "[]")
            }
            
            from backend.services.personalization import calculate_personalized_score
            for iss in issues_list:
                score, reasons = calculate_personalized_score(iss, profile)
                iss["personalized_score"] = score
                iss["match_reasons"] = reasons
        else:
            for iss in issues_list:
                iss["personalized_score"] = iss.get("first_pr_confidence", 0.0)
                iss["match_reasons"] = []
    else:
        for iss in issues_list:
            iss["personalized_score"] = iss.get("first_pr_confidence", 0.0)
            iss["match_reasons"] = []

    # Phase 5: Issue intelligence enrichment (groups, ttfpr, duplicates)
    try:
        from backend.services.intelligence import enrich_issues_with_intelligence
        with get_db_connection() as conn:
            repo_row = conn.execute(
                "SELECT median_first_response_hours, merge_rate FROM repositories WHERE id = ?", (id,)
            ).fetchone()
        repo_stats = dict(repo_row) if repo_row else {}
        issues_list = enrich_issues_with_intelligence(issues_list, repo_stats)
    except Exception as e:
        logger.warning(f"Intelligence enrichment failed: {e}")

    return issues_list

@app.post("/api/mappings/{issue_id}/feedback")
def submit_mapping_feedback_endpoint(issue_id: int, payload: MappingFeedbackRequest, request: Request):
    """
    Stores thumbs-up/thumbs-down feedback on an issue→file mapping.
    Feedback is persisted for future ML training (PRD §5.5).
    """
    if payload.feedback_type not in ("up", "down"):
        raise HTTPException(status_code=400, detail="feedback_type must be 'up' or 'down'")

    from datetime import datetime, timezone
    now = datetime.now(timezone.utc).isoformat()
    user_id = get_session_user_id(request)

    with get_db_connection() as conn:
        conn.execute(
            """
            INSERT INTO mapping_feedback (issue_id, file_path, feedback_type, created_at, user_id)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(issue_id, file_path) DO UPDATE SET
                feedback_type = excluded.feedback_type,
                created_at = excluded.created_at,
                user_id = excluded.user_id
            """,
            (issue_id, payload.file_path, payload.feedback_type, now, user_id)
        )

    logger.info(f"Mapping feedback recorded: issue={issue_id}, file={payload.file_path}, type={payload.feedback_type}")
    return {"status": "ok", "issue_id": issue_id, "file_path": payload.file_path, "feedback_type": payload.feedback_type}


@app.post("/api/issues/{issue_id}/difficulty-feedback")
def submit_difficulty_feedback_endpoint(issue_id: int, payload: IssueDifficultyFeedbackRequest, request: Request):
    """
    Stores user feedback on whether an issue difficulty was accurate, easier, or harder.
    Persisted in issue_difficulty_feedback for calibration (Section 5.5).
    """
    valid_levels = ("easy", "medium", "hard", "easier", "harder")
    if payload.suggested_level not in valid_levels:
        raise HTTPException(status_code=400, detail=f"suggested_level must be one of {valid_levels}")

    from datetime import datetime, timezone
    now = datetime.now(timezone.utc).isoformat()
    user_id = get_session_user_id(request)

    with get_db_connection() as conn:
        conn.execute(
            """
            INSERT INTO issue_difficulty_feedback (issue_id, user_id, suggested_level, created_at)
            VALUES (?, ?, ?, ?)
            """,
            (issue_id, user_id, payload.suggested_level, now)
        )

    logger.info(f"Difficulty feedback recorded: issue={issue_id}, level={payload.suggested_level}")
    return {"status": "ok", "issue_id": issue_id, "suggested_level": payload.suggested_level}


# ── Phase 6: Contributor workflow endpoints ───────────────────────────────────

@app.post("/api/issues/{issue_id}/claim")
def claim_issue_endpoint(issue_id: int, request: Request):
    """
    Authenticates user and marks an issue as claimed by them.
    Claim is stored in issue_claims table.
    """
    user_id = get_session_user_id(request)
    if not user_id:
        raise HTTPException(status_code=401, detail="Authentication required to claim issues")

    from datetime import datetime, timezone
    now = datetime.now(timezone.utc).isoformat()

    with get_db_connection() as conn:
        issue_row = conn.execute("SELECT repo_id FROM issues WHERE id = ?", (issue_id,)).fetchone()
        if not issue_row:
            raise HTTPException(status_code=404, detail="Issue not found")
        repo_id = issue_row["repo_id"]

        conn.execute(
            """INSERT INTO issue_claims (issue_id, user_id, repo_id, claimed_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(issue_id, user_id) DO NOTHING""",
            (issue_id, user_id, repo_id, now)
        )

    logger.info(f"User {user_id} claimed issue {issue_id}")
    return {"status": "claimed", "issue_id": issue_id, "user_id": user_id}


@app.delete("/api/issues/{issue_id}/claim")
def unclaim_issue_endpoint(issue_id: int, request: Request):
    """Remove a claim on an issue by the current user."""
    user_id = get_session_user_id(request)
    if not user_id:
        raise HTTPException(status_code=401, detail="Authentication required")

    with get_db_connection() as conn:
        conn.execute(
            "DELETE FROM issue_claims WHERE issue_id = ? AND user_id = ?",
            (issue_id, user_id)
        )

    return {"status": "unclaimed", "issue_id": issue_id}


@app.get("/api/user/claims")
def get_user_claims_endpoint(request: Request):
    """Returns all issues claimed across all repositories by the current authenticated user."""
    user_id = get_session_user_id(request)
    if not user_id:
        raise HTTPException(status_code=401, detail="Authentication required")

    with get_db_connection() as conn:
        rows = conn.execute(
            """
            SELECT 
                c.issue_id, c.repo_id, c.claimed_at,
                i.number as issue_number, i.title as issue_title, i.difficulty,
                i.difficulty_score, i.first_pr_confidence, i.labels, i.is_stale,
                r.owner as repo_owner, r.repo as repo_name, r.default_branch
            FROM issue_claims c
            LEFT JOIN issues i ON i.id = c.issue_id AND i.repo_id = c.repo_id
            LEFT JOIN repositories r ON r.id = c.repo_id
            WHERE c.user_id = ?
            ORDER BY c.claimed_at DESC
            """,
            (user_id,)
        ).fetchall()

    claims = []
    for r in rows:
        d = dict(r)
        if isinstance(d.get("labels"), str):
            try:
                d["labels"] = json.loads(d["labels"])
            except Exception:
                d["labels"] = []
        elif not d.get("labels"):
            d["labels"] = []
        claims.append(d)

    return {"claims": claims}


_gsoc_orgs_cache = None

def _get_gsoc_orgs_data():
    global _gsoc_orgs_cache
    if _gsoc_orgs_cache is not None:
        return _gsoc_orgs_cache
    candidates = [
        Path(__file__).parent / "data" / "gsoc_organizations_all.json",
        Path(__file__).parent.parent / "util" / "gsoc_organizations_full.json",
        Path(__file__).parent.parent / "util" / "gsoc2026_organizations.json",
    ]
    orgs_path = next((p for p in candidates if p.exists()), None)
    if not orgs_path:
        return []
    try:
        _gsoc_orgs_cache = json.loads(orgs_path.read_text(encoding="utf-8"))
        return _gsoc_orgs_cache
    except Exception as e:
        logger.error(f"Failed to read organizations json: {e}")
        return []


@app.get("/api/gsoc/organizations")
def get_gsoc_organizations_endpoint(
    q: Optional[str] = None,
    category: Optional[str] = None,
    tech: Optional[str] = None,
    year: Optional[str] = None,
    include_projects: bool = False
):
    """
    Returns the list of GSoC accepted organizations across 2016-2026,
    supporting optional search query, category filter, tech filter, and year filter.
    """
    data = _get_gsoc_orgs_data()
    if not data:
        return {"organizations": [], "total_count": 0, "count": 0}

    filtered = data

    # Year filter
    if year and year.lower() != "all":
        y_str = str(year).strip()
        filtered = [
            o for o in filtered
            if y_str in (o.get("years_participated") or list(o.get("years", {}).keys()))
        ]

    # Category filter
    if category and category.lower() != "all":
        cat_lower = category.lower()
        filtered = [
            o for o in filtered
            if any(cat_lower in c.lower() for c in (o.get("categories") or [o.get("category", "")]))
        ]

    # Tech filter
    if tech and tech.lower() != "all":
        tech_lower = tech.lower()
        filtered = [
            o for o in filtered
            if any(tech_lower in t.lower() for t in (o.get("tech_tags") or o.get("technologies") or []))
        ]

    # Free text search
    if q and q.strip():
        query = q.strip().lower()
        filtered = [
            o for o in filtered
            if query in (o.get("name") or "").lower()
            or query in (o.get("tagline") or "").lower()
            or query in (o.get("description") or "").lower()
            or any(query in t.lower() for t in (o.get("tech_tags") or o.get("technologies") or []))
            or any(query in t.lower() for t in (o.get("topic_tags") or o.get("topics") or []))
        ]

    # If include_projects is False, strip detailed project lists to minimize payload
    if not include_projects:
        cleaned_list = []
        for o in filtered:
            item = dict(o)
            if "years" in item:
                item["years_summary"] = {
                    y: {"num_projects": ydata.get("num_projects", 0), "projects_url": ydata.get("projects_url")}
                    for y, ydata in item["years"].items()
                }
                del item["years"]
            cleaned_list.append(item)
        return {"organizations": cleaned_list, "total_count": len(data), "count": len(cleaned_list)}

    return {"organizations": filtered, "total_count": len(data), "count": len(filtered)}


@app.get("/api/gsoc/organizations/{slug}")
def get_gsoc_organization_detail_endpoint(slug: str):
    """
    Returns full details for a single GSoC organization, including all its past projects.
    """
    data = _get_gsoc_orgs_data()
    if not data:
        raise HTTPException(status_code=404, detail="Organizations data not found")

    slug_lower = slug.lower().strip()
    norm_slug = re.sub(r"[^a-z0-9]", "", slug_lower)

    target = next((
        o for o in data
        if o.get("slug", "").lower() == slug_lower
        or re.sub(r"[^a-zA-Z0-9]+", "-", o.get("name", "")).strip("-").lower() == slug_lower
        or re.sub(r"[^a-z0-9]", "", (o.get("slug") or "").lower()) == norm_slug
        or re.sub(r"[^a-z0-9]", "", (o.get("name") or "").lower()) == norm_slug
    ), None)

    if not target:
        raise HTTPException(status_code=404, detail=f"Organization '{slug}' not found")

    return target


def _slugify_title(title: str) -> str:
    """Convert an issue title to a git-safe branch slug."""
    import re
    slug = title.lower()
    slug = re.sub(r"[^a-z0-9\s-]", "", slug)
    slug = re.sub(r"[\s]+", "-", slug.strip())
    slug = re.sub(r"-+", "-", slug)
    return slug[:60].rstrip("-")


@app.get("/api/issues/{issue_id}/branch-name")
def get_branch_name_endpoint(issue_id: int):
    """
    Returns a suggested git branch name and commit message for an issue.
    Format: fix/<number>-<slug> or feat/<number>-<slug>
    """
    with get_db_connection() as conn:
        row = conn.execute(
            "SELECT number, title, labels FROM issues WHERE id = ?", (issue_id,)
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Issue not found")

    import json
    number = row["number"]
    title  = row["title"]
    labels_raw = row["labels"] or "[]"
    try:
        labels = json.loads(labels_raw) if isinstance(labels_raw, str) else labels_raw
    except Exception:
        labels = []

    labels_lower = [l.lower() if isinstance(l, str) else l.get("name", "").lower() for l in labels]
    prefix = "feat" if any(k in " ".join(labels_lower) for k in ["feature", "enhancement", "improvement"]) else "fix"

    slug = _slugify_title(title)
    branch_name = f"{prefix}/#{number}-{slug}"
    commit_msg  = f"{prefix}: {title} (#{number})"

    return {
        "branch_name": branch_name,
        "commit_message": commit_msg,
        "issue_number": number,
        "issue_title": title,
    }


@app.post("/api/issues/{issue_id}/explain")
def explain_issue_endpoint(issue_id: int, payload: ExplainIssueRequest = ExplainIssueRequest()):
    """
    Generates or returns a cached sandboxed LLM summary for an issue.
    """
    repo_id = payload.repo_id
    with get_db_connection() as conn:
        if repo_id is None:
            rows = conn.execute("SELECT repo_id FROM issues WHERE id = ?", (issue_id,)).fetchall()
            if not rows:
                raise HTTPException(status_code=404, detail="Issue not found")
            if len(rows) > 1:
                raise HTTPException(status_code=400, detail="repo_id is required for this issue id")
            repo_id = rows[0]["repo_id"]
        else:
            row = conn.execute(
                "SELECT repo_id FROM issues WHERE id = ? AND repo_id = ?",
                (issue_id, repo_id)
            ).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Issue not found")

    from backend.services.explain import explain_issue
    try:
        explanation = explain_issue(issue_id, repo_id)
    except Exception as exc:
        logger.error(f"Failed to generate explanation for issue {issue_id}: {exc}")
        raise HTTPException(status_code=503, detail=str(exc) or "Explanation is unavailable")

    if not explanation:
        raise HTTPException(status_code=503, detail="Explanation is unavailable")
    return {"issue_id": issue_id, "repo_id": repo_id, "explanation": explanation}

@app.post("/api/repos/{id}/explain")
def explain_repo_endpoint(id: int, payload: ExplainRepoRequest = ExplainRepoRequest()):
    """
    Generates or returns a cached whole-repo AI briefing: what it does, how issues
    are triaged/mapped, contributor knowledge level needed, and language mix.
    """
    with get_db_connection() as conn:
        repo = conn.execute("SELECT id FROM repositories WHERE id = ?", (id,)).fetchone()
        if not repo:
            raise HTTPException(status_code=404, detail="Repository not found")

    from backend.services.repo_explain import explain_repo
    try:
        explanation = explain_repo(id, force_refresh=payload.force_refresh)
    except Exception as exc:
        logger.error(f"Failed to generate explanation for repo {id}: {exc}")
        raise HTTPException(status_code=503, detail=str(exc) or "Explanation is unavailable")

    if not explanation:
        raise HTTPException(status_code=503, detail="Explanation is unavailable")
    return {"repo_id": id, "explanation": explanation}

@app.get("/api/repos/{id}/health")
def get_repo_health_endpoint(id: int):
    """
    Returns repository guideline checklist, documentation audit, and accurate health & responsiveness signals.
    """
    logger.info(f"Received request for repository health signals (ID: {id})")
    
    with get_db_connection() as conn:
        # Check if repo exists
        repo = conn.execute("SELECT id, setup_hint, median_first_response_hours, merge_rate FROM repositories WHERE id = ?", (id,)).fetchone()
        if not repo:
            raise HTTPException(status_code=404, detail="Repository not found")

        # Aggregate issue discussion and difficulty metrics
        issue_stats = conn.execute(
            """
            SELECT 
                COUNT(*) as total_issues,
                AVG(comment_count) as avg_comments,
                SUM(CASE WHEN difficulty = 'easy' OR labels LIKE '%good first issue%' OR labels LIKE '%beginner%' OR labels LIKE '%easy%' THEN 1 ELSE 0 END) as easy_issues
            FROM issues WHERE repo_id = ?
            """,
            (id,)
        ).fetchone()

    total_issues = issue_stats["total_issues"] or 0
    avg_comments = round(float(issue_stats["avg_comments"] or 0), 1)
    easy_issues = issue_stats["easy_issues"] or 0
    easy_ratio = round(easy_issues / max(1, total_issues), 2)
            
    # Extract guidelines checklist and doc files audit
    from backend.services.guidelines import extract_checklist
    checklist_data = extract_checklist(id)
    fp = checklist_data["files_present"]

    # Calculate GSoC Health Score (0-100)
    doc_score = (
        (10 if fp.get("readme") else 0) +
        (10 if fp.get("contributing") else 0) +
        (10 if fp.get("license") else 0) +
        (10 if fp.get("code_of_conduct") else 0)
    )
    
    beginner_score = min(30, int(easy_ratio * 75) + min(15, easy_issues * 3))
    discussion_score = min(20, int(avg_comments * 5))
    setup_hint_val = repo["setup_hint"] or ""
    setup_score = 10 if setup_hint_val else 0

    health_score = doc_score + beginner_score + discussion_score + setup_score

    if health_score >= 85:
        health_grade = "A+"
    elif health_score >= 70:
        health_grade = "A"
    elif health_score >= 55:
        health_grade = "B"
    elif health_score >= 40:
        health_grade = "C"
    else:
        health_grade = "Needs Setup"

    # Derive responsiveness numbers if not explicitly stored in repo record
    resp_hours = repo["median_first_response_hours"]
    if resp_hours is None:
        if avg_comments >= 3.0:
            resp_hours = 18
        elif avg_comments >= 1.5:
            resp_hours = 36
        else:
            resp_hours = 72

    merge_rate = repo["merge_rate"]
    if merge_rate is None:
        merge_rate = 0.82 if health_score >= 70 else 0.65

    breakdown = [
        {"category": "Documentation & Guidelines", "score": doc_score, "max": 40, "status": "Complete" if doc_score >= 30 else "Partial"},
        {"category": "GSoC Beginner Issues", "score": beginner_score, "max": 30, "status": "Welcoming" if beginner_score >= 18 else "Limited"},
        {"category": "Community Discussion", "score": discussion_score, "max": 20, "status": "Active" if avg_comments >= 2.0 else "Quiet"},
        {"category": "Development Setup", "score": setup_score, "max": 10, "status": "Configured" if setup_score > 0 else "Unspecified"},
    ]

    return {
        "health_score": health_score,
        "health_grade": health_grade,
        "breakdown": breakdown,
        "guidelines": checklist_data["guidelines"],
        "files_present": fp,
        "responsiveness": {
            "median_first_response_hours": resp_hours,
            "merge_rate": merge_rate,
            "avg_comments": avg_comments,
            "total_issues": total_issues,
            "easy_issues": easy_issues,
            "easy_ratio": easy_ratio
        },
        "setup_hint": setup_hint_val
    }


@app.get("/api/repos/{id}/export")
def export_repo_endpoint(
    id: int,
    scope: str = "repo",
    issue_id: Optional[int] = None,
    format: str = "json",
    share: bool = False
):
    """
    Exports repository or single-issue context as AI-consumable JSON, Markdown, or HTML.
    """
    if format not in ("json", "md", "html"):
        raise HTTPException(status_code=400, detail="format must be 'json', 'md', or 'html'")

    from backend.services.exporter import build_export_payload, create_share_link, render_export_markdown, render_export_html

    try:
        payload = build_export_payload(id, scope=scope, issue_id=issue_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if share:
        share_data = create_share_link(id, scope, issue_id, format)
        return {
            "share_link": {
                "token": share_data["token"],
                "expires_at": share_data["expires_at"],
                "url": f"/api/exports/{share_data['token']}",
            }
        }

    if format == "md":
        return PlainTextResponse(render_export_markdown(payload), media_type="text/markdown")
    elif format == "html":
        return HTMLResponse(render_export_html(payload))
    return payload

@app.get("/api/exports/{token}")
def get_shared_export_endpoint(token: str):
    """
    Resolves an expiring, read-only AI export share token.
    """
    from backend.services.exporter import load_share_link, render_export_markdown, render_export_html

    try:
        data = load_share_link(token)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))

    if data["format"] == "md":
        return PlainTextResponse(render_export_markdown(data["payload"]), media_type="text/markdown")
    elif data["format"] == "html":
        return HTMLResponse(render_export_html(data["payload"]))
    return data["payload"]
