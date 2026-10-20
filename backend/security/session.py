import os
import time
import hmac
import hashlib
import base64
from fastapi import Request, Response
from backend.config import settings

SESSION_MAX_AGE_SECONDS = 14 * 24 * 60 * 60  # 14 days


def sign_value(value: str, secret: str) -> str:
    signature = hmac.new(secret.encode(), value.encode(), hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(signature).decode().rstrip("=")
    return f"{value}.{sig_b64}"


def unsign_value(signed_value: str, secret: str) -> str | None:
    if "." not in signed_value:
        return None
    parts = signed_value.rsplit(".", 1)
    if len(parts) != 2:
        return None
    value, sig_b64 = parts
    expected_sig = hmac.new(secret.encode(), value.encode(), hashlib.sha256).digest()
    expected_sig_b64 = base64.urlsafe_b64encode(expected_sig).decode().rstrip("=")
    if hmac.compare_digest(sig_b64.encode(), expected_sig_b64.encode()):
        return value
    return None


def set_session_cookie(response: Response, user_id: int):
    # Include issued-at timestamp for server-side expiry verification
    now = int(time.time())
    payload = f"{user_id}:{now}"
    signed_payload = sign_value(payload, settings.jwt_secret)

    # Secure cookies in production, standard lax for local development
    is_prod = os.getenv("APP_ENV", "development").lower() == "production"

    response.set_cookie(
        key="session_id",
        value=signed_payload,
        httponly=True,
        samesite="lax",
        secure=is_prod,
        path="/",
        max_age=SESSION_MAX_AGE_SECONDS,
    )


def clear_session_cookie(response: Response):
    response.delete_cookie(key="session_id", httponly=True, samesite="lax", path="/")


def get_session_user_id(request: Request) -> int | None:
    cookie_val = request.cookies.get("session_id")
    if not cookie_val:
        return None
    unsigned_val = unsign_value(cookie_val, settings.jwt_secret)
    if not unsigned_val:
        return None

    try:
        if ":" in unsigned_val:
            uid_str, ts_str = unsigned_val.split(":", 1)
            uid = int(uid_str)
            issued_at = int(ts_str)
            # Verify session hasn't expired on the server
            if time.time() - issued_at > SESSION_MAX_AGE_SECONDS:
                return None
            return uid
        # Backwards compatibility with legacy sessions without timestamp
        return int(unsigned_val)
    except (ValueError, TypeError):
        return None
