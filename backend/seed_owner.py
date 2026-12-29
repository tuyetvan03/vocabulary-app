"""Seed or migrate the owner's existing vocabulary data into a personal account.

Works identically for both Local Multi-User JSON storage and MongoDB Atlas
(when MONGODB_URI is set in environment or .env).

Usage:
    python backend/seed_owner.py --username tuyetvan --display-name "Tuyết Vân" --password "YourPassword"
"""

import argparse
import sys
from pathlib import Path
from typing import Any, Dict

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend import auth, storage  # noqa: E402


def _load_best_local_owner_data(username: str) -> Dict[str, Any]:
    """Prefer the latest local multi-user account data if non-empty, else legacy backend/data/*.json."""
    local_store = storage.LocalFileStore()
    local_user = local_store.get_user_by_username(username)
    if local_user:
        folders = local_store.load_user_folders(local_user["id"]).get("folders", [])
        if folders:
            return {
                "folders": folders,
                "bookmarks": local_store.load_user_bookmarks(local_user["id"]),
                "notes": local_store.load_user_notes(local_user["id"]),
            }
    return storage.read_legacy_local_data()


def seed_owner_account(username: str, display_name: str, password: str, overwrite_data: bool = False) -> None:
    ok_u, clean_username = auth.validate_username(username)
    if not ok_u:
        raise SystemExit(f"Invalid username: {clean_username}")
    ok_p, clean_password = auth.validate_password(password)
    if not ok_p:
        raise SystemExit(f"Invalid password: {clean_password}")

    mode = storage.get_backend_mode()
    existing = storage.get_user_by_username(clean_username)
    if existing:
        user = existing
        print(f"[Seed] Account '{clean_username}' already exists in {mode} (id={user['id']}).")
    else:
        user = storage.create_user(
            username=clean_username,
            display_name=display_name or clean_username,
            password_hash=auth.hash_password(clean_password),
            role="owner",
        )
        print(f"[Seed] Created owner account '{clean_username}' in {mode} (id={user['id']}).")

    current_stats = storage.get_user_stats(user["id"])
    if current_stats["words"] > 0 and not overwrite_data:
        print(f"[Seed] Account already has data: {current_stats}. Pass --overwrite-data to replace.")
        return

    source_data = _load_best_local_owner_data(clean_username)
    stats = storage.import_user_backup(user["id"], source_data)
    print(f"[Seed] Imported owner data into '{clean_username}' ({mode}): {stats}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed VocabFlow owner account with existing local vocabulary.")
    parser.add_argument("--username", default="tuyetvan", help="Owner username (default: tuyetvan)")
    parser.add_argument("--display-name", default="Tuyết Vân", help="Display name")
    parser.add_argument("--password", required=True, help="Account password (min 6 chars)")
    parser.add_argument("--overwrite-data", action="store_true", help="Overwrite account data even if non-empty")
    args = parser.parse_args()
    seed_owner_account(args.username, args.display_name, args.password, overwrite_data=args.overwrite_data)


if __name__ == "__main__":
    main()
