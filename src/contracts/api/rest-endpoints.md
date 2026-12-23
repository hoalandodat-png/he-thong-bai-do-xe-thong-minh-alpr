# Giao Ước REST API (`backend` ↔ `frontend` / Mobile PWA & `ai-service`)

- **Base Prefix của Backend (`NestJS`):** `/api/v1`
- **Định dạng trả về chuẩn:**
  ```json
  {
    "success": true,
    "data": {},
    "meta": {}
  }
  ```
- **Định dạng lỗi chuẩn:**
  ```json
  {
    "success": false,
    "error": {
      "code": "PLATE_NOT_FOUND",
      "message": "Không tìm thấy phiên đỗ đang hoạt động khớp tuyệt đối",
      "details": {}
    }
  }
  ```

---

## 1. Xác Thực & Phân Quyền (`Auth`)

| Method & Path | Quyền (RBAC) | Mô tả & Payload chính |
| :--- | :--- | :--- |
| `POST /api/v1/auth/login` | Public | Body: `{ "username": "operator01", "password": "Password@123" }` → Trả `{ "access_token": "<JWT>", "user": { "id", "username", "full_name", "role" } }`. |
| `GET /api/v1/auth/me` | `ADMIN`, `OPERATOR`, `GUARD` | Trả thông tin người dùng hiện tại từ Bearer JWT. |

---

## 2. Nhóm AI Ingestion Webhooks (Bảo vệ bằng `X-Internal-API-Key`)

