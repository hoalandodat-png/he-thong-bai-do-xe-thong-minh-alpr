import {
  AnalyticsOverview,
  CameraInfo,
  OperationalIncident,
  ParkingSession,
  ParkingSlot,
  ParkingZone,
  TrafficAnalytics,
  UserProfile,
} from './types';

export const SEED_USERS: Array<UserProfile & { demo_password: string }> = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    username: 'admin',
    full_name: 'Quản Trị Hệ Thống',
    role: 'ADMIN',
    permissions: [
      'gate:operate',
      'plate:correct',
      'barrier:control',
      'map:view',
      'polygon:edit',
      'analytics:view',
      'feedback:export',
      'patrol:operate',
      'incident:resolve',
    ],
    demo_password: 'Password@123',
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    username: 'operator01',
    full_name: 'Nhân Viên Trực Cổng Ca 1',
    role: 'OPERATOR',
    permissions: [
      'gate:operate',
      'plate:correct',
      'barrier:control',
      'map:view',
      'analytics:view',
      'patrol:operate',
      'incident:resolve',
    ],
    demo_password: 'Password@123',
  },
  {
    id: '10000000-0000-4000-8000-000000000003',
    username: 'guard01',
    full_name: 'Bảo Vệ Tuần Tra Bãi A & B',
    role: 'GUARD',
    permissions: ['map:view', 'patrol:operate', 'incident:resolve'],
    demo_password: 'Password@123',
  },
];

export const SEED_CAMERAS: CameraInfo[] = [
  {
    id: '30000000-0000-4000-8000-000000000001',
    code: 'CAM_ENTRY_01',
    name: 'Camera Cổng Vào Chính (Ô tô & Xe máy)',
    zone_id: '20000000-0000-4000-8000-000000000001',
    camera_type: 'ENTRY',
    status: 'ONLINE',
    fps: 24.8,
    last_heartbeat_at: new Date().toISOString(),
  },
  {
    id: '30000000-0000-4000-8000-000000000002',
    code: 'CAM_EXIT_01',
    name: 'Camera Cổng Ra Chính (Ô tô & Xe máy)',
    zone_id: '20000000-0000-4000-8000-000000000001',
    camera_type: 'EXIT',
    status: 'ONLINE',
    fps: 25.0,
    last_heartbeat_at: new Date().toISOString(),
  },
  {
    id: '30000000-0000-4000-8000-000000000003',
    code: 'CAM_OVERVIEW_A1',
    name: 'Camera Toàn Cảnh Ô Đỗ Ô Tô Khu A',
    zone_id: '20000000-0000-4000-8000-000000000001',
    camera_type: 'OVERVIEW',
    status: 'ONLINE',
    fps: 15.0,
    last_heartbeat_at: new Date().toISOString(),
  },
  {
    id: '30000000-0000-4000-8000-000000000004',
    code: 'CAM_OVERVIEW_B1',
    name: 'Camera Toàn Cảnh Nhà Xe Máy Khu B',
    zone_id: '20000000-0000-4000-8000-000000000002',
    camera_type: 'OVERVIEW',
    status: 'ONLINE',
    fps: 15.0,
    last_heartbeat_at: new Date().toISOString(),
  },
];

export const SEED_ZONES: ParkingZone[] = [
  {
    id: '20000000-0000-4000-8000-000000000001',
    code: 'ZONE_A_CAR',
    name: 'Khu A - Bãi Ô Tô Ngoài Trời',
    vehicle_type: 'CAR',
    capacity: 10,
    alert_threshold_pct: 90,
    occupied_count: 5,
    misparked_count: 2,
    occupancy_pct: 50,
    is_nearly_full: false,
  },
  {
    id: '20000000-0000-4000-8000-000000000002',
    code: 'ZONE_B_MOTO',
    name: 'Khu B - Nhà Xe Máy Tầng 1',
    vehicle_type: 'MOTORBIKE',
    capacity: 12,
    alert_threshold_pct: 90,
    occupied_count: 7,
    misparked_count: 2,
    occupancy_pct: 58,
    is_nearly_full: false,
  },
];

