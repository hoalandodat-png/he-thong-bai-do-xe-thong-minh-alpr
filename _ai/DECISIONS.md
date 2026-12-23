# DECISIONS.md — Nhật Ký Quyết Định Kỹ Thuật Cấp Dự Án (ADR)

Tài liệu này ghi nhận các quyết định kỹ thuật đã **chốt cứng** để cả 3 AI không tự ý chọn thư viện hoặc thiết kế khác nhau.

---

## ADR-001: Tổ chức mã nguồn theo mô hình `Contract-First` cho 3 AI
- **Trạng thái:** Đã chốt (2026-12-22)
- **Quyết định:** Chia mã nguồn chính thức thành `src/contracts/` (chỉ Claude tạo/sửa), `src/core/` (Docker Compose & hạ tầng chung) và `src/modules/{ai-service,backend,frontend}` để 3 AI phát triển song song ngay sau khi khóa contract.

## ADR-002: Chốt cứng Tech Stack (Loại bỏ mọi phương án "hoặc")
- **Trạng thái:** Đã chốt (2026-12-22)
- **Quyết định:**
  - **Backend:** Chọn **NestJS (Node.js 20 LTS + TypeScript)** + Socket.IO + PostgreSQL 16 (`pg_trgm`). *Lý do:* Kiến trúc Module/DTO/Guard/Swagger tường minh, cực kỳ phù hợp khi nhiều AI cùng đóng góp code và kiểm chéo theo contract.
  - **Frontend & PWA:** Chọn **Next.js (App Router, TypeScript)** + TailwindCSS + Recharts + Socket.IO Client.
  - **AI Service:** Chọn **Python 3.11 + FastAPI + `onnxruntime` + `opencv-python-headless` + `paddleocr` + `supervision` + `shapely`**.

## ADR-003: Dùng `onnxruntime` + `opencv-python-headless` trong Docker thay cho PyTorch đầy đủ
- **Trạng thái:** Đã chốt (2026-12-22)
- **Quyết định:** Quá trình fine-tune `yolo11n.pt` thực hiện trên Google Colab và xuất ra `best.onnx`. Container `ai-service` chỉ chạy suy luận qua `onnxruntime` kết hợp `paddleocr`.
- **Lý do:** Tránh xung đột thư viện C++ (`libgomp`, CUDA runtime) giữa PyTorch và PaddlePaddle trong cùng container và giảm dung lượng Docker image từ > 6GB xuống mức gọn nhẹ, chạy mượt trên laptop demo.

## ADR-004: Best-Frame Majority Voting trước khi Cooldown 15 giây
- **Trạng thái:** Đã chốt (2026-12-22)
- **Quyết định:** Không bắn webhook ngay ở frame đầu tiên phát hiện biển số. `ai-service` gom kết quả theo `track_id` (ByteTrack) trong cửa sổ `1.0–1.5s` (hoặc 5 frame hợp lệ), chọn biển số theo Majority Voting kèm ảnh có `ocr_conf` cao nhất rồi mới bắn webhook và kích hoạt cooldown `15s`. Backend kiểm tra chống trùng lần 2 trong DB.

## ADR-005: Phát hiện xe đỗ đè vạch (`MISPARKED`) bằng `shapely` + `supervision`
- **Trạng thái:** Đã chốt (2026-12-22)
- **Quyết định:** Không dùng `ParkingManagement` mặc định của Ultralytics (vì chỉ tính tâm bounding box). Sử dụng đa giác `shapely.geometry.Polygon` tính tỷ lệ diện tích giao nhau giữa bounding box xe và các `polygon_coords` của ô đỗ; nếu 1 xe đè lên $\ge 2$ ô vượt ngưỡng diện tích ($> 15\%$) liên tục $> 3$ giây thì đánh dấu `MISPARKED`.

## ADR-006: Lưu `object_key` cho MinIO & Dùng Native HTML Capture cho Mobile PWA
- **Trạng thái:** Đã chốt (2026-12-22)
- **Quyết định:**
  1. Các cột ảnh trong PostgreSQL (`panorama_key`, `crop_key`, `evidence_key`, `resolution_key`) chỉ lưu **Object Key** tương đối trong bucket `alpr-evidence`, không lưu cứng `http://minio:9000/...`.
  2. Chế độ Mobile Bảo vệ sử dụng `<input type="file" accept="image/*" capture="environment">` làm cơ chế chụp ảnh mặc định để hoạt động ổn định qua mạng Wi-Fi LAN HTTP mà không bị trình duyệt di động chặn quyền `getUserMedia`.
