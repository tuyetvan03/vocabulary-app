"""Configuration constants for the VocabFlow backend server."""

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = Path(__file__).resolve().parent
DATA_DIR = BACKEND_DIR / "data"
ACCOUNTS_DIR = DATA_DIR / "accounts"
USERS_FILE = ACCOUNTS_DIR / "users.json"
SECRET_KEY_FILE = DATA_DIR / ".secret_key"
FRONTEND_DIR = BASE_DIR / "frontend"

# Legacy single-user data files (preserved as read-only backup & owner seed source)
FOLDERS_FILE = DATA_DIR / "user_folders.json"
BOOKMARKS_FILE = DATA_DIR / "bookmarks.json"
NOTES_FILE = DATA_DIR / "notes.json"

# Optional offline JS snapshot
FRONTEND_FOLDERS_JS = FRONTEND_DIR / "js" / "user_folders_data.js"


def _load_dotenv_if_present() -> None:
    """Load key=value pairs from .env at repo root without overriding real env vars."""
    env_path = BASE_DIR / ".env"
    if not env_path.exists():
        return
    try:
        for raw_line in env_path.read_text(encoding="utf-8-sig").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = val
    except Exception:
        pass


_load_dotenv_if_present()

HOST = os.environ.get("VOCABFLOW_HOST", "0.0.0.0")
PORT = int(os.environ.get("VOCABFLOW_PORT", "8000"))

MONGODB_URI = os.environ.get("MONGODB_URI", "").strip()
MONGODB_DB_NAME = os.environ.get("MONGODB_DB_NAME", "vocabflow").strip() or "vocabflow"

SESSION_COOKIE_NAME = "vf_session"
SESSION_TTL_SECONDS = 60 * 60 * 24 * 30  # 30 days
