import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  NORMALIZED_PLATE_REGEX,
  OBJECT_KEY_REGEX,
} from '../common/plate.util';
import {
  calculateParkingFee,
  PricingRuleRecord,
} from '../common/pricing.engine';
import { DatabaseService } from '../infra/database.service';
import { StorageService } from '../infra/storage.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

export interface AlprGateWebhookPayload {
  event_id: string;
  camera_id: string;
  track_id: number;
  captured_at: string;
  vehicle_type: 'CAR' | 'MOTORBIKE';
  plate_raw: string;
  plate_display: string;
  plate_normalized: string;
  plate_layout: '1_LINE' | '2_LINE';
  ocr_conf: number;
  det_conf?: number;
  voted_frames: number;
  panorama_key: string;
  crop_key: string;
  top_candidates?: Array<{ plate_normalized: string; ocr_conf: number }>;
}

export interface SlotsStatusWebhookPayload {
  camera_id: string;
  zone_id: string;
  captured_at: string;
  snapshot_key?: string;
  slots: Array<{
    slot_code: string;
    status: 'EMPTY' | 'OCCUPIED' | 'MISPARKED';
    overlap_ratio: number;
    conflicting_slot_codes?: string[];
  }>;
}

export interface CameraHeartbeatPayload {
  status: 'ONLINE' | 'OFFLINE';
  fps: number;
  reconnect_count?: number;
  last_error?: string | null;
  reported_at: string;
}

@Injectable()
export class WebhooksService {
  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private assertGatePayload(dto: AlprGateWebhookPayload): void {
    if (!dto || !NORMALIZED_PLATE_REGEX.test(dto.plate_normalized || '')) {
      throw new BadRequestException({
        code: 'INVALID_PLATE_NORMALIZED',
        message: 'plate_normalized không khớp định dạng chuẩn ^[0-9]{2}[A-Z0-9]{4,9}$',
      });
    }
    if (
      !OBJECT_KEY_REGEX.test(dto.panorama_key || '') ||
      !OBJECT_KEY_REGEX.test(dto.crop_key || '')
    ) {
      throw new BadRequestException({
        code: 'INVALID_OBJECT_KEY',
        message: 'panorama_key và crop_key phải là MinIO object_key tương đối hợp lệ',
      });
    }
  }

  enrichSessionUrls<T extends Record<string, any>>(row: T): T & Record<string, any> {
    return {
      ...row,
      entry_panorama_url: this.storage.toPublicUrl(row.entry_panorama_key),
      entry_crop_url: this.storage.toPublicUrl(row.entry_crop_key),
      exit_panorama_url: this.storage.toPublicUrl(row.exit_panorama_key),
      exit_crop_url: this.storage.toPublicUrl(row.exit_crop_key),
    };
  }

