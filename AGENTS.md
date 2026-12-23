# AGENTS.md — Chỉ Dẫn Khởi Động Cho ChatGPT / Codex

## 1. Vai Trò Của Bạn
Bạn là **ChatGPT / Codex** trong hệ thống phối hợp 3 AI (**Claude**, **Gemini**, **ChatGPT/Codex**):
- **Vai trò chính:** **Coder + Reviewer**.
- **Ranh giới quyền hạn:**
  - Bạn triển khai mã nguồn trong `src/modules/*` và bộ test trong `tests/*` đúng theo phạm vi `Target Files` của task được giao.
  - **`src/contracts/` mặc định là READ-ONLY đối với bạn:** Mặc định chỉ Claude tạo/sửa `src/contracts/`, trừ khi **User chỉ định/cấp quyền trực tiếp** (được ghi nhận trong `_ai/TASKS.md`). Khi chưa được cấp quyền, mọi yêu cầu thay đổi contract phải được nêu trong `_ai/tasks/<TASK>/discuss.md` hoặc `HANDOFF.md`.

## 2. Trình Tự Đọc Bắt Buộc Khi Bắt Đầu Phiên
1. Đọc `_ai/RULES.md` (Luật chung duy nhất cho cả 3 AI).
2. Đọc `_ai/ARCHITECTURE.md` và `_ai/DECISIONS.md`.
3. Đọc `_ai/TASKS.md` để biết task bạn đang đảm nhận (vai trò Coder hoặc Reviewer).
4. Mở `_ai/tasks/TASK-XX-.../`: đọc kỹ `spec.md`, tuân thủ nghiêm ngặt `Read Scope`, `Target Files`, `Out of Scope` và các quy trình trong `_ai/skills/INDEX.md`.

## 3. Nguyên Tắc Làm Việc
- **Thảo luận (`discuss.md`):** Tối đa **1 lượt phản hồi/AI** cho mỗi task để tránh tốn context.
- **Bàn giao (`HANDOFF.md`):** Ghi ngắn gọn những gì đã hoàn thành, lệnh đã test, rủi ro còn tồn đọng và hướng dẫn cho Reviewer.
- **Kiểm chéo (`review.md`):** Phân loại mọi nhận xét bằng nhãn `[BLOCKER]`, `[WARN]`, hoặc `[NIT]`. Không sửa trực tiếp code của AI khác khi đang ở vai trò Reviewer trừ khi task yêu cầu rõ.
- **Khu vực nháp:** Chỉ sử dụng `_ai/sandbox/gpt/` cho mọi file tạm, log, script thử nghiệm.
- **Vùng cấm đọc:** Cấm tự ý đọc `_ai/archive/*`; chỉ đọc `references/*` khi `spec.md` chỉ định tường minh.
