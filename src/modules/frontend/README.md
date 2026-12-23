# Module Frontend Web Dashboard & Mobile PWA (`src/modules/frontend/`)

Giao diện **Next.js 14 (App Router, TypeScript, TailwindCSS, Recharts, Socket.IO Client)** phục vụ cả bàn trực cổng Desktop (`1366px+`) lẫn điện thoại bảo vệ tuần tra (`375px–430px` PWA).

## 4 Phân Hệ Nghiệp Vụ Chính (`TASK-05`)
1. **Trực Cổng ALPR (`GateConsoleView.tsx`):**
   - Đối chiếu song song ảnh lúc vào – ảnh lúc ra theo thời gian thực qua Socket.IO (`/realtime`).
   - Hiển thị danh sách gợi ý **Top 3 Fuzzy Match (`pg_trgm`)** khi biển số xe ra bị lóa đèn/lệch ký tự, nút sửa tay biển số (lưu vào `ocr_feedback_samples`) và nút mở barrier thủ công.
2. **Sơ Đồ Bãi Xe & Vẽ Đa Giác Polygon (`ParkingMapPolygonView.tsx`):**
   - Bản đồ SVG chuẩn khung camera `1280×720` hiển thị màu trạng thái thời gian thực (`EMPTY` xanh, `OCCUPIED` đỏ, `MISPARKED` vàng) + cảnh báo đầy bãi `>= 90%`.
   - Công cụ Admin click chấm đỉnh đa giác `polygon_coords` lưu trực tiếp lên Backend.
3. **Sự Cố & Báo Cáo Thống Kê (`IncidentsAnalyticsView.tsx`):**
   - Thẻ KPI tổng quan, biểu đồ Recharts lưu lượng theo khung giờ & doanh thu theo ngày, nút xuất gói `.zip` retrain (`GET /api/v1/ocr-feedback/export`).
4. **Thiết Bị Tuần Tra Bảo Vệ (`MobilePatrolPwaView.tsx`):**
   - Sử dụng `<input type="file" accept="image/*" capture="environment">` (`ADR-006`) gọi thẳng Camera gốc điện thoại để chụp biển số tra cứu (`POST /api/v1/patrol/lookup-plate`) và chụp ảnh hiện trường đóng sự cố (`POST /api/v1/incidents/:id/resolve`) mượt qua Wi-Fi LAN HTTP.

## Lệnh Phát Triển & Kiểm Thử
```powershell
cd src/modules/frontend
npm install
npm run build
npm test
```
