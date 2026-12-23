# MODULE_GRAPH.md — Bản Đồ Kiến Trúc & Điểm Neo Mã Nguồn Cho 3 AI

Tài liệu này giúp **Claude**, **Gemini** và **ChatGPT/Codex** định vị tức thì file cần đọc mà không phải quét toàn bộ cây thư mục.

---

## 1. Đồ Thị Phụ Thuộc Liên Module

```mermaid
flowchart TD
    CONTRACTS["src/contracts/<br/>init.sql • webhooks.schema.json • rest-endpoints.md • socket-events.schema.json"]
    CORE["src/core/<br/>docker-compose.yml • .env.example • minio/init-bucket.sh"]
    AI["src/modules/ai-service/<br/>FastAPI :8000 (Python 3.11)"]
    BE["src/modules/backend/<br/>NestJS :4000 (Node 20 + TypeScript)"]
    FE["src/modules/frontend/<br/>Next.js :3000 (App Router + PWA)"]

    CONTRACTS --> AI
    CONTRACTS --> BE
    CONTRACTS --> FE
    CORE --> AI
    CORE --> BE
    CORE --> FE
    AI -->|"POST /api/v1/alpr/*, /vision/*, /cameras/:id/heartbeat<br/>(X-Internal-API-Key)"| BE
    BE -->|"POST /predict/image, PUT /stream/:id/slots"| AI
    FE <-->|"REST /api/v1/* + Socket.IO /realtime"| BE
```

---

## 2. Ánh Xạ File Trọng Tâm Theo Nghiệp Vụ

### A. Giao Ước Dùng Chung (`src/contracts/` — Mặc định chỉ Claude sửa)
- `src/contracts/db/init.sql`: 9 bảng PostgreSQL (`users`, `zones`, `cameras`, `parking_slots`, `pricing_rules`, `monthly_passes`, `parking_sessions`, `operational_incidents`, `ocr_feedback_samples`), `pg_trgm`, `pgcrypto`, seed UUID cố định.
- `src/contracts/api/webhooks.schema.json`: Schema 4 webhook nội bộ + regex `ObjectKey` & `plate_normalized`.
- `src/contracts/api/rest-endpoints.md`: Đặc tả toàn bộ REST endpoints của `backend` và `ai-service`.
- `src/contracts/ws/socket-events.schema.json`: Namespace `/realtime`, 3 room (`gate:{camera_id}`, `zone:{zone_id}`, `ops:alerts`) & 7 sự kiện.

### B. Module AI Service (`src/modules/ai-service/app/`)
- `config.py`: Đọc cấu hình môi trường.
- `vn_plate.py`: Gom dòng OCR (`1_LINE` / `2_LINE`), sửa nhầm ký tự & chuẩn hóa biển số VN.
- `alpr_pipeline.py`: `OnnxPlateDetector` + tiền xử lý OpenCV (`CLAHE`, `HoughLinesP` deskew) + `PaddlePlateOcr`.
- `voting_tracker.py`: `GateVotingTracker` (Best-frame Majority Voting `1.2s`/`5` frames + Cooldown `15s`).
- `slot_monitor.py`: `SlotStateMonitor` + `OnnxVehicleDetector` (`EMPTY` / `OCCUPIED` / `MISPARKED` đè $\ge 2$ ô `> 15%`, lọc nhiễu `3.0s`).
- `storage.py`: Resize JPEG `<= 1280px` & đẩy lên MinIO theo `object_key` (`sessions/`, `incidents/`).
- `webhook_client.py`: Gửi HTTP POST kèm `X-Internal-API-Key`.
- `stream_worker.py`: Worker đọc RTSP đa luồng (`ENTRY`, `EXIT`, `OVERVIEW`), auto-reconnect backoff & heartbeat `30s`.
- `main.py`: FastAPI endpoints (`/health`, `/predict/image`, `/slots/calibrate`, `/stream/start`, `PUT /stream/{camera_id}/slots`, `/stream/stop`).

### C. Module Backend (`src/modules/backend/src/`)
- `common/pricing.engine.ts`: Tính phí vé lượt, vé tháng `0đ`, phút miễn phí, phụ thu đêm & trần phí ngày.
- `common/plate.util.ts`: Chuẩn hóa biển số & độ tương đồng Trigram.
- `common/guards/`: `internal-api-key.guard.ts`, `jwt-auth.guard.ts`, `roles.guard.ts`.
- `infra/`: `database.service.ts` (`pg.Pool`), `storage.service.ts` (proxy `/api/v1/storage/*` & copy sang `feedback/`).
- `realtime/realtime.gateway.ts`: Socket.IO Gateway `/realtime`.
- `webhooks/`: `webhooks.controller.ts`, `webhooks.service.ts` (chống trùng 15s DB, `pg_trgm` Top 3 Fuzzy Match, cập nhật ô đỗ & heartbeat).
- `sessions/sessions.controller.ts`: Danh sách phiên, tìm mờ, sửa tay biển số lưu `ocr_feedback_samples` & chốt checkout mở barrier.
- `facility/facility.controller.ts`: Khu vực, camera & lưu tọa độ đa giác `polygon_coords`.
- `billing/billing.controller.ts`: Quản lý `monthly_passes` & `pricing_rules`.
- `ops/`: `ops.controller.ts` (sự cố, tuần tra `/patrol/lookup-plate`, đóng sự cố kèm ảnh) & `ops-cron.service.ts` (cron 30s bắt `CAMERA_OFFLINE` > 90s & `OVERSTAY`).
- `analytics/analytics.controller.ts`: `/health`, `/storage/*`, `/analytics/overview`, `/analytics/traffic`, `/ocr-feedback/export` (ZIP).

### D. Module Frontend & Mobile PWA (`src/modules/frontend/src/`)
- `lib/`: `types.ts`, `api-client.ts`, `socket-client.ts`, `demo-data.ts`.
- `components/ModalDialog.tsx`: Hộp thoại `<dialog>` gốc chuẩn accessibility.
- `components/GateConsoleView.tsx`: Bàn trực cổng Desktop real-time & xác nhận Fuzzy Match.
- `components/ParkingMapPolygonView.tsx`: Sơ đồ SVG `1280×720` & công cụ Admin chấm điểm vẽ Polygon.
- `components/IncidentsAnalyticsView.tsx`: KPI, biểu đồ Recharts, quản lý sự cố & nút xuất ZIP Colab.
- `components/MobilePatrolPwaView.tsx`: Giao diện điện thoại bảo vệ dùng `<input type="file" accept="image/*" capture="environment">`.
- `app/page.tsx`: Điều phối trạng thái Live/Demo, kết nối Socket.IO và điều hướng Desktop/Mobile.

### E. Hệ Thống Kiểm Thử Tự Động (`tests/`)
- `tests/ai_service/test_alpr_unit.py` & `test_slot_monitor.py` (11 Python unit & contract tests).
- `tests/backend/backend.test.mjs` (3 Node/NestJS test suites).
- `tests/frontend/frontend.test.mjs` (4 Frontend, PWA & contract compliance tests).
- `tests/e2e/e2e_6_scenarios.test.mjs` (Kiểm thử liên thông Python ↔ NestJS cho trọn bộ 6 kịch bản nghiệm thu & đo benchmark).
