"""
GSoC Buddy API — Main FastAPI Application (PRD Section 7 & 7.1).
Wired composition root aggregating modular APIRouters.
"""
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, RedirectResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from backend.clients.github import GitHubClientError, GitHubRateLimitError
from backend.config import settings
from backend.db import init_db
from backend.routers.auth import github_callback_endpoint, router as auth_router
from backend.routers.export import router as export_router
from backend.routers.gsoc import _init_gsoc_cache, router as gsoc_router
from backend.routers.issues import router as issues_router
from backend.routers.repos import router as repos_router
from backend.routers.user import router as user_router
from backend.security.headers import SecurityHeadersMiddleware
from backend.security.rate_limit import RateLimitMiddleware

# Configure server-side logging (PRD 7.1: gsoc_buddy namespace)
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("gsoc_buddy")


@asynccontextmanager
async def lifespan(app: FastAPI):
    # S5: Reject default/weak JWT secrets outside development
    _DEFAULT_SECRET = "jwt_fallback_secret_key_123"
    _is_dev = settings.app_env.lower() == "development"
    if not _is_dev:
        if not settings.jwt_secret or settings.jwt_secret == _DEFAULT_SECRET:
            raise RuntimeError(
                "CRITICAL: JWT_SECRET is empty or uses the default value. "
                "Set a secure 32+ character JWT_SECRET in your environment "
                "(only APP_ENV=development is exempt)."
            )
        if len(settings.jwt_secret) < 32:
            raise RuntimeError(
                "CRITICAL: JWT_SECRET must be at least 32 characters in non-development environments."
            )
        if not settings.encryption_key:
            raise RuntimeError("CRITICAL: ENCRYPTION_KEY must be set to encrypt tokens.")

    # Initialize the database schema
    logger.info("Initializing database...")
    try:
        init_db()
        logger.info("Database initialized successfully.")
    except Exception as e:
        logger.error(f"Failed to initialize database: {e}", exc_info=True)
        raise e

    # Pre-warm GSoC organizations cache into memory
    try:
        _init_gsoc_cache()
        logger.info("GSoC organizations memory cache warmed up successfully.")
    except Exception as e:
        logger.warning(f"Could not pre-warm GSoC cache: {e}")

    yield


app = FastAPI(
    title="GSoC Buddy API",
    description="Backend for GSoC Buddy: organization discovery, difficulty scoring, and issue-to-file mapping",
    version="1.0.0",
    lifespan=lifespan,
)

# Middleware
app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(RateLimitMiddleware, max_requests=120, window_seconds=60)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Exception Handlers
@app.exception_handler(ValueError)
async def value_error_handler(request: Request, exc: ValueError):
    return JSONResponse(status_code=400, content={"detail": str(exc)})


@app.exception_handler(GitHubRateLimitError)
async def github_rate_limit_handler(request: Request, exc: GitHubRateLimitError):
    return JSONResponse(status_code=429, content={"detail": str(exc), "reset_time": exc.reset_time})


@app.exception_handler(GitHubClientError)
async def github_client_handler(request: Request, exc: GitHubClientError):
    return JSONResponse(status_code=502, content={"detail": str(exc)})


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    return JSONResponse(status_code=422, content={"detail": exc.errors()})


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.exception("An unhandled exception occurred during request execution")
    return JSONResponse(status_code=500, content={"detail": "An internal server error occurred."})


# Base routes
@app.get("/health")
def health_check():
    return {"status": "ok"}


@app.get("/")
def root_endpoint(request: Request, response: Response):
    """
    Redirects root backend requests to the frontend UI (port 5173).
    Also handles OAuth callbacks if registered root '/' with a '?code=' parameter.
    """
    code = request.query_params.get("code")
    if code:
        return github_callback_endpoint(request=request, response=response, code=code)

    target_url = "http://localhost:5173/"
    host = request.headers.get("host") or ""
    if "127.0.0.1" in host:
        target_url = "http://127.0.0.1:5173/"
    return RedirectResponse(url=target_url)


# Mount routers
app.include_router(auth_router)
app.include_router(user_router)
app.include_router(repos_router)
app.include_router(issues_router)
app.include_router(gsoc_router)
app.include_router(export_router)
