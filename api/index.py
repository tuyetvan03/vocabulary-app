"""Vercel Python Serverless entrypoint — reuses backend.routes with MongoDB Atlas."""

import json
import sys
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.routes import handle_get_api, handle_post_api  # noqa: E402


def _resolve_api_path(raw_path: str) -> str:
    parsed = urlparse(raw_path)
    qs = parse_qs(parsed.query)
    forwarded = qs.get("__path")
    if forwarded and forwarded[0]:
        path = forwarded[0]
        return path if path.startswith("/") else f"/{path}"
    return parsed.path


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
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")

    def _write_json(self, status_code, payload, extra_headers=None):
        encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self._send_cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        if extra_headers:
            for k, v in extra_headers:
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(encoded)

    def do_OPTIONS(self):
        self.send_response(204)
        self._send_cors()
        self.end_headers()

    def do_GET(self):
        req_path = _resolve_api_path(self.path)
        res = handle_get_api(req_path, self.headers)
        if res is None:
            self._write_json(404, {"status": "error", "error": f"Unknown API endpoint: {req_path}"})
            return
        self._write_json(*res)

    def do_POST(self):
        req_path = _resolve_api_path(self.path)
        length = int(self.headers.get("Content-Length", "0") or "0")
        body = self.rfile.read(length) if length > 0 else b""
        res = handle_post_api(req_path, body, self.headers)
        if res is None:
            self._write_json(404, {"status": "error", "error": f"Unknown API endpoint: {req_path}"})
            return
        self._write_json(*res)
