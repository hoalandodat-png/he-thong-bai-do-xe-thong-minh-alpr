# Module AI Service (`src/modules/ai-service/`)

Dịch vụ xử lý thị giác máy tính (Computer Vision) hoàn chỉnh cho hệ thống Bãi Đỗ Xe Thông Minh, tuân thủ `ADR-002`, `ADR-003`, `ADR-004`, `ADR-005`, `ADR-006` và `src/contracts/`.

## Cấu Trúc Mã Nguồn (`TASK-02` & `TASK-03`)
- `app/config.py`: Đọc cấu hình môi trường đồng bộ với `src/core/.env.example`.
- `app/vn_plate.py`: Gom dòng `PaddleOCR` theo tọa độ `y` (`1_LINE` vs `2_LINE`), sửa lỗi nhầm ký tự theo ngữ cảnh biển số Việt Nam và chuẩn hóa ra `plate_display` & `plate_normalized` khớp regex `^[0-9]{2}[A-Z0-9]{4,9}$`.
- `app/alpr_pipeline.py`: Suy luận khung biển số bằng `onnxruntime` (`weights/best.onnx`), tiền xử lý OpenCV (`CLAHE` + xoay thẳng góc nghiêng `HoughLinesP`) và đọc ký tự qua `PaddleOCR`.
- `app/voting_tracker.py`: **Best-Frame Majority Voting** theo `(camera_id, track_id)` trong cửa sổ `1.2s` / `5` frame + khóa **Cooldown `15 giây`** chống bắn trùng sự kiện (`ADR-004`).
- `app/slot_monitor.py`: Giám sát đa giác ô đỗ (`EMPTY` / `OCCUPIED` / `MISPARKED`) bằng `shapely` (kèm fallback cắt đa giác Sutherland-Hodgman chính xác), phát hiện xe đè $\ge 2$ ô vượt ngưỡng `15%` và lọc nhiễu thời gian ổn định `3.0 giây` (`ADR-005`).
- `app/storage.py`: Resize ảnh toàn cảnh tối đa `1280px` (JPEG quality `80`) và upload lên MinIO bucket `alpr-evidence`, chỉ trả về `object_key` tương đối (`sessions/...`, `incidents/...`).
- `app/webhook_client.py`: Gửi Webhook nội bộ (`/alpr/entry`, `/alpr/exit`, `/vision/slots-status`, `/cameras/:id/heartbeat`) kèm header `X-Internal-API-Key`.
- `app/stream_worker.py`: Luồng đọc RTSP / video mẫu chạy nền cho cả 3 loại camera (`ENTRY`, `EXIT`, `OVERVIEW`) với **auto-reconnect exponential backoff** và gửi heartbeat mỗi `30 giây`.
- `app/main.py`: FastAPI mở các endpoint `/health`, `/predict/image`, `/slots/calibrate`, `/stream/start`, `PUT /stream/{camera_id}/slots`, `/stream/stop`.

## Chạy Toàn Bộ Bộ Kiểm Thử Tự Động
```powershell
python -m unittest discover -s tests/ai_service -p "test_*.py" -v
```
