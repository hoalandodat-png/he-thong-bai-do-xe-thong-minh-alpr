# Kế Hoạch Triển Khai Dự Án: Hệ Thống Bãi Đỗ Xe Thông Minh (ALPR) & Giám Sát Vận Hành

> **Phiên bản:** Bản Điều Phối Đa Tác Tử (3-AI Parallel Workflow: Claude + Gemini + Codex/GPT)\
> **Thời lượng dự kiến:** 8 tuần (Rút ngắn giai đoạn code nhờ cơ chế *Contract-First & Parallel Modules*)\
> **Mục tiêu:** Xây dựng hệ thống Web/PWA hoàn chỉnh tích hợp xử lý ảnh (Computer Vision) để kiểm soát xe vào/ra bằng biển số Việt Nam, giám sát trạng thái ô đỗ thời gian thực, quản lý sự cố vận hành và thu thập dữ liệu cải thiện mô hình (*Human-in-the-loop*).

---

## 1. Kiến Trúc Tổng Thể & Công Nghệ (Đã Chốt Cứng)

> [!IMPORTANT]
> Toàn bộ công nghệ dưới đây đã được **chốt cứng** (không để phương án mở "hoặc") nhằm đảm bảo 3 AI triển khai song song tuyệt đối tương thích qua `src/contracts/`.

| Thành phần | Công nghệ chốt cứng | Vị trí mã nguồn | Vai trò trong hệ thống |
| :--- | :--- | :--- | :--- |
| **Contracts (Giao ước)** | SQL DDL (`init.sql`), OpenAPI 3.1 / JSON Schema, TypeScript Interfaces | `src/contracts/` | Chuẩn hóa lược đồ DB, payload Webhook (`ai-service` → `backend`), REST API và sự kiện Socket.IO (**chỉ Claude tạo/sửa**). |
| **Core & Hạ tầng** | Docker & Docker Compose, cấu hình mạng `alpr_net`, MinIO Lifecycle init | `src/core/` | Khởi chạy đồng bộ 5 container (`postgres`, `minio`, `backend`, `ai-service`, `frontend`) và cấu hình biến môi trường chuẩn. |
| **AI Service** | Python 3.11, FastAPI, `onnxruntime`, `opencv-python-headless`, PaddleOCR, `supervision`, `shapely` | `src/modules/ai-service/` | Nhận luồng ảnh/video/RTSP, phát hiện biển số (`best.onnx`) & ô đỗ theo đa giác, OCR biển số VN 1–2 dòng, nén & đẩy ảnh lên MinIO, bắn webhook về Backend. |
| **Backend & Real-time** | Node.js 20 LTS, **NestJS** (TypeScript), TypeORM/Prisma hoặc `pg`, Socket.IO | `src/modules/backend/` | Quản lý nghiệp vụ vào/ra, tính phí, Fuzzy Matching biển số (`pg_trgm`), quản lý sự cố, xác thực JWT/RBAC, phát sự kiện WebSocket thời gian thực. |
| **Frontend (Web + PWA)** | **Next.js (App Router, TypeScript)**, TailwindCSS, Recharts, Socket.IO Client | `src/modules/frontend/` | Màn hình trực cổng Desktop + giao diện **Mobile Responsive / PWA** cho bảo vệ tuần tra chụp ảnh tra cứu biển số và đóng sự cố hiện trường. |
| **Cơ sở dữ liệu** | PostgreSQL 16 (bật extension `pg_trgm`) | Container `postgres` | Lưu 9 bảng nghiệp vụ, tối ưu truy vấn phiên `PARKED` và tìm kiếm mờ khi OCR lệch 1–2 ký tự. |
| **Object Storage** | MinIO (S3-compatible) | Container `minio` | Lưu ảnh toàn cảnh, ảnh crop biển số, ảnh sự cố theo `object_key`; Lifecycle tự xóa ảnh phiên `COMPLETED` sau 30–60 ngày. |

---

## 2. Cấu Trúc Thư Mục Chuẩn (3-AI Coordination Layout)

