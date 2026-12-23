import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const DIST = path.join(ROOT, 'src/modules/backend/dist');

const { calculateParkingFee } = await import(`file://${path.join(DIST, 'common/pricing.engine.js').replace(/\\/g, '/')}`);
const { computeTrigramSimilarity, formatPlateDisplay, normalizePlateCode } = await import(
  `file://${path.join(DIST, 'common/plate.util.js').replace(/\\/g, '/')}`
);
const { InternalApiKeyGuard } = await import(
  `file://${path.join(DIST, 'common/guards/internal-api-key.guard.js').replace(/\\/g, '/')}`
);
const { StorageService } = await import(`file://${path.join(DIST, 'infra/storage.service.js').replace(/\\/g, '/')}`);
const { RealtimeGateway } = await import(`file://${path.join(DIST, 'realtime/realtime.gateway.js').replace(/\\/g, '/')}`);
const { WebhooksService } = await import(`file://${path.join(DIST, 'webhooks/webhooks.service.js').replace(/\\/g, '/')}`);
const { SessionsController } = await import(
  `file://${path.join(DIST, 'sessions/sessions.controller.js').replace(/\\/g, '/')}`
);

const CAR_RULE = {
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
};

test('Pricing Engine: free grace, monthly pass 0d, PER_BLOCK, night surcharge & daily cap', () => {
  // 1. Vé tháng -> 0đ
  const monthly = calculateParkingFee({
    entryAt: new Date('2026-12-22T02:00:00Z'),
    exitAt: new Date('2026-12-22T09:00:00Z'),
    isMonthlyPass: true,
    rule: CAR_RULE,
  });
  assert.equal(monthly.feeAmount, 0);

  // 2. Đỗ 12 phút <= 15 phút miễn phí -> 0đ
  const freeGrace = calculateParkingFee({
    entryAt: new Date('2026-12-22T03:00:00Z'),
    exitAt: new Date('2026-12-22T03:12:00Z'),
    isMonthlyPass: false,
    rule: CAR_RULE,
  });
  assert.equal(freeGrace.feeAmount, 0);
  assert.equal(freeGrace.appliedFreeGrace, true);

  // 3. Ban ngày giờ VN (09:00 -> 12:10 VN = 02:00Z -> 05:10Z = 190 phút): 120p đầu 25k + 2 block 60p * 10k = 45.000đ
  const daytime = calculateParkingFee({
    entryAt: new Date('2026-12-22T02:00:00Z'),
    exitAt: new Date('2026-12-22T05:10:00Z'),
    isMonthlyPass: false,
    rule: CAR_RULE,
  });
  assert.equal(daytime.feeAmount, 45000);
  assert.equal(daytime.includesNightSurcharge, false);

  // 4. Gửi ban đêm giờ VN (23:00 -> 00:30 VN = 16:00Z -> 17:30Z = 90 phút): 25k + phụ thu đêm 30k = 55.000đ
  const night = calculateParkingFee({
    entryAt: new Date('2026-12-22T16:00:00Z'),
    exitAt: new Date('2026-12-22T17:30:00Z'),
    isMonthlyPass: false,
    rule: CAR_RULE,
  });
  assert.equal(night.feeAmount, 55000);
  assert.equal(night.includesNightSurcharge, true);

  // 5. Gửi 22 tiếng -> Vượt trần 150.000đ -> Cắt ở daily_cap_fee = 150.000đ
  const capped = calculateParkingFee({
    entryAt: new Date('2026-12-22T00:00:00Z'),
    exitAt: new Date('2026-12-22T22:00:00Z'),
    isMonthlyPass: false,
    rule: CAR_RULE,
  });
  assert.equal(capped.feeAmount, 150000);
});

test('InternalApiKeyGuard & StorageService enforce contract security rules', () => {
  process.env.INTERNAL_API_KEY = 'alpr_internal_secret_key_change_me_2026';
  const guard = new InternalApiKeyGuard();

  const makeCtx = (key) => ({
    switchToHttp: () => ({
      getRequest: () => ({ headers: key ? { 'x-internal-api-key': key } : {} }),
    }),
  });

  assert.throws(() => guard.canActivate(makeCtx(undefined)));
  assert.throws(() => guard.canActivate(makeCtx('wrong_secret_key_123456')));
  assert.equal(guard.canActivate(makeCtx('alpr_internal_secret_key_change_me_2026')), true);

  const storage = new StorageService();
  const pubUrl = storage.toPublicUrl('sessions/2026-12-22/entry_abc_crop.jpg');
  assert.equal(pubUrl, '/api/v1/storage/sessions/2026-12-22/entry_abc_crop.jpg');
  assert.ok(!pubUrl.includes('minio:9000'));
  assert.throws(() => storage.validateObjectKey('http://minio:9000/alpr-evidence/a.jpg'));
  assert.throws(() => storage.validateObjectKey('sessions/../secrets.jpg'));
});

