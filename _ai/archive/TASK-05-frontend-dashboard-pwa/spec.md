# Spec: TASK-05 — Phát Triển Web Dashboard & Mobile PWA (Next.js App Router)

- **Coder:** Gemini
- **Reviewer:** Claude / ChatGPT (Codex)
- **Giai đoạn:** Giai đoạn 2C (Luồng Frontend Web & Mobile PWA)

## 1. Mục Tiêu
Xây dựng ứng dụng Next.js (App Router, TypeScript, TailwindCSS, Recharts, Socket.IO Client) tại `src/modules/frontend/` gồm:
1. **Màn hình Trực cổng (Desktop 1366px+):** Hiển thị luồng xe vào/ra real-time qua Socket.IO (`/realtime`), đối chiếu song song ảnh lúc vào – ảnh lúc ra, hiển thị gợi ý Top 3 Fuzzy Match, dialog sửa tay biển số và nút chốt mở barrier thủ công.
2. **Màn hình Sơ đồ bãi xe & Công cụ vẽ Polygon:** Hiển thị bản đồ ô đỗ theo khu vực (`EMPTY` xanh lá, `OCCUPIED` đỏ, `MISPARKED` vàng), cảnh báo khi lấp đầy $\ge 90\%$ và công cụ tương tác SVG cho Admin chấm điểm vẽ đa giác `polygon_coords` lưu lên Backend.
3. **Màn hình Sự cố, Vé tháng & Báo cáo:** Danh sách sự cố vận hành kèm ảnh bằng chứng, bộ lọc trạng thái, biểu đồ Recharts lưu lượng theo giờ & doanh thu theo ngày, nút xuất ZIP dữ liệu retrain (`GET /api/v1/ocr-feedback/export`).
4. **Chế độ Mobile Responsive / PWA (375px–430px cho Bảo vệ):** Nhận cảnh báo sự cố mới real-time, dùng `<input type="file" accept="image/*" capture="environment">` chụp ảnh biển số gửi `POST /api/v1/patrol/lookup-plate` và chụp ảnh hiện trường xác nhận đóng sự cố `POST /api/v1/incidents/:id/resolve`.
5. **Chế độ Live + Demo Simulator thông minh:** Kết nối trực tiếp Backend thật khi chạy Docker/API, đồng thời có thanh công cụ giả lập sự kiện trực quan (giả lập xe vào, xe vé tháng, xe ra lệch biển số Fuzzy Match, xe đỗ sai vạch) để demo độc lập ngay cả khi chưa cắm camera RTSP.

## 2. Read Scope
- `_ai/RULES.md`, `_ai/DECISIONS.md` (ADR-006), `_ai/ARCHITECTURE.md`
- `src/contracts/api/rest-endpoints.md`
- `src/contracts/ws/socket-events.schema.json`
- `src/core/.env.example`

## 3. Target Files
- `src/modules/frontend/**`
- `tests/frontend/**`

## 4. Out of Scope
- Không sửa `src/contracts/`, `src/modules/ai-service/`, `src/modules/backend/`.

## 5. Tiêu Chí Nghiệm Thu (DoD)
- [ ] `npm run build` (Next.js production build + TypeScript check) thành công 0 lỗi.
- [ ] Responsive mượt trên cả Desktop (`1366px+`) và Mobile (`375px–430px`), có `manifest.webmanifest` chuẩn PWA.
- [ ] Tích hợp đầy đủ Socket.IO client (`/realtime`, tự động subscribe 3 room `gate:{camera_id}`, `zone:{zone_id}`, `ops:alerts`) và `<input type="file" accept="image/*" capture="environment">` cho Mobile Bảo vệ.
- [ ] Bộ kiểm thử tự động `tests/frontend/` chạy PASS 100%.
