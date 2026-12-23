# Skill: Quy Trình Thực Thi Task (`task-execution`)

Áp dụng cho cả 3 AI khi đảm nhận vai trò **Coder** cho một task trong `_ai/tasks/TASK-XX-.../`.

## Các Bước Thực Hiện Chuẩn
1. **Kiểm tra phạm vi (`spec.md`):**
   - Đọc kỹ `Mục tiêu`, `Read Scope`, `Target Files`, `Out of Scope` và `Tiêu chí nghiệm thu (DoD)`.
   - Chỉ mở đọc các file nằm trong `Read Scope` và `src/contracts/`.
2. **Thảo luận nếu có điểm nghẽn (`discuss.md`):**
   - Nếu phát hiện xung đột với `src/contracts/` hoặc yêu cầu mơ hồ, ghi ngắn gọn câu hỏi/đề xuất vào `discuss.md` (**tối đa 1 lượt/AI**). Nếu `spec.md` đã rõ, bỏ qua bước này để tiết kiệm thời gian.
3. **Triển khai & Thử nghiệm:**
   - Cập nhật trạng thái task trong `_ai/TASKS.md` sang `IN_PROGRESS`.
   - Chỉ tạo/sửa file nằm trong `Target Files`. File tạm, script test lẻ hoặc log phải đặt vào `_ai/sandbox/<ten-ai>/`.
   - Chạy kiểm thử tự động / lint / câu lệnh kiểm chứng theo DoD.
4. **Bàn giao (`HANDOFF.md`):**
   - Ghi rõ: danh sách file đã tạo/sửa, câu lệnh đã chạy kiểm thử kèm kết quả thực tế, các giả định hoặc điểm cần Reviewer chú ý.
   - Đổi trạng thái task trong `_ai/TASKS.md` sang `IN_REVIEW`.
