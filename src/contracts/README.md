# Giao Ước Dùng Chung (`src/contracts/`)

> **QUY TẮC BẮT BUỘC:** Đây là nguồn chân lý duy nhất (*Single Source of Truth*) kết nối `ai-service`, `backend` và `frontend`. Mặc định chỉ **Claude** tạo/sửa (hoặc AI được **User ủy quyền trực tiếp** trên `_ai/TASKS.md`). Khi triển khai `src/modules/*`, tuyệt đối không tự ý đổi tên trường hay đường dẫn lệch khỏi thư mục này.

## Danh Mục Tài Liệu Giao Ước (Đã chốt ở `TASK-01`)

1. **[db/init.sql](file:///f:/DUANMA/src/contracts/db/init.sql)**
   - Lược đồ PostgreSQL 16 với extension `pgcrypto` & `pg_trgm`.
   - Đầy đủ 9 bảng nghiệp vụ (`users`, `zones`, `cameras`, `parking_slots`, `pricing_rules`, `monthly_passes`, `parking_sessions`, `operational_incidents`, `ocr_feedback_samples`).
   - Toàn bộ cột ảnh dùng `*_key` (MinIO `object_key`), có partial index `idx_sessions_active_plate` & GIN trigram index `idx_sessions_active_plate_trgm`.
   - Có sẵn dữ liệu seed với UUID cố định (3 tài khoản `admin`/`operator01`/`guard01` mật khẩu `Password@123`, 2 khu vực, 3 camera, 10 ô đỗ `A-01..A-10`, 2 biểu phí, 2 vé tháng mẫu).

2. **[api/webhooks.schema.json](file:///f:/DUANMA/src/contracts/api/webhooks.schema.json)**
   - JSON Schema Draft 2020-12 cho 4 webhook nội bộ từ `ai-service` sang `backend` (bắt buộc header `X-Internal-API-Key`):
     - `POST /api/v1/alpr/entry`
     - `POST /api/v1/alpr/exit`
     - `POST /api/v1/vision/slots-status`
     - `POST /api/v1/cameras/:id/heartbeat`

3. **[api/rest-endpoints.md](file:///f:/DUANMA/src/contracts/api/rest-endpoints.md)**
   - Đặc tả toàn bộ REST API giữa `backend` ↔ `frontend` / Mobile PWA và các endpoint điều khiển nội bộ của `ai-service` (`/health`, `/predict/image`, `/stream/start`, `/stream/stop`).

4. **[ws/socket-events.schema.json](file:///f:/DUANMA/src/contracts/ws/socket-events.schema.json)**
   - Giao ước Socket.IO namespace `/realtime` với 3 room chuẩn (`gate:{camera_id}`, `zone:{zone_id}`, `ops:alerts`) và payload từng sự kiện real-time.
