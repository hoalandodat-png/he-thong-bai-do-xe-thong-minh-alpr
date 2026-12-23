# HANDOFF: TASK-05 — Phát Triển Web Dashboard & Mobile PWA (Next.js App Router)

- **Trạng thái hiện tại:** `IN_REVIEW`
- **Người thực hiện (Coder):** Gemini
- **Ngày bàn giao:** 2026-12-22

---

## 1. Danh Sách Hạng Mục Đã Hoàn Thành (`src/modules/frontend/` & `tests/frontend/`)

1. **Cấu hình & Đóng gói PWA / Docker:**
   - `package.json`, `tsconfig.json`, `next.config.mjs` (`output: 'standalone'`), `tailwind.config.ts`, `postcss.config.mjs`, `Dockerfile` (multi-stage `node:20-alpine`, cổng `3000`).
   - `public/manifest.webmanifest` & `public/icon.svg`: Sẵn sàng cài đặt PWA trên điện thoại bảo vệ (`display: "standalone"`, mở thẳng `/?tab=patrol`).
2. **Kết nối API & Real-time Socket.IO (`src/lib/`):**
   - `api-client.ts`: Tự động phân giải đường dẫn ảnh proxy `/api/v1/storage/...` mà không bao giờ gọi trực tiếp `http://minio:9000`.
   - `socket-client.ts`: Kết nối namespace `/realtime`, tự subscribe 3 nhóm room chuẩn (`gate:{camera_id}`, `zone:{zone_id}`, `ops:alerts`) và lắng nghe đủ 7 sự kiện theo `src/contracts/ws/socket-events.schema.json`.
   - `demo-data.ts`: Bộ dữ liệu hạt giống và ảnh SVG mô phỏng biển số sắc nét giúp giao diện trải nghiệm đầy đủ cả khi chưa bật Docker PostgreSQL/MinIO.
3. **4 Màn hình Nghiệp vụ & Chuẩn Giao diện Web Hiện đại (`src/components/` & `src/app/`):**
   - `ModalDialog.tsx` & `globals.css`: Hộp thoại `<dialog>` gốc mở bằng `showModal()` (`closedby="any"` + fallback tọa độ click), bảng dữ liệu thích ứng bằng `@container` query, vùng chạm cảm ứng `44px` (`pointer: coarse`) và `env(safe-area-inset-bottom)` cho thanh điều hướng di động.
   - `GateConsoleView.tsx`: Đối chiếu song song ảnh vào – ảnh ra, hiển thị gợi ý **Top 3 Fuzzy Match (`pg_trgm`)**, hộp thoại sửa tay biển số lưu `ocr_feedback_samples` và nút mở barrier thủ công.
   - `ParkingMapPolygonView.tsx`: Bản đồ SVG `1280×720` hiển thị màu `EMPTY` / `OCCUPIED` / `MISPARKED`, cảnh báo đỏ khi đầy bãi `>= 90%` và chế độ Admin click chấm điểm đa giác `polygon_coords`.
   - `IncidentsAnalyticsView.tsx`: 4 thẻ KPI, 2 biểu đồ Recharts (lưu lượng theo giờ & doanh thu theo ngày), quản lý sự cố và nút xuất gói `.zip` retrain (`GET /api/v1/ocr-feedback/export`).
   - `MobilePatrolPwaView.tsx`: Giao diện điện thoại bảo vệ sử dụng `<input type="file" accept="image/*" capture="environment">` (`ADR-006`) cho cả chụp biển số tra cứu (`POST /patrol/lookup-plate`) và chụp hiện trường đóng sự cố (`POST /incidents/:id/resolve`).

---

## 2. Kết Quả Kiểm Chứng Đã Chạy

```text
> npm run build
✓ Compiled successfully
✓ Generating static pages (4/4) (0 TypeScript / Lint errors)

> npm test
✔ PWA Manifest & Icons are valid for Mobile Patrol installation
✔ ADR-006 Mobile Camera Capture & MinIO Hostname Isolation rules enforced
✔ Socket.IO client & Main Dashboard subscribe to all 3 rooms and 7 events in contract
✔ Modern Web UI primitives & Next.js production build output verified
ℹ pass 4 / fail 0
```

---

## 3. Bước Cuối Cùng (`TASK-06` — Kiểm thử Tích hợp 6 Kịch bản E2E, Bản đồ `_ai/graphify/` & `README.md` Tổng)
- Cả 3 module mã nguồn (`ai-service`, `backend`, `frontend`) cùng `contracts` và `core` đã hoàn thành 100%.
- Bước cuối (`TASK-06`) sẽ viết bộ kiểm thử tích hợp xuyên suốt 6 kịch bản nghiệm thu E2E (`tests/e2e/`), đo thông số hiệu năng benchmark, cập nhật bản đồ kiến trúc `_ai/graphify/` và viết `README.md` hướng dẫn chạy toàn dự án ở thư mục gốc.
