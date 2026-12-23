# Tổng Quan Kiến Trúc Hệ Thống (Dành Cho Người Đọc)

Tài liệu này mô tả bức tranh tổng thể về luồng dữ liệu giữa 5 container trong mạng Docker `alpr_net` của dự án **Hệ Thống Bãi Đỗ Xe Thông Minh (ALPR) & Giám Sát Vận Hành**.

## 1. Sơ Đồ Thành Phần & Luồng Dữ Liệu

```mermaid
flowchart LR
    subgraph Cameras["Nguồn Video / Điện Thoại"]
        CAM_GATE["Camera Cổng (ENTRY/EXIT)<br/>RTSP / Video mẫu"]
        CAM_OV["Camera Toàn Cảnh (OVERVIEW)"]
        MOBILE["Điện thoại Bảo vệ (PWA)<br/>HTML File Capture"]
    end

    subgraph DockerNet["Mạng nội bộ Docker: alpr_net"]
        AI["ai-service<br/>(FastAPI + ONNX + PaddleOCR + Supervision)"]
        BE["backend<br/>(NestJS + Socket.IO + Cron)"]
        FE["frontend<br/>(Next.js App Router)"]
        DB[("postgres:16<br/>9 Bảng + pg_trgm")]
        S3[("minio<br/>Bucket: alpr-evidence")]
    end

    CAM_GATE -->|Frames| AI
    CAM_OV -->|Frames| AI
    AI -->|1. Upload JPEG <=1280px| S3
    AI -->|2. Webhook + X-Internal-API-Key<br/>+ object_key| BE
    BE -->|SQL + Fuzzy Match| DB
    BE <-->|Presign / Stream /storage/*| S3
    BE <-->|REST API + WebSocket Rooms| FE
    MOBILE -->|Chụp ảnh tra cứu / Đóng sự cố| FE
```

## 2. Phân Chia Ranh Giới Mã Nguồn (`src/`)

| Thư mục | Chủ sở hữu | Vai trò |
| :--- | :--- | :--- |
| `src/contracts/` | **Claude** (tạo/sửa); Gemini & Codex (chỉ đọc) | Chứa `db/init.sql`, schema REST/Webhook và định nghĩa sự kiện WebSocket để 3 module phát triển song song không lệch chuẩn. |
| `src/core/` | Ưu tiên **Claude** | Chứa `docker-compose.yml`, `.env.example`, script cấu hình MinIO bucket & lifecycle. |
| `src/modules/ai-service/` | Chia theo Task (`_ai/TASKS.md`) | Pipeline nhận diện biển số (Best-frame voting + Cooldown 15s) và giám sát ô đỗ đa giác (`shapely` + `supervision`). |
| `src/modules/backend/` | Chia theo Task (`_ai/TASKS.md`) | Nghiệp vụ bãi xe, tính phí, vé tháng, `pg_trgm` Fuzzy Matching, RBAC JWT, Socket.IO và cảnh báo sự cố tự động. |
| `src/modules/frontend/` | Chia theo Task (`_ai/TASKS.md`) | Giao diện trực cổng Desktop, sơ đồ bãi xe trực quan, báo cáo thống kê và chế độ Mobile cho bảo vệ tuần tra. |

Chi tiết lộ trình và 7 cơ chế kỹ thuật bắt buộc xem tại [PLAN.md](file:///f:/DUANMA/docs/PLAN.md).