  async handleGateEntry(dto: AlprGateWebhookPayload) {
    this.assertGatePayload(dto);
    const capturedAt = new Date(dto.captured_at);
    if (Number.isNaN(capturedAt.getTime())) {
      throw new BadRequestException({
        code: 'INVALID_CAPTURED_AT',
        message: 'captured_at phải là chuỗi thời gian ISO-8601 hợp lệ',
      });
    }

    // 1. Chống trùng tầng 2 (15 giây tại cùng cổng cho cùng biển số)
    const dupRes = await this.db.query(
      `SELECT *
       FROM parking_sessions
       WHERE status = 'PARKED'
         AND plate_normalized = $1
         AND entry_camera_id = $2
         AND entry_at >= ($3::timestamptz - INTERVAL '15 seconds')
       ORDER BY entry_at DESC
       LIMIT 1`,
      [dto.plate_normalized, dto.camera_id, capturedAt.toISOString()],
    );
    if (dupRes.rows.length > 0) {
      return {
        session: this.enrichSessionUrls(dupRes.rows[0]),
        deduplicated: true,
      };
    }

    // 2. Lấy zone_id từ camera, kiểm tra vé tháng còn hạn & biểu phí đang hoạt động
    const camRes = await this.db.query(
      `SELECT id, zone_id FROM cameras WHERE id = $1 LIMIT 1`,
      [dto.camera_id],
    );
    const zoneId: string | null = camRes.rows[0]?.zone_id || null;

    const passRes = await this.db.query(
      `SELECT id
       FROM monthly_passes
       WHERE plate_normalized = $1
         AND status = 'ACTIVE'
         AND $2::timestamptz BETWEEN valid_from AND valid_until
       ORDER BY valid_until DESC
       LIMIT 1`,
      [dto.plate_normalized, capturedAt.toISOString()],
    );
    const monthlyPassId: string | null = passRes.rows[0]?.id || null;
    const isMonthlyPass = Boolean(monthlyPassId);

    const ruleRes = await this.db.query(
      `SELECT id
       FROM pricing_rules
       WHERE vehicle_type = $1 AND is_active = TRUE
       ORDER BY created_at DESC
       LIMIT 1`,
      [dto.vehicle_type],
    );
    const pricingRuleId: string | null = ruleRes.rows[0]?.id || null;

    // 3. Tạo phiên đỗ xe mới (status = PARKED)
    const insertRes = await this.db.query(
      `INSERT INTO parking_sessions (
         zone_id, vehicle_type, plate_raw, plate_display, plate_normalized,
         plate_layout, entry_camera_id, entry_track_id, entry_at,
         entry_panorama_key, entry_crop_key, entry_ocr_conf,
         monthly_pass_id, pricing_rule_id, is_monthly_pass, fee_amount, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 0, 'PARKED')
       RETURNING *`,
      [
        zoneId,
        dto.vehicle_type,
        dto.plate_raw,
        dto.plate_display,
        dto.plate_normalized,
        dto.plate_layout,
        dto.camera_id,
        dto.track_id,
        capturedAt.toISOString(),
        dto.panorama_key,
        dto.crop_key,
        dto.ocr_conf,
        monthlyPassId,
        pricingRuleId,
        isMonthlyPass,
      ],
    );

    const session = this.enrichSessionUrls(insertRes.rows[0]);

    // 4. Bắn sự kiện real-time vào room gate:{camera_id} (< 300ms)
    this.realtime.emitGateEntry(dto.camera_id, {
      session_id: session.id,
      camera_id: dto.camera_id,
      plate_display: session.plate_display,
      plate_normalized: session.plate_normalized,
      plate_layout: session.plate_layout,
      vehicle_type: session.vehicle_type,
      ocr_conf: Number(session.entry_ocr_conf),
      is_monthly_pass: session.is_monthly_pass,
      entry_at: new Date(session.entry_at).toISOString(),
      entry_panorama_url: session.entry_panorama_url,
      entry_crop_url: session.entry_crop_url,
      status: 'PARKED',
    });

    return {
      session,
      deduplicated: false,
    };
  }

