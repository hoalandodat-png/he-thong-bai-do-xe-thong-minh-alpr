# TASKS.md — Bảng Mục Lục & Tiến Độ Công Việc (3-AI)

> **Quy ước trạng thái:** `TODO` | `IN_PROGRESS` | `IN_REVIEW` | `DONE` (đã chuyển vào `_ai/archive/`)

| Mã Task | Tên & Phạm Vi Ngắn Gọn | Coder | Reviewer | Trạng Thái | Vị Trí Hồ Sơ |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `TASK-00` | Khởi tạo khung điều phối 3 AI & chuẩn hóa `docs/PLAN.md` | Gemini | User | `DONE` | `_ai/archive/TASK-00-setup/` |
| `TASK-01` | Chốt `src/contracts/` (9 bảng SQL, Webhook/WS schemas) & `src/core/` (Docker Compose + Postgres + MinIO init) | Gemini *(User ủy quyền)* | User | `DONE` | `_ai/archive/TASK-01-contracts-and-infra/` |
| `TASK-02` | Xây dựng Pipeline ALPR biển số VN (ONNX + PaddleOCR + Best-frame Voting + RTSP Reconnect + MinIO upload) | Gemini | User | `DONE` | `_ai/archive/TASK-02-ai-alpr-pipeline/` |
| `TASK-03` | Xây dựng Module Giám sát Ô đỗ Polygon (`supervision` + `shapely` phát hiện `EMPTY`/`OCCUPIED`/`MISPARKED`) | Gemini | User | `DONE` | `_ai/archive/TASK-03-ai-slot-detection/` |
| `TASK-04` | Phát triển Backend NestJS (Auth RBAC, AI Webhooks, Tính phí, `pg_trgm` Fuzzy Match, Socket.IO, Cron sự cố) | Gemini | User | `DONE` | `_ai/archive/TASK-04-backend-core-api/` |
| `TASK-05` | Phát triển Frontend Next.js (Trực cổng real-time, Sơ đồ bãi & vẽ Polygon, Báo cáo, Mobile PWA cho Bảo vệ) | Gemini | User | `DONE` | `_ai/archive/TASK-05-frontend-dashboard-pwa/` |
| `TASK-06` | Xuất dữ liệu Human-in-the-loop (`ocr-feedback/export`), Kiểm thử tích hợp 6 kịch bản E2E & Đo hiệu năng | Gemini | User | `DONE` | `_ai/archive/TASK-06-hitl-and-e2e/` |
