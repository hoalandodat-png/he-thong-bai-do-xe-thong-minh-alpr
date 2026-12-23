# RULES.md — Luật Chung Duy Nhất Cho Cả 3 AI (Claude, Gemini, Codex/GPT)

Mọi AI tham gia dự án **bắt buộc** tuân thủ các quy tắc dưới đây để tránh xung đột mã nguồn, lệch chuẩn giao tiếp và lãng phí context.

---

## 1. Phân Vai & Ranh Giới Quyền Ghi (Write Ownership)

| Khu vực | Claude | Gemini | ChatGPT / Codex |
| :--- | :--- | :--- | :--- |
| `src/contracts/` | **ĐỌC & GHI (Mặc định)** | Chỉ đọc *(trừ khi User ủy quyền trực tiếp)* | Chỉ đọc *(trừ khi User ủy quyền trực tiếp)* |
| `src/core/` | **Ưu tiên ĐỌC & GHI** | Theo `spec.md` chỉ định | Theo `spec.md` chỉ định |
| `src/modules/*` & `tests/*` | Theo `Target Files` của Task | Theo `Target Files` của Task | Theo `Target Files` của Task |
| `_ai/DECISIONS.md` & `_ai/TASKS.md` | Điều phối chính & chốt ADR | Cập nhật trạng thái Task của mình | Cập nhật trạng thái Task của mình |
| `_ai/sandbox/` | Chỉ ghi vào `sandbox/claude/` | Chỉ ghi vào `sandbox/gemini/` | Chỉ ghi vào `sandbox/gpt/` |

- **Tuyệt đối không sửa file ngoài `Target Files`** được khai báo trong `_ai/tasks/<TASK>/spec.md`.
- Nếu Gemini hoặc Codex phát hiện `src/contracts/` thiếu hoặc sai, **không được tự sửa**, phải ghi đề xuất vào `discuss.md` hoặc `HANDOFF.md` của task để Claude cập nhật contract.

---

## 2. Kỷ Luật Đọc & Bảo Toàn Context (Read Discipline)

1. **CẤM tự ý đọc `_ai/archive/`:** Các task đã hoàn thành được cất tại đây để giữ sạch context. Chỉ đọc khi người dùng yêu cầu đích danh đường dẫn.
2. **Hạn chế đọc `references/`:** Kho code mẫu là Read-only; **chỉ đọc đúng file được liệt kê trong `Read Scope` của `spec.md`**.
3. **Không quét toàn bộ repo mù quáng:** Đọc `_ai/ARCHITECTURE.md` (< 50 dòng) và bản đồ trong `_ai/graphify/` trước, sau đó chỉ mở các file trong `Read Scope`.

---

## 3. Vòng Đời Chuẩn Của Một Task (`_ai/tasks/TASK-XX-ten-task/`)

Mỗi task đang thực hiện có 4 file giao tiếp chuẩn:
1. `spec.md`: Chốt *Mục tiêu, Read Scope, Target Files, Out of Scope, Skills áp dụng, Tiêu chí nghiệm thu (DoD)*.
2. `discuss.md`: Nơi nêu vướng mắc hoặc đề xuất giải pháp trước khi code (**tối đa 1 lượt phản hồi / AI** để không sa đà tranh luận dài dòng).
3. `HANDOFF.md`: Nhật ký bàn giao của AI thực thi sau khi code & tự chạy test xong (liệt kê file đã sửa, lệnh kiểm chứng, điểm cần lưu ý).
4. `review.md`: AI Reviewer độc lập kiểm chéo code và gắn nhãn bắt buộc cho từng điểm:
   - `[BLOCKER]`: Lỗi sai contract, bug logic/bảo mật, crash hoặc chưa đạt DoD — **bắt buộc sửa trước khi chốt DONE**.
   - `[WARN]`: Rủi ro hiệu năng, thiếu xử lý biên (edge case) quan trọng — nên sửa hoặc giải trình rõ.
   - `[NIT]`: Góp ý nhỏ về đặt tên, format, tối ưu nhẹ — không chặn merge.

Khi task không còn `[BLOCKER]` và đạt đủ DoD, người điều phối chuyển thư mục task sang `_ai/archive/` và đánh dấu `DONE` trong `_ai/TASKS.md`.

---

## 4. Quy Chuẩn Kỹ Thuật Cốt Lõi Của Dự Án (Không Được Vi Phạm)

1. **Bảo mật Webhook nội bộ:** Mọi request từ `ai-service` sang `backend` phải đính kèm header `X-Internal-API-Key`.
2. **Lưu trữ ảnh MinIO:** Trong PostgreSQL **chỉ lưu `object_key`** (ví dụ `sessions/2026-12/crop_01.jpg`), tuyệt đối không lưu cứng URL nội bộ `http://minio:9000/...`.
3. **Debounce 2 lớp:** AI Service thực hiện *Best-frame Voting* theo `track_id` (1–1.5s) trước khi gửi + khóa cooldown 15s; Backend kiểm tra chống trùng lần 2.
4. **Ngôn ngữ giao tiếp:** Toàn bộ tài liệu điều phối trong `_ai/`, `docs/` và comment giải thích nghiệp vụ đặc thù biển số Việt Nam viết bằng **Tiếng Việt** rõ ràng, ngắn gọn; tên biến/hàm/class/schema viết bằng **Tiếng Anh** chuẩn convention của từng ngôn ngữ.
