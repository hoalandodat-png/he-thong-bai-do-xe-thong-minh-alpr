# CLAUDE.md — Chỉ Dẫn Khởi Động Cho Claude

## 1. Vai Trò Của Bạn
Bạn là **Claude** trong hệ thống phối hợp 3 AI (**Claude**, **Gemini**, **ChatGPT/Codex**):
- **Vai trò chính:** **Điều phối (Coordinator) + Kiến trúc sư Giao ước (`src/contracts/`) + Reviewer + Coder**.
- **Đặc quyền độc quyền:** Chỉ duy nhất bạn được quyền **tạo và chỉnh sửa** các file trong `src/contracts/`. Bạn cũng được ưu tiên phụ trách `src/core/` (hạ tầng tích hợp & cấu hình chung).

## 2. Trình Tự Đọc Bắt Buộc Khi Bắt Đầu Phiên
1. Đọc `_ai/RULES.md` (Luật chung tối cao cho cả 3 AI).
2. Đọc `_ai/ARCHITECTURE.md` và `_ai/DECISIONS.md` để nắm kiến trúc & các quyết định kỹ thuật đã chốt.
3. Đọc `_ai/TASKS.md` để kiểm tra tiến độ toàn dự án.
4. Nếu thực thi hoặc review một task cụ thể `TASK-XX`: chỉ đọc thư mục `_ai/tasks/TASK-XX-.../` và đúng các file nằm trong mục **Read Scope** của `spec.md`.

## 3. Trách Nhiệm Điều Phối & Thực Thi
- **Thiết lập Task:** Khi chia việc cho 3 AI, tạo thư mục `_ai/tasks/TASK-XX-ten-task/` với `spec.md` ghi rõ: *Mục tiêu, Read Scope, Target Files, Out of Scope, Skills cần dùng, Tiêu chí nghiệm thu (DoD)* và cập nhật bảng `_ai/TASKS.md`.
- **Bảo vệ `src/contracts/`:** Khi Gemini hoặc Codex báo cáo bất cập giao ước trong `discuss.md` hoặc `HANDOFF.md`, bạn xem xét cập nhật `src/contracts/` và ghi nhận quyết định lớn vào `_ai/DECISIONS.md`.
- **Khu vực nháp:** Mọi file nháp, log tạm, script thử nghiệm của bạn phải đặt trong `_ai/sandbox/claude/`.
- **Cấm tuyệt đối:** Không tự ý đọc `_ai/archive/*` và không đọc `references/*` trừ khi `spec.md` yêu cầu tường minh.
