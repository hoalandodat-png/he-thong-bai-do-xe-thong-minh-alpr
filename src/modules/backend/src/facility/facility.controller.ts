import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Logger,
  NotFoundException,
  Param,
  Put,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { timingSafeEqual } from 'crypto';
import { Request } from 'express';
import { Roles } from '../common/decorators';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { DatabaseService } from '../infra/database.service';
import { StorageService } from '../infra/storage.service';

@ApiTags('Facility (Zones, Cameras, Slots)')
@Controller()
export class FacilityController {
  private readonly logger = new Logger(FacilityController.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
    private readonly jwtService: JwtService,
  ) {}

  @Get('zones')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'OPERATOR', 'GUARD')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Danh sách khu vực kèm số lượng xe đang đỗ và tỷ lệ lấp đầy' })
  async listZones() {
    const { rows } = await this.db.query(
      `SELECT z.*,
              COALESCE(slot_stats.occupied_slots, 0)::int AS slot_occupied_count,
              COALESCE(slot_stats.misparked_slots, 0)::int AS misparked_count,
              COALESCE(sess_stats.parked_sessions, 0)::int AS parked_sessions_count
       FROM zones z
       LEFT JOIN (
         SELECT zone_id,
                COUNT(*) FILTER (WHERE status IN ('OCCUPIED', 'MISPARKED')) AS occupied_slots,
                COUNT(*) FILTER (WHERE status = 'MISPARKED') AS misparked_slots
         FROM parking_slots
         GROUP BY zone_id
       ) slot_stats ON slot_stats.zone_id = z.id
       LEFT JOIN (
         SELECT zone_id, COUNT(*) AS parked_sessions
         FROM parking_sessions
         WHERE status = 'PARKED'
         GROUP BY zone_id
       ) sess_stats ON sess_stats.zone_id = z.id
       ORDER BY z.code ASC`,
    );

    return rows.map((z) => {
      const occupiedCount = Math.max(
        Number(z.slot_occupied_count || 0),
        Number(z.parked_sessions_count || 0),
      );
      const capacity = Math.max(1, Number(z.capacity));
      const occupancyPct = Number(
        Math.min(100, (occupiedCount / capacity) * 100).toFixed(1),
      );
      return {
        ...z,
        occupied_count: occupiedCount,
        occupancy_pct: occupancyPct,
        is_nearly_full: occupancyPct >= Number(z.alert_threshold_pct),
      };
    });
  }

  @Get('zones/:id/slots')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'OPERATOR', 'GUARD')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy toàn bộ ô đỗ kèm polygon_coords và trạng thái để vẽ sơ đồ bãi xe' })
  async getZoneSlots(@Param('id') zoneId: string) {
    const zoneRes = await this.db.query(
      `SELECT * FROM zones WHERE id = $1 LIMIT 1`,
      [zoneId],
    );
    if (zoneRes.rows.length === 0) {
      throw new NotFoundException({
        code: 'ZONE_NOT_FOUND',
        message: `Không tìm thấy khu vực ${zoneId}`,
      });
    }

    const slotsRes = await this.db.query(
      `SELECT id, zone_id, camera_id, slot_code, vehicle_type, polygon_coords,
              status, overlap_ratio::float AS overlap_ratio, last_changed_at
       FROM parking_slots
       WHERE zone_id = $1
       ORDER BY slot_code ASC`,
      [zoneId],
    );

    return {
      zone: zoneRes.rows[0],
      slots: slotsRes.rows,
    };
  }

  @Put('cameras/:id/slots-polygons')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lưu cấu hình tọa độ đa giác polygon_coords cho các ô đỗ thuộc camera toàn cảnh' })
  async saveCameraSlotsPolygons(
    @Param('id') cameraId: string,
    @Body()
    body: {
      reference_image_key?: string;
      slots: Array<{
        slot_code: string;
        vehicle_type?: 'CAR' | 'MOTORBIKE';
        polygon_coords: number[][];
      }>;
    },
  ) {
    if (!Array.isArray(body?.slots) || body.slots.length === 0) {
      throw new BadRequestException({
        code: 'EMPTY_SLOTS_LIST',
        message: 'Danh sách slots không được rỗng',
      });
    }

    const camRes = await this.db.query(
      `SELECT id, zone_id FROM cameras WHERE id = $1 LIMIT 1`,
      [cameraId],
    );
    if (camRes.rows.length === 0) {
      throw new NotFoundException({
        code: 'CAMERA_NOT_FOUND',
        message: `Không tìm thấy camera ${cameraId}`,
      });
    }
    const cam = camRes.rows[0];
    if (!cam.zone_id) {
      throw new BadRequestException({
        code: 'CAMERA_MISSING_ZONE',
        message: 'Camera chưa được gắn vào khu vực (zone_id)',
      });
    }

    if (body.reference_image_key) {
      const cleanRef = this.storage.validateObjectKey(body.reference_image_key);
      await this.db.query(
        `UPDATE cameras SET reference_image_key = $1 WHERE id = $2`,
        [cleanRef, cameraId],
      );
    }

    const savedSlots = await this.db.withTransaction(async (client) => {
      const out: any[] = [];
      for (const s of body.slots) {
        if (!Array.isArray(s.polygon_coords) || s.polygon_coords.length < 3) {
          throw new BadRequestException({
            code: 'INVALID_POLYGON',
            message: `Ô ${s.slot_code} phải có ít nhất 3 đỉnh đa giác`,
          });
        }
        const upRes = await client.query(
          `INSERT INTO parking_slots (zone_id, camera_id, slot_code, vehicle_type, polygon_coords)
           VALUES ($1, $2, $3, $4, $5::jsonb)
           ON CONFLICT (slot_code) DO UPDATE
             SET zone_id = EXCLUDED.zone_id,
                 camera_id = EXCLUDED.camera_id,
                 vehicle_type = EXCLUDED.vehicle_type,
                 polygon_coords = EXCLUDED.polygon_coords
           RETURNING *`,
          [
            cam.zone_id,
            cameraId,
            s.slot_code.trim(),
            s.vehicle_type || 'CAR',
            JSON.stringify(s.polygon_coords),
          ],
        );
        out.push(upRes.rows[0]);
      }
      return out;
    });

    // Thông báo cập nhật nóng (best-effort) sang ai-service nếu đang chạy stream
    const aiUrl = process.env.AI_SERVICE_INTERNAL_URL || 'http://ai-service:8000';
    try {
      await fetch(`${aiUrl}/stream/${cameraId}/slots`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slots: body.slots.map((s) => ({
            slot_code: s.slot_code.trim(),
            polygon_coords: s.polygon_coords,
          })),
        }),
        signal: AbortSignal.timeout(2000),
      });
    } catch (err: any) {
      this.logger.debug(
        `AI Service stream hot-reload skipped for camera ${cameraId}: ${err?.message}`,
      );
    }

    return {
      camera_id: cameraId,
      zone_id: cam.zone_id,
      saved_count: savedSlots.length,
      slots: savedSlots,
    };
  }

  @Get('cameras')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Danh sách camera (hỗ trợ cả Bearer JWT cho UI lẫn X-Internal-API-Key cho ai-service)' })
  async listCameras(@Req() req: Request) {
    await this.assertJwtOrInternalKey(req);

    const { rows } = await this.db.query(
      `SELECT c.*, z.name AS zone_name, z.code AS zone_code
       FROM cameras c
       LEFT JOIN zones z ON z.id = c.zone_id
       ORDER BY c.code ASC`,
    );

    return rows.map((c) => ({
      ...c,
      reference_image_url: this.storage.toPublicUrl(c.reference_image_key),
    }));
  }

  private async assertJwtOrInternalKey(req: Request): Promise<void> {
    const internalKey = req.headers['x-internal-api-key'];
    const expectedKey =
      process.env.INTERNAL_API_KEY || 'alpr_internal_secret_key_change_me_2026';

    if (typeof internalKey === 'string' && internalKey.length >= 16) {
      const a = Buffer.from(internalKey, 'utf8');
      const b = Buffer.from(expectedKey, 'utf8');
      if (a.length === b.length && timingSafeEqual(a, b)) {
        return;
      }
    }

    const authHeader = req.headers['authorization'];
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        await this.jwtService.verifyAsync(authHeader.slice(7).trim(), {
          secret:
            process.env.JWT_SECRET ||
            'alpr_jwt_secret_key_change_me_in_production_2026',
        });
        return;
      } catch {
        // fallthrough to throw
      }
    }

    throw new UnauthorizedException({
      code: 'UNAUTHORIZED',
      message: 'Yêu cầu Bearer JWT hoặc X-Internal-API-Key hợp lệ',
    });
  }
}
