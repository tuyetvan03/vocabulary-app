"""VocabFlow HTTP Server — serves Multi-User REST API + Frontend static files."""

import json
import socket
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, List, Tuple
from urllib.parse import urlparse

from . import storage
from .config import DATA_DIR, FRONTEND_DIR, HOST, PORT
from .routes import handle_get_api, handle_post_api

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")


class VocabFlowHandler(SimpleHTTPRequestHandler):
    """Serves API endpoints under /api/* and static files from frontend/."""

    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".svg": "image/svg+xml",
        ".json": "application/json; charset=utf-8",
        ".webmanifest": "application/manifest+json; charset=utf-8",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(FRONTEND_DIR), **kwargs)

    def end_headers(self):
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
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        if self.path and urlparse(self.path).path == "/sw.js":
            self.send_header("Service-Worker-Allowed", "/")
        super().end_headers()

    def _send_json(
        self,
        status_code: int,
        payload: Any,
        extra_headers: List[Tuple[str, str]] = None,
    ) -> None:
        encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        if extra_headers:
            for h_name, h_val in extra_headers:
                self.send_header(h_name, h_val)
        self.end_headers()
        self.wfile.write(encoded)

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        req_path = urlparse(self.path).path
        api_result = handle_get_api(req_path, self.headers)
        if api_result is not None:
            status_code, payload, extra_headers = api_result
            self._send_json(status_code, payload, extra_headers)
            return
        if req_path in ("/admin", "/admin/"):
            self.path = "/admin.html"
        super().do_GET()

    def do_POST(self):
        req_path = urlparse(self.path).path
        content_length = int(self.headers.get("Content-Length", "0") or "0")
        raw_body = self.rfile.read(content_length) if content_length > 0 else b""

        api_result = handle_post_api(req_path, raw_body, self.headers)
        if api_result is not None:
            status_code, payload, extra_headers = api_result
            self._send_json(status_code, payload, extra_headers)
            return

        self._send_json(404, {"status": "error", "error": f"Unknown API endpoint: {req_path}"})


def _get_local_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


class VocabFlowHTTPServer(ThreadingHTTPServer):
    """Prevent silent port shadowing on Windows when an older server is still running."""

    allow_reuse_address = sys.platform != "win32"


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    mode = storage.get_backend_mode()
    users_count = storage.list_users_count()
    httpd = VocabFlowHTTPServer((HOST, PORT), VocabFlowHandler)
    local_ip = _get_local_ip()

    print("=" * 64)
    print("  VOCABFLOW STUDIO — MULTI-USER AUTH & API SERVER READY")
    print(f"  Storage     : {mode.upper()} ({users_count} tài khoản)")
    print(f"  Local URL   : http://localhost:{PORT}")
    print(f"  Mobile LAN  : http://{local_ip}:{PORT}  (cùng Wi-Fi)")
    print(f"  Frontend dir: {FRONTEND_DIR}")
    print(f"  Backend data: {DATA_DIR}")
    print(f"  Health API  : http://localhost:{PORT}/api/health")
    print("=" * 64)

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