test('Webhooks + Sessions Flow: Entry, 15s DB Debounce, Monthly Pass, pg_trgm Fuzzy Match & Manual Feedback Copy', async () => {
  const wsSchema = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'src/contracts/ws/socket-events.schema.json'), 'utf8')
  );

  // Stateful in-memory DB mock mimicking init.sql tables + pg_trgm similarity()
  const state = {
    zones: [
      {
        id: '20000000-0000-4000-8000-000000000001',
        name: 'Khu A',
        capacity: 10,
        alert_threshold_pct: 90,
      },
    ],
    cameras: [
      { id: '30000000-0000-4000-8000-000000000001', code: 'CAM_ENTRY_01', zone_id: '20000000-0000-4000-8000-000000000001', status: 'ONLINE' },
      { id: '30000000-0000-4000-8000-000000000002', code: 'CAM_EXIT_01', zone_id: '20000000-0000-4000-8000-000000000001', status: 'ONLINE' },
    ],
    slots: [
      { id: '40000000-0000-4000-8000-000000000003', zone_id: '20000000-0000-4000-8000-000000000001', slot_code: 'A-03', status: 'EMPTY', overlap_ratio: 0 },
      { id: '40000000-0000-4000-8000-000000000004', zone_id: '20000000-0000-4000-8000-000000000001', slot_code: 'A-04', status: 'EMPTY', overlap_ratio: 0 },
    ],
    monthlyPasses: [
      {
        id: '60000000-0000-4000-8000-000000000001',
        plate_normalized: '30A88888',
        status: 'ACTIVE',
        valid_from: new Date('2026-12-01T00:00:00Z'),
        valid_until: new Date('2027-02-01T00:00:00Z'),
      },
    ],
    sessions: [],
    incidents: [],
    feedbackSamples: [],
  };

  let idSeq = 1;
  const nextUuid = () => `90000000-0000-4000-8000-${String(idSeq++).padStart(12, '0')}`;

  const fakeDb = {
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();

      if (q.includes("FROM parking_sessions WHERE status = 'PARKED' AND plate_normalized = $1 AND entry_camera_id = $2 AND entry_at >=")) {
        const [plateNorm, camId, capturedIso] = params;
        const capMs = new Date(capturedIso).getTime();
        const found = state.sessions.filter(
          (s) =>
            s.status === 'PARKED' &&
            s.plate_normalized === plateNorm &&
            s.entry_camera_id === camId &&
            capMs - new Date(s.entry_at).getTime() <= 15000
        );
        return { rows: found.slice(0, 1) };
      }

      if (q.startsWith('SELECT id, zone_id FROM cameras') || q.startsWith('SELECT zone_id FROM cameras')) {
        return { rows: state.cameras.filter((c) => c.id === params[0]) };
      }

      if (q.includes('FROM monthly_passes WHERE plate_normalized = $1')) {
        const found = state.monthlyPasses.filter((m) => m.plate_normalized === params[0] && m.status === 'ACTIVE');
        return { rows: found.slice(0, 1) };
      }

      if (q.includes('FROM pricing_rules')) {
        return { rows: [CAR_RULE] };
      }

      if (q.startsWith('INSERT INTO parking_sessions')) {
        const row = {
          id: nextUuid(),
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
        return {
          rows: state.sessions.filter((s) => s.status === 'PARKED' && s.plate_normalized === params[0]),
        };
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
        const scored = state.sessions
          .filter((s) => s.status === 'PARKED')
          .map((s) => ({
            session_id: s.id,
            plate_display: s.plate_display,
            plate_normalized: s.plate_normalized,
            entry_at: s.entry_at,
            entry_panorama_key: s.entry_panorama_key,
            entry_crop_key: s.entry_crop_key,
            similarity_score: computeTrigramSimilarity(s.plate_normalized, target),
          }))
          .filter((s) => s.similarity_score >= 0.3)
          .sort((a, b) => b.similarity_score - a.similarity_score)
          .slice(0, 3);
        return { rows: scored };
      }

      if (q.startsWith('INSERT INTO operational_incidents')) {
        const inc = {
          id: nextUuid(),
          incident_type: q.includes("'PLATE_MISMATCH'") ? 'PLATE_MISMATCH' : 'MISPARKED',
          severity: q.includes("'HIGH'") ? 'HIGH' : 'MEDIUM',
          status: 'OPEN',
          zone_id: params[0],
          camera_id: params[1],
          slot_id: q.includes("'MISPARKED'") ? params[2] : null,
          title: q.includes("'MISPARKED'") ? params[3] : params[2],
          description: q.includes("'MISPARKED'") ? params[4] : params[3],
          evidence_key: q.includes("'MISPARKED'") ? params[6] : params[5],
          created_at: new Date().toISOString(),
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
          fee_amount: params[3] ? 0 : s.fee_amount,
          is_manual_corrected: true,
          corrected_by_user_id: params[4],
        });
        return { rows: [s] };
      }

      if (q.startsWith('INSERT INTO ocr_feedback_samples')) {
        const fb = {
          id: nextUuid(),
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
        };
        state.feedbackSamples.push(fb);
        return { rows: [fb] };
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

      throw new Error(`Unhandled SQL in test mock: ${q}`);
    },
  };

  const emittedEvents = [];
  const gateway = new RealtimeGateway();
  gateway.server = {
    to: (room) => ({
      emit: (event, payload) => {
        emittedEvents.push({ room, event, payload });
      },
    }),
  };

  const storage = new StorageService();
  storage.copyToFeedbackPrefix = async (_srcKey, sessionId) =>
    `feedback/2026-12-22/session_${sessionId}_copied.jpg`;

  const webhooks = new WebhooksService(fakeDb, storage, gateway);
  const sessionsCtrl = new SessionsController(fakeDb, storage, gateway, webhooks);

  // 1. Xe vé lượt 30A-123.45 vào cổng + Chống trùng < 15s
  const entry1 = await webhooks.handleGateEntry({
    event_id: '11111111-1111-4111-8111-111111111111',
    camera_id: '30000000-0000-4000-8000-000000000001',
    track_id: 1,
    captured_at: '2026-12-22T02:00:00.000Z',
    vehicle_type: 'CAR',
    plate_raw: '30A-123.45',
    plate_display: '30A-123.45',
    plate_normalized: '30A12345',
    plate_layout: '1_LINE',
    ocr_conf: 0.96,
    voted_frames: 5,
    panorama_key: 'sessions/2026-12-22/entry_1_panorama.jpg',
    crop_key: 'sessions/2026-12-22/entry_1_crop.jpg',
  });
  assert.equal(entry1.deduplicated, false);
  assert.equal(state.sessions.length, 1);

  // Gửi trùng sau 4 giây -> deduplicated = true!
  const entryDup = await webhooks.handleGateEntry({
    event_id: '11111111-1111-4111-8111-111111111112',
    camera_id: '30000000-0000-4000-8000-000000000001',
    track_id: 2,
    captured_at: '2026-12-22T02:00:04.000Z',
    vehicle_type: 'CAR',
    plate_raw: '30A-123.45',
    plate_display: '30A-123.45',
    plate_normalized: '30A12345',
    plate_layout: '1_LINE',
    ocr_conf: 0.95,
    voted_frames: 5,
    panorama_key: 'sessions/2026-12-22/entry_2_panorama.jpg',
    crop_key: 'sessions/2026-12-22/entry_2_crop.jpg',
  });
  assert.equal(entryDup.deduplicated, true);
  assert.equal(state.sessions.length, 1);

  // Kiểm tra sự kiện gate:entry khớp socket-events.schema.json
  const gateEntryEv = emittedEvents.find((e) => e.event === 'gate:entry');
  assert.ok(gateEntryEv);
  assert.equal(gateEntryEv.room, 'gate:30000000-0000-4000-8000-000000000001');
  for (const reqKey of wsSchema.serverToClientEvents['gate:entry'].payload.required) {
    assert.ok(reqKey in gateEntryEv.payload, `Missing ${reqKey} in gate:entry payload`);
  }

  // 2. Xe vé tháng 30A-888.88 vào và ra -> miễn phí 0đ
  await webhooks.handleGateEntry({
    event_id: '22222222-2222-4222-8222-222222222221',
    camera_id: '30000000-0000-4000-8000-000000000001',
    track_id: 5,
    captured_at: '2026-12-22T02:10:00.000Z',
    vehicle_type: 'CAR',
    plate_raw: '30A-888.88',
    plate_display: '30A-888.88',
    plate_normalized: '30A88888',
    plate_layout: '1_LINE',
    ocr_conf: 0.98,
    voted_frames: 5,
    panorama_key: 'sessions/2026-12-22/entry_mp_panorama.jpg',
    crop_key: 'sessions/2026-12-22/entry_mp_crop.jpg',
  });
  const mpExit = await webhooks.handleGateExit({
    event_id: '22222222-2222-4222-8222-222222222222',
    camera_id: '30000000-0000-4000-8000-000000000002',
    track_id: 9,
    captured_at: '2026-12-22T06:30:00.000Z',
    vehicle_type: 'CAR',
    plate_raw: '30A-888.88',
    plate_display: '30A-888.88',
    plate_normalized: '30A88888',
    plate_layout: '1_LINE',
    ocr_conf: 0.97,
    voted_frames: 5,
    panorama_key: 'sessions/2026-12-22/exit_mp_panorama.jpg',
    crop_key: 'sessions/2026-12-22/exit_mp_crop.jpg',
  });
  assert.equal(mpExit.match_type, 'EXACT');
  assert.equal(mpExit.is_monthly_pass, true);
  assert.equal(mpExit.fee_amount, 0);

  // 3. Xe 30A-123.45 ra cổng bị lóa đèn đọc lệch 1 ký tự thành 30A-123.48 -> Bật Top 3 Fuzzy Match + PLATE_MISMATCH
  const fuzzyExit = await webhooks.handleGateExit({
    event_id: '33333333-3333-4333-8333-333333333333',
    camera_id: '30000000-0000-4000-8000-000000000002',
    track_id: 14,
    captured_at: '2026-12-22T04:30:00.000Z',
    vehicle_type: 'CAR',
    plate_raw: '30A-123.48',
    plate_display: '30A-123.48',
    plate_normalized: '30A12348',
    plate_layout: '1_LINE',
    ocr_conf: 0.72,
    voted_frames: 5,
    panorama_key: 'sessions/2026-12-22/exit_glare_panorama.jpg',
    crop_key: 'sessions/2026-12-22/exit_glare_crop.jpg',
  });
  assert.equal(fuzzyExit.match_type, 'FUZZY');
  assert.equal(fuzzyExit.fuzzy_candidates.length, 1);
  assert.equal(fuzzyExit.fuzzy_candidates[0].plate_normalized, '30A12345');
  assert.ok(fuzzyExit.incident_id);

  // 4. Nhân viên sửa tay biển số -> Tự copy ảnh sang feedback/ và lưu ocr_feedback_samples
  const correction = await sessionsCtrl.correctPlate(
    entry1.session.id,
    { corrected_plate: '30A-123.45', capture_stage: 'ENTRY' },
    { id: '10000000-0000-4000-8000-000000000002', username: 'operator01', full_name: 'Operator', role: 'OPERATOR' }
  );
  assert.equal(correction.session.is_manual_corrected, true);
  assert.equal(state.feedbackSamples.length, 1);
  assert.ok(state.feedbackSamples[0].crop_key.startsWith('feedback/'));

  // 5. Camera toàn cảnh báo xe đỗ đè vạch A-03 & A-04 -> Tạo sự cố MISPARKED + bắn zone:slots-updated
  const slotsRes = await webhooks.handleSlotsStatus({
    camera_id: '30000000-0000-4000-8000-000000000003',
    zone_id: '20000000-0000-4000-8000-000000000001',
    captured_at: '2026-12-22T05:00:00.000Z',
    snapshot_key: 'incidents/2026-12-22/cam_overview_misparked.jpg',
    slots: [
      { slot_code: 'A-03', status: 'MISPARKED', overlap_ratio: 0.42, conflicting_slot_codes: ['A-03', 'A-04'] },
      { slot_code: 'A-04', status: 'MISPARKED', overlap_ratio: 0.39, conflicting_slot_codes: ['A-03', 'A-04'] },
    ],
  });
  assert.equal(slotsRes.updated_count, 2);
  assert.equal(slotsRes.created_incidents, 2);
  const zoneEv = emittedEvents.find((e) => e.event === 'zone:slots-updated');
  assert.ok(zoneEv);
  assert.equal(zoneEv.room, 'zone:20000000-0000-4000-8000-000000000001');

  assert.equal(normalizePlateCode('29-MĐ1 123.45'), '29MD112345');
  assert.equal(formatPlateDisplay('30A12345', 'CAR'), '30A-123.45');
});
