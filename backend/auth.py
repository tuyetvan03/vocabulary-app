"""Authentication, PBKDF2 password hashing, and HMAC-SHA256 stateless session tokens."""

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time
from http.cookies import SimpleCookie
from typing import Any, Dict, Mapping, Optional, Tuple

from .config import DATA_DIR, SECRET_KEY_FILE, SESSION_COOKIE_NAME, SESSION_TTL_SECONDS

USERNAME_RE = re.compile(r"^[a-zA-Z0-9_.-]{3,32}$")
PBKDF2_ITERATIONS = 260_000

_CACHED_SECRET: Optional[bytes] = None


def _get_secret_key() -> bytes:
    global _CACHED_SECRET
    if _CACHED_SECRET is not None:
        return _CACHED_SECRET

    env_secret = os.environ.get("VOCABFLOW_SECRET_KEY", "").strip()
    if env_secret:
        _CACHED_SECRET = env_secret.encode("utf-8")
        return _CACHED_SECRET

    try:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        if SECRET_KEY_FILE.exists():
            raw = SECRET_KEY_FILE.read_text(encoding="utf-8").strip()
            if raw:
                _CACHED_SECRET = raw.encode("utf-8")
                return _CACHED_SECRET
        generated = secrets.token_urlsafe(48)
        SECRET_KEY_FILE.write_text(generated, encoding="utf-8")
        _CACHED_SECRET = generated.encode("utf-8")
        return _CACHED_SECRET
    except Exception:
        # Read-only filesystem fallback (e.g. serverless without VOCABFLOW_SECRET_KEY set)
        fallback = os.environ.get("MONGODB_URI", "vocabflow-ephemeral-dev-secret")
        _CACHED_SECRET = hashlib.sha256(fallback.encode("utf-8")).digest()
        return _CACHED_SECRET


def validate_username(username: Any) -> Tuple[bool, str]:
    if not isinstance(username, str):
        return False, "Tên đăng nhập không hợp lệ."
    cleaned = username.strip()
    if len(cleaned) < 3 or len(cleaned) > 32:
        return False, "Tên đăng nhập cần từ 3 đến 32 ký tự."
    if not USERNAME_RE.match(cleaned):
        return False, "Tên đăng nhập chỉ gồm chữ không dấu, số và các ký tự _ . - (không có khoảng trắng)."
    return True, cleaned


def validate_password(password: Any) -> Tuple[bool, str]:
    if not isinstance(password, str):
        return False, "Mật khẩu không hợp lệ."
    if len(password) < 6:
        return False, "Mật khẩu cần tối thiểu 6 ký tự."
    if len(password) > 128:
        return False, "Mật khẩu quá dài (tối đa 128 ký tự)."
    return True, password


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        parts = str(stored_hash).split("$")
        if len(parts) != 4 or parts[0] != "pbkdf2_sha256":
            return False
        iterations = int(parts[1])
        salt = bytes.fromhex(parts[2])
        expected_dk = bytes.fromhex(parts[3])
        actual_dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
        return hmac.compare_digest(actual_dk, expected_dk)
    except Exception:
        return False


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(text: str) -> bytes:
    padding = "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode(text + padding)


def create_session_token(user: Dict[str, Any], ttl_seconds: int = SESSION_TTL_SECONDS) -> str:
    now = int(time.time())
    payload = {
        "uid": str(user["id"]),
        "usr": str(user["username"]),
        "role": str(user.get("role", "user")),
        "iat": now,
        "exp": now + ttl_seconds,
    }
    encoded_payload = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(_get_secret_key(), encoded_payload.encode("ascii"), hashlib.sha256).digest()
    return f"{encoded_payload}.{_b64url_encode(sig)}"


def verify_session_token(token: str) -> Optional[Dict[str, Any]]:
    if not token or "." not in token:
        return None
    try:
        encoded_payload, encoded_sig = token.split(".", 1)
        expected_sig = hmac.new(_get_secret_key(), encoded_payload.encode("ascii"), hashlib.sha256).digest()
        provided_sig = _b64url_decode(encoded_sig)
        if not hmac.compare_digest(expected_sig, provided_sig):
            return None
        payload = json.loads(_b64url_decode(encoded_payload).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        if not payload.get("uid"):
            return None
        return payload
    except Exception:
        return None


def extract_token_from_headers(headers: Optional[Mapping[str, Any]]) -> Optional[str]:
    if not headers:
        return None

    auth_header = ""
    cookie_header = ""
    for k, v in headers.items():
        lk = str(k).lower()
        if lk == "authorization":
            auth_header = str(v)
        elif lk == "cookie":
            cookie_header = str(v)

    if auth_header.lower().startswith("bearer "):
        bearer = auth_header[7:].strip()
        if bearer:
            return bearer

    if cookie_header:
        jar = SimpleCookie()
        try:
            jar.load(cookie_header)
            morsel = jar.get(SESSION_COOKIE_NAME)
            if morsel and morsel.value:
                return morsel.value.strip()
        except Exception:
            pass

    return None


def is_https_request(headers: Optional[Mapping[str, Any]]) -> bool:
    if not headers:
        return False
    for k, v in headers.items():
        if str(k).lower() == "x-forwarded-proto" and "https" in str(v).lower():
            return True
    return False


def build_session_cookie(token: str, secure: bool = False) -> str:
    parts = [
        f"{SESSION_COOKIE_NAME}={token}",
        "Path=/",
        f"Max-Age={SESSION_TTL_SECONDS}",
        "HttpOnly",
        "SameSite=Lax",
    ]
    if secure:
        parts.append("Secure")
    return "; ".join(parts)


def build_clear_cookie(secure: bool = False) -> str:
    parts = [
        f"{SESSION_COOKIE_NAME}=",
        "Path=/",
        "Max-Age=0",
        "HttpOnly",
        "SameSite=Lax",
    ]
    if secure:
        parts.append("Secure")
    return "; ".join(parts)


def is_admin_user(user: Optional[Dict[str, Any]]) -> bool:
    if not user or not isinstance(user, dict):
        return False
    uname = str(user.get("username_lower") or user.get("username") or "").strip().lower()
    role = str(user.get("role") or "").strip().lower()
    return uname == "tuyetvan" and role in ("owner", "admin")


def to_public_user(user: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": str(user["id"]),
        "username": str(user["username"]),
        "display_name": str(user.get("display_name") or user["username"]),
        "role": str(user.get("role", "user")),
        "is_admin": is_admin_user(user),
        "created_at": user.get("created_at", ""),
        "last_login_at": user.get("last_login_at", ""),
        "last_active_at": user.get("last_active_at", ""),
    }

