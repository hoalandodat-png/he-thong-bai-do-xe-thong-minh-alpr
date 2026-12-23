-- Hệ Thống Bãi Đỗ Xe Thông Minh (ALPR) & Giám Sát Vận Hành
-- Giao ước CSDL chuẩn (PostgreSQL 16) — src/contracts/db/init.sql
-- Quy tắc quan trọng:
--   1. Bật extension pgcrypto (UUID & bcrypt seed) và pg_trgm (Fuzzy Matching).
--   2. Mọi cột ảnh MinIO chỉ lưu object_key tương đối (KHÔNG lưu http://minio:9000/...).
--   3. Dữ liệu seed dùng UUID cố định để ai-service, backend, frontend & E2E test đồng bộ.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Hàm trigger tự động cập nhật cột updated_at
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. Bảng users (Quản trị viên, Nhân viên trực cổng, Bảo vệ tuần tra)
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username VARCHAR(50) NOT NULL UNIQUE,
    email VARCHAR(120) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(100) NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('ADMIN', 'OPERATOR', 'GUARD')),
    permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Bảng zones (Khu vực / Tầng đỗ xe)
CREATE TABLE IF NOT EXISTS zones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(30) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    vehicle_type VARCHAR(20) NOT NULL CHECK (vehicle_type IN ('CAR', 'MOTORBIKE', 'MIXED')),
    capacity INTEGER NOT NULL CHECK (capacity > 0),
    alert_threshold_pct INTEGER NOT NULL DEFAULT 90 CHECK (alert_threshold_pct BETWEEN 1 AND 100),
    overstay_hours INTEGER NOT NULL DEFAULT 24 CHECK (overstay_hours > 0),
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Bảng cameras (Camera cổng vào, cổng ra, toàn cảnh ô đỗ)
CREATE TABLE IF NOT EXISTS cameras (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(30) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    zone_id UUID REFERENCES zones(id) ON DELETE SET NULL,
    camera_type VARCHAR(20) NOT NULL CHECK (camera_type IN ('ENTRY', 'EXIT', 'OVERVIEW')),
    rtsp_url TEXT NOT NULL,
    roi_coords JSONB,
    reference_image_key VARCHAR(255),
    status VARCHAR(20) NOT NULL DEFAULT 'ONLINE' CHECK (status IN ('ONLINE', 'OFFLINE', 'MAINTENANCE')),
    fps NUMERIC(5, 2),
    last_heartbeat_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Bảng parking_slots (Ô đỗ xe giám sát bằng đa giác Polygon)
CREATE TABLE IF NOT EXISTS parking_slots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    zone_id UUID NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
    camera_id UUID REFERENCES cameras(id) ON DELETE SET NULL,
    slot_code VARCHAR(20) NOT NULL UNIQUE,
    vehicle_type VARCHAR(20) NOT NULL DEFAULT 'CAR' CHECK (vehicle_type IN ('CAR', 'MOTORBIKE')),
    polygon_coords JSONB NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'EMPTY' CHECK (status IN ('EMPTY', 'OCCUPIED', 'MISPARKED')),
    overlap_ratio NUMERIC(5, 4) NOT NULL DEFAULT 0 CHECK (overlap_ratio BETWEEN 0 AND 1),
    last_changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Bảng pricing_rules (Biểu phí theo loại xe, khung giờ, phút miễn phí)
CREATE TABLE IF NOT EXISTS pricing_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    vehicle_type VARCHAR(20) NOT NULL CHECK (vehicle_type IN ('CAR', 'MOTORBIKE')),
    billing_mode VARCHAR(20) NOT NULL CHECK (billing_mode IN ('PER_BLOCK', 'FLAT_TURN', 'DAY_NIGHT')),
    free_minutes INTEGER NOT NULL DEFAULT 15 CHECK (free_minutes >= 0),
    first_block_minutes INTEGER NOT NULL DEFAULT 120 CHECK (first_block_minutes > 0),
    first_block_fee INTEGER NOT NULL CHECK (first_block_fee >= 0),
    next_block_minutes INTEGER NOT NULL DEFAULT 60 CHECK (next_block_minutes > 0),
    next_block_fee INTEGER NOT NULL DEFAULT 0 CHECK (next_block_fee >= 0),
    night_surcharge INTEGER NOT NULL DEFAULT 0 CHECK (night_surcharge >= 0),
    daily_cap_fee INTEGER CHECK (daily_cap_fee IS NULL OR daily_cap_fee >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Bảng monthly_passes (Vé tháng ưu tiên miễn phí lượt)
CREATE TABLE IF NOT EXISTS monthly_passes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    plate_display VARCHAR(20) NOT NULL,
    plate_normalized VARCHAR(20) NOT NULL,
    vehicle_type VARCHAR(20) NOT NULL CHECK (vehicle_type IN ('CAR', 'MOTORBIKE')),
    owner_name VARCHAR(100) NOT NULL,
    owner_phone VARCHAR(20),
    zone_id UUID REFERENCES zones(id) ON DELETE SET NULL,
    valid_from TIMESTAMPTZ NOT NULL,
    valid_until TIMESTAMPTZ NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'EXPIRED', 'SUSPENDED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_monthly_pass_dates CHECK (valid_until > valid_from)
);

-- 7. Bảng parking_sessions (Phiên xe vào - ra, ảnh object_key, phí & trạng thái)
CREATE TABLE IF NOT EXISTS parking_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    zone_id UUID REFERENCES zones(id) ON DELETE SET NULL,
    vehicle_type VARCHAR(20) NOT NULL CHECK (vehicle_type IN ('CAR', 'MOTORBIKE')),
    plate_raw VARCHAR(32) NOT NULL,
    plate_display VARCHAR(20) NOT NULL,
    plate_normalized VARCHAR(20) NOT NULL,
    exit_plate_raw VARCHAR(32),
    exit_plate_normalized VARCHAR(20),
    plate_layout VARCHAR(10) NOT NULL DEFAULT '1_LINE' CHECK (plate_layout IN ('1_LINE', '2_LINE')),
    entry_camera_id UUID REFERENCES cameras(id) ON DELETE SET NULL,
    exit_camera_id UUID REFERENCES cameras(id) ON DELETE SET NULL,
    entry_track_id INTEGER,
    exit_track_id INTEGER,
    entry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    exit_at TIMESTAMPTZ,
    entry_panorama_key VARCHAR(255) NOT NULL,
    entry_crop_key VARCHAR(255) NOT NULL,
    exit_panorama_key VARCHAR(255),
    exit_crop_key VARCHAR(255),
    entry_ocr_conf NUMERIC(5, 4) NOT NULL CHECK (entry_ocr_conf BETWEEN 0 AND 1),
    exit_ocr_conf NUMERIC(5, 4) CHECK (exit_ocr_conf IS NULL OR exit_ocr_conf BETWEEN 0 AND 1),
    monthly_pass_id UUID REFERENCES monthly_passes(id) ON DELETE SET NULL,
    pricing_rule_id UUID REFERENCES pricing_rules(id) ON DELETE SET NULL,
    is_monthly_pass BOOLEAN NOT NULL DEFAULT FALSE,
    is_manual_corrected BOOLEAN NOT NULL DEFAULT FALSE,
    corrected_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    checkout_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    fee_amount INTEGER NOT NULL DEFAULT 0 CHECK (fee_amount >= 0),
    status VARCHAR(20) NOT NULL DEFAULT 'PARKED' CHECK (status IN ('PARKED', 'COMPLETED', 'FLAGGED')),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Bảng operational_incidents (Sự cố vận hành bãi xe)
CREATE TABLE IF NOT EXISTS operational_incidents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    incident_type VARCHAR(30) NOT NULL CHECK (incident_type IN ('PLATE_MISMATCH', 'OVERSTAY', 'MISPARKED', 'CAMERA_OFFLINE')),
    severity VARCHAR(15) NOT NULL DEFAULT 'MEDIUM' CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'DISMISSED')),
    zone_id UUID REFERENCES zones(id) ON DELETE SET NULL,
    camera_id UUID REFERENCES cameras(id) ON DELETE SET NULL,
    slot_id UUID REFERENCES parking_slots(id) ON DELETE SET NULL,
    session_id UUID REFERENCES parking_sessions(id) ON DELETE SET NULL,
    title VARCHAR(160) NOT NULL,
    description TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    evidence_key VARCHAR(255),
    resolution_key VARCHAR(255),
    resolution_note TEXT,
    assigned_to_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    resolved_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Bảng ocr_feedback_samples (Mẫu sửa tay Human-in-the-loop để retrain OCR/YOLO)
