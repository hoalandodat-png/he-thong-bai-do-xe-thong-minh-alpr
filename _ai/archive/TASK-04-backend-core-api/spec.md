# Spec: TASK-04 — Phát Triển Backend NestJS, `pg_trgm` Fuzzy Match & Socket.IO

- **Coder:** Gemini
- **Reviewer:** Claude / ChatGPT (Codex)
- **Giai đoạn:** Giai đoạn 2B (Luồng Backend)

## 1. Mục Tiêu
Xây dựng toàn bộ Backend NestJS tại `src/modules/backend/` tuân thủ 100% `src/contracts/`: xác thực JWT RBAC (`ADMIN`/`OPERATOR`/`GUARD`), nhóm webhook AI có `InternalApiKeyGuard` + chống trùng 15s tầng DB, tính phí tự động & miễn phí vé tháng, đối chiếu mờ Top 3 bằng `pg_trgm`, sửa tay biển số tự copy ảnh sang `feedback/` & lưu `ocr_feedback_samples`, tra cứu tuần tra, xử lý sự cố, proxy ảnh MinIO, xuất ZIP retrain, Socket.IO 3 room và cronjob phát hiện `CAMERA_OFFLINE` (> 90s) / `OVERSTAY`.

## 2. Read Scope
- `_ai/RULES.md`, `_ai/DECISIONS.md`, `_ai/ARCHITECTURE.md`
- Toàn bộ `src/contracts/*`
- `src/core/.env.example`, `src/core/docker-compose.yml`

## 3. Target Files
- `src/modules/backend/**`
- `tests/backend/**`

## 4. Out of Scope
- Không sửa `src/contracts/`, `src/modules/ai-service/`, `src/modules/frontend/`.

## 5. Tiêu Chí Nghiệm Thu (DoD)
- [ ] Biên dịch TypeScript (`npm run build`) sạch 0 lỗi và cấu hình Swagger tại `/api/docs`.
- [ ] Đầy đủ toàn bộ nhóm API trong `src/contracts/api/rest-endpoints.md` + 4 AI Webhooks bảo vệ bằng `X-Internal-API-Key`.
- [ ] Engine tính phí đúng cho vé tháng (`0đ`), thời gian miễn phí đầu giờ, `PER_BLOCK`, `DAY_NIGHT`, `FLAT_TURN`, phụ thu đêm và trần phí ngày.
- [ ] Đối chiếu mờ `pg_trgm` trả Top 3 phiên `PARKED` khi xe ra lệch ký tự + tạo sự cố `PLATE_MISMATCH` và bắn sự kiện Socket.IO (`/realtime`, 3 room chuẩn).
- [ ] Toàn bộ bộ kiểm thử tự động `tests/backend/` chạy PASS 100%.
