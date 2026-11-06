"""
Authentication router for GSoC Buddy API (PRD Section 7 & 7.1).
Provides canonical GitHub OAuth login/callback routes, session inspection, and development mock login.
"""
import datetime
import logging
from typing import Optional

import httpx
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import RedirectResponse

from backend.config import settings
from backend.db import get_db_connection
from backend.security.encryption import encrypt_token
from backend.security.session import (
    clear_session_cookie,
    get_session_user_id,
    set_session_cookie,
)

logger = logging.getLogger("gsoc_buddy.auth")

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _get_redirect_base(request: Request) -> str:
    host = request.headers.get("host") or ""
    referer = request.headers.get("referer") or ""
    if "127.0.0.1" in host or "127.0.0.1" in referer:
        return "http://127.0.0.1:5173/"
    return "http://localhost:5173/"


@router.get("/github/login")
def github_login_endpoint(request: Request):
    """
    Canonical redirect route to GitHub OAuth authorization.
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


@router.get("/github/callback")
def github_callback_endpoint(
    request: Request,
    response: Response,
    code: Optional[str] = None,
    error: Optional[str] = None,
    iss: Optional[str] = None,
):
    """
    Canonical redirect callback from GitHub OAuth.
    Exchanges code for access token, stores user, sets session cookie.
    """
    base = _get_redirect_base(request)

    if error or not code:
        logger.warning(f"GitHub OAuth callback received error: {error} or empty code")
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
        login = "gsoc-contributor"
        name = "GSoC Contributor"
        email = "contributor@summerofcode.withgoogle.com"
        avatar_url = "https://avatars.githubusercontent.com/u/9919?v=4"
        access_token = "mock_access_token_abc_123"
    else:
        # Real OAuth Flow
        try:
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
                timeout=10.0,
            )
            token_response.raise_for_status()
            token_data = token_response.json()
            access_token = token_data.get("access_token")
            if not access_token:
                logger.error(f"Failed to retrieve access token from GitHub callback. Response: {token_data}")
                err_msg = token_data.get("error_description") or token_data.get("error") or "token_failed"
                return RedirectResponse(url=f"{base}?auth_error={err_msg}")

            user_response = httpx.get(
                "https://api.github.com/user",
                headers={"Authorization": f"token {access_token}"},
                timeout=10.0,
            )
            user_response.raise_for_status()
            user_data = user_response.json()

            user_id = user_data.get("id")
            login = user_data.get("login")
            avatar_url = user_data.get("avatar_url")
            name = user_data.get("name")
            email = user_data.get("email")

            if not user_id or not login:
                return RedirectResponse(url=f"{base}?auth_error=invalid_profile")
        except httpx.HTTPError as e:
            logger.error(f"GitHub OAuth HTTP request failed: {e}", exc_info=True)
            return RedirectResponse(url=f"{base}?auth_error=oauth_network_error")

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
                (login, avatar_url, name, email, encrypted_token, now, user_id),
            )
        else:
            conn.execute(
                """
                INSERT INTO users (id, login, avatar_url, name, email, encrypted_access_token, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (user_id, login, avatar_url, name, email, encrypted_token, now, now),
            )

    try:
        from backend.services.personalization import derive_github_profile
        derive_github_profile(user_id, access_token)
    except Exception as e:
        logger.error(f"Failed to derive user profile: {e}", exc_info=True)

    redirect_resp = RedirectResponse(url=base)
    set_session_cookie(redirect_resp, user_id)
    return redirect_resp


@router.get("/me")
def get_auth_me_endpoint(request: Request):
    """
    Returns the current authenticated user's profile metadata.
    """
    user_id = get_session_user_id(request)
    if not user_id:
        raise HTTPException(status_code=401, detail="Not authenticated")

    with get_db_connection() as conn:
        user = conn.execute(
            "SELECT id, login, name, email, avatar_url FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()

    if not user:
        raise HTTPException(status_code=401, detail="User session invalid")

    user_dict = {
        "id": user.id,
        "login": user.login,
        "name": user.name,
        "email": user.email,
        "avatar_url": user.avatar_url,
    }
    return {
        "authenticated": True,
        "user": user_dict,
        **user_dict,
    }


@router.post("/logout")
def logout_endpoint(response: Response):
    """
    Logs out the user by clearing their session cookie.
    """
    clear_session_cookie(response)
    return {"status": "logged_out"}


@router.post("/mock-login")
def mock_login_endpoint(request: Request, response: Response, login: Optional[str] = None):
    """
    Instantly authenticates for development/testing.
    Only available when APP_ENV=development.
    """
    if settings.app_env.lower() != "development":
        raise HTTPException(status_code=404, detail="Not found")

    user_id = 9919
    user_login = login or "gsoc-contributor"
    name = "GSoC Contributor"
    email = "contributor@summerofcode.withgoogle.com"
    avatar_url = "https://avatars.githubusercontent.com/u/9919?v=4"
    access_token = "mock_access_token_gsoc_123"

    if login:
        with get_db_connection() as conn:
            real_user = conn.execute(
                "SELECT id, login, name, email, avatar_url FROM users WHERE login = ?",
                (login,),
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
                (user_login, avatar_url, name, email, encrypted_token, now, user_id),
            )
        else:
            conn.execute(
                """
                INSERT INTO users (id, login, avatar_url, name, email, encrypted_access_token, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (user_id, user_login, avatar_url, name, email, encrypted_token, now, now),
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
        "avatar_url": avatar_url,
    }
    return {
        "authenticated": True,
        "user": user_dict,
        **user_dict,
    }