CREATE TABLE IF NOT EXISTS ocr_feedback_samples (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID REFERENCES parking_sessions(id) ON DELETE SET NULL,
    camera_id UUID REFERENCES cameras(id) ON DELETE SET NULL,
    capture_stage VARCHAR(15) NOT NULL DEFAULT 'ENTRY' CHECK (capture_stage IN ('ENTRY', 'EXIT', 'PATROL')),
    crop_key VARCHAR(255) NOT NULL,
    plate_layout VARCHAR(10) NOT NULL DEFAULT '1_LINE' CHECK (plate_layout IN ('1_LINE', '2_LINE')),
    predicted_plate VARCHAR(32) NOT NULL,
    corrected_plate VARCHAR(32) NOT NULL,
    corrected_normalized VARCHAR(20) NOT NULL,
    original_ocr_conf NUMERIC(5, 4) CHECK (original_ocr_conf IS NULL OR original_ocr_conf BETWEEN 0 AND 1),
    corrected_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    is_exported BOOLEAN NOT NULL DEFAULT FALSE,
    exported_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- INDEXES (Tối ưu truy vấn phiên PARKED, Debounce 15s & pg_trgm Fuzzy Matching)
CREATE INDEX IF NOT EXISTS idx_sessions_active_plate
    ON parking_sessions (plate_normalized, entry_at DESC)
    WHERE status = 'PARKED';

CREATE INDEX IF NOT EXISTS idx_sessions_active_plate_trgm
    ON parking_sessions USING GIN (plate_normalized gin_trgm_ops)
    WHERE status = 'PARKED';

CREATE INDEX IF NOT EXISTS idx_sessions_entry_at
    ON parking_sessions (entry_at DESC);

CREATE INDEX IF NOT EXISTS idx_monthly_passes_lookup
    ON monthly_passes (plate_normalized, status, valid_until);

CREATE INDEX IF NOT EXISTS idx_slots_zone_status
    ON parking_slots (zone_id, status);

CREATE INDEX IF NOT EXISTS idx_incidents_status_type
    ON operational_incidents (status, incident_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cameras_status_heartbeat
    ON cameras (status, last_heartbeat_at);

CREATE INDEX IF NOT EXISTS idx_ocr_feedback_exported
    ON ocr_feedback_samples (is_exported, created_at DESC);

-- TRIGGERS cập nhật updated_at
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'users', 'zones', 'cameras', 'parking_slots',
        'pricing_rules', 'monthly_passes', 'parking_sessions', 'operational_incidents'
    ]
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON %I;', tbl, tbl);
        EXECUTE format(
            'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at();',
            tbl, tbl
        );
    END LOOP;
END;
$$;

-- TRIGGER BẢO VỆ PHÂN QUYỀN CẤP CSDL:
-- Chỉ tài khoản đang hoạt động thuộc vai trò ADMIN hoặc OPERATOR mới được sửa biển số hoặc chốt mở cổng (GUARD bị chặn từ tầng SQL)
CREATE OR REPLACE FUNCTION enforce_gate_operator_role()
RETURNS TRIGGER AS $$
DECLARE
    actor_role VARCHAR(20);
    actor_active BOOLEAN;
    actor_id UUID;
BEGIN
    IF TG_TABLE_NAME = 'parking_sessions' THEN
        actor_id := COALESCE(NEW.corrected_by_user_id, NEW.checkout_by_user_id);
    ELSE
        actor_id := NEW.corrected_by_user_id;
    END IF;

    IF actor_id IS NOT NULL THEN
        SELECT role, is_active INTO actor_role, actor_active
        FROM users
        WHERE id = actor_id;

        IF actor_role IS NULL OR actor_active IS DISTINCT FROM TRUE THEN
            RAISE EXCEPTION 'RBAC_VIOLATION: Tài khoản thực thi không tồn tại hoặc đã bị vô hiệu hóa';
        END IF;

        IF actor_role NOT IN ('ADMIN', 'OPERATOR') THEN
            RAISE EXCEPTION 'RBAC_VIOLATION: Vai trò % không được phép sửa biển số hoặc điều khiển cổng ra/vào', actor_role;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sessions_enforce_rbac ON parking_sessions;
CREATE TRIGGER trg_sessions_enforce_rbac
    BEFORE INSERT OR UPDATE ON parking_sessions
    FOR EACH ROW
    EXECUTE FUNCTION enforce_gate_operator_role();

DROP TRIGGER IF EXISTS trg_feedback_enforce_rbac ON ocr_feedback_samples;
CREATE TRIGGER trg_feedback_enforce_rbac
    BEFORE INSERT OR UPDATE ON ocr_feedback_samples
    FOR EACH ROW
    EXECUTE FUNCTION enforce_gate_operator_role();

-- SEED DATA MẪU (Idempotent ON CONFLICT DO NOTHING)
-- Mật khẩu mặc định cho cả 3 tài khoản demo: Password@123 (bcrypt via pgcrypto)

-- 1. Seed 3 tài khoản chuẩn kèm ma trận quyền hạn (ADMIN, OPERATOR, GUARD)
INSERT INTO users (id, username, email, password_hash, full_name, role, permissions)
VALUES
    (
        '10000000-0000-4000-8000-000000000001',
        'admin',
        'admin@smartparking.local',
        crypt('Password@123', gen_salt('bf', 10)),
        'Quản Trị Hệ Thống',
        'ADMIN',
        '["gate:operate", "plate:correct", "barrier:control", "map:view", "polygon:edit", "analytics:view", "feedback:export", "patrol:operate", "incident:resolve"]'::jsonb
    ),
    (
        '10000000-0000-4000-8000-000000000002',
        'operator01',
        'operator01@smartparking.local',
        crypt('Password@123', gen_salt('bf', 10)),
        'Nhân Viên Trực Cổng Ca 1',
        'OPERATOR',
        '["gate:operate", "plate:correct", "barrier:control", "map:view", "analytics:view", "patrol:operate", "incident:resolve"]'::jsonb
    ),
    (
        '10000000-0000-4000-8000-000000000003',
        'guard01',
        'guard01@smartparking.local',
        crypt('Password@123', gen_salt('bf', 10)),
        'Bảo Vệ Tuần Tra Bãi A',
        'GUARD',
        '["map:view", "patrol:operate", "incident:resolve"]'::jsonb
    )
ON CONFLICT (username) DO NOTHING;

-- 2. Seed 2 khu vực (Khu A Ô tô - 10 ô đỗ; Khu B Xe máy - 12 khoang đỗ Polygon)
INSERT INTO zones (id, code, name, vehicle_type, capacity, alert_threshold_pct, overstay_hours, description)
VALUES
    ('20000000-0000-4000-8000-000000000001', 'ZONE_A_CAR', 'Khu A - Bãi Ô Tô Ngoài Trời', 'CAR', 10, 90, 24, 'Khu đỗ ô tô có camera toàn cảnh giám sát 10 ô theo Polygon'),
    ('20000000-0000-4000-8000-000000000002', 'ZONE_B_MOTO', 'Khu B - Nhà Xe Máy Tầng 1', 'MOTORBIKE', 12, 90, 24, 'Khu đỗ xe máy & xe máy điện biển số 2 dòng có camera toàn cảnh giám sát 12 khoang')
ON CONFLICT (code) DO NOTHING;

-- 3. Seed 4 camera (1 ENTRY, 1 EXIT, 1 OVERVIEW Khu A Ô tô, 1 OVERVIEW Khu B Xe máy)
INSERT INTO cameras (id, code, name, zone_id, camera_type, rtsp_url, roi_coords, status, fps, last_heartbeat_at)
VALUES
    (
        '30000000-0000-4000-8000-000000000001',
        'CAM_ENTRY_01',
        'Camera Cổng Vào Chính (Ô tô & Xe máy)',
        '20000000-0000-4000-8000-000000000001',
        'ENTRY',
        'rtsp://media-mock:8554/gate-entry',
        '{"frame_width": 1280, "frame_height": 720, "polygon": [[180, 220], [1100, 220], [1180, 690], [100, 690]]}'::jsonb,
        'ONLINE',
        25.0,
        NOW()
    ),
    (
        '30000000-0000-4000-8000-000000000002',
        'CAM_EXIT_01',
        'Camera Cổng Ra Chính (Ô tô & Xe máy)',
        '20000000-0000-4000-8000-000000000001',
        'EXIT',
        'rtsp://media-mock:8554/gate-exit',
        '{"frame_width": 1280, "frame_height": 720, "polygon": [[180, 220], [1100, 220], [1180, 690], [100, 690]]}'::jsonb,
        'ONLINE',
        25.0,
        NOW()
    ),
    (
        '30000000-0000-4000-8000-000000000003',
        'CAM_OVERVIEW_A1',
        'Camera Toàn Cảnh Ô Đỗ Ô Tô Khu A',
        '20000000-0000-4000-8000-000000000001',
        'OVERVIEW',
        'rtsp://media-mock:8554/zone-a-overview',
        '{"frame_width": 1280, "frame_height": 720}'::jsonb,
        'ONLINE',
        15.0,
        NOW()
    ),
    (
        '30000000-0000-4000-8000-000000000004',
        'CAM_OVERVIEW_B1',
        'Camera Toàn Cảnh Nhà Xe Máy Khu B',
        '20000000-0000-4000-8000-000000000002',
        'OVERVIEW',
        'rtsp://media-mock:8554/zone-b-motorbike-overview',
        '{"frame_width": 1280, "frame_height": 720}'::jsonb,
        'ONLINE',
        15.0,
        NOW()
    )
ON CONFLICT (code) DO NOTHING;

-- 4. Seed 10 ô đỗ Ô tô Khu A (A-01..A-10) & 12 ô đỗ Xe máy Khu B (M-01..M-12) trên khung 1280x720
INSERT INTO parking_slots (id, zone_id, camera_id, slot_code, vehicle_type, polygon_coords, status)
VALUES
    ('40000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000003', 'A-01', 'CAR', '[[100, 120], [280, 120], [280, 340], [100, 340]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000003', 'A-02', 'CAR', '[[290, 120], [470, 120], [470, 340], [290, 340]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000003', 'A-03', 'CAR', '[[480, 120], [660, 120], [660, 340], [480, 340]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000003', 'A-04', 'CAR', '[[670, 120], [850, 120], [850, 340], [670, 340]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000003', 'A-05', 'CAR', '[[860, 120], [1040, 120], [1040, 340], [860, 340]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000003', 'A-06', 'CAR', '[[100, 420], [280, 420], [280, 640], [100, 640]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000007', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000003', 'A-07', 'CAR', '[[290, 420], [470, 420], [470, 640], [290, 640]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000008', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000003', 'A-08', 'CAR', '[[480, 420], [660, 420], [660, 640], [480, 640]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000009', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000003', 'A-09', 'CAR', '[[670, 420], [850, 420], [850, 640], [670, 640]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000003', 'A-10', 'CAR', '[[860, 420], [1040, 420], [1040, 640], [860, 640]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000101', '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000004', 'M-01', 'MOTORBIKE', '[[90, 120], [230, 120], [230, 320], [90, 320]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000102', '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000004', 'M-02', 'MOTORBIKE', '[[250, 120], [390, 120], [390, 320], [250, 320]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000103', '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000004', 'M-03', 'MOTORBIKE', '[[410, 120], [550, 120], [550, 320], [410, 320]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000104', '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000004', 'M-04', 'MOTORBIKE', '[[570, 120], [710, 120], [710, 320], [570, 320]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000105', '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000004', 'M-05', 'MOTORBIKE', '[[730, 120], [870, 120], [870, 320], [730, 320]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000106', '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000004', 'M-06', 'MOTORBIKE', '[[890, 120], [1030, 120], [1030, 320], [890, 320]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000107', '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000004', 'M-07', 'MOTORBIKE', '[[90, 440], [230, 440], [230, 640], [90, 640]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000108', '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000004', 'M-08', 'MOTORBIKE', '[[250, 440], [390, 440], [390, 640], [250, 640]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000109', '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000004', 'M-09', 'MOTORBIKE', '[[410, 440], [550, 440], [550, 640], [410, 640]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000110', '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000004', 'M-10', 'MOTORBIKE', '[[570, 440], [710, 440], [710, 640], [570, 640]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000111', '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000004', 'M-11', 'MOTORBIKE', '[[730, 440], [870, 440], [870, 640], [730, 640]]'::jsonb, 'EMPTY'),
    ('40000000-0000-4000-8000-000000000112', '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000004', 'M-12', 'MOTORBIKE', '[[890, 440], [1030, 440], [1030, 640], [890, 640]]'::jsonb, 'EMPTY')
ON CONFLICT (slot_code) DO NOTHING;

-- 5. Seed biểu phí chuẩn (Ô tô theo block giờ; Xe máy theo lượt + phụ thu qua đêm)
INSERT INTO pricing_rules (
    id, name, vehicle_type, billing_mode, free_minutes,
    first_block_minutes, first_block_fee, next_block_minutes, next_block_fee,
    night_surcharge, daily_cap_fee, is_active
)
VALUES
    (
        '50000000-0000-4000-8000-000000000001',
        'Biểu Phí Ô Tô Tiêu Chuẩn',
        'CAR',
        'PER_BLOCK',
        15,
        120,
        25000,
        60,
        10000,
        30000,
        150000,
        TRUE
    ),
    (
        '50000000-0000-4000-8000-000000000002',
        'Biểu Phí Xe Máy Tiêu Chuẩn',
        'MOTORBIKE',
        'DAY_NIGHT',
        10,
        720,
        5000,
        720,
        5000,
        5000,
        15000,
        TRUE
    )
ON CONFLICT (id) DO NOTHING;

-- 6. Seed 3 vé tháng mẫu còn hạn (1 Ô tô + 1 Xe máy xăng + 1 Xe máy điện MĐ)
INSERT INTO monthly_passes (
    id, plate_display, plate_normalized, vehicle_type,
    owner_name, owner_phone, zone_id, valid_from, valid_until, status
)
VALUES
    (
        '60000000-0000-4000-8000-000000000001',
        '30A-888.88',
        '30A88888',
        'CAR',
        'Nguyễn Văn Minh',
        '0901234567',
        '20000000-0000-4000-8000-000000000001',
        NOW() - INTERVAL '10 days',
        NOW() + INTERVAL '50 days',
        'ACTIVE'
    ),
    (
        '60000000-0000-4000-8000-000000000002',
        '29-B1 678.90',
        '29B167890',
        'MOTORBIKE',
        'Trần Thị Lan',
        '0912345678',
        '20000000-0000-4000-8000-000000000002',
        NOW() - INTERVAL '5 days',
        NOW() + INTERVAL '25 days',
        'ACTIVE'
    ),
    (
        '60000000-0000-4000-8000-000000000003',
        '29-MD1 123.45',
        '29MD112345',
        'MOTORBIKE',
        'Lê Hoàng Nam (Xe máy điện)',
        '0987654321',
        '20000000-0000-4000-8000-000000000002',
        NOW() - INTERVAL '3 days',
        NOW() + INTERVAL '27 days',
        'ACTIVE'
    )
ON CONFLICT (id) DO NOTHING;

COMMIT;