export const SEED_SLOTS: ParkingSlot[] = [
  // 10 Ô đỗ Ô tô Khu A (A-01 .. A-10)
  { id: '40000000-0000-4000-8000-000000000001', zone_id: '20000000-0000-4000-8000-000000000001', camera_id: '30000000-0000-4000-8000-000000000003', slot_code: 'A-01', vehicle_type: 'CAR', polygon_coords: [[100, 120], [280, 120], [280, 340], [100, 340]], status: 'OCCUPIED', overlap_ratio: 0.84 },
  { id: '40000000-0000-4000-8000-000000000002', zone_id: '20000000-0000-4000-8000-000000000001', camera_id: '30000000-0000-4000-8000-000000000003', slot_code: 'A-02', vehicle_type: 'CAR', polygon_coords: [[290, 120], [470, 120], [470, 340], [290, 340]], status: 'EMPTY', overlap_ratio: 0 },
  { id: '40000000-0000-4000-8000-000000000003', zone_id: '20000000-0000-4000-8000-000000000001', camera_id: '30000000-0000-4000-8000-000000000003', slot_code: 'A-03', vehicle_type: 'CAR', polygon_coords: [[480, 120], [660, 120], [660, 340], [480, 340]], status: 'MISPARKED', overlap_ratio: 0.42 },
  { id: '40000000-0000-4000-8000-000000000004', zone_id: '20000000-0000-4000-8000-000000000001', camera_id: '30000000-0000-4000-8000-000000000003', slot_code: 'A-04', vehicle_type: 'CAR', polygon_coords: [[670, 120], [850, 120], [850, 340], [670, 340]], status: 'MISPARKED', overlap_ratio: 0.39 },
  { id: '40000000-0000-4000-8000-000000000005', zone_id: '20000000-0000-4000-8000-000000000001', camera_id: '30000000-0000-4000-8000-000000000003', slot_code: 'A-05', vehicle_type: 'CAR', polygon_coords: [[860, 120], [1040, 120], [1040, 340], [860, 340]], status: 'OCCUPIED', overlap_ratio: 0.79 },
  { id: '40000000-0000-4000-8000-000000000006', zone_id: '20000000-0000-4000-8000-000000000001', camera_id: '30000000-0000-4000-8000-000000000003', slot_code: 'A-06', vehicle_type: 'CAR', polygon_coords: [[100, 420], [280, 420], [280, 640], [100, 640]], status: 'EMPTY', overlap_ratio: 0 },
  { id: '40000000-0000-4000-8000-000000000007', zone_id: '20000000-0000-4000-8000-000000000001', camera_id: '30000000-0000-4000-8000-000000000003', slot_code: 'A-07', vehicle_type: 'CAR', polygon_coords: [[290, 420], [470, 420], [470, 640], [290, 640]], status: 'OCCUPIED', overlap_ratio: 0.88 },
  { id: '40000000-0000-4000-8000-000000000008', zone_id: '20000000-0000-4000-8000-000000000001', camera_id: '30000000-0000-4000-8000-000000000003', slot_code: 'A-08', vehicle_type: 'CAR', polygon_coords: [[480, 420], [660, 420], [660, 640], [480, 640]], status: 'EMPTY', overlap_ratio: 0 },
  { id: '40000000-0000-4000-8000-000000000009', zone_id: '20000000-0000-4000-8000-000000000001', camera_id: '30000000-0000-4000-8000-000000000003', slot_code: 'A-09', vehicle_type: 'CAR', polygon_coords: [[670, 420], [850, 420], [850, 640], [670, 640]], status: 'EMPTY', overlap_ratio: 0 },
  { id: '40000000-0000-4000-8000-000000000010', zone_id: '20000000-0000-4000-8000-000000000001', camera_id: '30000000-0000-4000-8000-000000000003', slot_code: 'A-10', vehicle_type: 'CAR', polygon_coords: [[860, 420], [1040, 420], [1040, 640], [860, 640]], status: 'EMPTY', overlap_ratio: 0 },

  // 12 Khoang đỗ Xe máy Khu B (M-01 .. M-12)
  { id: '40000000-0000-4000-8000-000000000101', zone_id: '20000000-0000-4000-8000-000000000002', camera_id: '30000000-0000-4000-8000-000000000004', slot_code: 'M-01', vehicle_type: 'MOTORBIKE', polygon_coords: [[90, 120], [230, 120], [230, 320], [90, 320]], status: 'OCCUPIED', overlap_ratio: 0.86 },
  { id: '40000000-0000-4000-8000-000000000102', zone_id: '20000000-0000-4000-8000-000000000002', camera_id: '30000000-0000-4000-8000-000000000004', slot_code: 'M-02', vehicle_type: 'MOTORBIKE', polygon_coords: [[250, 120], [390, 120], [390, 320], [250, 320]], status: 'OCCUPIED', overlap_ratio: 0.81 },
  { id: '40000000-0000-4000-8000-000000000103', zone_id: '20000000-0000-4000-8000-000000000002', camera_id: '30000000-0000-4000-8000-000000000004', slot_code: 'M-03', vehicle_type: 'MOTORBIKE', polygon_coords: [[410, 120], [550, 120], [550, 320], [410, 320]], status: 'EMPTY', overlap_ratio: 0 },
  { id: '40000000-0000-4000-8000-000000000104', zone_id: '20000000-0000-4000-8000-000000000002', camera_id: '30000000-0000-4000-8000-000000000004', slot_code: 'M-04', vehicle_type: 'MOTORBIKE', polygon_coords: [[570, 120], [710, 120], [710, 320], [570, 320]], status: 'OCCUPIED', overlap_ratio: 0.78 },
  { id: '40000000-0000-4000-8000-000000000105', zone_id: '20000000-0000-4000-8000-000000000002', camera_id: '30000000-0000-4000-8000-000000000004', slot_code: 'M-05', vehicle_type: 'MOTORBIKE', polygon_coords: [[730, 120], [870, 120], [870, 320], [730, 320]], status: 'MISPARKED', overlap_ratio: 0.37 },
  { id: '40000000-0000-4000-8000-000000000106', zone_id: '20000000-0000-4000-8000-000000000002', camera_id: '30000000-0000-4000-8000-000000000004', slot_code: 'M-06', vehicle_type: 'MOTORBIKE', polygon_coords: [[890, 120], [1030, 120], [1030, 320], [890, 320]], status: 'MISPARKED', overlap_ratio: 0.35 },
  { id: '40000000-0000-4000-8000-000000000107', zone_id: '20000000-0000-4000-8000-000000000002', camera_id: '30000000-0000-4000-8000-000000000004', slot_code: 'M-07', vehicle_type: 'MOTORBIKE', polygon_coords: [[90, 440], [230, 440], [230, 640], [90, 640]], status: 'OCCUPIED', overlap_ratio: 0.89 },
  { id: '40000000-0000-4000-8000-000000000108', zone_id: '20000000-0000-4000-8000-000000000002', camera_id: '30000000-0000-4000-8000-000000000004', slot_code: 'M-08', vehicle_type: 'MOTORBIKE', polygon_coords: [[250, 440], [390, 440], [390, 640], [250, 640]], status: 'EMPTY', overlap_ratio: 0 },
  { id: '40000000-0000-4000-8000-000000000109', zone_id: '20000000-0000-4000-8000-000000000002', camera_id: '30000000-0000-4000-8000-000000000004', slot_code: 'M-09', vehicle_type: 'MOTORBIKE', polygon_coords: [[410, 440], [550, 440], [550, 640], [410, 640]], status: 'EMPTY', overlap_ratio: 0 },
  { id: '40000000-0000-4000-8000-000000000110', zone_id: '20000000-0000-4000-8000-000000000002', camera_id: '30000000-0000-4000-8000-000000000004', slot_code: 'M-10', vehicle_type: 'MOTORBIKE', polygon_coords: [[570, 440], [710, 440], [710, 640], [570, 640]], status: 'EMPTY', overlap_ratio: 0 },
  { id: '40000000-0000-4000-8000-000000000111', zone_id: '20000000-0000-4000-8000-000000000002', camera_id: '30000000-0000-4000-8000-000000000004', slot_code: 'M-11', vehicle_type: 'MOTORBIKE', polygon_coords: [[730, 440], [870, 440], [870, 640], [730, 640]], status: 'OCCUPIED', overlap_ratio: 0.77 },
  { id: '40000000-0000-4000-8000-000000000112', zone_id: '20000000-0000-4000-8000-000000000002', camera_id: '30000000-0000-4000-8000-000000000004', slot_code: 'M-12', vehicle_type: 'MOTORBIKE', polygon_coords: [[890, 440], [1030, 440], [1030, 640], [890, 640]], status: 'EMPTY', overlap_ratio: 0 },
];

