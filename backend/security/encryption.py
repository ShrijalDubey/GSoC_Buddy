import base64
import hashlib
from cryptography.fernet import Fernet
from backend.config import settings

_fernet = None

def _get_fernet() -> Fernet:
    key_str = settings.encryption_key
    if not key_str:
        # Fallback key derived deterministically from jwt_secret to stay stable across restarts
        h = hashlib.sha256(settings.jwt_secret.encode()).digest()
        key_bytes = base64.urlsafe_b64encode(h)
    else:
        try:
            key_bytes = key_str.encode()
            Fernet(key_bytes)
        except Exception:
            h = hashlib.sha256(key_str.encode()).digest()
            key_bytes = base64.urlsafe_b64encode(h)
            
    return Fernet(key_bytes)

def get_fernet() -> Fernet:
    global _fernet
    if _fernet is None:
        _fernet = _get_fernet()
    return _fernet

def encrypt_token(token: str) -> str:
    if not token:
        return ""
    f = get_fernet()
    return f.encrypt(token.encode()).decode()

def decrypt_token(enc_token: str) -> str:
    if not enc_token:
        return ""
    f = get_fernet()
    try:
        return f.decrypt(enc_token.encode()).decode()
    except Exception:
        return ""
