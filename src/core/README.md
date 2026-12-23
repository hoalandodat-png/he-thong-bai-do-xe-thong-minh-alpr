# Lõi Hệ Thống & Hạ Tầng Chung (`src/core/`)

Thư mục này chứa toàn bộ cấu hình hạ tầng dùng chung trên mạng Docker `alpr_net`:
- [.env.example](file:///f:/DUANMA/src/core/.env.example): Mẫu biến môi trường chuẩn cho cả 5 container (`INTERNAL_API_KEY`, PostgreSQL, MinIO, thông số Voting/Cooldown của `ai-service`, NestJS `backend` và Next.js `frontend`).
- [docker-compose.yml](file:///f:/DUANMA/src/core/docker-compose.yml): Khai báo mạng `alpr_net`, healthcheck cho `postgres:16-alpine` (tự nạp `../contracts/db/init.sql`), `minio`, job `minio-init`, cùng 3 container ứng dụng (`backend`, `ai-service`, `frontend`).
- [minio/init-bucket.sh](file:///f:/DUANMA/src/core/minio/init-bucket.sh): Kịch bản idempotent tạo bucket `alpr-evidence` và áp dụng Lifecycle tự động xóa prefix `sessions/` sau 45 ngày (giữ lại `incidents/` và `feedback/`).

## Lệnh Vận Hành Nhanh

1. **Khởi chạy hạ tầng nền tảng (Giai đoạn 1):**
   ```powershell
   docker compose -f src/core/docker-compose.yml up -d postgres minio minio-init
   ```
   - PostgreSQL: `localhost:5432` (`alpr_db` / `alpr_user` / `alpr_secret_password`)
   - MinIO Console: `http://localhost:9001` (`minio_admin` / `minio_secret_password`)

2. **Khởi chạy toàn bộ 5 container ứng dụng (Sau khi hoàn tất TASK-02..05):**
   ```powershell
   docker compose -f src/core/docker-compose.yml up --build -d
   ```