  async handleGateExit(dto: AlprGateWebhookPayload) {
    this.assertGatePayload(dto);
    const exitAt = new Date(dto.captured_at);
    if (Number.isNaN(exitAt.getTime())) {
      throw new BadRequestException({
        code: 'INVALID_CAPTURED_AT',
        message: 'captured_at phải là chuỗi thời gian ISO-8601 hợp lệ',
      });
    }

    // 1. Tìm phiên PARKED khớp tuyệt đối 100%
    const exactRes = await this.db.query(
      `SELECT *
       FROM parking_sessions
       WHERE status = 'PARKED' AND plate_normalized = $1
       ORDER BY entry_at DESC
       LIMIT 1`,
      [dto.plate_normalized],
    );

    if (exactRes.rows.length > 0) {
      const parked = exactRes.rows[0];
      const rule = await this.loadPricingRule(
        parked.pricing_rule_id,
        parked.vehicle_type,
      );
      const feeCalc = calculateParkingFee({
        entryAt: new Date(parked.entry_at),
        exitAt,
        isMonthlyPass: Boolean(parked.is_monthly_pass),
        rule,
      });

      const updatedRes = await this.db.query(
        `UPDATE parking_sessions
         SET exit_plate_raw = $1,
             exit_plate_normalized = $2,
             exit_camera_id = $3,
             exit_track_id = $4,
             exit_at = $5,
             exit_panorama_key = $6,
             exit_crop_key = $7,
             exit_ocr_conf = $8,
             fee_amount = $9,
             status = 'COMPLETED'
         WHERE id = $10
         RETURNING *`,
        [
          dto.plate_raw,
          dto.plate_normalized,
          dto.camera_id,
          dto.track_id,
          exitAt.toISOString(),
          dto.panorama_key,
          dto.crop_key,
          dto.ocr_conf,
          feeCalc.feeAmount,
          parked.id,
        ],
      );

      const completed = this.enrichSessionUrls(updatedRes.rows[0]);
      this.realtime.emitGateExit(dto.camera_id, {
        camera_id: dto.camera_id,
        match_type: 'EXACT',
        session_id: completed.id,
        incident_id: null,
        detected_plate_display: dto.plate_display,
        detected_plate_normalized: dto.plate_normalized,
        exit_ocr_conf: dto.ocr_conf,
        fee_amount: completed.fee_amount,
        is_monthly_pass: completed.is_monthly_pass,
        entry_at: new Date(completed.entry_at).toISOString(),
        entry_panorama_url: completed.entry_panorama_url,
        entry_crop_url: completed.entry_crop_url,
        exit_panorama_url: completed.exit_panorama_url,
        exit_crop_url: completed.exit_crop_url,
        exit_panorama_key: dto.panorama_key,
        exit_crop_key: dto.crop_key,
        fuzzy_candidates: [],
      });

      return {
        match_type: 'EXACT' as const,
        session: completed,
        fee_amount: completed.fee_amount,
        is_monthly_pass: completed.is_monthly_pass,
        fuzzy_candidates: [],
      };
    }

    // 2. Không khớp tuyệt đối -> Truy vấn pg_trgm tìm Top 3 ứng viên PARKED gần nhất
    const fuzzyRes = await this.db.query(
      `SELECT id AS session_id,
              plate_display,
              plate_normalized,
              entry_at,
              entry_panorama_key,
              entry_crop_key,
              ROUND(similarity(plate_normalized, $1)::numeric, 4)::float AS similarity_score
       FROM parking_sessions
       WHERE status = 'PARKED'
         AND similarity(plate_normalized, $1) >= 0.30
       ORDER BY similarity_score DESC, entry_at DESC
       LIMIT 3`,
      [dto.plate_normalized],
    );

    const fuzzyCandidates = fuzzyRes.rows.map((r) => ({
      session_id: r.session_id,
      plate_display: r.plate_display,
      plate_normalized: r.plate_normalized,
      similarity_score: Number(r.similarity_score),
      entry_at: new Date(r.entry_at).toISOString(),
      entry_panorama_url: this.storage.toPublicUrl(r.entry_panorama_key),
      entry_crop_url: this.storage.toPublicUrl(r.entry_crop_key),
    }));

    const matchType = fuzzyCandidates.length > 0 ? ('FUZZY' as const) : ('NONE' as const);

    const camRes = await this.db.query(
      `SELECT zone_id FROM cameras WHERE id = $1 LIMIT 1`,
      [dto.camera_id],
    );
    const zoneId: string | null = camRes.rows[0]?.zone_id || null;

    const incRes = await this.db.query(
      `INSERT INTO operational_incidents (
         incident_type, severity, status, zone_id, camera_id,
         title, description, metadata, evidence_key
       )
       VALUES (
         'PLATE_MISMATCH', 'HIGH', 'OPEN', $1, $2,
         $3, $4, $5::jsonb, $6
       )
       RETURNING *`,
      [
        zoneId,
        dto.camera_id,
        `Biển số ra không khớp tuyệt đối: ${dto.plate_display}`,
        fuzzyCandidates.length > 0
          ? `Tìm thấy ${fuzzyCandidates.length} phiên đỗ tương tự cần nhân viên trực cổng xác nhận.`
          : `Không tìm thấy phiên đỗ nào khớp với biển số ${dto.plate_display}.`,
        JSON.stringify({
          detected_plate_display: dto.plate_display,
          detected_plate_normalized: dto.plate_normalized,
          exit_panorama_key: dto.panorama_key,
          exit_crop_key: dto.crop_key,
          exit_ocr_conf: dto.ocr_conf,
          fuzzy_candidates: fuzzyCandidates,
        }),
        dto.panorama_key,
      ],
    );

    const incident = incRes.rows[0];
    const exitPanoUrl = this.storage.toPublicUrl(dto.panorama_key);
    const exitCropUrl = this.storage.toPublicUrl(dto.crop_key);

    this.realtime.emitGateExit(dto.camera_id, {
      camera_id: dto.camera_id,
      match_type: matchType,
      session_id: null,
      incident_id: incident.id,
      detected_plate_display: dto.plate_display,
      detected_plate_normalized: dto.plate_normalized,
      exit_ocr_conf: dto.ocr_conf,
      fee_amount: null,
      is_monthly_pass: null,
      entry_at: null,
      entry_panorama_url: null,
      entry_crop_url: null,
      exit_panorama_url: exitPanoUrl,
      exit_crop_url: exitCropUrl,
      exit_panorama_key: dto.panorama_key,
      exit_crop_key: dto.crop_key,
      fuzzy_candidates: fuzzyCandidates,
    });

    this.realtime.emitIncidentCreated({
      id: incident.id,
      incident_type: incident.incident_type,
      severity: incident.severity,
      status: incident.status,
      zone_id: incident.zone_id,
      camera_id: incident.camera_id,
      slot_id: null,
      session_id: null,
      title: incident.title,
      description: incident.description,
      evidence_url: exitPanoUrl,
      created_at: new Date(incident.created_at).toISOString(),
    });

    return {
      match_type: matchType,
      session: null,
      incident_id: incident.id,
      fuzzy_candidates: fuzzyCandidates,
    };
  }

