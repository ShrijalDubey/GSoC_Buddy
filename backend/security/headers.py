"""
Security response headers middleware.
"""
from urllib.parse import urlparse
from starlette.middleware.base import BaseHTTPMiddleware

from backend.config import settings


def _build_connect_src() -> str:
    origins = ["'self'"]
    for origin in settings.allowed_origins:
        if origin and origin not in origins:
            origins.append(origin)
    if settings.frontend_url:
        parsed = urlparse(settings.frontend_url)
        if parsed.scheme and parsed.netloc:
            fe_origin = f"{parsed.scheme}://{parsed.netloc}"
            if fe_origin not in origins:
                origins.append(fe_origin)
    return " ".join(origins)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; "
            "script-src 'self'; "
            "style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data:; "
            f"connect-src {_build_connect_src()}"
        )
        return response