```text
project-root/
├── CLAUDE.md                 # File mồi cho Claude (Điều phối + Reviewer + Coder)
├── GEMINI.md                 # File mồi cho Gemini (Coder + Reviewer)
├── AGENTS.md                 # File mồi cho ChatGPT/Codex (Coder + Reviewer)
├── .gitignore                # Bỏ qua _ai/sandbox/, references/, .env & rác theo stack
├── _ai/                      # Trung tâm điều phối & giao tiếp của 3 AI
│   ├── RULES.md              # Luật chung duy nhất cho cả 3 AI
│   ├── DECISIONS.md          # Nhật ký chốt quyết định kỹ thuật cấp dự án (ADR)
│   ├── TASKS.md              # Bảng mục lục trạng thái các task
│   ├── ARCHITECTURE.md       # Tóm tắt kiến trúc (< 50 dòng) + trỏ vào graphify/
│   ├── graphify/             # Bản đồ kiến trúc cho AI đọc
│   ├── skills/               # Kho quy trình chuẩn dùng chung + INDEX.md
│   ├── tasks/                # Các task đang triển khai (HANDOFF, spec, discuss, review)
│   ├── archive/              # Lưu trữ task đã DONE (AI cấm tự ý đọc)
│   └── sandbox/              # Khu vực nháp riêng: claude/, gemini/, gpt/
├── src/
│   ├── contracts/            # Giao ước dùng chung (Chỉ Claude tạo/sửa; Gemini & Codex chỉ đọc)
│   ├── core/                 # Hạ tầng Docker Compose, init scripts, cấu hình tích hợp chung
│   └── modules/              # Các module độc lập chia cho 3 AI làm song song
│       ├── ai-service/
│       ├── backend/
│       └── frontend/
├── tests/                    # Kiểm thử tự động & kịch bản E2E tích hợp liên module
├── references/               # Kho code mẫu (Read-only, gitignored, chỉ đọc khi spec chỉ định)
└── docs/                     # Tài liệu cho con người đọc (PLAN.md, arch/OVERVIEW.md)
```

---

## 3. Nguồn Tài Liệu Mở & Bộ Dữ Liệu Tham Khảo