  async handleSlotsStatus(dto: SlotsStatusWebhookPayload) {
    if (!dto?.zone_id || !Array.isArray(dto.slots) || dto.slots.length === 0) {
      throw new BadRequestException({
        code: 'INVALID_SLOTS_PAYLOAD',
        message: 'zone_id và danh sách slots là bắt buộc',
      });
    }
    if (dto.snapshot_key && !OBJECT_KEY_REGEX.test(dto.snapshot_key)) {
      throw new BadRequestException({
        code: 'INVALID_SNAPSHOT_KEY',
        message: 'snapshot_key không đúng định dạng MinIO object_key',
      });
    }

    const zoneRes = await this.db.query(
      `SELECT id, name, capacity, alert_threshold_pct FROM zones WHERE id = $1 LIMIT 1`,
      [dto.zone_id],
    );
    if (zoneRes.rows.length === 0) {
      throw new NotFoundException({
        code: 'ZONE_NOT_FOUND',
        message: `Không tìm thấy khu vực ${dto.zone_id}`,
      });
    }
    const zone = zoneRes.rows[0];

    let updatedCount = 0;
    let createdIncidents = 0;

    for (const item of dto.slots) {
      const slotRes = await this.db.query(
        `SELECT id, status FROM parking_slots WHERE zone_id = $1 AND slot_code = $2 LIMIT 1`,
        [dto.zone_id, item.slot_code],
      );
      if (slotRes.rows.length === 0) {
        continue;
      }
      const prev = slotRes.rows[0];
      const statusChanged = prev.status !== item.status;

      await this.db.query(
        `UPDATE parking_slots
         SET status = $1,
             overlap_ratio = $2,
             last_changed_at = CASE WHEN $3 THEN NOW() ELSE last_changed_at END
         WHERE id = $4`,
        [item.status, item.overlap_ratio ?? 0, statusChanged, prev.id],
      );
      updatedCount += 1;

      if (item.status === 'MISPARKED') {
        const openInc = await this.db.query(
          `SELECT id FROM operational_incidents
           WHERE incident_type = 'MISPARKED' AND slot_id = $1 AND status IN ('OPEN', 'IN_PROGRESS')
           LIMIT 1`,
          [prev.id],
        );
        if (openInc.rows.length === 0) {
          const conflicts = item.conflicting_slot_codes?.length
            ? item.conflicting_slot_codes.join(', ')
            : item.slot_code;
          const incIns = await this.db.query(
            `INSERT INTO operational_incidents (
               incident_type, severity, status, zone_id, camera_id, slot_id,
               title, description, metadata, evidence_key
             )
             VALUES (
               'MISPARKED', 'MEDIUM', 'OPEN', $1, $2, $3,
               $4, $5, $6::jsonb, $7
             )
             RETURNING *`,
            [
              dto.zone_id,
              dto.camera_id,
              prev.id,
              `Xe đỗ đè vạch tại ô ${item.slot_code}`,
              `Phát hiện phương tiện đỗ lấn sang nhiều vùng ô đỗ (${conflicts}).`,
              JSON.stringify({
                slot_code: item.slot_code,
                overlap_ratio: item.overlap_ratio,
                conflicting_slot_codes: item.conflicting_slot_codes || [],
              }),
              dto.snapshot_key || null,
            ],
          );
          createdIncidents += 1;
          const inc = incIns.rows[0];
          this.realtime.emitIncidentCreated({
            id: inc.id,
            incident_type: inc.incident_type,
            severity: inc.severity,
            status: inc.status,
            zone_id: inc.zone_id,
            camera_id: inc.camera_id,
            slot_id: inc.slot_id,
            session_id: null,
            title: inc.title,
            description: inc.description,
            evidence_url: this.storage.toPublicUrl(inc.evidence_key),
            created_at: new Date(inc.created_at).toISOString(),
          });
        }
      } else if (prev.status === 'MISPARKED') {
        const resolved = await this.db.query(
          `UPDATE operational_incidents
           SET status = 'RESOLVED',
               resolution_note = 'Tự động đóng khi xe rời khỏi vị trí đỗ sai',
               resolved_at = NOW()
           WHERE incident_type = 'MISPARKED'
             AND slot_id = $1
             AND status IN ('OPEN', 'IN_PROGRESS')
           RETURNING *`,
          [prev.id],
        );
        for (const r of resolved.rows) {
          this.realtime.emitIncidentResolved({
            id: r.id,
            status: r.status,
            resolution_note: r.resolution_note,
            resolution_url: this.storage.toPublicUrl(r.resolution_key),
            resolved_by_user_id: null,
            resolved_at: new Date(r.resolved_at).toISOString(),
          });
        }
      }
    }

    const allSlotsRes = await this.db.query(
      `SELECT slot_code, status, overlap_ratio::float AS overlap_ratio
       FROM parking_slots
       WHERE zone_id = $1
       ORDER BY slot_code ASC`,
      [dto.zone_id],
    );
    const occupiedCount = allSlotsRes.rows.filter(
      (s) => s.status === 'OCCUPIED' || s.status === 'MISPARKED',
    ).length;
    const misparkedCount = allSlotsRes.rows.filter(
      (s) => s.status === 'MISPARKED',
    ).length;
    const capacity = Math.max(1, Number(zone.capacity));
    const occupancyPct = Number(((occupiedCount / capacity) * 100).toFixed(1));
    const isNearlyFull = occupancyPct >= Number(zone.alert_threshold_pct);

    this.realtime.emitZoneSlotsUpdated(dto.zone_id, {
      zone_id: dto.zone_id,
      occupied_count: occupiedCount,
      misparked_count: misparkedCount,
      capacity,
      occupancy_pct: occupancyPct,
      is_nearly_full: isNearlyFull,
      slots: allSlotsRes.rows,
    });

    return {
      updated_count: updatedCount,
      occupancy_pct: occupancyPct,
      created_incidents: createdIncidents,
    };
  }

