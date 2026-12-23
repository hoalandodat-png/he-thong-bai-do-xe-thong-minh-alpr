import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { PassThrough, Readable } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const BACKEND_DIST = path.join(ROOT, 'src/modules/backend/dist');
const AI_SERVICE_DIR = path.join(ROOT, 'src/modules/ai-service');

const importDist = (relPath) =>
  import(`file://${path.join(BACKEND_DIST, relPath).replace(/\\/g, '/')}`);

const { computeTrigramSimilarity } = await importDist('common/plate.util.js');
const { StorageService } = await importDist('infra/storage.service.js');
const { RealtimeGateway } = await importDist('realtime/realtime.gateway.js');
const { WebhooksService } = await importDist('webhooks/webhooks.service.js');
const { SessionsController } = await importDist('sessions/sessions.controller.js');
const { OpsController } = await importDist('ops/ops.controller.js');
const { OpsCronService } = await importDist('ops/ops-cron.service.js');
const { AnalyticsController } = await importDist('analytics/analytics.controller.js');

/**
 * Cầu nối chạy Python ai-service thật để sinh payload Webhook chuẩn contract
 * và đo thông số hiệu năng ALPR + Polygon Slot Monitoring.
 */
function runPythonAiBridge() {
  const pyCode = `
import json, sys, time
sys.path.insert(0, r"${AI_SERVICE_DIR.replace(/\\/g, '\\\\')}")

from app.vn_plate import OcrTextBox, assemble_ocr_boxes, normalize_vn_plate
from app.voting_tracker import GateVotingTracker
from app.slot_monitor import SlotPolygon, SlotStateMonitor, VehicleDetection
from app.storage import build_session_object_keys, build_incident_snapshot_key
from app.webhook_client import build_gate_event_payload, build_slots_status_payload, build_heartbeat_payload

CAM_ENTRY = "30000000-0000-4000-8000-000000000001"
CAM_EXIT = "30000000-0000-4000-8000-000000000002"
CAM_OV = "30000000-0000-4000-8000-000000000003"
ZONE_A = "20000000-0000-4000-8000-000000000001"

# 1. Benchmark 32 mẫu biển số VN (1 dòng, 2 dòng, thiếu sáng nhầm ký tự OCR)
benchmark_samples = [
    ("30A-123.45", "1_LINE", "30A12345"),
    ("51F-987.65", "1_LINE", "51F98765"),
    ("51F 9876", "1_LINE", "51F9876"),
    ("29A-001.23", "1_LINE", "29A00123"),
    ("43A-567.89", "1_LINE", "43A56789"),
    ("15A-246.80", "1_LINE", "15A24680"),
    ("30E-999.99", "1_LINE", "30E99999"),
    ("60A-135.79", "1_LINE", "60A13579"),
    ("29LD-123.45", "1_LINE", "29LD12345"),
    ("80A-112.23", "1_LINE", "80A11223"),
    ("30G-456.78", "2_LINE", "30G45678"),
    ("51H-876.54", "2_LINE", "51H87654"),
    ("29-B1 678.90", "2_LINE", "29B167890"),
    ("59-X3 123.45", "2_LINE", "59X312345"),
    ("36-B7 456.12", "2_LINE", "36B745612"),
    ("43-C1 888.11", "2_LINE", "43C188811"),
    ("29-AA 234.56", "2_LINE", "29AA23456"),
    ("99-G1 543.21", "2_LINE", "99G154321"),
    ("14-P1 1234", "2_LINE", "14P11234"),
    ("29-MĐ1 123.45", "2_LINE", "29MD112345"),
    ("59-MĐ2 654.32", "2_LINE", "59MD265432"),
    ("30A-888.88", "1_LINE", "30A88888"),
    # 10 mẫu thiếu sáng / lóa đèn OCR đọc nhầm O/0, I/1, S/5, Z/2, B/8, G/6, 4/A
    ("3OA-I23.4S", "1_LINE", "30A12345"),
    ("S1F-9B7.6S", "1_LINE", "51F98765"),
    ("298-112.34", "1_LINE", "29B11234"),
    ("3O4-567.89", "1_LINE", "30A56789"),
    ("43A-S67.B9", "1_LINE", "43A56789"),
    ("29-B1 G78.9O", "2_LINE", "29B167890"),
    ("59-X3 I23.4S", "2_LINE", "59X312345"),
    ("1SA-Z46.8O", "1_LINE", "15A24680"),
    ("6OA-13S.79", "1_LINE", "60A13579"),
    ("8OA-II2.Z3", "1_LINE", "80A11223"),
]

t0 = time.perf_counter()
correct = 0
for raw_txt, layout, expected in benchmark_samples:
    res = normalize_vn_plate(raw_txt, plate_layout=layout, ocr_conf=0.92)
    if res and res.plate_normalized == expected:
        correct += 1
norm_elapsed_ms = (time.perf_counter() - t0) * 1000.0
accuracy_pct = round((correct / len(benchmark_samples)) * 100.0, 2)

# 2. Sinh payload thật cho các kịch bản cổng qua GateVotingTracker
tracker = GateVotingTracker(vote_window_sec=1.2, vote_min_frames=5, cooldown_sec=15.0)

def make_voted_payload(cam_id, stage, raw_text, layout, base_ts):
    ev = None
    for i in range(5):
        p = normalize_vn_plate(raw_text, plate_layout=layout, ocr_conf=0.90 + i * 0.015)
        ev = tracker.observe(cam_id, track_id=int(base_ts) + i % 1, timestamp=base_ts + i * 0.1, plate=p, det_conf=0.95, panorama_frame=b"p", crop_frame=b"c")
    pano_k, crop_k = build_session_object_keys(stage, ev.event_id)
    return build_gate_event_payload(ev, pano_k, crop_k)

car_entry = make_voted_payload(CAM_ENTRY, "ENTRY", "30A-123.45", "1_LINE", 1766400000.0)
car_exit = make_voted_payload(CAM_EXIT, "EXIT", "30A-123.45", "1_LINE", 1766411400.0) # +190 phút

moto_boxes = [
    OcrTextBox("59-X3", 0.93, [[10, 10], [130, 10], [130, 45], [10, 45]]),
    OcrTextBox("123.45", 0.96, [[10, 75], [140, 75], [140, 115], [10, 115]]),
]
moto_txt, moto_layout, _ = assemble_ocr_boxes(moto_boxes)
moto_entry = make_voted_payload(CAM_ENTRY, "ENTRY", moto_txt, moto_layout, 1766401000.0)
moto_exit = make_voted_payload(CAM_EXIT, "EXIT", moto_txt, moto_layout, 1766404600.0)

mp_entry = make_voted_payload(CAM_ENTRY, "ENTRY", "30A-888.88", "1_LINE", 1766402000.0)
mp_exit = make_voted_payload(CAM_EXIT, "EXIT", "30A-888.88", "1_LINE", 1766412000.0)

glare_car_entry = make_voted_payload(CAM_ENTRY, "ENTRY", "51F 9876", "1_LINE", 1766403000.0)
glare_car_exit = make_voted_payload(CAM_EXIT, "EXIT", "51F 9878", "1_LINE", 1766410200.0) # Lóa đèn lệch 6 -> 8

# 3. Sinh payload giám sát đa giác 10 ô đỗ (xe đỗ đè vạch A-03 & A-04) + đo FPS hình học
slots_10 = [
    SlotPolygon.from_dict({"slot_code": f"A-{i:02d}", "polygon_coords": [[100 + (i%5)*190, 120 + (i//5)*300], [280 + (i%5)*190, 120 + (i//5)*300], [280 + (i%5)*190, 340 + (i//5)*300], [100 + (i%5)*190, 340 + (i//5)*300]]})
    for i in range(1, 11)
]
# Khớp chính xác tọa độ A-01..A-04 chuẩn seed
slots_4 = [
    SlotPolygon.from_dict({"slot_code": "A-01", "polygon_coords": [[100, 120], [280, 120], [280, 340], [100, 340]]}),
    SlotPolygon.from_dict({"slot_code": "A-02", "polygon_coords": [[290, 120], [470, 120], [470, 340], [290, 340]]}),
    SlotPolygon.from_dict({"slot_code": "A-03", "polygon_coords": [[480, 120], [660, 120], [660, 340], [480, 340]]}),
    SlotPolygon.from_dict({"slot_code": "A-04", "polygon_coords": [[670, 120], [850, 120], [850, 340], [670, 340]]}),
]
mon = SlotStateMonitor(slots=slots_4, stability_sec=3.0, periodic_sync_sec=5.0)
mon.evaluate_frame([], now_ts=0.0)
vehicles = [
    VehicleDetection(bbox=(110, 130, 270, 330)), # Đỗ chuẩn trong A-01
    VehicleDetection(bbox=(570, 130, 760, 330)), # Đỗ đè vạch giữa A-03 và A-04
]

t_slot0 = time.perf_counter()
for k in range(200):
    mon_bench = SlotStateMonitor(slots=slots_10, stability_sec=3.0)
    mon_bench.evaluate_frame(vehicles, now_ts=float(k))
slot_200_ms = (time.perf_counter() - t_slot0) * 1000.0
slot_eval_fps = round(200.0 / (slot_200_ms / 1000.0), 1)

mon.evaluate_frame(vehicles, now_ts=10.0)
decision = mon.evaluate_frame(vehicles, now_ts=13.2)
snap_key = build_incident_snapshot_key(CAM_OV)
slots_webhook = build_slots_status_payload(
    camera_id=CAM_OV,
    zone_id=ZONE_A,
    slots=[it.to_webhook_dict() for it in decision.slots],
    snapshot_key=snap_key,
)
heartbeat_recovery = build_heartbeat_payload(status="ONLINE", fps=24.6, reconnect_count=1)

print(json.dumps({
    "benchmark": {
        "sample_count": len(benchmark_samples),
        "correct_count": correct,
        "accuracy_pct": accuracy_pct,
        "norm_32_elapsed_ms": round(norm_elapsed_ms, 3),
        "slot_polygon_eval_fps": slot_eval_fps,
    },
    "payloads": {
        "car_entry": car_entry,
        "car_exit": car_exit,
        "moto_entry": moto_entry,
        "moto_exit": moto_exit,
        "mp_entry": mp_entry,
        "mp_exit": mp_exit,
        "glare_car_entry": glare_car_entry,
        "glare_car_exit": glare_car_exit,
        "slots_webhook": slots_webhook,
        "heartbeat_recovery": heartbeat_recovery,
    }
}))
`;
  const stdout = execFileSync('python', ['-c', pyCode], { encoding: 'utf8' });
  return JSON.parse(stdout.trim());
}

