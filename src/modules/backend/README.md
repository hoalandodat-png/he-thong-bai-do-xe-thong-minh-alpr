# Module Backend & Real-time (`src/modules/backend/`)

Ứng dụng **NestJS (Node.js 20+ / TypeScript)** xử lý toàn bộ nghiệp vụ bãi xe, bảo mật RBAC, đối chiếu mờ `pg_trgm`, phát sự kiện WebSocket thời gian thực và giám sát sự cố tự động theo đúng `src/contracts/`.

## Cấu Trúc Mã Nguồn (`TASK-04`)
- `src/common/`:
  - `pricing.engine.ts`: Tính phí đỗ xe tự động (`0đ` cho vé tháng & thời gian miễn phí đầu giờ, `PER_BLOCK`, `DAY_NIGHT`, `FLAT_TURN`, phụ thu đêm `22:00–06:00` giờ VN và trần phí 24h).
  - `plate.util.ts`: Chuẩn hóa `plate_normalized`, định dạng `plate_display` và độ tương đồng Trigram.
  - `guards/`: `InternalApiKeyGuard` (so khớp `timingSafeEqual` cho `X-Internal-API-Key`), `JwtAuthGuard`, `RolesGuard` (`ADMIN` / `OPERATOR` / `GUARD`).
  - `response.interceptor.ts` & `http-exception.filter.ts`: Đóng gói chuẩn `{ success, data, meta }` / `{ success: false, error }`.
- `src/infra/`: `DatabaseService` (`pg.Pool` + Transaction) và `StorageService` (MinIO proxy `/api/v1/storage/*`, tự copy ảnh sang `feedback/` khi sửa nhãn).
- `src/realtime/`: `RealtimeGateway` (Socket.IO namespace `/realtime` với 3 room `gate:{camera_id}`, `zone:{zone_id}`, `ops:alerts`).
- `src/webhooks/`: Tiếp nhận 4 webhook từ `ai-service` (`/alpr/entry`, `/alpr/exit`, `/vision/slots-status`, `/cameras/:id/heartbeat`) kèm chống trùng 15s tầng DB và gợi ý Top 3 Fuzzy Match bằng `pg_trgm`.
- `src/sessions/`, `src/facility/`, `src/billing/`, `src/ops/` (gồm cả Mobile Patrol & Cron 30s phát hiện `CAMERA_OFFLINE` / `OVERSTAY`), `src/analytics/` (gồm cả xuất gói `.zip` retrain `/api/v1/ocr-feedback/export`).

## Lệnh Phát Triển & Kiểm Thử
```powershell
cd src/modules/backend
npm install
npm run build
npm test
```
