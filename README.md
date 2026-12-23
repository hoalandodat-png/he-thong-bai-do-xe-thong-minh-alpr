# Hệ Thống Bãi Đỗ Xe Thông Minh (ALPR) & Giám Sát Vận Hành

Hệ thống Web Dashboard & Mobile PWA tích hợp thị giác máy tính (Computer Vision) để kiểm soát xe vào/ra bằng biển số Việt Nam (1 dòng & 2 dòng), giám sát trạng thái ô đỗ xe theo đa giác thời gian thực, cảnh báo sự cố vận hành và thu thập dữ liệu sửa nhãn (*Human-in-the-loop*).

---

## 1. Kiến Trúc 5 Container (`alpr_net`)

| Thành phần | Công nghệ chính | Cổng mặc định | Mã nguồn |
| :--- | :--- | :---: | :--- |
| **PostgreSQL 16** | Extension `pgcrypto` + `pg_trgm` (9 bảng nghiệp vụ + seed data) | `5432` | `src/contracts/db/init.sql` |
| **MinIO Storage** | Bucket `alpr-evidence` + Lifecycle tự dọn `sessions/` sau 45 ngày | `9000` / `9001` | `src/core/minio/init-bucket.sh` |
| **AI Service** | Python 3.11, FastAPI, `onnxruntime`, OpenCV, PaddleOCR, `shapely` | `8000` | `src/modules/ai-service/` |
| **Backend API & WS** | Node.js 20, NestJS (TypeScript), `pg_trgm` Fuzzy Match, Socket.IO | `4000` | `src/modules/backend/` |
| **Frontend & PWA** | Next.js 14 (App Router), TailwindCSS, Recharts, Socket.IO Client | `3000` | `src/modules/frontend/` |

- Tài liệu kế hoạch chi tiết: [docs/PLAN.md](file:///f:/DUANMA/docs/PLAN.md)
- Sơ đồ kiến trúc tổng quan: [docs/arch/OVERVIEW.md](file:///f:/DUANMA/docs/arch/OVERVIEW.md)
- Số liệu đo đạc hiệu năng & nghiệm thu 6 kịch bản: [docs/BENCHMARK_REPORT.md](file:///f:/DUANMA/docs/BENCHMARK_REPORT.md)

---

## 2. Khởi Chạy Toàn Hệ Thống Bằng 1 Lệnh Docker Compose

> Yêu cầu máy đã cài đặt **Docker Desktop** (đang bật).

```powershell
# (Tùy chọn) Tạo file biến môi trường riêng từ mẫu chuẩn
Copy-Item src/core/.env.example src/core/.env

# Khởi chạy đồng bộ toàn bộ 5 container + job khởi tạo MinIO Lifecycle
docker compose -f src/core/docker-compose.yml up --build -d
```

### Địa chỉ truy cập sau khi khởi chạy
- **Web Dashboard & Mobile PWA:** http://localhost:3000 (Chế độ Bảo vệ tuần tra: http://localhost:3000/?tab=patrol)
- **Backend REST API & Swagger Docs:** http://localhost:4000/api/docs
- **AI Service Health & Docs:** http://localhost:8000/docs
- **MinIO Console:** http://localhost:9001 (`minio_admin` / `minio_secret_password`)

### Tài khoản Demo có sẵn trong `init.sql`
| Vai trò | Tên đăng nhập | Mật khẩu | Quyền hạn chính |
| :--- | :--- | :--- | :--- |
| `ADMIN` | `admin` | `Password@123` | Toàn quyền hệ thống, vẽ Polygon ô đỗ, cấu hình biểu phí, xuất ZIP Retrain |
| `OPERATOR` | `operator01` | `Password@123` | Trực cổng vào/ra, xác nhận Fuzzy Match, sửa tay biển số, quản lý vé tháng |
| `GUARD` | `guard01` | `Password@123` | Dùng Mobile PWA chụp biển số tra cứu tại bãi và chụp hiện trường đóng sự cố |

---

## 3. Chạy Phát Triển Local (Không Cần Docker)

1. **Frontend (có sẵn chế độ Mô phỏng tương tác đầy đủ cả 6 kịch bản khi chưa bật DB):**
   ```powershell
   cd src/modules/frontend
   npm install
   npm run dev
   ```
2. **Backend NestJS:**
   ```powershell
   cd src/modules/backend
   npm install
   npm run build
   npm start
   ```
3. **AI Service FastAPI (Python 3.11+):**
   ```powershell
   cd src/modules/ai-service
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   uvicorn app.main:app --reload --port 8000
   ```
   *(Đặt trọng số YOLO biển số sau khi fine-tune Colab vào `src/modules/ai-service/weights/best.onnx`)*.

---

## 4. Chạy Kiểm Thử Tự Động Toàn Dự Án

```powershell
# 1. Kiểm thử đơn vị & contract AI Service (11 tests)
python -m unittest discover -s tests/ai_service -p "test_*.py" -v

# 2. Kiểm thử nghiệp vụ Backend NestJS (3 suites)
node --test tests/backend/backend.test.mjs

# 3. Kiểm thử giao diện, PWA & contract Frontend (4 suites)
node --test tests/frontend/frontend.test.mjs

# 4. Kiểm thử tích hợp xuyên ngôn ngữ trọn bộ 6 kịch bản E2E & đo hiệu năng
node --test tests/e2e/e2e_6_scenarios.test.mjs
```

---

## 5. Hệ Thống Điều Phối 3 AI (Claude • Gemini • ChatGPT/Codex)

Dự án được tổ chức theo kiến trúc phối hợp 3 AI chuẩn hóa:
- Đọc file mồi tương ứng trước mỗi phiên làm việc: [CLAUDE.md](file:///f:/DUANMA/CLAUDE.md), [GEMINI.md](file:///f:/DUANMA/GEMINI.md), [AGENTS.md](file:///f:/DUANMA/AGENTS.md).
- Trung tâm luật, quyết định kiến trúc (ADR) và tiến độ nằm tại `_ai/` ([RULES.md](file:///f:/DUANMA/_ai/RULES.md), [DECISIONS.md](file:///f:/DUANMA/_ai/DECISIONS.md), [TASKS.md](file:///f:/DUANMA/_ai/TASKS.md), [MODULE_GRAPH.md](file:///f:/DUANMA/_ai/graphify/MODULE_GRAPH.md)).
