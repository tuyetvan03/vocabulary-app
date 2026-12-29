"""HTTP API route handlers for VocabFlow multi-user backend."""

import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Mapping, Optional, Tuple

from . import auth, storage

ApiResponse = Tuple[int, Any, List[Tuple[str, str]]]


def _parse_json_body(raw_bytes: bytes) -> Any:
    if not raw_bytes:
        return {}
    return json.loads(raw_bytes.decode("utf-8"))


def _get_authenticated_user(headers: Optional[Mapping[str, Any]]) -> Optional[Dict[str, Any]]:
    token = auth.extract_token_from_headers(headers)
    if not token:
        return None
    payload = auth.verify_session_token(token)
    if not payload:
        return None
    return storage.get_user_by_id(payload["uid"])


def _unauthorized_response() -> ApiResponse:
    return (
        401,
        {"status": "error", "error": "Vui lòng đăng nhập để sử dụng dữ liệu tài khoản."},
        [],
    )


def _forbidden_admin_response() -> ApiResponse:
    return (
        403,
        {"status": "error", "error": "Chỉ tài khoản quản trị viên (tuyetvan) mới có quyền truy cập trang này."},
        [],
    )


def _require_admin(headers: Optional[Mapping[str, Any]]) -> Tuple[Optional[Dict[str, Any]], Optional[ApiResponse]]:
    user = _get_authenticated_user(headers)
    if not user:
        return None, _unauthorized_response()
    if not auth.is_admin_user(user):
        return None, _forbidden_admin_response()
    return user, None


def handle_get_api(path: str, headers: Optional[Mapping[str, Any]] = None) -> Optional[ApiResponse]:
    """Return (status_code, json_payload, extra_headers) if path matches an API route, else None."""
    if path == "/api/health":
        return (
            200,
            {
                "status": "ok",
                "service": "VocabFlow Multi-User API",
                "storage": storage.get_backend_mode(),
                "auth_required": True,
                "users_count": storage.list_users_count(),
            },
            [],
        )

    if path == "/api/auth/me":
        user = _get_authenticated_user(headers)
        if not user:
            return (
                200,
                {
                    "authenticated": False,
                    "user": None,
                    "storage": storage.get_backend_mode(),
                },
                [],
            )
        return (
            200,
            {
                "authenticated": True,
                "user": auth.to_public_user(user),
                "stats": storage.get_user_stats(user["id"]),
                "storage": storage.get_backend_mode(),
            },
            [],
        )

    # ---------------- ADMIN-ONLY READ ROUTES (STRICTLY tuyetvan OWNER) ----------------
    if path == "/api/admin/overview":
        admin_user, err_res = _require_admin(headers)
        if err_res is not None:
            return err_res

        all_users = storage.list_all_users()
        date_keys_7d = storage.get_last_n_vn_date_keys(7)
        system_daily_totals = {dk: 0 for dk in date_keys_7d}
        user_rows = []
        totals = {
            "total_users": len(all_users),
            "total_folders": 0,
            "total_lessons": 0,
            "total_words": 0,
            "total_bookmarks": 0,
            "total_notes": 0,
            "total_today_seconds": 0,
            "total_7d_seconds": 0,
            "active_today_users": 0,
        }

        for u in all_users:
            uid = u["id"]
            detail = storage.get_user_detailed_summary(uid)
            st = detail["stats"]
            act = storage.get_user_activity_last_7_days(uid, date_keys_7d)

            totals["total_folders"] += st["folders"]
            totals["total_lessons"] += st["lessons"]
            totals["total_words"] += st["words"]
            totals["total_bookmarks"] += st["bookmarks"]
            totals["total_notes"] += st["notes"]
            totals["total_today_seconds"] += act["today_seconds"]
            totals["total_7d_seconds"] += act["total_7d_seconds"]
            if act["today_seconds"] > 0:
                totals["active_today_users"] += 1

            for item in act["days"]:
                system_daily_totals[item["date"]] += item["seconds"]

            pub = auth.to_public_user(u)
            pub["stats"] = st
            pub["activity"] = act
            user_rows.append(pub)

        system_activity_7d = [
            {"date": dk, "seconds": system_daily_totals[dk]} for dk in date_keys_7d
        ]

        return (
            200,
            {
                "status": "ok",
                "storage": storage.get_backend_mode(),
                "admin": auth.to_public_user(admin_user),  # type: ignore
                "summary": totals,
                "activity_dates": date_keys_7d,
                "system_activity_7d": system_activity_7d,
                "users": user_rows,
            },
            [],
        )

    if path.startswith("/api/admin/users/"):
        _, err_res = _require_admin(headers)
        if err_res is not None:
            return err_res

        target_uid = path[len("/api/admin/users/"):].strip().strip("/")
        target_user = storage.get_user_by_id(target_uid)
        if not target_user:
            return 404, {"status": "error", "error": "Không tìm thấy tài khoản này."}, []

        detail = storage.get_user_detailed_summary(target_user["id"])
        act = storage.get_user_activity_last_7_days(target_user["id"])
        return (
            200,
            {
                "status": "ok",
                "user": auth.to_public_user(target_user),
                "stats": detail["stats"],
                "folders": detail["folders"],
                "activity": act,
            },
            [],
        )

    # All data endpoints below require a logged-in user
    if path in (
        "/api/bootstrap",
        "/api/folders",
        "/api/load-folders",
        "/api/bookmarks",
        "/api/load-bookmarks",
        "/api/notes",
        "/api/load-notes",
        "/api/backup",
    ):
        user = _get_authenticated_user(headers)
        if not user:
            return _unauthorized_response()
        uid = user["id"]

        if path == "/api/bootstrap":
            data = storage.get_user_bootstrap(uid)
            data["user"] = auth.to_public_user(user)
            data["storage"] = storage.get_backend_mode()
            return 200, data, []

        if path in ("/api/folders", "/api/load-folders"):
            return 200, storage.load_user_folders(uid), []

        if path in ("/api/bookmarks", "/api/load-bookmarks"):
            return 200, {"bookmarks": storage.load_user_bookmarks(uid)}, []

        if path in ("/api/notes", "/api/load-notes"):
            return 200, {"notes": storage.load_user_notes(uid)}, []

        if path == "/api/backup":
            boot = storage.get_user_bootstrap(uid)
            return (
                200,
                {
                    "version": 1,
                    "app": "VocabFlow CEFR",
                    "exported_at": datetime.now(timezone.utc).isoformat(),
                    "username": user["username"],
                    "folders": boot["folders"],
                    "bookmarks": boot["bookmarks"],
                    "notes": boot["notes"],
                },
                [],
            )

    return None