function createInMemorySystem() {
  const rules = {
    CAR: {
      id: '50000000-0000-4000-8000-000000000001',
      vehicle_type: 'CAR',
      billing_mode: 'PER_BLOCK',
      free_minutes: 15,
      first_block_minutes: 120,
      first_block_fee: 25000,
      next_block_minutes: 60,
      next_block_fee: 10000,
      night_surcharge: 30000,
      daily_cap_fee: 150000,
    },
    MOTORBIKE: {
      id: '50000000-0000-4000-8000-000000000002',
      vehicle_type: 'MOTORBIKE',
      billing_mode: 'DAY_NIGHT',
      free_minutes: 10,
      first_block_minutes: 720,
      first_block_fee: 5000,
      next_block_minutes: 720,
      next_block_fee: 5000,
      night_surcharge: 5000,
      daily_cap_fee: 15000,
    },
  };

  const state = {
    zones: [
      {
        id: '20000000-0000-4000-8000-000000000001',
        name: 'Khu A - Ô tô',
        capacity: 10,
        alert_threshold_pct: 90,
        overstay_hours: 24,
      },
    ],
    cameras: [
      {
        id: '30000000-0000-4000-8000-000000000001',
        code: 'CAM_ENTRY_01',
        name: 'Camera Cổng Vào',
        zone_id: '20000000-0000-4000-8000-000000000001',
        status: 'ONLINE',
        fps: 25,
        last_heartbeat_at: new Date().toISOString(),
      },
      {
        id: '30000000-0000-4000-8000-000000000002',
        code: 'CAM_EXIT_01',
        name: 'Camera Cổng Ra',
        zone_id: '20000000-0000-4000-8000-000000000001',
        status: 'ONLINE',
        fps: 25,
        // Giả lập đã mất heartbeat 120 giây (> ngưỡng 90 giây) cho Kịch bản 5
        last_heartbeat_at: new Date(Date.now() - 120_000).toISOString(),
      },
      {
        id: '30000000-0000-4000-8000-000000000003',
        code: 'CAM_OVERVIEW_A1',
        name: 'Camera Toàn Cảnh Khu A',
        zone_id: '20000000-0000-4000-8000-000000000001',
        status: 'ONLINE',
        fps: 15,
        last_heartbeat_at: new Date().toISOString(),
      },
    ],
    slots: [
      { id: '40000000-0000-4000-8000-000000000001', zone_id: '20000000-0000-4000-8000-000000000001', slot_code: 'A-01', status: 'EMPTY', overlap_ratio: 0 },
      { id: '40000000-0000-4000-8000-000000000002', zone_id: '20000000-0000-4000-8000-000000000001', slot_code: 'A-02', status: 'EMPTY', overlap_ratio: 0 },
      { id: '40000000-0000-4000-8000-000000000003', zone_id: '20000000-0000-4000-8000-000000000001', slot_code: 'A-03', status: 'EMPTY', overlap_ratio: 0 },
      { id: '40000000-0000-4000-8000-000000000004', zone_id: '20000000-0000-4000-8000-000000000001', slot_code: 'A-04', status: 'EMPTY', overlap_ratio: 0 },
    ],
    monthlyPasses: [
      {
        id: '60000000-0000-4000-8000-000000000001',
        plate_normalized: '30A88888',
        status: 'ACTIVE',
      },
    ],
    sessions: [],
    incidents: [],
    feedbackSamples: [],
    minioBlobs: new Map(),
  };

  let seq = 1;
  const uuid = () => `99000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;

  const db = {
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();

      if (q.includes("FROM parking_sessions WHERE status = 'PARKED' AND plate_normalized = $1 AND entry_camera_id = $2 AND entry_at >=")) {
        const [plate, cam, iso] = params;
        const capMs = new Date(iso).getTime();
        return {
          rows: state.sessions.filter(
            (s) =>
              s.status === 'PARKED' &&
              s.plate_normalized === plate &&
              s.entry_camera_id === cam &&
              capMs - new Date(s.entry_at).getTime() <= 15000
          ),
        };
      }
      if (q.startsWith('SELECT id, zone_id FROM cameras') || q.startsWith('SELECT zone_id FROM cameras') || q.startsWith('SELECT id, code, status FROM cameras')) {
        return { rows: state.cameras.filter((c) => c.id === params[0]) };
      }
      if (q.includes('FROM monthly_passes WHERE plate_normalized = $1')) {
        return { rows: state.monthlyPasses.filter((m) => m.plate_normalized === params[0]) };
      }
      if (q.startsWith('SELECT * FROM pricing_rules WHERE id = $1')) {
        const all = Object.values(rules);
        return { rows: all.filter((r) => r.id === params[0]) };
      }
      if (q.startsWith('SELECT id FROM pricing_rules WHERE vehicle_type = $1') || q.startsWith('SELECT * FROM pricing_rules WHERE vehicle_type = $1')) {
        return { rows: rules[params[0]] ? [rules[params[0]]] : [] };
      }
      if (q.startsWith('INSERT INTO parking_sessions')) {
        const row = {
          id: uuid(),
          zone_id: params[0],
          vehicle_type: params[1],
          plate_raw: params[2],
          plate_display: params[3],
          plate_normalized: params[4],
          plate_layout: params[5],
          entry_camera_id: params[6],
          entry_track_id: params[7],
          entry_at: params[8],
          entry_panorama_key: params[9],
          entry_crop_key: params[10],
          entry_ocr_conf: params[11],
          monthly_pass_id: params[12],
          pricing_rule_id: params[13],
          is_monthly_pass: params[14],
          exit_camera_id: null,
          exit_panorama_key: null,
          exit_crop_key: null,
          exit_ocr_conf: null,
          exit_at: null,
          fee_amount: 0,
          status: 'PARKED',
          is_manual_corrected: false,
        };
        state.sessions.push(row);
        return { rows: [row] };
      }
      if (q.startsWith("SELECT * FROM parking_sessions WHERE status = 'PARKED' AND plate_normalized = $1")) {
        return { rows: state.sessions.filter((s) => s.status === 'PARKED' && s.plate_normalized === params[0]) };
      }
      if (q.startsWith('UPDATE parking_sessions SET exit_plate_raw = $1')) {
        const s = state.sessions.find((x) => x.id === params[9]);
        Object.assign(s, {
          exit_plate_raw: params[0],
          exit_plate_normalized: params[1],
          exit_camera_id: params[2],
          exit_track_id: params[3],
          exit_at: params[4],
          exit_panorama_key: params[5],
          exit_crop_key: params[6],
          exit_ocr_conf: params[7],
          fee_amount: params[8],
          status: 'COMPLETED',
        });
        return { rows: [s] };
      }
      if (q.includes('similarity(plate_normalized, $1)') && q.includes('FROM parking_sessions')) {
        const target = params[0];
        const rows = state.sessions
          .filter((s) => s.status === 'PARKED')
          .map((s) => ({
            ...s,
            session_id: s.id,
            similarity_score: computeTrigramSimilarity(s.plate_normalized, target),
          }))
          .filter((s) => s.similarity_score >= 0.3)
          .sort((a, b) => b.similarity_score - a.similarity_score)
          .slice(0, 3);
        return { rows };
      }
      if (q.startsWith('INSERT INTO operational_incidents')) {
        let type = 'PLATE_MISMATCH';
        if (q.includes("'MISPARKED'")) type = 'MISPARKED';
        else if (q.includes("'CAMERA_OFFLINE'")) type = 'CAMERA_OFFLINE';
        else if (q.includes("'OVERSTAY'")) type = 'OVERSTAY';

        const inc = {
          id: uuid(),
          incident_type: type,
          severity: q.includes("'CRITICAL'") ? 'CRITICAL' : q.includes("'HIGH'") ? 'HIGH' : 'MEDIUM',
          status: 'OPEN',
          zone_id: params[0],
          camera_id: type === 'OVERSTAY' ? null : params[1],
          slot_id: type === 'MISPARKED' ? params[2] : null,
          session_id: type === 'OVERSTAY' ? params[1] : null,
          title: type === 'MISPARKED' ? params[3] : params[2],
          description: type === 'MISPARKED' ? params[4] : params[3],
          evidence_key: type === 'MISPARKED' ? params[6] : type === 'CAMERA_OFFLINE' ? null : params[5],
          resolution_key: null,
          resolution_note: null,
          created_at: new Date().toISOString(),
          resolved_at: null,
        };
        state.incidents.push(inc);
        return { rows: [inc] };
      }
      if (q.startsWith('SELECT * FROM parking_sessions WHERE id = $1')) {
        return { rows: state.sessions.filter((s) => s.id === params[0]) };
      }
      if (q.startsWith('UPDATE parking_sessions SET plate_display = $1')) {
        const s = state.sessions.find((x) => x.id === params[5]);
        Object.assign(s, {
          plate_display: params[0],
          plate_normalized: params[1],
          monthly_pass_id: params[2],
          is_monthly_pass: params[3],
          is_manual_corrected: true,
          corrected_by_user_id: params[4],
        });
        return { rows: [s] };
      }
      if (q.startsWith('INSERT INTO ocr_feedback_samples')) {
        const fb = {
          id: uuid(),
          session_id: params[0],
          camera_id: params[1],
          capture_stage: params[2],
          crop_key: params[3],
          plate_layout: params[4],
          predicted_plate: params[5],
          corrected_plate: params[6],
          corrected_normalized: params[7],
          original_ocr_conf: params[8],
          corrected_by_user_id: params[9],
          is_exported: false,
          created_at: new Date().toISOString(),
        };
        state.feedbackSamples.push(fb);
        return { rows: [fb] };
      }
      if (q.startsWith('UPDATE parking_sessions SET exit_camera_id = COALESCE')) {
        const s = state.sessions.find((x) => x.id === params[7]);
        Object.assign(s, {
          exit_camera_id: params[0] || s.exit_camera_id,
          exit_panorama_key: params[1] || s.exit_panorama_key,
          exit_crop_key: params[2] || s.exit_crop_key,
          exit_at: s.exit_at || params[3],
          fee_amount: params[4],
          checkout_by_user_id: params[5],
          status: 'COMPLETED',
        });
        return { rows: [s] };
      }
      if (q.includes("SET status = 'RESOLVED', session_id = $1")) {
        const inc = state.incidents.find((i) => i.id === params[2]);
        if (!inc) return { rows: [] };
        Object.assign(inc, {
          status: 'RESOLVED',
          session_id: params[0],
          resolved_by_user_id: params[1],
          resolution_note: 'Đã đối chiếu và chốt phiên ra cổng tại bàn trực',
          resolved_at: new Date().toISOString(),
        });
        return { rows: [inc] };
      }
      if (q.startsWith('SELECT id, name, capacity, alert_threshold_pct FROM zones')) {
        return { rows: state.zones.filter((z) => z.id === params[0]) };
      }
      if (q.startsWith('SELECT id, status FROM parking_slots')) {
        return { rows: state.slots.filter((s) => s.zone_id === params[0] && s.slot_code === params[1]) };
      }
      if (q.startsWith('UPDATE parking_slots SET status = $1')) {
        const s = state.slots.find((x) => x.id === params[3]);
        s.status = params[0];
        s.overlap_ratio = params[1];
        return { rows: [s] };
      }
      if (q.includes("WHERE incident_type = 'MISPARKED' AND slot_id = $1")) {
        return {
          rows: state.incidents.filter(
            (i) => i.incident_type === 'MISPARKED' && i.slot_id === params[0] && i.status === 'OPEN'
          ),
        };
      }
      if (q.includes('SELECT slot_code, status, overlap_ratio::float AS overlap_ratio FROM parking_slots')) {
        return { rows: state.slots.filter((s) => s.zone_id === params[0]) };
      }
      if (q.startsWith("UPDATE cameras SET status = 'OFFLINE'")) {
        const thresholdMs = Number(params[0]) * 1000;
        const stale = [];
        state.cameras = state.cameras.map((c) => {
          if (c.status === 'ONLINE' && Date.now() - new Date(c.last_heartbeat_at).getTime() > thresholdMs) {
            const updated = { ...c, status: 'OFFLINE' };
            stale.push(updated);
            return updated;
          }
          return c;
        });
        return { rows: stale };
      }
      if (q.includes("WHERE incident_type = 'CAMERA_OFFLINE' AND camera_id = $1")) {
        if (q.startsWith('UPDATE operational_incidents')) {
          const open = state.incidents.filter(
            (i) => i.incident_type === 'CAMERA_OFFLINE' && i.camera_id === params[0] && i.status === 'OPEN'
          );
          for (const i of open) {
            i.status = 'RESOLVED';
            i.resolution_note = 'Camera đã gửi heartbeat kết nối lại thành công';
            i.resolved_at = new Date().toISOString();
          }
          return { rows: open };
        }
        return {
          rows: state.incidents.filter(
            (i) => i.incident_type === 'CAMERA_OFFLINE' && i.camera_id === params[0] && i.status === 'OPEN'
          ),
        };
      }
      if (q.startsWith('UPDATE cameras SET status = $1, fps = $2')) {
        let updatedRow = null;
        state.cameras = state.cameras.map((c) => {
          if (c.id === params[3]) {
            updatedRow = { ...c, status: params[0], fps: params[1], last_heartbeat_at: params[2] };
            return updatedRow;
          }
          return c;
        });
        return { rows: updatedRow ? [updatedRow] : [] };
      }
      if (q.startsWith('SELECT * FROM operational_incidents WHERE id = $1')) {
        return { rows: state.incidents.filter((i) => i.id === params[0]) };
      }
      if (q.startsWith('SELECT * FROM operational_incidents WHERE session_id = $1')) {
        return { rows: state.incidents.filter((i) => i.session_id === params[0] && i.status === 'OPEN') };
      }
      if (q.startsWith('UPDATE operational_incidents SET status = $1, resolution_key = COALESCE')) {
        const inc = state.incidents.find((i) => i.id === params[4]);
        Object.assign(inc, {
          status: params[0],
          resolution_key: params[1] || inc.resolution_key,
          resolution_note: params[2],
          resolved_by_user_id: params[3],
          resolved_at: new Date().toISOString(),
        });
        return { rows: [inc] };
      }
      if (q.includes('ocr_feedback_samples')) {
        if (q.startsWith('UPDATE ocr_feedback_samples')) {
          const ids = new Set(params[0]);
          for (const fb of state.feedbackSamples) {
            if (ids.has(fb.id)) fb.is_exported = true;
          }
          return { rows: [] };
        }
        return { rows: state.feedbackSamples };
      }

      throw new Error(`Unhandled SQL in E2E system: ${q}`);
    },
  };

  const wsEvents = [];
  const gateway = new RealtimeGateway();
  gateway.server = {
    to: (room) => ({
      emit: (event, payload) => {
        wsEvents.push({ room, event, payload });
      },
    }),
  };

  const storage = new StorageService();
  storage.putObject = async (objectKey, buffer) => {
    const clean = storage.validateObjectKey(objectKey);
    state.minioBlobs.set(clean, Buffer.from(buffer));
    return clean;
  };
  storage.copyToFeedbackPrefix = async (srcKey, sessionId) => {
    const dest = `feedback/2026-12-22/session_${sessionId}_hitl.jpg`;
    state.minioBlobs.set(dest, Buffer.from('FAKE_JPEG_CROP_BYTES_FOR_COLAB'));
    return dest;
  };
  storage.getObjectStream = async (objectKey) => {
    const buf = state.minioBlobs.get(objectKey) || Buffer.from('DEFAULT_JPEG_BYTES');
    return Readable.from([buf]);
  };

  const webhooks = new WebhooksService(db, storage, gateway);
  const sessionsCtrl = new SessionsController(db, storage, gateway, webhooks);
  const opsCtrl = new OpsController(db, storage, gateway, webhooks);
  const opsCron = new OpsCronService(db, storage, gateway);
  const analyticsCtrl = new AnalyticsController(db, storage);

  return {
    state,
    wsEvents,
    webhooks,
    sessionsCtrl,
    opsCtrl,
    opsCron,
    analyticsCtrl,
  };
}

test('Full 6-Scenario E2E Acceptance Suite (Python AI Service <-> NestJS Backend <-> Socket.IO & HITL ZIP Export)', async () => {
  const aiBridge = runPythonAiBridge();
  const { benchmark, payloads } = aiBridge;

  // DoD Giai đoạn 2: độ chính xác nhận diện & chuẩn hóa >= 85%
  assert.ok(
    benchmark.accuracy_pct >= 85,
    `Expected ALPR accuracy >= 85%, got ${benchmark.accuracy_pct}%`
  );
  assert.equal(benchmark.accuracy_pct, 100);

  const sys = createInMemorySystem();
  const operatorUser = {
    id: '10000000-0000-4000-8000-000000000002',
    username: 'operator01',
    full_name: 'Nhân Viên Trực Cổng',
    role: 'OPERATOR',
  };
  const guardUser = {
    id: '10000000-0000-4000-8000-000000000003',
    username: 'guard01',
    full_name: 'Bảo Vệ Tuần Tra',
    role: 'GUARD',
  };

  // KỊCH BẢN 1: Xe vé lượt vào/ra bình thường (Ô tô 1 dòng & Xe máy 2 dòng) -> Tính đúng phí & < 300ms
  const tWebhook0 = performance.now();
  const carEntryRes = await sys.webhooks.handleGateEntry(payloads.car_entry);
  const carExitRes = await sys.webhooks.handleGateExit(payloads.car_exit);
  const webhookLatencyMs = performance.now() - tWebhook0;

  assert.ok(webhookLatencyMs < 300, `Expected webhook + WS latency < 300ms, got ${webhookLatencyMs}ms`);
  assert.equal(carEntryRes.session.plate_normalized, '30A12345');
  assert.equal(carExitRes.match_type, 'EXACT');
  assert.equal(carExitRes.fee_amount, 45000); // 190 phút ban ngày = 25k + 2*10k = 45.000đ

  const motoEntryRes = await sys.webhooks.handleGateEntry(payloads.moto_entry);
  const motoExitRes = await sys.webhooks.handleGateExit(payloads.moto_exit);
  assert.equal(motoEntryRes.session.plate_layout, '2_LINE');
  assert.equal(motoEntryRes.session.vehicle_type, 'MOTORBIKE');
  assert.equal(motoExitRes.fee_amount, 5000);

  // KỊCH BẢN 2: Xe vé tháng 30A-888.88 vào/ra -> Tự nhận diện ưu tiên, phí = 0đ
  const mpEntryRes = await sys.webhooks.handleGateEntry(payloads.mp_entry);
  assert.equal(mpEntryRes.session.is_monthly_pass, true);
  const mpExitRes = await sys.webhooks.handleGateExit(payloads.mp_exit);
  assert.equal(mpExitRes.match_type, 'EXACT');
  assert.equal(mpExitRes.is_monthly_pass, true);
  assert.equal(mpExitRes.fee_amount, 0);

  // KỊCH BẢN 3: Xe ra bị lóa đèn sai 1 ký tự (51F-9876 -> 51F-9878) -> Bật gợi ý Fuzzy Match
  // -> Nhân viên sửa tay lưu ocr_feedback_samples -> Xuất gói ZIP Retrain thành công!
  const glareEntryRes = await sys.webhooks.handleGateEntry(payloads.glare_car_entry);
  const glareExitRes = await sys.webhooks.handleGateExit(payloads.glare_car_exit);
  assert.equal(glareExitRes.match_type, 'FUZZY');
  assert.ok(glareExitRes.fuzzy_candidates.length >= 1);
  assert.equal(glareExitRes.fuzzy_candidates[0].plate_normalized, '51F9876');
  assert.ok(glareExitRes.incident_id);

  const corrected = await sys.sessionsCtrl.correctPlate(
    glareEntryRes.session.id,
    { corrected_plate: '51F-9876', capture_stage: 'EXIT' },
    operatorUser
  );
  assert.equal(corrected.session.is_manual_corrected, true);
  assert.equal(sys.state.feedbackSamples.length, 1);
  assert.ok(sys.state.feedbackSamples[0].crop_key.startsWith('feedback/'));

  const checkedOut = await sys.sessionsCtrl.checkoutSession(
    glareEntryRes.session.id,
    { incident_id: glareExitRes.incident_id },
    operatorUser
  );
  assert.equal(checkedOut.status, 'COMPLETED');

  // Xuất file ZIP retrain từ GET /api/v1/ocr-feedback/export
  const zipSink = new PassThrough();
  const zipChunks = [];
  zipSink.on('data', (chunk) => zipChunks.push(chunk));
  zipSink.setHeader = () => {};

  const zipDone = new Promise((resolve) => zipSink.on('end', resolve));
  await sys.analyticsCtrl.exportOcrFeedback('true', zipSink);
  await zipDone;
  const zipBuffer = Buffer.concat(zipChunks);
  // Kiểm tra magic bytes PK\x03\x04 của định dạng ZIP và sự tồn tại của labels.csv bên trong
  assert.equal(zipBuffer.slice(0, 2).toString('ascii'), 'PK');
  assert.ok(zipBuffer.includes(Buffer.from('labels.csv')));
  assert.equal(sys.state.feedbackSamples[0].is_exported, true);

  // KỊCH BẢN 4: Xe vào ô A-01 (OCCUPIED) & xe đỗ đè vạch A-03 / A-04 (MISPARKED)
  // -> Sơ đồ bãi đổi màu và tạo sự cố kèm ảnh bằng chứng incidents/
  const slotsRes = await sys.webhooks.handleSlotsStatus(payloads.slots_webhook);
  assert.equal(slotsRes.updated_count, 4);
  assert.equal(slotsRes.created_incidents, 2); // A-03 và A-04
  const slotMap = Object.fromEntries(sys.state.slots.map((s) => [s.slot_code, s.status]));
  assert.equal(slotMap['A-01'], 'OCCUPIED');
  assert.equal(slotMap['A-02'], 'EMPTY');
  assert.equal(slotMap['A-03'], 'MISPARKED');
  assert.equal(slotMap['A-04'], 'MISPARKED');

  const misparkedIncident = sys.state.incidents.find((i) => i.incident_type === 'MISPARKED');
  assert.ok(misparkedIncident);

  // KỊCH BẢN 5: Ngắt luồng camera quá 90 giây -> Hệ thống báo CAMERA_OFFLINE trên ops:alerts
  // -> Khi camera gửi heartbeat lại -> Tự động chuyển ONLINE & đóng sự cố
  const offlineDetected = await sys.opsCron.checkCameraOffline();
  assert.equal(offlineDetected, 1);
  const camExit = sys.state.cameras.find((c) => c.code === 'CAM_EXIT_01');
  assert.equal(camExit.status, 'OFFLINE');
  assert.ok(sys.wsEvents.some((e) => e.event === 'camera:status-changed' && e.payload.status === 'OFFLINE'));

  const hbRes = await sys.webhooks.handleCameraHeartbeat(camExit.id, payloads.heartbeat_recovery);
  assert.equal(hbRes.status, 'ONLINE');
  assert.equal(hbRes.auto_resolved_incident, true);

  // KỊCH BẢN 6: Bảo vệ dùng điện thoại (Mobile PWA) tra cứu biển số & chụp ảnh hiện trường đóng sự cố
  // -> WebSocket phát incident:resolved cập nhật Dashboard ngay lập tức!
  // Tạo thêm 1 xe đang đỗ để bảo vệ tuần tra tra cứu
  await sys.webhooks.handleGateEntry({
    ...payloads.car_entry,
    event_id: '77777777-7777-4777-8777-777777777777',
    plate_raw: '29A-555.66',
    plate_display: '29A-555.66',
    plate_normalized: '29A55566',
    captured_at: new Date().toISOString(),
  });

  const patrolLookup = await sys.opsCtrl.patrolLookupPlate(undefined, '29A-555.66', undefined);
  assert.equal(patrolLookup.recognized, true);
  assert.equal(patrolLookup.active_session.plate_normalized, '29A55566');

  const resolvedInc = await sys.opsCtrl.resolveIncident(
    misparkedIncident.id,
    guardUser,
    {
      buffer: Buffer.from('GUARD_PHONE_CAMERA_JPEG_BYTES'),
      mimetype: 'image/jpeg',
      originalname: 'resolved_scene.jpg',
    },
    'Bảo vệ đã hướng dẫn tài xế đỗ gọn vào ô A-03',
    'RESOLVED'
  );
  assert.equal(resolvedInc.status, 'RESOLVED');
  assert.ok(resolvedInc.resolution_key.startsWith('incidents/resolutions/'));
  assert.ok(
    sys.wsEvents.some(
      (e) => e.room === 'ops:alerts' && e.event === 'incident:resolved' && e.payload.id === misparkedIncident.id
    )
  );

  console.log(
    '[BENCHMARK_METRICS]',
    JSON.stringify({
      ...benchmark,
      webhook_entry_exit_ws_latency_ms: Number(webhookLatencyMs.toFixed(2)),
      exported_zip_bytes: zipBuffer.length,
      total_ws_events_emitted: sys.wsEvents.length,
    })
  );
});
