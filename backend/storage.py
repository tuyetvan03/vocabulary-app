"""Dual-backend per-account persistence layer (Local Multi-User JSON & MongoDB Atlas)."""

import json
import re
import shutil
import threading
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Union

from .config import (
    ACCOUNTS_DIR,
    BOOKMARKS_FILE,
    DATA_DIR,
    FOLDERS_FILE,
    MONGODB_DB_NAME,
    MONGODB_URI,
    NOTES_FILE,
    USERS_FILE,
)

_LOCK = threading.RLock()
_SAFE_UID_RE = re.compile(r"[^a-zA-Z0-9_-]")


_VN_TZ = timezone(timedelta(hours=7))


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_vn_today_key() -> str:
    return datetime.now(_VN_TZ).strftime("%Y-%m-%d")


def get_last_n_vn_date_keys(days: int = 7) -> List[str]:
    today = datetime.now(_VN_TZ).date()
    return [(today - timedelta(days=days - 1 - i)).strftime("%Y-%m-%d") for i in range(days)]


def _is_valid_date_key(val: str) -> bool:
    return bool(re.match(r"^\d{4}-\d{2}-\d{2}$", str(val or "").strip()))


def _read_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    with path.open("r", encoding="utf-8-sig") as f:
        return json.load(f)


def _write_json_atomic(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    with tmp_path.open("w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    tmp_path.replace(path)


def _normalize_folders_payload(data: Any) -> Dict[str, Any]:
    if isinstance(data, list):
        return {"folders": data}
    if isinstance(data, dict) and isinstance(data.get("folders"), list):
        return {"folders": data["folders"]}
    raise ValueError("Invalid folders payload: expected {folders: [...]}")


def _normalize_bookmarks_payload(data: Any) -> Dict[str, str]:
    if isinstance(data, dict):
        return {str(k): str(v) for k, v in data.items() if str(k).strip()}
    if isinstance(data, list):
        return {str(k): "yellow" for k in data if str(k).strip()}
    raise ValueError("Invalid bookmarks payload: expected object or array")


def _normalize_notes_payload(data: Any) -> Dict[str, str]:
    if not isinstance(data, dict):
        raise ValueError("Invalid notes payload: expected object")
    return {str(k): str(v) for k, v in data.items() if str(k).strip()}


def read_legacy_local_data() -> Dict[str, Any]:
    """Read original single-user files in backend/data/ (read-only backup source)."""
    raw_folders = _read_json(FOLDERS_FILE, {"folders": []})
    if isinstance(raw_folders, list):
        folders = raw_folders
    elif isinstance(raw_folders, dict) and isinstance(raw_folders.get("folders"), list):
        folders = raw_folders["folders"]
    else:
        folders = []

    raw_bookmarks = _read_json(BOOKMARKS_FILE, {})
    bookmarks = _normalize_bookmarks_payload(raw_bookmarks) if isinstance(raw_bookmarks, (dict, list)) else {}

    raw_notes = _read_json(NOTES_FILE, {})
    notes = raw_notes if isinstance(raw_notes, dict) else {}

    return {
        "folders": folders,
        "bookmarks": bookmarks,
        "notes": notes,
    }


def _count_stats(folders: List[Any], bookmarks: Dict[str, Any], notes: Dict[str, Any]) -> Dict[str, int]:
    lessons_count = 0
    words_count = 0
    for folder in folders:
        lessons = folder.get("lessons", []) if isinstance(folder, dict) else []
        lessons_count += len(lessons)
        for lesson in lessons:
            words = lesson.get("words", []) if isinstance(lesson, dict) else []
            words_count += len(words)
    return {
        "folders": len(folders),
        "lessons": lessons_count,
        "words": words_count,
        "bookmarks": len(bookmarks),
        "notes": len(notes),
    }


# =====================================================================
# 1. LOCAL MULTI-USER JSON FILE STORE (Default when MONGODB_URI is unset)
# =====================================================================

class LocalFileStore:
    mode = "local"

    def _user_dir(self, user_id: str) -> Path:
        safe = _SAFE_UID_RE.sub("", str(user_id))
        if not safe:
            raise ValueError("Invalid user_id")
        return ACCOUNTS_DIR / safe

    def _load_users_list(self) -> List[Dict[str, Any]]:
        raw = _read_json(USERS_FILE, {"users": []})
        if isinstance(raw, dict) and isinstance(raw.get("users"), list):
            return raw["users"]
        if isinstance(raw, list):
            return raw
        return []

    def _save_users_list(self, users: List[Dict[str, Any]]) -> None:
        _write_json_atomic(USERS_FILE, {"users": users})

    def get_user_by_username(self, username: str) -> Optional[Dict[str, Any]]:
        target = str(username or "").strip().lower()
        if not target:
            return None
        with _LOCK:
            for user in self._load_users_list():
                if str(user.get("username_lower") or user.get("username", "")).lower() == target:
                    return dict(user)
        return None

    def get_user_by_id(self, user_id: str) -> Optional[Dict[str, Any]]:
        target = str(user_id or "").strip()
        if not target:
            return None
        with _LOCK:
            for user in self._load_users_list():
                if str(user.get("id", "")) == target:
                    return dict(user)
        return None

    def list_users_count(self) -> int:
        with _LOCK:
            return len(self._load_users_list())

    def list_all_users(self) -> List[Dict[str, Any]]:
        with _LOCK:
            return [dict(u) for u in self._load_users_list()]

    def touch_user_login(self, user_id: str) -> None:
        with _LOCK:
            users = self._load_users_list()
            changed = False
            now = _utc_now_iso()
            for u in users:
                if str(u.get("id", "")) == str(user_id):
                    u["last_login_at"] = now
                    u["last_active_at"] = now
                    changed = True
                    break
            if changed:
                self._save_users_list(users)

    def record_user_activity(self, user_id: str, date_key: str, add_seconds: int) -> int:
        with _LOCK:
            act_path = self._user_dir(user_id) / "activity.json"
            raw = _read_json(act_path, {})
            act_map = raw if isinstance(raw, dict) else {}
            prev = int(act_map.get(date_key, 0) or 0)
            updated = max(0, prev + add_seconds)
            act_map[date_key] = updated
            _write_json_atomic(act_path, act_map)

            users = self._load_users_list()
            now = _utc_now_iso()
            for u in users:
                if str(u.get("id", "")) == str(user_id):
                    u["last_active_at"] = now
                    break
            self._save_users_list(users)
            return updated

    def get_user_activity_range(self, user_id: str, date_keys: List[str]) -> Dict[str, int]:
        with _LOCK:
            act_path = self._user_dir(user_id) / "activity.json"
            raw = _read_json(act_path, {})
            act_map = raw if isinstance(raw, dict) else {}
            return {dk: int(act_map.get(dk, 0) or 0) for dk in date_keys}

    def delete_user_and_data(self, user_id: str) -> bool:
        target = str(user_id or "").strip()
        if not target:
            return False
        with _LOCK:
            users = self._load_users_list()
            remaining = [u for u in users if str(u.get("id", "")) != target]
            if len(remaining) == len(users):
                return False
            self._save_users_list(remaining)
            udir = self._user_dir(target)
            if udir.exists():
                shutil.rmtree(udir, ignore_errors=True)
            return True

    def create_user(
        self,
        username: str,
        display_name: str,
        password_hash: str,
        role: str = "user",
    ) -> Dict[str, Any]:
        cleaned_username = username.strip()
        username_lower = cleaned_username.lower()
        cleaned_display = (display_name or "").strip() or cleaned_username

        with _LOCK:
            users = self._load_users_list()
            for u in users:
                if str(u.get("username_lower") or u.get("username", "")).lower() == username_lower:
                    raise ValueError("Tên đăng nhập đã tồn tại. Vui lòng chọn tên khác.")

            user_id = f"u_{uuid.uuid4().hex[:16]}"
            record = {
                "id": user_id,
                "username": cleaned_username,
                "username_lower": username_lower,
                "display_name": cleaned_display,
                "password_hash": password_hash,
                "role": role,
                "created_at": _utc_now_iso(),
            }
            users.append(record)
            self._save_users_list(users)

            # Initialize completely empty isolated storage for this account
            udir = self._user_dir(user_id)
            _write_json_atomic(udir / "user_folders.json", {"folders": []})
            _write_json_atomic(udir / "bookmarks.json", {})
            _write_json_atomic(udir / "notes.json", {})
            return dict(record)

    def update_user_password(self, user_id: str, new_password_hash: str) -> bool:
        with _LOCK:
            users = self._load_users_list()
            updated = False
            for u in users:
                if str(u.get("id", "")) == str(user_id):
                    u["password_hash"] = new_password_hash
                    u["updated_at"] = _utc_now_iso()
                    updated = True
                    break
            if updated:
                self._save_users_list(users)
            return updated

    def load_user_folders(self, user_id: str) -> Dict[str, Any]:
        with _LOCK:
            raw = _read_json(self._user_dir(user_id) / "user_folders.json", {"folders": []})
            if isinstance(raw, list):
                return {"folders": raw}
            if isinstance(raw, dict) and isinstance(raw.get("folders"), list):
                return raw
            return {"folders": []}

    def save_user_folders(self, user_id: str, data: Any) -> Dict[str, Any]:
        payload = _normalize_folders_payload(data)
        with _LOCK:
            _write_json_atomic(self._user_dir(user_id) / "user_folders.json", payload)
            return payload

    def load_user_bookmarks(self, user_id: str) -> Dict[str, str]:
        with _LOCK:
            raw = _read_json(self._user_dir(user_id) / "bookmarks.json", {})
            return _normalize_bookmarks_payload(raw) if isinstance(raw, (dict, list)) else {}

    def save_user_bookmarks(self, user_id: str, data: Any) -> Dict[str, str]:
        payload = _normalize_bookmarks_payload(data)
        with _LOCK:
            _write_json_atomic(self._user_dir(user_id) / "bookmarks.json", payload)
            return payload

    def load_user_notes(self, user_id: str) -> Dict[str, str]:
        with _LOCK:
            raw = _read_json(self._user_dir(user_id) / "notes.json", {})
            return raw if isinstance(raw, dict) else {}

    def save_user_notes(self, user_id: str, data: Any) -> Dict[str, str]:
        payload = _normalize_notes_payload(data)
        with _LOCK:
            _write_json_atomic(self._user_dir(user_id) / "notes.json", payload)
            return payload


# =====================================================================
# 2. MONGODB ATLAS STORE (Automatically active when MONGODB_URI is set)
# =====================================================================

class MongoStore:
    mode = "mongodb"

    def __init__(self, uri: str, db_name: str):
        try:
            from pymongo import ASCENDING, MongoClient  # type: ignore
        except ImportError as exc:
            raise RuntimeError(
                "MONGODB_URI is configured, but pymongo is not installed. Run: pip install -r requirements.txt"
            ) from exc

        client_kwargs: Dict[str, Any] = {
            "serverSelectionTimeoutMS": 10000,
            "connectTimeoutMS": 10000,
            "socketTimeoutMS": 15000,
        }
        lower_uri = uri.lower()
        if lower_uri.startswith("mongodb+srv://") or "tls=true" in lower_uri or "ssl=true" in lower_uri:
            try:
                import certifi  # type: ignore
                client_kwargs["tlsCAFile"] = certifi.where()
            except ImportError:
                pass

        self._client = MongoClient(uri, **client_kwargs)
        self._db = self._client[db_name]
        self._users = self._db["users"]
        self._folders = self._db["user_folders"]
        self._bookmarks = self._db["user_bookmarks"]
        self._notes = self._db["user_notes"]
        self._activity = self._db["user_activity"]

        self._users.create_index([("username_lower", ASCENDING)], unique=True)
        self._folders.create_index([("user_id", ASCENDING), ("order", ASCENDING)])
        self._activity.create_index([("user_id", ASCENDING), ("date", ASCENDING)])

    @staticmethod
    def _doc_to_user(doc: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        if not doc:
            return None
        return {
            "id": str(doc["_id"]),
            "username": str(doc["username"]),
            "username_lower": str(doc["username_lower"]),
            "display_name": str(doc.get("display_name") or doc["username"]),
            "password_hash": str(doc["password_hash"]),
            "role": str(doc.get("role", "user")),
            "created_at": str(doc.get("created_at", "")),
            "last_login_at": str(doc.get("last_login_at", "")),
            "last_active_at": str(doc.get("last_active_at", "")),
        }

    def get_user_by_username(self, username: str) -> Optional[Dict[str, Any]]:
        target = str(username or "").strip().lower()
        if not target:
            return None
        return self._doc_to_user(self._users.find_one({"username_lower": target}))

    def get_user_by_id(self, user_id: str) -> Optional[Dict[str, Any]]:
        target = str(user_id or "").strip()
        if not target:
            return None
        return self._doc_to_user(self._users.find_one({"_id": target}))

    def list_users_count(self) -> int:
        return int(self._users.count_documents({}))

    def list_all_users(self) -> List[Dict[str, Any]]:
        docs = list(self._users.find({}).sort("created_at", 1))
        return [self._doc_to_user(d) for d in docs if d]  # type: ignore

    def touch_user_login(self, user_id: str) -> None:
        now = _utc_now_iso()
        self._users.update_one(
            {"_id": str(user_id)},
            {"$set": {"last_login_at": now, "last_active_at": now}},
        )

    def record_user_activity(self, user_id: str, date_key: str, add_seconds: int) -> int:
        uid = str(user_id)
        doc_id = f"{uid}::{date_key}"
        now = _utc_now_iso()
        self._activity.update_one(
            {"_id": doc_id},
            {
                "$setOnInsert": {"user_id": uid, "date": date_key},
                "$inc": {"seconds": int(add_seconds)},
                "$set": {"updated_at": now},
            },
            upsert=True,
        )
        self._users.update_one(
            {"_id": uid},
            {"$set": {"last_active_at": now}},
        )
        doc = self._activity.find_one({"_id": doc_id}, {"seconds": 1})
        return int(doc.get("seconds", 0)) if doc else int(add_seconds)

    def get_user_activity_range(self, user_id: str, date_keys: List[str]) -> Dict[str, int]:
        uid = str(user_id)
        docs = self._activity.find({"user_id": uid, "date": {"$in": date_keys}}, {"date": 1, "seconds": 1})
        found = {str(d.get("date", "")): int(d.get("seconds", 0) or 0) for d in docs}
        return {dk: found.get(dk, 0) for dk in date_keys}

    def delete_user_and_data(self, user_id: str) -> bool:
        uid = str(user_id or "").strip()
        if not uid:
            return False
        res = self._users.delete_one({"_id": uid})
        if res.deleted_count == 0:
            return False
        self._folders.delete_many({"user_id": uid})
        self._bookmarks.delete_one({"_id": uid})
        self._notes.delete_one({"_id": uid})
        self._activity.delete_many({"user_id": uid})
        return True

    def create_user(
        self,
        username: str,
        display_name: str,
        password_hash: str,
        role: str = "user",
    ) -> Dict[str, Any]:
        cleaned_username = username.strip()
        username_lower = cleaned_username.lower()
        cleaned_display = (display_name or "").strip() or cleaned_username

        if self._users.find_one({"username_lower": username_lower}):
            raise ValueError("Tên đăng nhập đã tồn tại. Vui lòng chọn tên khác.")

        user_id = f"u_{uuid.uuid4().hex[:16]}"
        doc = {
            "_id": user_id,
            "username": cleaned_username,
            "username_lower": username_lower,
            "display_name": cleaned_display,
            "password_hash": password_hash,
            "role": role,
            "created_at": _utc_now_iso(),
        }
        try:
            self._users.insert_one(doc)
        except Exception as exc:
            if "duplicate key" in str(exc).lower():
                raise ValueError("Tên đăng nhập đã tồn tại. Vui lòng chọn tên khác.") from exc
            raise

        self._bookmarks.update_one(
            {"_id": user_id},
            {"$setOnInsert": {"bookmarks": {}, "updated_at": _utc_now_iso()}},
            upsert=True,
        )
        self._notes.update_one(
            {"_id": user_id},
            {"$setOnInsert": {"notes": {}, "updated_at": _utc_now_iso()}},
            upsert=True,
        )
        return self._doc_to_user(doc)  # type: ignore

    def update_user_password(self, user_id: str, new_password_hash: str) -> bool:
        res = self._users.update_one(
            {"_id": str(user_id)},
            {"$set": {"password_hash": new_password_hash, "updated_at": _utc_now_iso()}},
        )
        return res.matched_count > 0

    def load_user_folders(self, user_id: str) -> Dict[str, Any]:
        docs = list(self._folders.find({"user_id": str(user_id)}).sort("order", 1))
        folders = [d["folder"] for d in docs if isinstance(d.get("folder"), dict)]
        return {"folders": folders}

    def save_user_folders(self, user_id: str, data: Any) -> Dict[str, Any]:
        payload = _normalize_folders_payload(data)
        folders = payload["folders"]
        uid = str(user_id)
        now = _utc_now_iso()

        active_doc_ids = []
        for idx, folder in enumerate(folders):
            if not isinstance(folder, dict):
                continue
            fid = str(folder.get("id") or f"folder_{idx}")
            doc_id = f"{uid}::{fid}"
            active_doc_ids.append(doc_id)
            self._folders.replace_one(
                {"_id": doc_id},
                {
                    "_id": doc_id,
                    "user_id": uid,
                    "folder_id": fid,
                    "order": idx,
                    "folder": folder,
                    "updated_at": now,
                },
                upsert=True,
            )

        if active_doc_ids:
            self._folders.delete_many({"user_id": uid, "_id": {"$nin": active_doc_ids}})
        else:
            self._folders.delete_many({"user_id": uid})

        return payload

    def load_user_bookmarks(self, user_id: str) -> Dict[str, str]:
        doc = self._bookmarks.find_one({"_id": str(user_id)})
        raw = doc.get("bookmarks", {}) if doc else {}
        return _normalize_bookmarks_payload(raw) if isinstance(raw, (dict, list)) else {}

    def save_user_bookmarks(self, user_id: str, data: Any) -> Dict[str, str]:
        payload = _normalize_bookmarks_payload(data)
        self._bookmarks.replace_one(
            {"_id": str(user_id)},
            {"_id": str(user_id), "bookmarks": payload, "updated_at": _utc_now_iso()},
            upsert=True,
        )
        return payload

    def load_user_notes(self, user_id: str) -> Dict[str, str]:
        doc = self._notes.find_one({"_id": str(user_id)})
        raw = doc.get("notes", {}) if doc else {}
        return raw if isinstance(raw, dict) else {}

    def save_user_notes(self, user_id: str, data: Any) -> Dict[str, str]:
        payload = _normalize_notes_payload(data)
        self._notes.replace_one(
            {"_id": str(user_id)},
            {"_id": str(user_id), "notes": payload, "updated_at": _utc_now_iso()},
            upsert=True,
        )
        return payload


# =====================================================================
# SINGLETON STORE FACTORY & PUBLIC MODULE API
# =====================================================================

_STORE_INSTANCE: Optional[Union[LocalFileStore, MongoStore]] = None


def get_store() -> Union[LocalFileStore, MongoStore]:
    global _STORE_INSTANCE
    if _STORE_INSTANCE is not None:
        return _STORE_INSTANCE
    with _LOCK:
        if _STORE_INSTANCE is not None:
            return _STORE_INSTANCE
        if MONGODB_URI:
            _STORE_INSTANCE = MongoStore(MONGODB_URI, MONGODB_DB_NAME)
        else:
            DATA_DIR.mkdir(parents=True, exist_ok=True)
            ACCOUNTS_DIR.mkdir(parents=True, exist_ok=True)
            _STORE_INSTANCE = LocalFileStore()
        return _STORE_INSTANCE


def get_backend_mode() -> str:
    return get_store().mode


def get_user_by_username(username: str) -> Optional[Dict[str, Any]]:
    return get_store().get_user_by_username(username)


def get_user_by_id(user_id: str) -> Optional[Dict[str, Any]]:
    return get_store().get_user_by_id(user_id)


def list_users_count() -> int:
    return get_store().list_users_count()


def list_all_users() -> List[Dict[str, Any]]:
    return get_store().list_all_users()


def touch_user_login(user_id: str) -> None:
    try:
        get_store().touch_user_login(user_id)
    except Exception:
        pass


def delete_user_and_data(user_id: str) -> bool:
    return get_store().delete_user_and_data(user_id)


def record_user_activity(user_id: str, add_seconds: int, date_key: Optional[str] = None) -> Dict[str, Any]:
    clamped = max(1, min(int(add_seconds), 120))
    dk = str(date_key or "").strip()
    if not _is_valid_date_key(dk):
        dk = get_vn_today_key()
    total_today = get_store().record_user_activity(user_id, dk, clamped)
    return {"date": dk, "today_seconds": total_today}


def get_user_activity_last_7_days(user_id: str, date_keys: Optional[List[str]] = None) -> Dict[str, Any]:
    keys = date_keys or get_last_n_vn_date_keys(7)
    daily_map = get_store().get_user_activity_range(user_id, keys)
    series = [{"date": dk, "seconds": int(daily_map.get(dk, 0))} for dk in keys]
    total_7d = sum(item["seconds"] for item in series)
    today_sec = series[-1]["seconds"] if series else 0
    return {
        "days": series,
        "today_seconds": today_sec,
        "total_7d_seconds": total_7d,
    }


def _count_star_breakdown(bookmarks: Dict[str, Any]) -> Dict[str, int]:
    red = 0
    yellow = 0
    green = 0
    for val in (bookmarks or {}).values():
        s = str(val).lower().strip()
        if s == "red":
            red += 1
        elif s == "yellow":
            yellow += 1
        elif s == "green":
            green += 1
    return {"red": red, "yellow": yellow, "green": green}


def get_user_detailed_summary(user_id: str) -> Dict[str, Any]:
    folders = load_user_folders(user_id).get("folders", [])
    bookmarks = load_user_bookmarks(user_id)
    notes = load_user_notes(user_id)
    stats = _count_stats(folders, bookmarks, notes)
    stars = _count_star_breakdown(bookmarks)
    stats.update(stars)

    folder_summaries = []
    for f in folders:
        if not isinstance(f, dict):
            continue
        lessons_info = []
        folder_words = 0
        for l in f.get("lessons", []) if isinstance(f.get("lessons"), list) else []:
            if not isinstance(l, dict):
                continue
            wcount = len(l.get("words", [])) if isinstance(l.get("words"), list) else 0
            folder_words += wcount
            lessons_info.append({
                "id": str(l.get("id", "")),
                "name": str(l.get("name", "Chưa đặt tên")),
                "words_count": wcount,
            })
        folder_summaries.append({
            "id": str(f.get("id", "")),
            "name": str(f.get("name", "Thư mục")),
            "lessons_count": len(lessons_info),
            "words_count": folder_words,
            "lessons": lessons_info,
        })

    return {
        "stats": stats,
        "folders": folder_summaries,
    }


def create_user(username: str, display_name: str, password_hash: str, role: str = "user") -> Dict[str, Any]:
    return get_store().create_user(username, display_name, password_hash, role=role)


def update_user_password(user_id: str, new_password_hash: str) -> bool:
    return get_store().update_user_password(user_id, new_password_hash)


def load_user_folders(user_id: str) -> Dict[str, Any]:
    return get_store().load_user_folders(user_id)


def save_user_folders(user_id: str, data: Any) -> Dict[str, Any]:
    return get_store().save_user_folders(user_id, data)


def load_user_bookmarks(user_id: str) -> Dict[str, str]:
    return get_store().load_user_bookmarks(user_id)


def save_user_bookmarks(user_id: str, data: Any) -> Dict[str, str]:
    return get_store().save_user_bookmarks(user_id, data)


def load_user_notes(user_id: str) -> Dict[str, str]:
    return get_store().load_user_notes(user_id)


def save_user_notes(user_id: str, data: Any) -> Dict[str, str]:
    return get_store().save_user_notes(user_id, data)


def get_user_bootstrap(user_id: str) -> Dict[str, Any]:
    folders = load_user_folders(user_id).get("folders", [])
    bookmarks = load_user_bookmarks(user_id)
    notes = load_user_notes(user_id)
    return {
        "folders": folders,
        "bookmarks": bookmarks,
        "notes": notes,
        "stats": _count_stats(folders, bookmarks, notes),
    }


def get_user_stats(user_id: str) -> Dict[str, int]:
    folders = load_user_folders(user_id).get("folders", [])
    bookmarks = load_user_bookmarks(user_id)
    notes = load_user_notes(user_id)
    return _count_stats(folders, bookmarks, notes)


def import_user_backup(user_id: str, backup: Dict[str, Any]) -> Dict[str, int]:
    if not isinstance(backup, dict):
        raise ValueError("File sao lưu không đúng định dạng JSON.")
    if "folders" in backup:
        save_user_folders(user_id, backup["folders"])
    if "bookmarks" in backup:
        save_user_bookmarks(user_id, backup["bookmarks"])
    if "notes" in backup:
        save_user_notes(user_id, backup["notes"])
    return get_user_stats(user_id)
