# HANDOFF: TASK-03 — Module Giám Sát Ô Đỗ Xe Theo Đa Giác (`supervision` + `shapely`)

- **Trạng thái hiện tại:** `IN_REVIEW`
- **Người thực hiện (Coder):** Gemini
- **Ngày bàn giao:** 2026-12-22

---

## 1. Danh Sách File Đã Hoàn Thành (`Target Files`)

- `src/modules/ai-service/app/slot_monitor.py`:
  - Tính tỷ lệ diện tích giao nhau `overlap_ratio = Area(SlotPolygon ∩ VehicleBox) / Area(SlotPolygon)` trong `[0.0, 1.0]` cho mọi đa giác bất kỳ (hình chữ nhật lẫn hình bình hành nghiêng theo phối cảnh camera), ưu tiên `shapely` và tích hợp sẵn thuật toán cắt đa giác **Sutherland-Hodgman + Shoelace** chính xác tuyệt đối.
  - Phân loại tức thời (`classify_slots_instant`): phát hiện `MISPARKED` kèm danh sách `conflicting_slot_codes` khi 1 xe đè $\ge 2$ ô vượt ngưỡng `15%` (`ADR-005`), `OCCUPIED` khi vượt ngưỡng `30%`, còn lại `EMPTY` (chống báo giả khi mép hộp xe chỉ sượt nhẹ `< 15%` sang ô cạnh).
  - Bộ lọc ổn định thời gian (`SlotStateMonitor`): loại bỏ nhiễu khi xe chỉ chạy lướt qua lối đi (`< 3.0s`), chốt trạng thái mới trong `<= 5.0s` (đúng DoD) và đồng bộ định kỳ mỗi `5.0s`.
  - `OnnxVehicleDetector`: phát hiện xe (`car`, `motorcycle`, `bus`, `truck` chuẩn COCO) bằng `onnxruntime`.
- `src/modules/ai-service/app/config.py`: Bổ sung `YOLO_VEHICLE_ONNX_MODEL_PATH`, `SLOT_OCCUPIED_RATIO_THRESHOLD`, `SLOT_STABILITY_SEC`, `SLOT_PERIODIC_SYNC_SEC`.
- `src/modules/ai-service/app/stream_worker.py`: Tích hợp luồng `OVERVIEW` camera, hỗ trợ cập nhật nóng tọa độ đa giác (`update_slots_polygons`), tự động nén & upload ảnh bằng chứng toàn cảnh vào prefix `incidents/` trên MinIO khi phát hiện mới `MISPARKED` và bắn webhook `POST /api/v1/vision/slots-status` kèm `X-Internal-API-Key`.
- `src/modules/ai-service/app/main.py` & `README.md`: Bổ sung endpoint `POST /slots/calibrate` và `PUT /stream/{camera_id}/slots`.
- `tests/ai_service/test_slot_monitor.py`: Kiểm thử hình học đa giác, chống báo giả xe chạy ngang, upload ảnh `incidents/` và tuân thủ 100% `SlotsStatusUpdateRequest` trong `src/contracts/api/webhooks.schema.json`.

---

## 2. Kết Quả Kiểm Chứng Đã Chạy

```text
> python -m unittest discover -s f:\DUANMA\tests\ai_service -p "test_*.py" -v
Ran 11 tests in 0.014s — OK
```
*(Gồm 7 test ALPR của `TASK-02` + 4 test Slot Polygon & Contract của `TASK-03` — tất cả PASS 100%).*

---

## 3. Lưu Ý Cho Bước Tiếp Theo (`TASK-04` — Backend NestJS)
- Toàn bộ module **`src/modules/ai-service/`** (cả ALPR cổng vào/ra lẫn Giám sát ô đỗ Polygon) đã hoàn chỉnh 100%.
- Bước kế tiếp (`TASK-04`) sẽ xây dựng **`src/modules/backend/` (NestJS + PostgreSQL `pg_trgm` + Socket.IO)** để tiếp nhận toàn bộ 4 webhook từ `ai-service`, tính phí, đối chiếu mờ Top 3 biển số và đẩy real-time lên Web Dashboard / Mobile PWA.