  async handleCameraHeartbeat(cameraId: string, dto: CameraHeartbeatPayload) {
    const camRes = await this.db.query(
      `SELECT id, code, status FROM cameras WHERE id = $1 LIMIT 1`,
      [cameraId],
    );
    if (camRes.rows.length === 0) {
      throw new NotFoundException({
        code: 'CAMERA_NOT_FOUND',
        message: `Không tìm thấy camera ${cameraId}`,
      });
    }

    const prevCam = camRes.rows[0];
    const reportedAt = dto.reported_at ? new Date(dto.reported_at) : new Date();
    const nextStatus = dto.status === 'OFFLINE' ? 'OFFLINE' : 'ONLINE';

    const updRes = await this.db.query(
      `UPDATE cameras
       SET status = $1,
           fps = $2,
           last_heartbeat_at = $3
       WHERE id = $4
       RETURNING id, code, status, last_heartbeat_at`,
      [nextStatus, dto.fps ?? 0, reportedAt.toISOString(), cameraId],
    );
    const updatedCam = updRes.rows[0];

    let autoResolvedIncident = false;
    if (prevCam.status === 'OFFLINE' && nextStatus === 'ONLINE') {
      const resInc = await this.db.query(
        `UPDATE operational_incidents
         SET status = 'RESOLVED',
             resolution_note = 'Camera đã gửi heartbeat kết nối lại thành công',
             resolved_at = NOW()
         WHERE incident_type = 'CAMERA_OFFLINE'
           AND camera_id = $1
           AND status IN ('OPEN', 'IN_PROGRESS')
         RETURNING *`,
        [cameraId],
      );
      if (resInc.rows.length > 0) {
        autoResolvedIncident = true;
        for (const inc of resInc.rows) {
          this.realtime.emitIncidentResolved({
            id: inc.id,
            status: inc.status,
            resolution_note: inc.resolution_note,
            resolution_url: null,
            resolved_by_user_id: null,
            resolved_at: new Date(inc.resolved_at).toISOString(),
          });
        }
      }
    }

    if (prevCam.status !== nextStatus) {
      this.realtime.emitCameraStatusChanged({
        camera_id: updatedCam.id,
        code: updatedCam.code,
        status: updatedCam.status,
        last_heartbeat_at: new Date(updatedCam.last_heartbeat_at).toISOString(),
      });
    }

    return {
      camera_id: cameraId,
      status: updatedCam.status,
      auto_resolved_incident: autoResolvedIncident,
    };
  }

  async loadPricingRule(
    ruleId: string | null,
    vehicleType: 'CAR' | 'MOTORBIKE',
  ): Promise<PricingRuleRecord | null> {
    if (ruleId) {
      const byId = await this.db.query(
        `SELECT * FROM pricing_rules WHERE id = $1 LIMIT 1`,
        [ruleId],
      );
      if (byId.rows[0]) {
        return byId.rows[0] as PricingRuleRecord;
      }
    }
    const byType = await this.db.query(
      `SELECT * FROM pricing_rules WHERE vehicle_type = $1 AND is_active = TRUE ORDER BY created_at DESC LIMIT 1`,
      [vehicleType],
    );
    return (byType.rows[0] as PricingRuleRecord) || null;
  }
}
