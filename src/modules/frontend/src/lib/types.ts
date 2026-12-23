export type UserRole = 'ADMIN' | 'OPERATOR' | 'GUARD';
export type SlotStatus = 'EMPTY' | 'OCCUPIED' | 'MISPARKED';
export type SessionStatus = 'PARKED' | 'COMPLETED' | 'FLAGGED';
export type IncidentType = 'PLATE_MISMATCH' | 'OVERSTAY' | 'MISPARKED' | 'CAMERA_OFFLINE';
export type IncidentStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'DISMISSED';

export interface UserProfile {
  id: string;
  username: string;
  full_name: string;
  role: UserRole;
  permissions?: string[];
}

export interface ParkingSession {
  id: string;
  zone_id: string | null;
  vehicle_type: 'CAR' | 'MOTORBIKE';
  plate_raw: string;
  plate_display: string;
  plate_normalized: string;
  plate_layout: '1_LINE' | '2_LINE';
  entry_camera_id: string | null;
  exit_camera_id: string | null;
  entry_at: string;
  exit_at: string | null;
  entry_ocr_conf: number;
  exit_ocr_conf: number | null;
  is_monthly_pass: boolean;
  is_manual_corrected: boolean;
  fee_amount: number;
  status: SessionStatus;
  entry_panorama_url: string | null;
  entry_crop_url: string | null;
  exit_panorama_url: string | null;
  exit_crop_url: string | null;
}

export interface FuzzyCandidate {
  session_id: string;
  plate_display: string;
  plate_normalized: string;
  similarity_score: number;
  entry_at: string;
  entry_panorama_url: string | null;
  entry_crop_url: string | null;
}

export interface GateExitAlert {
  camera_id: string;
  match_type: 'EXACT' | 'FUZZY' | 'NONE';
  session_id: string | null;
  incident_id: string | null;
  detected_plate_display: string;
  detected_plate_normalized: string;
  exit_ocr_conf: number;
  fee_amount: number | null;
  is_monthly_pass: boolean | null;
  entry_at: string | null;
  entry_panorama_url: string | null;
  entry_crop_url: string | null;
  exit_panorama_url: string | null;
  exit_crop_url: string | null;
  exit_panorama_key?: string;
  exit_crop_key?: string;
  fuzzy_candidates: FuzzyCandidate[];
}

export interface ParkingZone {
  id: string;
  code: string;
  name: string;
  vehicle_type: 'CAR' | 'MOTORBIKE' | 'MIXED';
  capacity: number;
  alert_threshold_pct: number;
  occupied_count: number;
  misparked_count: number;
  occupancy_pct: number;
  is_nearly_full: boolean;
}

export interface ParkingSlot {
  id: string;
  zone_id: string;
  camera_id: string | null;
  slot_code: string;
  vehicle_type: 'CAR' | 'MOTORBIKE';
  polygon_coords: number[][];
  status: SlotStatus;
  overlap_ratio: number;
}

export interface CameraInfo {
  id: string;
  code: string;
  name: string;
  zone_id: string | null;
  camera_type: 'ENTRY' | 'EXIT' | 'OVERVIEW';
  status: 'ONLINE' | 'OFFLINE' | 'MAINTENANCE';
  fps: number | null;
  last_heartbeat_at: string | null;
}

export interface OperationalIncident {
  id: string;
  incident_type: IncidentType;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: IncidentStatus;
  zone_id: string | null;
  zone_name?: string;
  camera_id: string | null;
  camera_name?: string;
  slot_code?: string;
  session_id: string | null;
  title: string;
  description: string | null;
  evidence_url: string | null;
  resolution_url: string | null;
  resolution_note: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface AnalyticsOverview {
  parked_count: number;
  entries_today: number;
  exits_today: number;
  revenue_today: number;
  open_incidents: number;
  high_priority_incidents: number;
  total_cameras: number;
  online_cameras: number;
  ocr_feedback_total: number;
  ocr_feedback_pending_export: number;
}

export interface TrafficAnalytics {
  days: number;
  hourly_entries: Array<{ hour_of_day: number; entries_count: number }>;
  daily_revenue: Array<{ day: string; completed_sessions: number; revenue: number }>;
}