Chi tiết JSON Schema xem tại [webhooks.schema.json](file:///f:/DUANMA/src/contracts/api/webhooks.schema.json):
- `POST /api/v1/alpr/entry` → Trả `{ "session": ParkingSession, "deduplicated": boolean }`.
- `POST /api/v1/alpr/exit` → Trả:
  - Khi khớp tuyệt đối (`match_type: "EXACT"`): `{ "match_type": "EXACT", "session": ParkingSession, "fee_amount": number, "is_monthly_pass": boolean, "fuzzy_candidates": [] }`.
  - Khi lệch ký tự (`match_type: "FUZZY"` hoặc `"NONE"`): `{ "match_type": "FUZZY", "session": null, "incident_id": "uuid", "fuzzy_candidates": [ { "session_id", "plate_display", "plate_normalized", "similarity_score", "entry_at", "entry_crop_url", "entry_panorama_url" } ] }`.
- `POST /api/v1/vision/slots-status` → Trả `{ "updated_count": number, "occupancy_pct": number, "created_incidents": number }`.
- `POST /api/v1/cameras/:id/heartbeat` → Trả `{ "camera_id": "uuid", "status": "ONLINE", "auto_resolved_incident": boolean }`.

---

## 3. Quản Lý Phiên Đỗ Xe & Trực Cổng (`Sessions`)

| Method & Path | Quyền (RBAC) | Mô tả & Quy tắc nghiệp vụ bắt buộc |
| :--- | :--- | :--- |
| `GET /api/v1/sessions` | `ADMIN`, `OPERATOR` | Query: `status` (`PARKED`/`COMPLETED`/`FLAGGED`), `plate` (hỗ trợ tìm mờ `pg_trgm`), `zone_id`, `page`, `limit`. Mọi trường `*_key` được Backend kèm thêm `*_url` qua `/api/v1/storage/...`. |
| `GET /api/v1/sessions/:id` | `ADMIN`, `OPERATOR` | Chi tiết phiên đỗ + thông tin vé tháng / biểu phí áp dụng. |
| `GET /api/v1/sessions/fuzzy-search?plate=...` | `ADMIN`, `OPERATOR` | Trả Top 3 phiên `PARKED` có `similarity(plate_normalized, query)` cao nhất từ `pg_trgm` kèm ảnh lúc vào. |
| `PATCH /api/v1/sessions/:id/correct-plate` | `ADMIN`, `OPERATOR` | Body: `{ "corrected_plate": "30A-123.45", "capture_stage": "ENTRY" \| "EXIT" }`. **Bắt buộc:** (1) Chuẩn hóa lại `plate_normalized`, đặt `is_manual_corrected = true`; (2) Copy ảnh crop từ `sessions/...` sang `feedback/...` trên MinIO (để tránh Lifecycle xóa mất); (3) Tự động ghi 1 bản ghi vào `ocr_feedback_samples`. |
| `POST /api/v1/sessions/:id/checkout` | `ADMIN`, `OPERATOR` | Body tùy chọn: `{ "exit_panorama_key"?, "exit_crop_key"?, "override_fee_amount"?, "notes"? }`. Chốt phí, đổi trạng thái sang `COMPLETED`, đóng sự cố `PLATE_MISMATCH` liên quan (nếu có) và phát sự kiện mở barrier qua Socket.IO. |

---

## 4. Khu Vực, Camera & Sơ Đồ Ô Đỗ (`Zones`, `Cameras`, `Slots`)

| Method & Path | Quyền (RBAC) | Mô tả |
| :--- | :--- | :--- |
| `GET /api/v1/zones` | `ADMIN`, `OPERATOR`, `GUARD` | Danh sách khu vực kèm số lượng xe đang đỗ (`occupied_count`, `misparked_count`, `occupancy_pct`). |
| `GET /api/v1/zones/:id/slots` | `ADMIN`, `OPERATOR`, `GUARD` | Danh sách toàn bộ `parking_slots` (kèm `polygon_coords` và `status`) để vẽ sơ đồ bãi xe. |
| `PUT /api/v1/cameras/:id/slots-polygons` | `ADMIN` | Body: `{ "reference_image_key"?, "slots": [ { "slot_code": "A-01", "vehicle_type": "CAR", "polygon_coords": [[x,y],...] } ] }`. Lưu cấu hình đa giác vẽ từ giao diện Admin. |
| `GET /api/v1/cameras` | `ADMIN`, `OPERATOR`, `GUARD` | Danh sách camera, trạng thái `ONLINE`/`OFFLINE`, `fps`, `last_heartbeat_at` và `roi_coords` (ai-service cũng có thể đọc qua `X-Internal-API-Key`). |

---

## 5. Vé Tháng & Biểu Phí (`Monthly Passes` & `Pricing Rules`)

| Method & Path | Quyền (RBAC) | Mô tả |
| :--- | :--- | :--- |
| `GET /api/v1/monthly-passes` | `ADMIN`, `OPERATOR` | Danh sách & tìm kiếm vé tháng theo biển số / số điện thoại / trạng thái. |
| `POST /api/v1/monthly-passes` | `ADMIN`, `OPERATOR` | Tạo vé tháng mới (tự sinh `plate_normalized` từ `plate_display`). |
| `PATCH /api/v1/monthly-passes/:id` | `ADMIN`, `OPERATOR` | Gia hạn hoặc tạm khóa (`SUSPENDED`) vé tháng. |
| `GET /api/v1/pricing-rules` | `ADMIN`, `OPERATOR` | Xem biểu phí hiện hành. |
| `PATCH /api/v1/pricing-rules/:id` | `ADMIN` | Cập nhật biểu phí. |

---

## 6. Sự Cố Vận Hành & Tuần Tra Mobile PWA (`Incidents` & `Patrol`)

| Method & Path | Quyền (RBAC) | Mô tả |
| :--- | :--- | :--- |
| `GET /api/v1/incidents` | `ADMIN`, `OPERATOR`, `GUARD` | Query: `status` (`OPEN`/`IN_PROGRESS`/`RESOLVED`), `incident_type`, `zone_id`, `page`, `limit`. |
| `POST /api/v1/patrol/lookup-plate` | `ADMIN`, `OPERATOR`, `GUARD` | `multipart/form-data` với trường `image` (chụp từ `<input type="file" accept="image/*" capture="environment">`) hoặc query `plate`. Backend chuyển ảnh sang `ai-service` (`POST /predict/image`), sau đó đối chiếu phiên `PARKED`, vé tháng và sự cố liên quan để trả ngay cho điện thoại bảo vệ. |
| `POST /api/v1/incidents/:id/resolve` | `ADMIN`, `OPERATOR`, `GUARD` | `multipart/form-data` gồm `image` (ảnh hiện trường sau xử lý → lưu MinIO prefix `incidents/resolutions/...` vào `resolution_key`) và `resolution_note`. Chuyển `status = 'RESOLVED'` và phát sự kiện real-time lên room `ops:alerts`. |

---

## 7. Thống Kê, Truy Xuất Ảnh MinIO & Xuất Dữ Liệu Huấn Luyện Lại

| Method & Path | Quyền (RBAC) | Mô tả |
| :--- | :--- | :--- |
| `GET /api/v1/storage/*objectKey` | JWT / Signed Token | Stream hoặc redirect Presigned URL hợp lệ theo host hiện tại để cả Desktop lẫn Điện thoại qua LAN xem được ảnh MinIO mà không bị lỗi hostname `minio:9000`. |
| `GET /api/v1/analytics/overview` | `ADMIN`, `OPERATOR` | Tổng số xe đang gửi, tỷ lệ lấp đầy từng khu, doanh thu trong ngày/ca, số sự cố đang mở. |
| `GET /api/v1/analytics/traffic` | `ADMIN`, `OPERATOR` | Dữ liệu biểu đồ lưu lượng vào/ra theo khung giờ và doanh thu theo ngày/ca cho Recharts. |
| `GET /api/v1/ocr-feedback/export` | `ADMIN` | Đóng gói các mẫu trong `ocr_feedback_samples` thành file `.zip` (gồm thư mục `images/` lấy từ MinIO `crop_key` + `labels.csv`) sẵn sàng tải lên Google Colab huấn luyện lại. |

---

## 8. Endpoints Nội Bộ Của `ai-service` (`FastAPI` — Cổng `8000`)

| Method & Path | Người gọi | Mô tả |
| :--- | :--- | :--- |
| `GET /health` | Docker / Backend | Trả trạng thái model ONNX, PaddleOCR, kết nối MinIO và danh sách worker RTSP đang chạy. |
| `POST /predict/image` | Backend (`/patrol/lookup-plate`) / Test | Nhận file ảnh `multipart/form-data`, trả kết quả nhận diện biển số (`plate_raw`, `plate_display`, `plate_normalized`, `plate_layout`, `ocr_conf`, bbox) không tạo phiên đỗ. |
| `POST /stream/start` | Admin / Startup | Khởi chạy hoặc nạp lại worker đọc RTSP / video mẫu cho camera cổng hoặc camera toàn cảnh. |
| `POST /stream/stop` | Admin | Dừng worker stream theo `camera_id`. |
