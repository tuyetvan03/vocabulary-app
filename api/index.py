"""Vercel Python Serverless entrypoint — serves Frontend static files + Multi-User API."""

import json
import mimetypes
import sys
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.config import FRONTEND_DIR  # noqa: E402
from backend.routes import handle_get_api, handle_post_api  # noqa: E402

_FRONTEND_ROOT = FRONTEND_DIR.resolve()
_MIME_OVERRIDES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
}


def _resolve_req_path(raw_path: str) -> str:
    parsed = urlparse(raw_path)
    qs = parse_qs(parsed.query)
    forwarded = qs.get("__path")
    if forwarded and forwarded[0]:
        path = forwarded[0]
        return path if path.startswith("/") else f"/{path}"
    return parsed.path or "/"


def _resolve_static_file(req_path: str):
    """Safely resolve a static asset inside frontend/, returning (Path, content_type) or None."""
    clean = unquote(req_path).split("?", 1)[0].lstrip("/")
    if not clean or clean.endswith("/"):
        clean = f"{clean}index.html"

    try:
        candidate = (_FRONTEND_ROOT / clean).resolve()
        candidate.relative_to(_FRONTEND_ROOT)
    except Exception:
        return None

    if candidate.is_dir():
        candidate = (candidate / "index.html").resolve()
        try:
            candidate.relative_to(_FRONTEND_ROOT)
        except Exception:
            return None

    if not candidate.exists() or not candidate.is_file():
        return None

    ext = candidate.suffix.lower()
    content_type = _MIME_OVERRIDES.get(ext)
    if not content_type:
        guessed, _ = mimetypes.guess_type(str(candidate))
        content_type = guessed or "application/octet-stream"
    return candidate, content_type


class handler(BaseHTTPRequestHandler):
    def _send_cors(self):
        origin = self.headers.get("Origin") if self.headers else None
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Credentials", "true")
            self.send_header("Vary", "Origin")
        else:
            self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")

    def _write_json(self, status_code, payload, extra_headers=None):
        encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self._send_cors()
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        if extra_headers:
            for k, v in extra_headers:
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(encoded)

    def _write_static(self, file_path: Path, content_type: str):
        raw = file_path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(raw)))
        if file_path.suffix.lower() == ".html" or file_path.name == "sw.js":
            self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
            if file_path.name == "sw.js":
                self.send_header("Service-Worker-Allowed", "/")
        else:
            self.send_header("Cache-Control", "public, max-age=3600")
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self):
        self.send_response(204)
        self._send_cors()
        self.end_headers()

    def do_GET(self):
        req_path = _resolve_req_path(self.path)

        if req_path.startswith("/api/"):
            res = handle_get_api(req_path, self.headers)
            if res is None:
                self._write_json(404, {"status": "error", "error": f"Unknown API endpoint: {req_path}"})
                return
            self._write_json(*res)
            return

        if req_path in ("/admin", "/admin/"):
            admin_match = _resolve_static_file("/admin.html")
            if admin_match is not None:
                self._write_static(*admin_match)
                return

        static_match = _resolve_static_file(req_path)
        if static_match is not None:
            self._write_static(*static_match)
            return

        # SPA fallback to frontend/index.html for clean routes without extension
        if "." not in Path(req_path).name:
            index_match = _resolve_static_file("/index.html")
            if index_match is not None:
                self._write_static(*index_match)
                return

        self._write_json(404, {"status": "error", "error": f"Not found: {req_path}"})

    def do_POST(self):
        req_path = _resolve_req_path(self.path)
        length = int(self.headers.get("Content-Length", "0") or "0")
        body = self.rfile.read(length) if length > 0 else b""
        res = handle_post_api(req_path, body, self.headers)
        if res is None:
            self._write_json(404, {"status": "error", "error": f"Unknown API endpoint: {req_path}"})
            return
        self._write_json(*res)
