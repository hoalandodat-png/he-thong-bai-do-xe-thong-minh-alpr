# Spec: TASK-02 — Xây Dựng Pipeline ALPR Biển Số Việt Nam & FastAPI AI Service

- **Coder:** Gemini
- **Reviewer:** Claude / ChatGPT (Codex)
- **Giai đoạn:** Giai đoạn 2A (Luồng AI Service — Nhận diện biển số & RTSP Gate Worker)

---

## 1. Mục Tiêu
Triển khai nền tảng `src/modules/ai-service/` bằng FastAPI + ONNX Runtime + OpenCV + PaddleOCR để nhận diện biển số Việt Nam (1 dòng & 2 dòng), áp dụng **Best-frame Majority Voting (1–1.5s) + Cooldown 15s**, nén & đẩy ảnh lên MinIO theo `object_key`, đọc luồng RTSP/video có **auto-reconnect + heartbeat 30s**, và bắn webhook chuẩn `src/contracts/api/webhooks.schema.json` về Backend.

## 2. Read Scope (Chỉ đọc các file sau)
- `_ai/RULES.md`
- `_ai/DECISIONS.md`
- `_ai/ARCHITECTURE.md`
- `src/contracts/api/webhooks.schema.json`
- `src/contracts/api/rest-endpoints.md` (Mục 2 & Mục 8)
- `src/core/.env.example`

## 3. Target Files (Các file được phép tạo/sửa)
- `src/modules/ai-service/README.md`
- `src/modules/ai-service/Dockerfile`
- `src/modules/ai-service/requirements.txt`
- `src/modules/ai-service/weights/.gitkeep`
- `src/modules/ai-service/app/__init__.py`
- `src/modules/ai-service/app/config.py`
- `src/modules/ai-service/app/vn_plate.py`
- `src/modules/ai-service/app/alpr_pipeline.py`
- `src/modules/ai-service/app/voting_tracker.py`
- `src/modules/ai-service/app/storage.py`
- `src/modules/ai-service/app/webhook_client.py`
- `src/modules/ai-service/app/stream_worker.py`
- `src/modules/ai-service/app/main.py`
- `tests/ai_service/test_alpr_unit.py`

## 4. Out of Scope
- Chưa triển khai thuật toán giám sát ô đỗ đa giác (`EMPTY`/`OCCUPIED`/`MISPARKED` thuộc `TASK-03`).
- Không sửa bất kỳ file nào trong `src/contracts/`, `src/modules/backend/`, `src/modules/frontend/`.

## 5. Skills Áp Dụng
- `_ai/skills/task-execution.md`
- `_ai/skills/code-review.md`

## 6. Tiêu Chí Nghiệm Thu (DoD)
- [ ] Xử lý chuẩn hóa đúng biển số VN 1 dòng & 2 dòng (ô tô 4–5 số, xe máy 2 dòng, seri đặc biệt) thành `plate_display` và `plate_normalized` khớp regex `^[0-9]{2}[A-Z0-9]{4,9}$`.
- [ ] `voting_tracker.py` gom `track_id` trong cửa sổ `1.2s` / tối thiểu `5` frame để chọn Best-frame có `ocr_conf` cao nhất + khóa Cooldown `15s` tại cùng camera cổng.
- [ ] `storage.py` resize ảnh toàn cảnh `<= 1280px` (JPEG quality 80) và sinh `object_key` tương đối thuộc prefix `sessions/` (không lưu URL `http://minio:9000`).
- [ ] `stream_worker.py` có cơ chế auto-reconnect exponential backoff và gửi heartbeat mỗi `30s` kèm header `X-Internal-API-Key`.
- [ ] FastAPI mở đủ `/health`, `/predict/image`, `/stream/start`, `/stream/stop`; toàn bộ unit tests tại `tests/ai_service/test_alpr_unit.py` chạy PASS 100%.