* **Nhận diện biển số & OCR:**
  * [PaddlePaddle/PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) — Lõi OCR tốc độ cao, hỗ trợ tốt chữ số và chữ cái Latin.
  * [ultralytics/ultralytics](https://github.com/ultralytics/ultralytics) — Huấn luyện mô hình YOLO11 (`yolo11n.pt`) và xuất sang định dạng ONNX (`best.onnx`).
  * [roboflow/supervision](https://github.com/roboflow/supervision) — Xử lý `PolygonZone`, theo dõi đối tượng `ByteTrack` và trực quan hóa vùng đỗ.
  * [ankandrew/fast-alpr](https://github.com/ankandrew/fast-alpr) — Tham khảo đóng gói ONNX Runtime nhẹ, tránh xung đột PyTorch/Paddle trong Docker.
  * [openalpr/openalpr](https://github.com/openalpr/openalpr) — Tham khảo cơ chế Top-N kết quả kèm `confidence` và lọc mẫu ký tự (*pattern*).
  * [TrafficCam (tungedng2710)](https://github.com/tungedng2710/license-plate-recognition) & [trungdinh22/License-Plate-Recognition](https://github.com/trungdinh22/License-Plate-Recognition) — Kiến trúc FastAPI + xử lý đặc thù biển số Việt Nam 1 dòng và 2 dòng.
  * [8harath/Car-Parking-Detection](https://github.com/8harath/Car-Parking-Detection) — Tham khảo đánh dấu đa giác ô đỗ xe và báo cáo vận hành.
* **Bộ dữ liệu & Mô hình tiền huấn luyện:**
  * [Vietnamese License Plate – AnNguyen (Roboflow, 1.815 ảnh, MIT)](https://universe.roboflow.com/annguyen/vietnamese-license-plate-nugsi/dataset/3)
  * [Vietnam License Plate Dataset (Roboflow, 4.534 ảnh, CC BY 4.0)](https://universe.roboflow.com/test-3nwtv/vietnam-license-plate-hjswj-nijk3)
  * [PKLot Dataset (Roboflow, 12.416 ảnh, CC BY 4.0)](https://universe.roboflow.com/brad-dwyer/pklot-1tros)
  * [neitpm/vn-plate-detection-benchmark (Hugging Face)](https://huggingface.co/neitpm/vn-plate-detection-benchmark)
  * [Intel/license-plate-recognition (Hugging Face)](https://huggingface.co/Intel/license-plate-recognition)

---

## 4. Lược Đồ Cơ Sở Dữ Liệu & 7 Quy Tắc Kỹ Thuật Bắt Buộc

### 9 bảng PostgreSQL chính (`src/contracts/db/init.sql`)

1. `users` (`ADMIN`, `OPERATOR`, `GUARD`)
2. `zones` (khu vực/tầng, loại xe, sức chứa, ngưỡng cảnh báo)
3. `cameras` (`ENTRY`, `EXIT`, `OVERVIEW`, `rtsp_url`, `roi_coords`, `status`, `last_heartbeat_at`)
4. `parking_slots` (`slot_code`, `polygon_coords`, `status`: `EMPTY`/`OCCUPIED`/`MISPARKED`)
5. `pricing_rules` (biểu phí theo loại xe, giờ/ngày/đêm, phút miễn phí)
6. `monthly_passes` (vé tháng, biển số, thời hạn, trạng thái)
7. `parking_sessions` (phiên vào–ra, `panorama_key` & `crop_key`, `ocr_conf`, `is_manual_corrected`, `fee_amount`, `status`: `PARKED`/`COMPLETED`/`FLAGGED`)
8. `operational_incidents` (`PLATE_MISMATCH`, `OVERSTAY`, `MISPARKED`, `CAMERA_OFFLINE`, `evidence_key` & `resolution_key`)
9. `ocr_feedback_samples` (lưu `crop_key` biển số & nhãn nhân viên sửa tay để xuất tập huấn luyện lại)

### 7 cơ chế kỹ thuật bắt buộc (Đã rà soát & vá rủi ro thực tế)

1. **Best-Frame Voting + Chống trùng sự kiện (Debounce 2 lớp):**
   * *Tầng AI Service:* Không bắn webhook ngay ở frame đầu tiên (khi xe còn ở xa dễ mờ). Gom nhóm theo `track_id` (ByteTrack) trong cửa sổ **1.0–1.5 giây (hoặc 5 frame hợp lệ)**, áp dụng **Majority Voting / chọn frame có `ocr_conf` cao nhất**, sau đó mới gửi webhook và khóa cooldown **15 giây** cho cùng biển số tại cùng cổng.
   * *Tầng Backend:* Kiểm tra Idempotency lần 2 (bỏ qua nếu biển số đó vừa tạo phiên `PARKED` tại cùng cổng trong vòng `< 15 giây`).
2. **Đối chiếu mờ (Fuzzy Matching):** Kích hoạt `CREATE EXTENSION IF NOT EXISTS pg_trgm;` trong PostgreSQL; khi biển số xe ra không khớp tuyệt đối, trả về Top 3 phiên `PARKED` có độ tương đồng cao nhất (sai lệch $\le 1\text{--}2$ ký tự) kèm ảnh lúc vào để nhân viên đối chiếu.
3. **Chuẩn hóa lưu trữ MinIO bằng `object_key` (Tránh lỗi Docker Hostname):**
   * Resize ảnh toàn cảnh tối đa `1280px` (JPEG quality 80) trước khi upload MinIO.
   * Database **chỉ lưu `object_key`** (ví dụ: `sessions/2026-12/entry_abc.jpg`), **tuyệt đối không lưu cứng URL nội bộ `http://minio:9000/...`** vì trình duyệt ngoài host/điện thoại không truy cập được hostname nội bộ Docker. Backend/Frontend phân giải qua proxy `/storage/*` hoặc `PUBLIC_STORAGE_BASE_URL`.
   * Cấu hình MinIO Lifecycle tự xóa prefix `sessions/` đã hoàn tất sau 30–60 ngày, giữ nguyên prefix `incidents/` và `feedback/`.
4. **Thuật toán phát hiện đỗ sai vạch (`MISPARKED`) bằng `shapely` + `supervision`:**
   * Không dùng `ParkingManagement` mặc định của Ultralytics (vì chỉ xét điểm tâm `centroid`, không bắt được xe đỗ đè 2 ô).
   * Tính tỷ lệ diện tích giao nhau (**Intersection over Slot/Vehicle Area**) bằng `shapely.geometry.Polygon`: nếu 1 xe giao với $\ge 2$ ô đỗ vượt ngưỡng diện tích (ví dụ $> 15\%$) và duy trì ổn định $> 3$ giây thì gán trạng thái `MISPARKED`.
5. **Tương thích Camera Điện Thoại (Mobile PWA) qua mạng LAN không cần chứng chỉ phức tạp:**
   * Trình duyệt di động chặn `navigator.mediaDevices.getUserMedia` trên HTTP LAN (`http://192.168.x.x`).
   * Sử dụng cơ chế chuẩn `<input type="file" accept="image/*" capture="environment">` làm mặc định cho tính năng tuần tra chụp biển số & chụp ảnh đóng sự cố (gọi thẳng Camera gốc độ nét cao, chạy mượt trên mọi HTTP/HTTPS), kết hợp tùy chọn HTTPS Reverse Proxy (`Caddy`) khi cần demo cài đặt PWA đầy đủ.
6. **Tránh xung đột thư viện AI trong Docker:**
   * Container `ai-service` sử dụng **`onnxruntime` + `opencv-python-headless` + `paddleocr`** (chạy model YOLO qua `best.onnx` thay vì cài nguyên bộ PyTorch/CUDA nặng nề), giúp giảm dung lượng image, tránh xung đột `libgomp` và chạy ổn định trên cả laptop demo.
7. **Bảo mật nội bộ & Chịu lỗi RTSP:**
   * Mọi webhook từ `ai-service` sang `backend` (`/api/v1/alpr/*`, `/api/v1/vision/*`) bắt buộc có header `X-Internal-API-Key`.
   * Luồng đọc RTSP chạy trên worker riêng có **auto-reconnect** (exponential backoff) và bắn heartbeat định kỳ mỗi **30 giây**.

---

## 5. Lộ Trình Triển Khai Song Song Theo Mô Hình 3 AI (8 Tuần)

### Giai đoạn 1: Chốt Contracts, Hạ tầng Core & CSDL (Tuần 1 — Ưu tiên Claude)

* [ ] Thiết lập `src/contracts/`:
  * `db/init.sql`: bật `pg_trgm`, tạo 9 bảng (dùng `*_key` cho ảnh MinIO), khóa ngoại, index `idx_sessions_active_plate` và dữ liệu seed mẫu (2 khu vực, 3 camera, 10 ô đỗ, bảng giá, 3 tài khoản).
  * `api/webhooks.schema.json` & `api/rest-summary.md`: định nghĩa rõ payload `/api/v1/alpr/entry`, `/api/v1/alpr/exit`, `/api/v1/vision/slots-status`, `/api/v1/cameras/:id/heartbeat`.
  * `ws/socket-events.schema.json`: định nghĩa 3 room (`gate:{camera_id}`, `zone:{zone_id}`, `ops:alerts`) và cấu trúc gói tin.
* [ ] Thiết lập `src/core/`: `.env.example`, `docker-compose.yml` (có `INTERNAL_API_KEY`, `minio-init` tạo bucket `alpr-evidence` + rule Lifecycle theo prefix).

**Tiêu chí nghiệm thu (DoD):** `docker compose -f src/core/docker-compose.yml up -d postgres minio minio-init` chạy sạch; PostgreSQL có đủ 9 bảng + seed data; `src/contracts/` được duyệt để mở khóa cho 3 AI code song song.

---

### Giai đoạn 2A (Luồng AI): Pipeline ALPR & Giám sát Ô đỗ Polygon (Tuần 2–4)

* [ ] **Huấn luyện & Xuất ONNX:** Fine-tune `yolo11n.pt` trên Google Colab T4 với dataset biển số VN (50 epoch, `imgsz=640`, `mAP@50 >= 0.90`), xuất `best.onnx` đưa vào `src/modules/ai-service/weights/`.
* [ ] **ALPR Pipeline (`alpr_pipeline.py`):** ONNX detect khung biển → OpenCV tiền xử lý (deskew chỉnh nghiêng, CLAHE cân bằng sáng) → PaddleOCR đọc ký tự → gom dòng theo tọa độ `y` cho biển vuông 2 dòng → chuẩn hóa Regex biển số VN.
* [ ] **Best-frame Voting & RTSP Worker:** Gom `track_id` trong 1–1.5s lấy kết quả OCR tốt nhất + cooldown 15s; luồng đọc RTSP/video có auto-reconnect & heartbeat 30s.
* [ ] **Slot Detection (`slot_monitor.py`):** Dùng `supervision` + `shapely` tính diện tích đè ô để phân loại `EMPTY`, `OCCUPIED`, `MISPARKED`; đẩy cập nhật mỗi 3–5s hoặc khi đổi trạng thái về Backend kèm `X-Internal-API-Key`.
* [ ] **Storage & Endpoints:** Nén JPEG `<= 1280px` đẩy lên MinIO theo prefix (`sessions/`, `incidents/`), mở FastAPI endpoints (`/predict/image`, `/stream/start`, `/slots/calibrate`, `/health`).

**Tiêu chí nghiệm thu (DoD):** Đạt tỷ lệ đọc đúng $\ge 85\%$ trên 30 ảnh/video mẫu (biển 1 dòng, 2 dòng, thiếu sáng); không bắn trùng sự kiện khi xe bò chậm qua cổng; cập nhật trạng thái ô đỗ `EMPTY`/`OCCUPIED`/`MISPARKED` trong $\le 5$ giây.

---

### Giai đoạn 2B (Luồng Backend — Chạy song song từ Tuần 2–5)

* [ ] Khởi tạo ứng dụng **NestJS** tại `src/modules/backend/` bám sát `src/contracts/`.
* [ ] Xây dựng Auth JWT (`POST /api/v1/auth/login`) và Guard phân quyền RBAC (`ADMIN`, `OPERATOR`, `GUARD`).
* [ ] Xây dựng nhóm AI Ingestion API (`/alpr/entry`, `/alpr/exit`, `/vision/slots-status`, `/cameras/:id/heartbeat`) bảo vệ bởi `InternalApiKeyGuard` + kiểm tra chống trùng 15s tầng DB.
* [ ] Cài đặt Engine tính phí tự động theo `pricing_rules`, miễn phí cho `monthly_passes` còn hạn, và truy vấn Fuzzy Match (`similarity()` / `<->` của `pg_trgm`) trả Top 3 ứng viên khi xe ra lệch biển số.
* [ ] Xây dựng CRUD phiên đỗ, sửa biển số (`PATCH /sessions/:id/correct-plate` tự động ghi `ocr_feedback_samples`), tra cứu tuần tra (`POST /patrol/lookup-plate`), xử lý sự cố, proxy/presign ảnh MinIO và thống kê doanh thu/lưu lượng.
* [ ] Tích hợp Socket.IO Gateway (3 room chuẩn contract) + `@nestjs/schedule` cronjob phát hiện `CAMERA_OFFLINE` (> 90s mất heartbeat) và `OVERSTAY`.

**Tiêu chí nghiệm thu (DoD):** Swagger đầy đủ; test giả lập webhook `/alpr/entry` & `/alpr/exit` ghi DB, tính đúng phí và đẩy sự kiện Socket.IO trong `< 300ms`.

---

### Giai đoạn 2C (Luồng Frontend Web & PWA — Chạy song song từ Tuần 3–6)

* [ ] Khởi tạo **Next.js (App Router)** tại `src/modules/frontend/`, dùng mock data từ `src/contracts/` khi Backend chưa ghép xong.
* [ ] **Màn hình Trực cổng (Desktop 1366px+):** Luồng xe vào/ra real-time qua Socket.IO, đối chiếu song song ảnh vào – ảnh ra, danh sách gợi ý Top 3 Fuzzy Match, sửa tay biển số & mở barrier thủ công.
* [ ] **Màn hình Sơ đồ bãi xe & Công cụ vẽ Polygon:** Bản đồ ô đỗ real-time (`EMPTY` xanh, `OCCUPIED` đỏ, `MISPARKED` vàng), cảnh báo lấp đầy `> 90%`, kèm màn hình Admin chấm điểm đa giác cấu hình `polygon_coords` trực quan trên ảnh camera toàn cảnh.
* [ ] **Màn hình Sự cố & Báo cáo:** Bộ lọc sự cố kèm ảnh bằng chứng, biểu đồ Recharts lưu lượng theo giờ cao điểm và doanh thu theo ca.
* [ ] **Giao diện Mobile Bảo vệ (375px–430px / PWA):** Nhận cảnh báo sự cố mới, nút chụp ảnh biển số bằng `<input type="file" accept="image/*" capture="environment">` gửi tra cứu tức thì và chụp ảnh hiện trường xác nhận đóng sự cố.

**Tiêu chí nghiệm thu (DoD):** Responsive mượt trên Desktop & Điện thoại thật qua mạng LAN; thao tác chụp ảnh tra cứu biển số & đóng sự cố hoạt động không bị lỗi quyền Camera trình duyệt.

---

### Giai đoạn 3: Tích hợp Liên Module, Human-in-the-loop & Nghiệm thu E2E (Tuần 7–8)

* [ ] Hoàn thiện `GET /api/v1/ocr-feedback/export` xuất gói ZIP/CSV (ảnh crop + nhãn đã sửa tay) sẵn sàng đưa lên Colab huấn luyện lại.
* [ ] Viết bộ test tích hợp trong `tests/` và chạy trọn bộ **6 kịch bản nghiệm thu chuẩn**:
  1. Xe vé lượt vào/ra bình thường (biển 1 dòng & 2 dòng) → tính đúng phí.
  2. Xe vé tháng còn hạn vào/ra → nhận diện ưu tiên, phí = `0đ`.
  3. Xe ra bị lóa đèn sai 1 ký tự → bật gợi ý Top 3 Fuzzy Match → nhân viên sửa tay → tự sinh bản ghi `ocr_feedback_samples`.
  4. Xe vào ô trống hoặc đỗ đè vạch 2 ô trên video toàn cảnh → sơ đồ bãi đổi màu (`OCCUPIED` / `MISPARKED`) và tự tạo sự cố.
  5. Ngắt luồng camera → sau 90 giây hệ thống phát cảnh báo `CAMERA_OFFLINE`.
  6. Bảo vệ mở điện thoại chụp ảnh hiện trường đóng sự cố → Dashboard Desktop cập nhật ngay lập tức qua WebSocket.
* [ ] Đo đạc thông số thực nghiệm (FPS xử lý, độ trễ end-to-end, mAP & OCR accuracy trước/sau voting) đưa vào báo cáo.
* [ ] Kiểm tra khởi chạy sạch toàn bộ 5 container bằng 1 lệnh `docker compose -f src/core/docker-compose.yml up --build -d` và hoàn thiện tài liệu hướng dẫn.

**Tiêu chí nghiệm thu tổng thể (Final DoD):** Hệ thống lên đủ 5 container chỉ bằng 1 lệnh Docker Compose, không lỗi console, vượt qua cả 6 kịch bản demo trực tiếp và có đầy đủ số liệu đánh giá hiệu năng.
