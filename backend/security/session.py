import hmac
import hashlib
import base64
from fastapi import Request, Response
from backend.config import settings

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
    signed_user_id = sign_value(str(user_id), settings.jwt_secret)
    response.set_cookie(
        key="session_id",
        value=signed_user_id,
        httponly=True,
        samesite="lax",
        secure=False,  # Set secure=False for local HTTP development compatibility
        path="/",
        max_age=14 * 24 * 60 * 60  # 14 days
    )

def clear_session_cookie(response: Response):
    response.delete_cookie(key="session_id", httponly=True, samesite="lax", path="/")

def get_session_user_id(request: Request) -> int | None:
    cookie_val = request.cookies.get("session_id")
    if not cookie_val:
        return None
    unsigned_val = unsign_value(cookie_val, settings.jwt_secret)
    if unsigned_val:
        try:
            return int(unsigned_val)
        except ValueError:
            return None
    return None