/**
 * Tạo ảnh SVG Data URL mô phỏng cả biển dài 1 dòng (Ô tô) và biển vuông 2 dòng (Xe máy Việt Nam).
 */
export function makePlateBadgeSvg(
  plateText: string,
  subtitle = 'ALPR CAM',
  layout?: '1_LINE' | '2_LINE',
): string {
  const isTwoLine =
    layout === '2_LINE' ||
    (!layout && /^[0-9]{2}-[A-Z0-9]{2,3}\s+[0-9.]+$/i.test(plateText.trim()));

  if (isTwoLine) {
    const parts = plateText.trim().split(/\s+/);
    const topLine = parts[0] || plateText;
    const bottomLine = parts.slice(1).join(' ') || '';

    const svg2 = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="240" viewBox="0 0 480 240">
      <rect width="480" height="240" fill="#0f172a"/>
      <rect x="20" y="20" width="440" height="200" rx="14" fill="#1e293b" stroke="#334155" stroke-width="2"/>
      <text x="40" y="48" fill="#38bdf8" font-family="monospace" font-size="13">${subtitle}</text>
      <rect x="135" y="60" width="210" height="142" rx="10" fill="#f8fafc" stroke="#0f172a" stroke-width="5"/>
      <text x="240" y="116" text-anchor="middle" fill="#0f172a" font-family="monospace" font-weight="800" font-size="34">${topLine}</text>
      <text x="240" y="172" text-anchor="middle" fill="#0f172a" font-family="monospace" font-weight="800" font-size="34">${bottomLine}</text>
    </svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg2)}`;
  }

  const svg1 = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="240" viewBox="0 0 480 240">
    <rect width="480" height="240" fill="#0f172a"/>
    <rect x="20" y="20" width="440" height="200" rx="14" fill="#1e293b" stroke="#334155" stroke-width="2"/>
    <text x="40" y="52" fill="#94a3b8" font-family="monospace" font-size="14">${subtitle}</text>
    <rect x="85" y="78" width="310" height="96" rx="10" fill="#f8fafc" stroke="#0f172a" stroke-width="5"/>
    <text x="240" y="138" text-anchor="middle" fill="#0f172a" font-family="monospace" font-weight="800" font-size="38">${plateText}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg1)}`;
}

