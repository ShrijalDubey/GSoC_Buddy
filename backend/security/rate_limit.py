"""
Simple in-memory per-IP rate limiting (PRD Section 7.5).

Security notes:
  - S1: `now` is assigned at the top of dispatch() so the eviction block never
        raises UnboundLocalError, even when the hits table exceeds 2000 entries.
  - S3: X-Forwarded-For is only trusted when the request comes from a configured
        proxy IP list (TRUSTED_PROXY_IPS env var). Otherwise the socket address
        is used directly, so limits cannot be bypassed with a spoofed header.
"""
import os
import time
from collections import defaultdict, deque
from typing import Deque, Dict, FrozenSet

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

# S3: load trusted proxy IPs from env at import time (space or comma-separated)
_raw = os.environ.get("TRUSTED_PROXY_IPS", "")
TRUSTED_PROXY_IPS: FrozenSet[str] = frozenset(
    ip.strip() for ip in _raw.replace(",", " ").split() if ip.strip()
)

# Maximum number of distinct IP buckets to keep in memory
_MAX_BUCKETS = 5000


class RateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, max_requests: int = 120, window_seconds: int = 60):
        super().__init__(app)
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)

    def _client_key(self, request) -> str:
        """
        Return a stable key for the client.

        S3 fix: only use X-Forwarded-For when the connection comes from a
        known trusted proxy.  Spoofed headers from untrusted sources are
        ignored and the real socket address is used instead.
        """
        socket_ip = request.client.host if request.client else "unknown"
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded and socket_ip in TRUSTED_PROXY_IPS:
            return forwarded.split(",")[0].strip()
        return socket_ip

    async def dispatch(self, request, call_next):
        if request.url.path == "/health":
            return await call_next(request)

        # S1 fix: assign `now` before the eviction block so it is always defined.
        now = time.time()

        # Evict stale entries when the table grows too large.
        if len(self._hits) > _MAX_BUCKETS:
            stale = [
                k
                for k, q in self._hits.items()
                if not q or now - q[-1] > self.window_seconds
            ]
            for k in stale:
                self._hits.pop(k, None)

        key = self._client_key(request)
        bucket = self._hits[key]

        while bucket and now - bucket[0] > self.window_seconds:
            bucket.popleft()

        if len(bucket) >= self.max_requests:
            return JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded. Please try again shortly."},
            )

        bucket.append(now)
        response = await call_next(request)
        response.headers["X-RateLimit-Limit"] = str(self.max_requests)
        response.headers["X-RateLimit-Remaining"] = str(
            max(0, self.max_requests - len(bucket))
        )
        return response
