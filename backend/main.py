"""
GSoC Buddy API entry point: wires FastAPI routers, middleware, and startup initialization.
"""
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, RedirectResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from backend.clients.github import GitHubClientError, GitHubRateLimitError
from backend.config import settings
from backend.db import init_db
from backend.routers.export import router as export_router
from backend.routers.gsoc import _init_gsoc_cache, router as gsoc_router
from backend.routers.issues import router as issues_router
from backend.routers.repos import router as repos_router
from backend.security.headers import SecurityHeadersMiddleware
from backend.security.rate_limit import RateLimitMiddleware

# Configure server-side logging under the gsoc_buddy namespace
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("gsoc_buddy")


@asynccontextmanager
async def lifespan(app: FastAPI):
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
app.add_middleware(RateLimitMiddleware, max_requests=settings.rate_limit_general, window_seconds=60)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=False,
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
    return {"status": "ok", "ai_enabled": bool(settings.groq_api_key)}


@app.get("/")
def root_endpoint():
    """Redirects root requests to the configured frontend URL, or returns API status."""
    if settings.frontend_url:
        return RedirectResponse(url=settings.frontend_url)
    return {"status": "ok", "service": "gsoc-buddy-api"}


# Mount routers
app.include_router(repos_router)
app.include_router(issues_router)
app.include_router(gsoc_router)
app.include_router(export_router)
