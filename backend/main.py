import logging
from typing import Optional
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException
from pydantic import BaseModel

from backend.config import settings
from backend.db import init_db, get_db_connection
from backend.models import Repository
from backend.services.ingestion import ingest_repository
from backend.services.discovery import search_repositories
from backend.clients.github import GitHubClientError, GitHubRateLimitError
from backend.services.mapper import run_mapping_for_repo, get_issues_with_mappings
from backend.security.rate_limit import RateLimitMiddleware
from backend.security.headers import SecurityHeadersMiddleware

# Configure server-side logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger("meridian")

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Initialize the SQLite database schema on startup
    logger.info("Initializing database...")
    try:
        init_db()
        logger.info("Database initialized successfully.")
    except Exception as e:
        logger.error(f"Failed to initialize database: {e}", exc_info=True)
        raise e
    yield

app = FastAPI(
    title="Meridian API",
    description="Backend for Cartogram/Meridian repo visualization and issue analysis",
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

class ExplainIssueRequest(BaseModel):
    repo_id: Optional[int] = None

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

@app.post("/api/repos", response_model=Repository)
def ingest_repo_endpoint(payload: RepoIngestRequest):
    """
    Endpoint to trigger repository ingestion and caching.
    Supports force_refresh to fetch again from GitHub.
    Once ingested, automatically builds the dependency graph.
    """
    logger.info(f"Received request to ingest repository: {payload.url}")
    repo = ingest_repository(payload.url, force_refresh=payload.force_refresh)
    
    # Auto build dependency graph on ingestion
    try:
        from backend.services.graph_builder import build_dependency_graph
        build_dependency_graph(repo.id)
    except Exception as e:
        logger.error(f"Failed to build dependency graph for repo {repo.id}: {e}", exc_info=True)

    # Auto run issue→file mapping after graph build
    try:
        run_mapping_for_repo(repo.id)
    except Exception as e:
        logger.error(f"Failed to run issue mapping for repo {repo.id}: {e}", exc_info=True)

    # Auto compute signals after mappings exist
    try:
        from backend.services.signals import compute_and_persist_signals
        compute_and_persist_signals(repo.id)
    except Exception as e:
        logger.error(f"Failed to compute issue signals for repo {repo.id}: {e}", exc_info=True)
        
    return repo

@app.get("/api/repos/{id}/graph")
def get_repo_graph_endpoint(id: int):
    """
    Returns the dependency graph (nodes and edges) for a given repository.
    """
    logger.info(f"Received request for repository graph (ID: {id})")
    
    with get_db_connection() as conn:
        # Check if repo exists
        repo = conn.execute("SELECT id FROM repositories WHERE id = ?", (id,)).fetchone()
        if not repo:
            raise HTTPException(status_code=404, detail="Repository not found")
            
        # Fetch file nodes
        file_rows = conn.execute(
            "SELECT path, module, language, centrality, open_issue_count FROM files WHERE repo_id = ?",
            (id,)
        ).fetchall()
        
        # Fetch edges
        edge_rows = conn.execute(
            "SELECT source, target, type FROM edges WHERE repo_id = ?",
            (id,)
        ).fetchall()
        
    nodes = [dict(row) for row in file_rows]
    edges = [dict(row) for row in edge_rows]
    
    return {"nodes": nodes, "edges": edges}

@app.get("/api/repos/{id}/issues")
def get_repo_issues_endpoint(id: int):
    """
    Returns all open issues for a repository, including difficulty classification,
    first-PR confidence, staleness, and issue→file mappings with matched_terms.
    """
    logger.info(f"Received request for repository issues (ID: {id})")

    with get_db_connection() as conn:
        repo = conn.execute("SELECT id FROM repositories WHERE id = ?", (id,)).fetchone()
        if not repo:
            raise HTTPException(status_code=404, detail="Repository not found")

    return get_issues_with_mappings(id)

@app.post("/api/mappings/{issue_id}/feedback")
def submit_mapping_feedback_endpoint(issue_id: int, payload: MappingFeedbackRequest):
    """
    Stores thumbs-up/thumbs-down feedback on an issue→file mapping.
    Feedback is persisted for future ML training (PRD §5.5).
    """
    if payload.feedback_type not in ("up", "down"):
        raise HTTPException(status_code=400, detail="feedback_type must be 'up' or 'down'")

    from datetime import datetime, timezone
    now = datetime.now(timezone.utc).isoformat()

    with get_db_connection() as conn:
        conn.execute(
            """
            INSERT INTO mapping_feedback (issue_id, file_path, feedback_type, created_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(issue_id, file_path) DO UPDATE SET
                feedback_type = excluded.feedback_type,
                created_at = excluded.created_at
            """,
            (issue_id, payload.file_path, payload.feedback_type, now)
        )

    logger.info(f"Mapping feedback recorded: issue={issue_id}, file={payload.file_path}, type={payload.feedback_type}")
    return {"status": "ok", "issue_id": issue_id, "file_path": payload.file_path, "feedback_type": payload.feedback_type}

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
    explanation = explain_issue(issue_id, repo_id)
    if not explanation:
        raise HTTPException(status_code=503, detail="Explanation is unavailable")
    return {"issue_id": issue_id, "repo_id": repo_id, "explanation": explanation}

@app.get("/api/repos/{id}/health")
def get_repo_health_endpoint(id: int):
    """
    Returns repository guideline checklist, guidelines files presence, and responsiveness signals.
    """
    logger.info(f"Received request for repository health signals (ID: {id})")
    
    with get_db_connection() as conn:
        # Check if repo exists
        repo = conn.execute("SELECT id, setup_hint, median_first_response_hours, merge_rate FROM repositories WHERE id = ?", (id,)).fetchone()
        if not repo:
            raise HTTPException(status_code=404, detail="Repository not found")
            
    # Extract guidelines checklist
    from backend.services.guidelines import extract_checklist
    checklist_data = extract_checklist(id)
    
    # Return guidelines + health signals (responsiveness is currently in DB, defaults to null)
    return {
        "guidelines": checklist_data["guidelines"],
        "files_present": checklist_data["files_present"],
        "responsiveness": {
            "median_first_response_hours": repo["median_first_response_hours"],
            "merge_rate": repo["merge_rate"]
        },
        "setup_hint": repo["setup_hint"] or ""
    }

@app.get("/api/discover")
def discover_repos_endpoint(
    language: Optional[str] = None,
    topic: Optional[str] = None,
    min_good_first: int = 0,
    activity: Optional[str] = None,
    size: Optional[str] = None
):
    """
    Endpoint to discover beginner-friendly repositories matching stack criteria.
    """
    logger.info("Received request for repository discovery")
    return search_repositories(
        language=language,
        topic=topic,
        min_good_first=min_good_first,
        activity=activity,
        size=size
    )

@app.get("/api/repos/{id}/export")
def export_repo_endpoint(
    id: int,
    scope: str = "repo",
    issue_id: Optional[int] = None,
    format: str = "json",
    share: bool = False
):
    """
    Exports repository or single-issue context as AI-consumable JSON or Markdown.
    """
    if format not in ("json", "md"):
        raise HTTPException(status_code=400, detail="format must be 'json' or 'md'")

    from backend.services.exporter import build_export_payload, create_share_link, render_export_markdown

    try:
        payload = build_export_payload(id, scope=scope, issue_id=issue_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if share:
        share_data = create_share_link(id, scope, issue_id, format)
        payload["share_link"] = {
            "token": share_data["token"],
            "expires_at": share_data["expires_at"],
            "url": f"/api/exports/{share_data['token']}",
        }

    if format == "md":
        return PlainTextResponse(render_export_markdown(payload), media_type="text/markdown")
    return payload

@app.get("/api/exports/{token}")
def get_shared_export_endpoint(token: str):
    """
    Resolves an expiring, read-only AI export share token.
    """
    from backend.services.exporter import load_share_link, render_export_markdown

    try:
        data = load_share_link(token)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))

    if data["format"] == "md":
        return PlainTextResponse(render_export_markdown(data["payload"]), media_type="text/markdown")
    return data["payload"]