export const SEED_SESSIONS: ParkingSession[] = [
  {
    id: '70000000-0000-4000-8000-000000000001',
    zone_id: '20000000-0000-4000-8000-000000000001',
    vehicle_type: 'CAR',
    plate_raw: '30A-123.45',
    plate_display: '30A-123.45',
    plate_normalized: '30A12345',
    plate_layout: '1_LINE',
    entry_camera_id: '30000000-0000-4000-8000-000000000001',
    exit_camera_id: null,
    entry_at: new Date(Date.now() - 135 * 60 * 1000).toISOString(),
    exit_at: null,
    entry_ocr_conf: 0.97,
    exit_ocr_conf: null,
    is_monthly_pass: false,
    is_manual_corrected: false,
    fee_amount: 0,
    status: 'PARKED',
    entry_panorama_url: makePlateBadgeSvg('30A-123.45', 'CAM_ENTRY_01 • Ô TÔ VÀO', '1_LINE'),
    entry_crop_url: makePlateBadgeSvg('30A-123.45', 'CROP BIỂN 1 DÒNG', '1_LINE'),
    exit_panorama_url: null,
    exit_crop_url: null,
  },
  {
    id: '70000000-0000-4000-8000-000000000004',
    zone_id: '20000000-0000-4000-8000-000000000002',
    vehicle_type: 'MOTORBIKE',
    plate_raw: '59-X3 123.45',
    plate_display: '59-X3 123.45',
    plate_normalized: '59X312345',
    plate_layout: '2_LINE',
    entry_camera_id: '30000000-0000-4000-8000-000000000001',
    exit_camera_id: null,
    entry_at: new Date(Date.now() - 95 * 60 * 1000).toISOString(),
    exit_at: null,
    entry_ocr_conf: 0.95,
    exit_ocr_conf: null,
    is_monthly_pass: false,
    is_manual_corrected: false,
    fee_amount: 0,
    status: 'PARKED',
    entry_panorama_url: makePlateBadgeSvg('59-X3 123.45', 'CAM_ENTRY_01 • XE MÁY VÉ LƯỢT', '2_LINE'),
    entry_crop_url: makePlateBadgeSvg('59-X3 123.45', 'CROP BIỂN VUÔNG 2 DÒNG', '2_LINE'),
    exit_panorama_url: null,
    exit_crop_url: null,
  },
  {
    id: '70000000-0000-4000-8000-000000000002',
    zone_id: '20000000-0000-4000-8000-000000000001',
    vehicle_type: 'CAR',
    plate_raw: '30A-888.88',
    plate_display: '30A-888.88',
    plate_normalized: '30A88888',
    plate_layout: '1_LINE',
    entry_camera_id: '30000000-0000-4000-8000-000000000001',
    exit_camera_id: null,
    entry_at: new Date(Date.now() - 75 * 60 * 1000).toISOString(),
    exit_at: null,
    entry_ocr_conf: 0.99,
    exit_ocr_conf: null,
    is_monthly_pass: true,
    is_manual_corrected: false,
    fee_amount: 0,
    status: 'PARKED',
    entry_panorama_url: makePlateBadgeSvg('30A-888.88', 'VÉ THÁNG Ô TÔ • VÀO', '1_LINE'),
    entry_crop_url: makePlateBadgeSvg('30A-888.88', 'CROP VÉ THÁNG', '1_LINE'),
    exit_panorama_url: null,
    exit_crop_url: null,
  },
  {
    id: '70000000-0000-4000-8000-000000000003',
    zone_id: '20000000-0000-4000-8000-000000000002',
    vehicle_type: 'MOTORBIKE',
    plate_raw: '29-B1 678.90',
    plate_display: '29-B1 678.90',
    plate_normalized: '29B167890',
    plate_layout: '2_LINE',
    entry_camera_id: '30000000-0000-4000-8000-000000000001',
    exit_camera_id: null,
    entry_at: new Date(Date.now() - 40 * 60 * 1000).toISOString(),
    exit_at: null,
    entry_ocr_conf: 0.94,
    exit_ocr_conf: null,
    is_monthly_pass: true,
    is_manual_corrected: false,
    fee_amount: 0,
    status: 'PARKED',
    entry_panorama_url: makePlateBadgeSvg('29-B1 678.90', 'XE MÁY VÉ THÁNG • VÀO', '2_LINE'),
    entry_crop_url: makePlateBadgeSvg('29-B1 678.90', 'CROP BIỂN 2 DÒNG', '2_LINE'),
    exit_panorama_url: null,
    exit_crop_url: null,
  },
  {
    id: '70000000-0000-4000-8000-000000000005',
    zone_id: '20000000-0000-4000-8000-000000000002',
    vehicle_type: 'MOTORBIKE',
    plate_raw: '29-MD1 123.45',
    plate_display: '29-MD1 123.45',
    plate_normalized: '29MD112345',
    plate_layout: '2_LINE',
    entry_camera_id: '30000000-0000-4000-8000-000000000001',
    exit_camera_id: null,
    entry_at: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
    exit_at: null,
    entry_ocr_conf: 0.96,
    exit_ocr_conf: null,
    is_monthly_pass: true,
    is_manual_corrected: false,
    fee_amount: 0,
    status: 'PARKED',
    entry_panorama_url: makePlateBadgeSvg('29-MD1 123.45', 'XE MÁY ĐIỆN MĐ • VÀO', '2_LINE'),
    entry_crop_url: makePlateBadgeSvg('29-MD1 123.45', 'CROP XE MÁY ĐIỆN', '2_LINE'),
    exit_panorama_url: null,
    exit_crop_url: null,
  },
];

