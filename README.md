# VocabFlow CEFR — Frontend & Backend Architecture

## Cấu trúc thư mục

```text
Vocabulary/
├── backend/                     # Backend Python REST API & lưu trữ dữ liệu
│   ├── __init__.py
│   ├── config.py                # Cấu hình đường dẫn, cổng (mặc định 8000)
│   ├── storage.py               # Đọc/ghi JSON an toàn đa luồng + đồng bộ snapshot
│   ├── routes.py                # REST API (/api/health, /api/bootstrap, /api/folders, /api/bookmarks, /api/notes)
│   ├── server.py                # ThreadingHTTPServer phục vụ API + tệp tĩnh frontend
│   └── data/                    # Cơ sở dữ liệu JSON
│       ├── user_folders.json
│       ├── bookmarks.json
│       └── notes.json
├── frontend/                    # Giao diện người dùng (Vertical Sidebar Studio)
│   ├── index.html
│   ├── css/
│   │   └── styles.css
│   └── js/
│       ├── api.js               # Client gọi Backend REST API (hỗ trợ cả tách origin CORS)
│       ├── app.js               # Logic ứng dụng & điều khiển giao diện
│       └── user_folders_data.js # Snapshot tự đồng bộ hỗ trợ chế độ offline
├── server.py                    # Trình khởi chạy nhanh (gọi backend.server)
└── start.bat                    # Khởi chạy nhanh 1 click trên Windows
```

## Cách chạy

- **Cách 1 (Nhanh nhất):** Chạy `start.bat` hoặc mở terminal:
  ```bash
  python server.py
  ```
  (hoặc `python -m backend.server`) rồi truy cập `http://localhost:8000`.

- **Cách 2 (Tách riêng Frontend & Backend):**
  - Backend: `python -m backend.server` (chạy tại `http://localhost:8000`).
  - Frontend: mở `frontend/index.html` bằng Live Server hoặc HTTP server khác — `frontend/js/api.js` tự động kết nối tới `http://localhost:8000` qua CORS.

