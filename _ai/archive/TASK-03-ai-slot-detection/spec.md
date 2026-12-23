# Spec: TASK-03 — Module Giám Sát Ô Đỗ Xe Theo Đa Giác (`supervision` + `shapely`)

- **Coder:** Gemini
- **Reviewer:** Claude / ChatGPT (Codex)
- **Giai đoạn:** Giai đoạn 2A (Luồng AI Service — Slot Detection)

## 1. Mục Tiêu
Bổ sung module giám sát ô đỗ xe theo đa giác vào `src/modules/ai-service/` sử dụng `shapely` + `supervision` (kèm fallback hình học đa giác Sutherland-Hodgman chính xác khi chạy môi trường tối giản) để tính tỷ lệ diện tích giao nhau, phân loại `EMPTY`, `OCCUPIED`, `MISPARKED` (xe đè $\ge 2$ ô vượt ngưỡng `0.15` duy trì ổn định $\ge 3.0\text{s}$, phản hồi $\le 5\text{s}$), tự chụp ảnh bằng chứng `incidents/` khi có `MISPARKED` mới và đẩy webhook `POST /api/v1/vision/slots-status` kèm `X-Internal-API-Key`.

## 2. Read Scope
- `_ai/RULES.md`, `_ai/DECISIONS.md` (ADR-005)
- `src/contracts/api/webhooks.schema.json` (`SlotsStatusUpdateRequest`)
- `src/modules/ai-service/app/config.py`, `webhook_client.py`, `storage.py`, `stream_worker.py`, `main.py`

## 3. Target Files
- `src/modules/ai-service/app/config.py`
- `src/modules/ai-service/app/slot_monitor.py`
- `src/modules/ai-service/app/stream_worker.py`
- `src/modules/ai-service/app/main.py`
- `src/modules/ai-service/README.md`
- `tests/ai_service/test_slot_monitor.py`

## 4. Out of Scope
- Không sửa `src/contracts/` hay code của `backend` / `frontend`.

## 5. Tiêu Chí Nghiệm Thu (DoD)
- [ ] Tính đúng `overlap_ratio` trong `[0, 1]` giữa bounding box xe và đa giác ô đỗ bất kỳ (`polygon_coords`).
- [ ] Phát hiện chính xác `EMPTY`, `OCCUPIED`, và `MISPARKED` (kèm `conflicting_slot_codes` khi 1 xe đè $\ge 2$ ô vượt ngưỡng `0.15`).
- [ ] Có cửa sổ lọc nhiễu thời gian (`3.0s` mặc định, $\le 5\text{s}$) để xe chạy ngang qua lối đi không gây báo động giả, đổi trạng thái thực tế trong $\le 5\text{s}$.
- [ ] Khi phát hiện mới `MISPARKED` trên luồng camera `OVERVIEW`, tự upload ảnh toàn cảnh vào prefix `incidents/` trên MinIO và gửi kèm `snapshot_key` trong webhook `POST /api/v1/vision/slots-status`.
- [ ] Toàn bộ unit tests tại `tests/ai_service/test_slot_monitor.py` và `tests/ai_service/test_alpr_unit.py` chạy PASS 100%.
