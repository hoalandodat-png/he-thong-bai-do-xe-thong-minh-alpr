# Skill: Quy Trình Kiểm Chéo Mã Nguồn (`code-review`)

Áp dụng khi một AI kiểm tra kết quả bàn giao (`HANDOFF.md`) của AI khác.

## Nguyên Tắc Kiểm Chéo
1. Đọc `spec.md`, `HANDOFF.md` của task và đối chiếu trực tiếp với `src/contracts/` + `_ai/DECISIONS.md`.
2. Không tự ý viết lại code của Coder trong lượt review (trừ khi người dùng yêu cầu sửa nóng).
3. Ghi kết quả vào `_ai/tasks/TASK-XX-.../review.md` theo đúng 3 mức nhãn:
   - `[BLOCKER] <file:dòng> — <mô tả lỗi & hướng sửa>`: Sai schema `src/contracts/`, thiếu kiểm tra `X-Internal-API-Key`, lưu full URL MinIO thay vì `object_key`, lỗi bảo mật/crash hoặc chưa thỏa DoD.
   - `[WARN] <file:dòng> — <mô tả rủi ro>`: Rủi ro rò rỉ tài nguyên (RTSP thread, DB connection), thiếu xử lý lỗi biên.
   - `[NIT] <file:dòng> — <góp ý nhỏ>`: Đặt tên, chú thích, cấu trúc code sạch hơn.
4. Kết luận cuối file `review.md`: ghi rõ **`APPROVED`** (không còn `[BLOCKER]`) hoặc **`CHANGES_REQUESTED`** (còn ít nhất 1 `[BLOCKER]`).
