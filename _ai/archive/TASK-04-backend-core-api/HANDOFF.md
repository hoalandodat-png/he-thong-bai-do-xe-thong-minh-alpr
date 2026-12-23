# HANDOFF: TASK-04 — Phát Triển Backend NestJS, `pg_trgm` Fuzzy Match & Socket.IO

- **Trạng thái hiện tại:** `IN_REVIEW`
- **Người thực hiện (Coder):** Gemini
- **Ngày bàn giao:** 2026-12-22

---

## 1. Danh Sách Hạng Mục Đã Hoàn Thành (`src/modules/backend/` & `tests/backend/`)

1. **Cấu hình & Hạ tầng đóng gói:**
   - `package.json`, `tsconfig.json`, `tsconfig.build.json`, `nest-cli.json`, `Dockerfile` (multi-stage `node:20-alpine`, cổng `4000`).
   - Cấu hình prefix `/api/v1`, CORS mở cho cả Desktop & Mobile PWA qua LAN, Swagger UI tại `/api/docs`.
2. **Bảo mật, Chuẩn hóa & Engine Tính phí (`src/common/`):**
   - `pricing.engine.ts`: Tính phí chuẩn theo `pricing_rules` (`0đ` cho vé tháng còn hạn & thời gian miễn phí đầu giờ, `PER_BLOCK`, `DAY_NIGHT`, `FLAT_TURN`, phụ thu đêm `22:00–06:00` giờ VN và trần phí 24h).
   - `plate.util.ts`: Chuẩn hóa `plate_normalized`, định dạng `plate_display` và độ tương đồng Trigram.
   - `InternalApiKeyGuard` (`timingSafeEqual` cho `X-Internal-API-Key`), `JwtAuthGuard`, `RolesGuard` (`ADMIN`, `OPERATOR`, `GUARD`), `ResponseEnvelopeInterceptor`, `GlobalHttpExceptionFilter`.
3. **Kết nối PostgreSQL & MinIO (`src/infra/`):**
   - `DatabaseService` (`pg.Pool` + Transaction `withTransaction`).
   - `StorageService`: Chuyển đổi mọi `*_key` sang URL proxy tương đối `/api/v1/storage/...` (tránh lỗi hostname `minio:9000` trên trình duyệt/điện thoại) và tự động copy ảnh crop từ `sessions/` sang `feedback/` khi nhân viên sửa biển số tay.
4. **Real-time Socket.IO (`src/realtime/realtime.gateway.ts`):**
   - Namespace `/realtime`, xác thực regex cho 3 room chuẩn (`gate:{camera_id}`, `zone:{zone_id}`, `ops:alerts`) và phát đủ 7 sự kiện theo `src/contracts/ws/socket-events.schema.json`.
5. **Đầy đủ toàn bộ REST & Webhook Endpoints (`src/contracts/api/rest-endpoints.md`):**
   - `AuthController`: `POST /api/v1/auth/login`, `GET /api/v1/auth/me`.
   - `WebhooksController` & `WebhooksService`: `POST /alpr/entry` (chống trùng 15s tầng DB), `POST /alpr/exit` (tính phí hoặc trả Top 3 `pg_trgm` Fuzzy Match + tạo sự cố `PLATE_MISMATCH`), `POST /vision/slots-status` (cập nhật ô đỗ & tự mở/đóng sự cố `MISPARKED`), `POST /cameras/:id/heartbeat`.
   - `SessionsController`: `GET /sessions`, `GET /sessions/fuzzy-search`, `GET /sessions/:id`, `PATCH /sessions/:id/correct-plate` (lưu `ocr_feedback_samples` + kiểm tra lại vé tháng), `POST /sessions/:id/checkout` (chốt phí, đóng sự cố & mở barrier).
   - `FacilityController`: `GET /zones`, `GET /zones/:id/slots`, `PUT /cameras/:id/slots-polygons` (kèm gọi cập nhật nóng sang `ai-service`), `GET /cameras`.
   - `BillingController`: CRUD `monthly-passes` & `pricing-rules`.
   - `OpsController` & `OpsCronService`: `GET /incidents`, `POST /patrol/lookup-plate` (gửi ảnh chụp từ điện thoại sang `ai-service` `/predict/image`), `POST /incidents/:id/resolve`, và cronjob 30s bắt `CAMERA_OFFLINE` (> 90s) / `OVERSTAY`.
   - `AnalyticsController`: `GET /health`, `GET /storage/*`, `GET /analytics/overview`, `GET /analytics/traffic`, và `GET /ocr-feedback/export` (đóng gói `.zip` gồm `images/` + `labels.csv` để retrain trên Colab).

---

## 2. Kết Quả Kiểm Chứng Đã Chạy

```text
> npm run build
tsc -p tsconfig.build.json (0 errors)

> npm test
✔ Pricing Engine: free grace, monthly pass 0d, PER_BLOCK, night surcharge & daily cap
✔ InternalApiKeyGuard & StorageService enforce contract security rules
✔ Webhooks + Sessions Flow: Entry, 15s DB Debounce, Monthly Pass, pg_trgm Fuzzy Match & Manual Feedback Copy
ℹ pass 3 / fail 0
```

---

## 3. Lưu Ý Cho Bước Tiếp Theo (`TASK-05` — Frontend Next.js & Mobile PWA)
- Toàn bộ REST API (`/api/v1/*`) và WebSocket (`/realtime`) đã sẵn sàng để `src/modules/frontend/` kết nối trực tiếp (kèm chế độ Demo/Live fallback mượt mà khi chưa bật PostgreSQL Docker).
