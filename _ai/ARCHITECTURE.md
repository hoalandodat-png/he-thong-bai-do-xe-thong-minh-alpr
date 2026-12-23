# ARCHITECTURE.md — Tóm Tắt Kiến Trúc Cho AI (< 50 Dòng)

> Bản đồ phụ thuộc chi tiết cho AI nằm tại `_ai/graphify/`. Giao ước dữ liệu chuẩn nằm tại `src/contracts/`.

## 1. Mục Tiêu Hệ Thống
Hệ thống Bãi Đỗ Xe Thông Minh (ALPR biển số Việt Nam 1–2 dòng + Giám sát ô đỗ Polygon + Web Dashboard & Mobile PWA cho bảo vệ + Vòng lặp sửa nhãn Human-in-the-loop).

## 2. 5 Thành Phần Chạy Trên Mạng Docker `alpr_net`
1. **`postgres` (PostgreSQL 16 + `pg_trgm`):** 9 bảng nghiệp vụ (`users`, `zones`, `cameras`, `parking_slots`, `pricing_rules`, `monthly_passes`, `parking_sessions`, `operational_incidents`, `ocr_feedback_samples`). Chỉ lưu MinIO `object_key`.
2. **`minio` (Bucket `alpr-evidence`):** Lưu JPEG nén `<= 1280px` theo prefix `sessions/` (tự xóa sau 30–60 ngày), `incidents/`, `feedback/`.
3. **`ai-service` (`src/modules/ai-service/` — Python 3.11, FastAPI):**
   - `onnxruntime` (`best.onnx`) + `opencv-python-headless` + `paddleocr` đọc biển số VN.
   - ByteTrack Best-frame Voting (1–1.5s) + Cooldown 15s chống trùng.
   - `supervision` + `shapely` kiểm tra diện tích đè ô (`EMPTY` / `OCCUPIED` / `MISPARKED`).
   - Đẩy ảnh lên MinIO, bắn Webhook kèm `X-Internal-API-Key` và heartbeat 30s sang Backend.
4. **`backend` (`src/modules/backend/` — Node.js 20, NestJS, Socket.IO):**
   - Xác thực JWT (`ADMIN`, `OPERATOR`, `GUARD`) & `InternalApiKeyGuard` cho `/api/v1/alpr/*`, `/api/v1/vision/*`.
   - Tính phí theo `pricing_rules` / `monthly_passes`, đối chiếu mờ Top 3 bằng `pg_trgm`, lưu mẫu sửa tay vào `ocr_feedback_samples`.
   - Phát sự kiện Socket.IO qua 3 room (`gate:{camera_id}`, `zone:{zone_id}`, `ops:alerts`) & cron bắt `CAMERA_OFFLINE` (> 90s), `OVERSTAY`.
5. **`frontend` (`src/modules/frontend/` — Next.js App Router, TailwindCSS, Recharts):**
   - Desktop: Trực cổng real-time, gợi ý Fuzzy Match, vẽ Polygon & sơ đồ bãi xe, báo cáo ca.
   - Mobile PWA (Bảo vệ): Dùng `<input type="file" accept="image/*" capture="environment">` tra cứu biển số & đóng sự cố qua LAN.

## 3. Điểm Neo Điều Hướng Nhanh
- Giao ước DB / REST / Webhook / Socket: `src/contracts/` (**Chỉ Claude sửa**)
- Hạ tầng Docker Compose & Env mẫu: `src/core/`
- Quyết định kỹ thuật bắt buộc (ADR): `_ai/DECISIONS.md`
- Bản đồ thực thể & đồ thị module: `_ai/graphify/`