export const SEED_INCIDENTS: OperationalIncident[] = [
  {
    id: '80000000-0000-4000-8000-000000000001',
    incident_type: 'MISPARKED',
    severity: 'MEDIUM',
    status: 'OPEN',
    zone_id: '20000000-0000-4000-8000-000000000001',
    zone_name: 'Khu A - Bãi Ô Tô Ngoài Trời',
    camera_id: '30000000-0000-4000-8000-000000000003',
    camera_name: 'Camera Toàn Cảnh Ô Đỗ Ô Tô Khu A',
    slot_code: 'A-03',
    session_id: null,
    title: 'Ô tô đỗ đè vạch giữa ô A-03 và A-04',
    description: 'Phương tiện lấn diện tích 42% trên ô A-03 và 39% trên ô A-04 quá ngưỡng 15%.',
    evidence_url: makePlateBadgeSvg('A-03 / A-04', 'BẰNG CHỨNG ĐỖ ĐÈ VẠCH KHU A'),
    resolution_url: null,
    resolution_note: null,
    created_at: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
    resolved_at: null,
  },
  {
    id: '80000000-0000-4000-8000-000000000002',
    incident_type: 'MISPARKED',
    severity: 'LOW',
    status: 'OPEN',
    zone_id: '20000000-0000-4000-8000-000000000002',
    zone_name: 'Khu B - Nhà Xe Máy Tầng 1',
    camera_id: '30000000-0000-4000-8000-000000000004',
    camera_name: 'Camera Toàn Cảnh Nhà Xe Máy Khu B',
    slot_code: 'M-05',
    session_id: null,
    title: 'Xe máy dựng chắn ngang khoang M-05 và M-06',
    description: 'Phát hiện xe máy dựng lệch sang 2 khoang M-05 (37%) & M-06 (35%) tại nhà xe tầng 1.',
    evidence_url: makePlateBadgeSvg('M-05 / M-06', 'NHÀ XE MÁY KHU B • MISPARKED'),
    resolution_url: null,
    resolution_note: null,
    created_at: new Date(Date.now() - 6 * 60 * 1000).toISOString(),
    resolved_at: null,
  },
];

