# Spec: TASK-01 — Thiết Lập Giao Ước Dùng Chung (`src/contracts/`) & Hạ Tầng Lõi (`src/core/`)

- **Coder:** Claude (Độc quyền `src/contracts/`, ưu tiên `src/core/`)
- **Reviewer:** Gemini hoặc ChatGPT/Codex
- **Giai đoạn:** Giai đoạn 1 (Mở khóa cho 3 AI code song song)

---

## 1. Mục Tiêu
Chốt toàn bộ lược đồ cơ sở dữ liệu PostgreSQL (9 bảng + `pg_trgm` + seed data), định nghĩa đầy đủ giao ước REST/Webhook/WebSocket trong `src/contracts/`, và dựng hạ tầng Docker Compose chạy thành công `postgres` + `minio` (`alpr-evidence` bucket + lifecycle) trong `src/core/`.

## 2. Read Scope (Chỉ đọc các file sau)
- `_ai/RULES.md`
- `_ai/DECISIONS.md`
- `_ai/ARCHITECTURE.md`
- `docs/PLAN.md` (Mục 1, Mục 4 và Giai đoạn 1 ở Mục 5)

## 3. Target Files (Các file được phép tạo/sửa)
- `src/contracts/README.md`
- `src/contracts/db/init.sql`
- `src/contracts/api/webhooks.schema.json`
- `src/contracts/api/rest-endpoints.md`
- `src/contracts/ws/socket-events.schema.json`
- `src/core/README.md`
- `src/core/.env.example`
- `src/core/docker-compose.yml`
- `src/core/minio/init-bucket.sh` (hoặc service `minio-init` tương đương trong `docker-compose.yml`)

## 4. Out of Scope (Không làm trong Task này)
- Chưa viết mã nguồn nghiệp vụ bên trong `src/modules/ai-service/`, `src/modules/backend/`, `src/modules/frontend/`.
- Không tải trọng số YOLO hay dataset vào repo.

## 5. Skills Áp Dụng
- `_ai/skills/task-execution.md` (cho Coder)
- `_ai/skills/code-review.md` (cho Reviewer)

## 6. Tiêu Chí Nghiệm Thu (DoD)
- [ ] `src/contracts/db/init.sql` bật `pg_trgm`, tạo đủ 9 bảng với cột ảnh dùng `*_key` (`object_key`), có index cho phiên `PARKED` + trigram index cho biển số, kèm dữ liệu seed (2 khu vực, 3 camera, 10 ô đỗ, biểu phí, 3 tài khoản `ADMIN`/`OPERATOR`/`GUARD`).
- [ ] Giao ước Webhook (`/api/v1/alpr/entry`, `/api/v1/alpr/exit`, `/api/v1/vision/slots-status`, `/api/v1/cameras/:id/heartbeat`) quy định rõ header `X-Internal-API-Key` và kiểu dữ liệu từng trường.
- [ ] Giao ước Socket.IO quy định rõ 3 room (`gate:{camera_id}`, `zone:{zone_id}`, `ops:alerts`) và payload sự kiện.
- [ ] Chạy `docker compose -f src/core/docker-compose.yml up -d postgres minio minio-init` thành công, tạo sẵn bucket `alpr-evidence` và chính sách Lifecycle tự xóa prefix `sessions/` cũ mà vẫn giữ `incidents/` và `feedback/`.