def handle_post_api(
    path: str,
    raw_body: bytes,
    headers: Optional[Mapping[str, Any]] = None,
) -> Optional[ApiResponse]:
    """Return (status_code, json_payload, extra_headers) if path matches an API route, else None."""
    try:
        data = _parse_json_body(raw_body)
    except Exception as exc:
        return 400, {"status": "error", "error": f"Dữ liệu JSON không hợp lệ: {exc}"}, []

    secure_cookie = auth.is_https_request(headers)

    # ---------------- PUBLIC AUTH ROUTES ----------------
    if path == "/api/auth/register":
        if not isinstance(data, dict):
            return 400, {"status": "error", "error": "Dữ liệu đăng ký không hợp lệ."}, []

        ok_u, res_u = auth.validate_username(data.get("username", ""))
        if not ok_u:
            return 400, {"status": "error", "error": res_u}, []

        ok_p, res_p = auth.validate_password(data.get("password", ""))
        if not ok_p:
            return 400, {"status": "error", "error": res_p}, []

        display_name = str(data.get("display_name") or "").strip()[:48] or res_u

        try:
            pw_hash = auth.hash_password(res_p)
            user = storage.create_user(res_u, display_name, pw_hash, role="user")
            storage.touch_user_login(user["id"])
        except ValueError as exc:
            return 409, {"status": "error", "error": str(exc)}, []
        except Exception as exc:
            return 500, {"status": "error", "error": f"Lỗi tạo tài khoản: {exc}"}, []

        token = auth.create_session_token(user)
        return (
            201,
            {
                "status": "ok",
                "user": auth.to_public_user(user),
                "token": token,
                "storage": storage.get_backend_mode(),
            },
            [("Set-Cookie", auth.build_session_cookie(token, secure=secure_cookie))],
        )

    if path == "/api/auth/login":
        if not isinstance(data, dict):
            return 400, {"status": "error", "error": "Dữ liệu đăng nhập không hợp lệ."}, []

        username = str(data.get("username") or "").strip()
        password = str(data.get("password") or "")
        if not username or not password:
            return 400, {"status": "error", "error": "Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu."}, []

        user = storage.get_user_by_username(username)
        if not user or not auth.verify_password(password, user.get("password_hash", "")):
            return 401, {"status": "error", "error": "Tên đăng nhập hoặc mật khẩu không đúng."}, []

        storage.touch_user_login(user["id"])
        token = auth.create_session_token(user)
        return (
            200,
            {
                "status": "ok",
                "user": auth.to_public_user(user),
                "token": token,
                "storage": storage.get_backend_mode(),
            },
            [("Set-Cookie", auth.build_session_cookie(token, secure=secure_cookie))],
        )

    if path == "/api/auth/logout":
        return (
            200,
            {"status": "ok"},
            [("Set-Cookie", auth.build_clear_cookie(secure=secure_cookie))],
        )

    # ---------------- PROTECTED AUTH & DATA ROUTES ----------------
    if path == "/api/auth/change-password":
        user = _get_authenticated_user(headers)
        if not user:
            return _unauthorized_response()
        if not isinstance(data, dict):
            return 400, {"status": "error", "error": "Dữ liệu không hợp lệ."}, []

        current_pw = str(data.get("current_password") or "")
        new_pw = str(data.get("new_password") or "")
        if not auth.verify_password(current_pw, user.get("password_hash", "")):
            return 400, {"status": "error", "error": "Mật khẩu hiện tại không đúng."}, []

        ok_p, res_p = auth.validate_password(new_pw)
        if not ok_p:
            return 400, {"status": "error", "error": res_p}, []

        storage.update_user_password(user["id"], auth.hash_password(res_p))
        return 200, {"status": "ok", "message": "Đã đổi mật khẩu thành công!"}, []

    # ---------------- ADMIN-ONLY WRITE ROUTES (STRICTLY tuyetvan OWNER) ----------------
    if path == "/api/admin/create-user":
        _, err_res = _require_admin(headers)
        if err_res is not None:
            return err_res
        if not isinstance(data, dict):
            return 400, {"status": "error", "error": "Dữ liệu không hợp lệ."}, []

        ok_u, res_u = auth.validate_username(data.get("username", ""))
        if not ok_u:
            return 400, {"status": "error", "error": res_u}, []

        ok_p, res_p = auth.validate_password(data.get("password", ""))
        if not ok_p:
            return 400, {"status": "error", "error": res_p}, []

        display_name = str(data.get("display_name") or "").strip()[:48] or res_u
        try:
            new_user = storage.create_user(res_u, display_name, auth.hash_password(res_p), role="user")
        except ValueError as exc:
            return 409, {"status": "error", "error": str(exc)}, []
        except Exception as exc:
            return 500, {"status": "error", "error": str(exc)}, []

        return 201, {"status": "ok", "user": auth.to_public_user(new_user)}, []

    if path == "/api/admin/reset-password":
        _, err_res = _require_admin(headers)
        if err_res is not None:
            return err_res
        if not isinstance(data, dict):
            return 400, {"status": "error", "error": "Dữ liệu không hợp lệ."}, []

        target_uid = str(data.get("user_id") or "").strip()
        target_user = storage.get_user_by_id(target_uid)
        if not target_user:
            return 404, {"status": "error", "error": "Không tìm thấy tài khoản cần đổi mật khẩu."}, []

        ok_p, res_p = auth.validate_password(data.get("new_password", ""))
        if not ok_p:
            return 400, {"status": "error", "error": res_p}, []

        storage.update_user_password(target_user["id"], auth.hash_password(res_p))
        return 200, {"status": "ok", "message": f"Đã đặt lại mật khẩu cho tài khoản @{target_user['username']}."}, []

    if path == "/api/admin/delete-user":
        admin_user, err_res = _require_admin(headers)
        if err_res is not None:
            return err_res
        if not isinstance(data, dict):
            return 400, {"status": "error", "error": "Dữ liệu không hợp lệ."}, []

        target_uid = str(data.get("user_id") or "").strip()
        target_user = storage.get_user_by_id(target_uid)
        if not target_user:
            return 404, {"status": "error", "error": "Không tìm thấy tài khoản cần xóa."}, []

        if auth.is_admin_user(target_user) or (admin_user and target_user["id"] == admin_user["id"]):
            return 400, {"status": "error", "error": "Không thể xóa tài khoản quản trị viên chính (tuyetvan)."}, []

        storage.delete_user_and_data(target_user["id"])
        return 200, {"status": "ok", "message": f"Đã xóa tài khoản @{target_user['username']} cùng toàn bộ dữ liệu."}, []

    if path == "/api/activity/heartbeat":
        user = _get_authenticated_user(headers)
        if not user:
            return _unauthorized_response()
        if not isinstance(data, dict):
            return 400, {"status": "error", "error": "Invalid heartbeat payload."}, []
        try:
            sec = int(data.get("seconds", 0))
        except Exception:
            sec = 0
        if sec <= 0:
            return 200, {"status": "ok", "recorded": 0}, []
        res = storage.record_user_activity(user["id"], sec)
        return 200, {"status": "ok", **res}, []

    if path in (
        "/api/folders",
        "/api/save-folders",
        "/api/bookmarks",
        "/api/save-bookmarks",
        "/api/notes",
        "/api/save-notes",
        "/api/backup",
    ):
        user = _get_authenticated_user(headers)
        if not user:
            return _unauthorized_response()
        uid = user["id"]

        try:
            if path in ("/api/folders", "/api/save-folders"):
                saved = storage.save_user_folders(uid, data)
                return 200, {"status": "ok", "count": len(saved.get("folders", []))}, []

            if path in ("/api/bookmarks", "/api/save-bookmarks"):
                payload = data.get("bookmarks", data) if isinstance(data, dict) and "bookmarks" in data else data
                saved = storage.save_user_bookmarks(uid, payload)
                return 200, {"status": "ok", "count": len(saved)}, []

            if path in ("/api/notes", "/api/save-notes"):
                notes_dict = data.get("notes", data) if isinstance(data, dict) and "notes" in data else data
                saved = storage.save_user_notes(uid, notes_dict)
                return 200, {"status": "ok", "count": len(saved)}, []

            if path == "/api/backup":
                stats = storage.import_user_backup(uid, data)
                return 200, {"status": "ok", "stats": stats}, []
        except ValueError as exc:
            return 400, {"status": "error", "error": str(exc)}, []
        except Exception as exc:
            return 500, {"status": "error", "error": str(exc)}, []

    return None
