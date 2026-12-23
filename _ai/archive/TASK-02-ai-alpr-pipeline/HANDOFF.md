# HANDOFF: TASK-02 — Pipeline ALPR Biển Số Việt Nam & FastAPI AI Service

- **Trạng thái hiện tại:** `IN_REVIEW`
- **Người thực hiện (Coder):** Gemini
- **Ngày bàn giao:** 2026-12-22

---

## 1. Danh Sách File Đã Hoàn Thành (`Target Files`)

- `src/modules/ai-service/Dockerfile` & `requirements.txt`: Đóng gói Python 3.11-slim nhẹ với `onnxruntime`, `opencv-python-headless`, `paddleocr`, `supervision`, `shapely`, `minio` (tránh xung đột PyTorch/Paddle theo `ADR-003`).
- `src/modules/ai-service/weights/.gitkeep`: Thư mục chờ nạp `best.onnx`.
- `src/modules/ai-service/app/config.py`: Đọc cấu hình đồng bộ 100% với `src/core/.env.example`.
- `src/modules/ai-service/app/vn_plate.py`:
  - Gom dòng `PaddleOCR` theo tọa độ trục `y` để nhận diện `1_LINE` vs `2_LINE`.
  - Sửa lỗi nhầm ký tự theo ngữ cảnh biển số VN (`O/0`, `I/1`, `S/5`, `8/B`, `4/A`...) cho ô tô 4–5 số, seri đặc biệt (`LD`, `NG`, `QT`...), xe máy 2 dòng và xe máy điện (`MD1`).
  - Xuất `plate_display` và `plate_normalized` khớp regex `^[0-9]{2}[A-Z0-9]{4,9}$`.
- `src/modules/ai-service/app/alpr_pipeline.py`: Suy luận khung biển số bằng ONNX Runtime (có fallback an toàn khi chạy dev/ảnh crop cận), tiền xử lý OpenCV (`CLAHE` + xoay thẳng góc nghiêng `HoughLinesP`) và gọi `PaddleOCR`.
- `src/modules/ai-service/app/voting_tracker.py`: **Best-Frame Majority Voting** trong cửa sổ `1.2s` / `5` frame + `flush_ready` cho xe chạy nhanh + khóa **Cooldown `15 giây`** chống trùng sự kiện (`ADR-004`).
- `src/modules/ai-service/app/storage.py`: Resize ảnh toàn cảnh `<= 1280px` (JPEG quality `80`), upload MinIO và chỉ trả về `object_key` tương đối thuộc prefix `sessions/` (`ADR-006`).
- `src/modules/ai-service/app/webhook_client.py`: Gửi webhook nội bộ kèm header bắt buộc `X-Internal-API-Key` và retry tự động cho lỗi mạng tạm thời.
- `src/modules/ai-service/app/stream_worker.py`: Worker đọc RTSP / video mẫu đa luồng có **auto-reconnect exponential backoff (`1s..30s`)** và gửi heartbeat định kỳ mỗi `30 giây`.
- `src/modules/ai-service/app/main.py` & `README.md`: FastAPI mở đủ 4 endpoint chuẩn (`/health`, `/predict/image`, `/stream/start`, `/stream/stop`).
- `tests/ai_service/test_alpr_unit.py`: Bộ kiểm thử đơn vị & đối chiếu trực tiếp với `src/contracts/api/webhooks.schema.json`.

---

## 2. Kết Quả Kiểm Chứng Đã Chạy

```text
> python -m unittest discover -s f:\DUANMA\tests\ai_service -p "test_*.py" -v
Ran 7 tests in 0.004s — OK
```
- Xác nhận payload sinh ra từ `CameraStreamWorker` + `BackendWebhookClient` khớp tuyệt đối 100% trường bắt buộc, regex `ObjectKey`, regex `plate_normalized` và `additionalProperties: false` của `src/contracts/api/webhooks.schema.json`.

---

## 3. Lưu Ý Cho Bước Tiếp Theo (`TASK-03`)
- `webhook_client.py` (`send_slots_status`) và `storage.py` (`build_incident_snapshot_key`) đã được thiết kế sẵn giao diện sạch để `TASK-03` (`slot_monitor.py` — giám sát ô đỗ Polygon `EMPTY`/`OCCUPIED`/`MISPARKED`) ghép thẳng vào `CameraStreamWorker` mà không cần sửa đổi giao ước.
