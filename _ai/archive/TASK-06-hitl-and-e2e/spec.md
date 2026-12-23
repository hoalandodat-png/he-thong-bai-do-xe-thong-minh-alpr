# Spec: TASK-06 — Kiểm Thử Tích Hợp 6 Kịch Bản E2E, Đo Hiệu Năng, Bản Đồ Graphify & Đóng Gói Dự Án

- **Coder:** Gemini
- **Reviewer:** User / Claude / ChatGPT (Codex)
- **Giai đoạn:** Giai đoạn 3 (Tích hợp Liên Module, Human-in-the-loop & Nghiệm thu E2E)

## 1. Mục Tiêu
1. Viết và chạy bộ kiểm thử tích hợp xuyên module (`Python ai-service` ↔ `NestJS backend` ↔ `src/contracts/` & xuất ZIP Human-in-the-loop) bao phủ trọn bộ **6 kịch bản nghiệm thu chuẩn** trong `docs/PLAN.md`.
2. Đo đạc các chỉ số hiệu năng thực tế (FPS suy luận logic & hình học đa giác, độ trễ xử lý Webhook + WebSocket `< 300ms`, tỷ lệ chuẩn hóa đúng trên bộ mẫu 32 biển số VN 1–2 dòng & nhiễu ký tự) và xuất báo cáo `docs/BENCHMARK_REPORT.md`.
3. Cập nhật bản đồ kiến trúc cho AI tại `_ai/graphify/MODULE_GRAPH.md` và hoàn thiện `README.md` tổng ở thư mục gốc dự án.

## 2. Read Scope
- `_ai/RULES.md`, `_ai/ARCHITECTURE.md`, `docs/PLAN.md`
- `src/contracts/*`
- `src/modules/ai-service/app/*`, `src/modules/backend/src/*`, `src/modules/frontend/src/*`

## 3. Target Files
- `tests/e2e/e2e_6_scenarios.test.mjs`
- `tests/README.md`
- `docs/BENCHMARK_REPORT.md`
- `_ai/graphify/MODULE_GRAPH.md`
- `_ai/graphify/README.md`
- `README.md`

## 4. Out of Scope
- Không thay đổi giao ước đã khóa trong `src/contracts/`.

## 5. Tiêu Chí Nghiệm Thu (DoD)
- [ ] Vượt qua trọn bộ 6 kịch bản nghiệm thu E2E + kiểm chứng xuất file `.zip` (`labels.csv` + `images/`) từ `GET /api/v1/ocr-feedback/export`.
- [ ] Độ trễ xử lý Backend Webhook + phát sự kiện Socket.IO đạt `< 300ms`; độ chính xác bộ đọc/chuẩn hóa mẫu biển số đạt `>= 85%`.
- [ ] Toàn bộ 4 bộ kiểm thử của dự án (`ai-service`, `backend`, `frontend`, `e2e`) chạy PASS 100%.
- [ ] Hoàn thiện `README.md` tổng, `docs/BENCHMARK_REPORT.md` và `_ai/graphify/MODULE_GRAPH.md`.
