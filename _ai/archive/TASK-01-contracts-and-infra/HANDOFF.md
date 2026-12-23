# HANDOFF: TASK-01 — Giao Ước Dùng Chung (`src/contracts/`) & Hạ Tầng Lõi (`src/core/`)

- **Trạng thái hiện tại:** `IN_REVIEW`
- **Người thực hiện (Coder):** Gemini *(được User ủy quyền trực tiếp)*
- **Ngày bàn giao:** 2026-12-22

---

## 1. Danh Sách File Đã Tạo / Cập Nhật (`Target Files`)

### Giao ước dùng chung (`src/contracts/`)
1. `src/contracts/README.md`: Mục lục & quy tắc bảo vệ giao ước.
2. `src/contracts/db/init.sql`:
   - Kích hoạt `pgcrypto` (sinh UUID + bcrypt password hash) và `pg_trgm` (Fuzzy Matching).
   - Tạo đủ **9 bảng**: `users`, `zones`, `cameras`, `parking_slots`, `pricing_rules`, `monthly_passes`, `parking_sessions`, `operational_incidents`, `ocr_feedback_samples`.
   - Toàn bộ cột ảnh dùng `*_key` (`object_key` tương đối trên MinIO), không lưu cứng `http://minio:9000/...`.
   - Tạo partial index `idx_sessions_active_plate` & GIN trigram index `idx_sessions_active_plate_trgm` cho `status = 'PARKED'`, kèm trigger tự cập nhật `updated_at`.
   - Seed dữ liệu mẫu idempotent với UUID cố định: 3 tài khoản (`admin`, `operator01`, `guard01` — mật khẩu demo: `Password@123`), 2 khu vực (`ZONE_A_CAR`, `ZONE_B_MOTO`), 3 camera (`ENTRY`, `EXIT`, `OVERVIEW`), 10 ô đỗ `A-01..A-10` kèm tọa độ polygon `1280x720`, 2 biểu phí, 2 vé tháng mẫu còn hạn.
3. `src/contracts/api/webhooks.schema.json`:
   - JSON Schema Draft 2020-12 cho 4 webhook nội bộ (`POST /api/v1/alpr/entry`, `POST /api/v1/alpr/exit`, `POST /api/v1/vision/slots-status`, `POST /api/v1/cameras/:id/heartbeat`), bắt buộc header `X-Internal-API-Key` và regex kiểm tra định dạng `ObjectKey`.
4. `src/contracts/api/rest-endpoints.md`:
   - Đặc tả chi tiết toàn bộ REST API của `backend` (`/api/v1/*`) và `ai-service` (`/health`, `/predict/image`, `/stream/start`, `/stream/stop`), bao gồm quy tắc copy ảnh sang prefix `feedback/` khi nhân viên sửa biển số tay (`PATCH /api/v1/sessions/:id/correct-plate`).
5. `src/contracts/ws/socket-events.schema.json`:
   - JSON Schema cho namespace `/realtime`, 3 room chuẩn (`gate:{camera_id}`, `zone:{zone_id}`, `ops:alerts`) và 7 sự kiện real-time.

### Hạ tầng lõi (`src/core/`)
6. `src/core/.env.example`: Đầy đủ biến môi trường cho cả 5 container + thông số Best-frame Voting / Cooldown 15s / IoU `MISPARKED`.
7. `src/core/docker-compose.yml`: Mạng `alpr_net`, healthcheck cho `postgres:16-alpine` & `minio`, job `minio-init` chống lỗi CRLF trên Windows (`tr -d '\r'`), cùng khai báo sẵn `backend`, `ai-service`, `frontend`.
8. `src/core/minio/init-bucket.sh`: Tạo bucket `alpr-evidence`, khởi tạo 3 prefix (`sessions/`, `incidents/`, `feedback/`) và nạp chính sách Lifecycle xóa tự động `sessions/` sau 45 ngày.
9. `src/core/README.md`: Hướng dẫn khởi chạy nhanh hạ tầng.

---

## 2. Kết Quả Kiểm Chứng Đã Chạy

- Đã chạy script kiểm định tự động `python f:\DUANMA\_ai\sandbox\gemini\validate_task01.py`:
  - `[OK]` Parse thành công JSON Schema của `webhooks.schema.json` & `socket-events.schema.json`.
  - `[OK]` Xác thực đủ 4 webhook endpoints + header `X-Internal-API-Key` + regex 3 room Socket.IO.
  - `[OK]` Xác thực đủ 9 bảng PostgreSQL, `pg_trgm`, `pgcrypto`, `idx_sessions_active_plate`, `idx_sessions_active_plate_trgm`, cân bằng ngoặc SQL và parse hợp lệ toàn bộ 14 chuỗi `::jsonb` trong dữ liệu seed.
  - `[OK]` Xác thực cấu trúc `docker-compose.yml` và Lifecycle rule trong `init-bucket.sh`.
- **Ghi chú môi trường máy chủ hiện tại:** Máy đã có sẵn `Python 3.14` và `Node.js`, nhưng **chưa cài đặt (hoặc chưa đưa vào PATH) Docker Desktop**. Khi cài Docker Desktop xong, chỉ cần chạy:
  ```powershell
  docker compose -f src/core/docker-compose.yml up -d postgres minio minio-init
  ```

---

## 3. Lưu Ý Quan Trọng Cho Reviewer & Các Task Song Song Tiếp Theo (`TASK-02..05`)

1. **UUID Seed Cố Định:** `init.sql` đã cấp UUID cố định dễ nhớ cho 3 camera (`30000000-0000-4000-8000-000000000001..3`) và 2 khu vực (`20000000-0000-4000-8000-000000000001..2`). `TASK-02..05` có thể dùng thẳng các UUID này làm cấu hình mặc định khi demo.
2. **Bảo Toàn Mẫu Huấn Luyện Lại (`feedback/`):** Khi Backend xử lý `PATCH /api/v1/sessions/:id/correct-plate`, nhớ copy object ảnh crop từ `sessions/...` sang `feedback/...` trên MinIO rồi lưu key mới vào `ocr_feedback_samples.crop_key` để rule Lifecycle 45 ngày của `sessions/` không xóa mất ảnh huấn luyện.
