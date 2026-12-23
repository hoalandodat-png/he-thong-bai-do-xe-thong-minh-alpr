import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { DatabaseService } from '../infra/database.service';
import { StorageService } from '../infra/storage.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

@Injectable()
export class OpsCronService {
  private readonly logger = new Logger(OpsCronService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
    private readonly realtime: RealtimeGateway,
  ) {}

  /**
   * Chạy định kỳ mỗi 30 giây:
   * 1. Phát hiện camera mất heartbeat quá CAMERA_OFFLINE_THRESHOLD_SEC (90 giây) -> báo CAMERA_OFFLINE.
   * 2. Phát hiện xe đỗ quá thời gian quy định của khu vực (overstay_hours) -> báo OVERSTAY.
   */
  @Interval(30_000)
  async runOperationalChecks(): Promise<{
    offlineCamerasDetected: number;
    overstaySessionsDetected: number;
  }> {
    let offlineCamerasDetected = 0;
    let overstaySessionsDetected = 0;

    try {
      offlineCamerasDetected = await this.checkCameraOffline();
      overstaySessionsDetected = await this.checkOverstaySessions();
    } catch (err: any) {
      this.logger.warn(`Operational cron check skipped: ${err?.message}`);
    }

    return { offlineCamerasDetected, overstaySessionsDetected };
  }

  async checkCameraOffline(): Promise<number> {
    const thresholdSec = Math.max(
      30,
      Number(process.env.CAMERA_OFFLINE_THRESHOLD_SEC || 90),
    );

    const staleRes = await this.db.query(
      `UPDATE cameras
       SET status = 'OFFLINE'
       WHERE status = 'ONLINE'
         AND last_heartbeat_at IS NOT NULL
         AND last_heartbeat_at < (NOW() - ($1::text || ' seconds')::interval)
       RETURNING id, code, name, zone_id, last_heartbeat_at`,
      [thresholdSec],
    );

    for (const cam of staleRes.rows) {
      this.realtime.emitCameraStatusChanged({
        camera_id: cam.id,
        code: cam.code,
        status: 'OFFLINE',
        last_heartbeat_at: cam.last_heartbeat_at
          ? new Date(cam.last_heartbeat_at).toISOString()
          : null,
      });

      const existing = await this.db.query(
        `SELECT id FROM operational_incidents
         WHERE incident_type = 'CAMERA_OFFLINE'
           AND camera_id = $1
           AND status IN ('OPEN', 'IN_PROGRESS')
         LIMIT 1`,
        [cam.id],
      );
      if (existing.rows.length === 0) {
        const incRes = await this.db.query(
          `INSERT INTO operational_incidents (
             incident_type, severity, status, zone_id, camera_id, title, description, metadata
           )
           VALUES (
             'CAMERA_OFFLINE', 'CRITICAL', 'OPEN', $1, $2, $3, $4, $5::jsonb
           )
           RETURNING *`,
          [
            cam.zone_id,
            cam.id,
            `Mất kết nối luồng camera ${cam.code}`,
            `Camera "${cam.name}" không gửi tín hiệu heartbeat quá ${thresholdSec} giây.`,
            JSON.stringify({ threshold_sec: thresholdSec, camera_code: cam.code }),
          ],
        );
        const inc = incRes.rows[0];
        this.realtime.emitIncidentCreated({
          id: inc.id,
          incident_type: inc.incident_type,
          severity: inc.severity,
          status: inc.status,
          zone_id: inc.zone_id,
          camera_id: inc.camera_id,
          slot_id: null,
          session_id: null,
          title: inc.title,
          description: inc.description,
          evidence_url: null,
          created_at: new Date(inc.created_at).toISOString(),
        });
      }
    }

    return staleRes.rows.length;
  }

  async checkOverstaySessions(): Promise<number> {
    const { rows } = await this.db.query(
      `SELECT s.id, s.plate_display, s.zone_id, s.entry_at, s.entry_panorama_key,
              COALESCE(z.overstay_hours, 24) AS overstay_hours
       FROM parking_sessions s
       LEFT JOIN zones z ON z.id = s.zone_id
       WHERE s.status = 'PARKED'
         AND s.entry_at < (NOW() - (COALESCE(z.overstay_hours, 24)::text || ' hours')::interval)
         AND NOT EXISTS (
           SELECT 1 FROM operational_incidents i
           WHERE i.incident_type = 'OVERSTAY'
             AND i.session_id = s.id
             AND i.status IN ('OPEN', 'IN_PROGRESS')
         )`,
    );

    for (const s of rows) {
      const incRes = await this.db.query(
        `INSERT INTO operational_incidents (
           incident_type, severity, status, zone_id, session_id,
           title, description, evidence_key, metadata
         )
         VALUES (
           'OVERSTAY', 'MEDIUM', 'OPEN', $1, $2, $3, $4, $5, $6::jsonb
         )
         RETURNING *`,
        [
          s.zone_id,
          s.id,
          `Xe gửi quá hạn (${s.overstay_hours}h): ${s.plate_display}`,
          `Phiên gửi xe của biển số ${s.plate_display} đã vượt ngưỡng ${s.overstay_hours} giờ.`,
          s.entry_panorama_key,
          JSON.stringify({
            plate_display: s.plate_display,
            entry_at: s.entry_at,
            overstay_hours: s.overstay_hours,
          }),
        ],
      );
      const inc = incRes.rows[0];
      this.realtime.emitIncidentCreated({
        id: inc.id,
        incident_type: inc.incident_type,
        severity: inc.severity,
        status: inc.status,
        zone_id: inc.zone_id,
        camera_id: null,
        slot_id: null,
        session_id: inc.session_id,
        title: inc.title,
        description: inc.description,
        evidence_url: this.storage.toPublicUrl(inc.evidence_key),
        created_at: new Date(inc.created_at).toISOString(),
      });
    }

    return rows.length;
  }
}
