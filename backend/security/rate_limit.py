"""
Simple in-memory per-IP rate limiting for a single-worker deployment (`uvicorn --workers 1`).

Notes:
  - Separate, stricter limits protect expensive endpoints (repo ingestion and Groq AI explain).
  - X-Forwarded-For is only trusted when the request comes from TRUSTED_PROXY_IPS.
"""
import os
import time
from collections import defaultdict, deque
from typing import Deque, Dict, FrozenSet, Tuple

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from backend.config import settings

_raw = os.environ.get("TRUSTED_PROXY_IPS", "")
TRUSTED_PROXY_IPS: FrozenSet[str] = frozenset(
    ip.strip() for ip in _raw.replace(",", " ").split() if ip.strip()
)

_MAX_BUCKETS = 5000


class RateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, max_requests: int = 120, window_seconds: int = 60):
        super().__init__(app)
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)

    def _client_key(self, request) -> str:
        socket_ip = request.client.host if request.client else "unknown"
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded and socket_ip in TRUSTED_PROXY_IPS:
            return forwarded.split(",")[0].strip()
        return socket_ip

    def _policy_for_request(self, request) -> Tuple[str, int, str]:
        path = request.url.path
        method = request.method.upper()

        if method == "POST" and (path == "/api/repos" or path.endswith("/sync")):
            return (
                "ingest",
                settings.rate_limit_ingest,
                "Demo limit reached: too many repository loads. Please wait a minute and try again.",
            )
        if method == "POST" and path.endswith("/explain"):
            return (
                "explain",
                settings.rate_limit_explain,
                "Demo limit reached: too many AI explanation requests. Please wait a minute and try again.",
            )
        return (
            "general",
            settings.rate_limit_general or self.max_requests,
            "Rate limit exceeded. Please try again shortly.",
        )

    async def dispatch(self, request, call_next):
        if request.url.path == "/health":
            return await call_next(request)

        now = time.time()

        if len(self._hits) > _MAX_BUCKETS:
            stale = [
                k
                for k, q in self._hits.items()
                if not q or now - q[-1] > self.window_seconds
            ]
            for k in stale:
                self._hits.pop(k, None)

        scope, limit, error_msg = self._policy_for_request(request)
        key = f"{scope}:{self._client_key(request)}"
        bucket = self._hits[key]

        while bucket and now - bucket[0] > self.window_seconds:
            bucket.popleft()

        if len(bucket) >= limit:
            return JSONResponse(status_code=429, content={"detail": error_msg})

        bucket.append(now)
        response = await call_next(request)
        response.headers["X-RateLimit-Limit"] = str(limit)
        response.headers["X-RateLimit-Remaining"] = str(max(0, limit - len(bucket)))
        return response