export const SEED_OVERVIEW: AnalyticsOverview = {
  parked_count: 12,
  entries_today: 146,
  exits_today: 134,
  revenue_today: 2685000,
  open_incidents: 2,
  high_priority_incidents: 0,
  total_cameras: 4,
  online_cameras: 4,
  ocr_feedback_total: 14,
  ocr_feedback_pending_export: 5,
};

export const SEED_TRAFFIC: TrafficAnalytics = {
  days: 7,
  hourly_entries: [
    { hour_of_day: 6, entries_count: 14 },
    { hour_of_day: 7, entries_count: 38 },
    { hour_of_day: 8, entries_count: 56 },
    { hour_of_day: 9, entries_count: 24 },
    { hour_of_day: 11, entries_count: 18 },
    { hour_of_day: 13, entries_count: 27 },
    { hour_of_day: 17, entries_count: 49 },
    { hour_of_day: 18, entries_count: 36 },
    { hour_of_day: 20, entries_count: 15 },
  ],
  daily_revenue: [
    { day: '17/12', completed_sessions: 96, revenue: 2120000 },
    { day: '18/12', completed_sessions: 108, revenue: 2350000 },
    { day: '19/12', completed_sessions: 115, revenue: 2480000 },
    { day: '20/12', completed_sessions: 128, revenue: 2890000 },
    { day: '21/12', completed_sessions: 119, revenue: 2610000 },
    { day: '22/12', completed_sessions: 134, revenue: 2685000 },
  ],
};
