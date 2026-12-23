import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Logger,
  NotFoundException,
  Param,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  Roles,
} from '../common/decorators';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { normalizePlateCode } from '../common/plate.util';
import { DatabaseService } from '../infra/database.service';
import { StorageService } from '../infra/storage.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { WebhooksService } from '../webhooks/webhooks.service';

@ApiTags('Operational Incidents & Mobile Patrol PWA')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class OpsController {
  private readonly logger = new Logger(OpsController.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
    private readonly realtime: RealtimeGateway,
    private readonly webhooksService: WebhooksService,
  ) {}

  @Get('incidents')
  @Roles('ADMIN', 'OPERATOR', 'GUARD')
  @ApiOperation({ summary: 'Danh sách sự cố vận hành kèm ảnh bằng chứng & ảnh xử lý' })
  async listIncidents(
    @Query('status') status?: string,
    @Query('incident_type') incidentType?: string,
    @Query('zone_id') zoneId?: string,
    @Query('page') pageRaw?: string,
    @Query('limit') limitRaw?: string,
  ) {
    const page = Math.max(1, Number(pageRaw || 1));
    const limit = Math.min(100, Math.max(1, Number(limitRaw || 20)));
    const offset = (page - 1) * limit;

    const where: string[] = [];
    const params: any[] = [];

    if (status) {
      params.push(status.toUpperCase());
      where.push(`i.status = $${params.length}`);
    }
    if (incidentType) {
      params.push(incidentType.toUpperCase());
      where.push(`i.incident_type = $${params.length}`);
    }
    if (zoneId) {
      params.push(zoneId);
      where.push(`i.zone_id = $${params.length}`);
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const countRes = await this.db.query(
      `SELECT COUNT(*)::int AS total FROM operational_incidents i ${whereClause}`,
      params,
    );
    const total = countRes.rows[0]?.total || 0;

    params.push(limit, offset);
    const { rows } = await this.db.query(
      `SELECT i.*,
              z.name AS zone_name,
              c.name AS camera_name,
              ps.slot_code
       FROM operational_incidents i
       LEFT JOIN zones z ON z.id = i.zone_id
       LEFT JOIN cameras c ON c.id = i.camera_id
       LEFT JOIN parking_slots ps ON ps.id = i.slot_id
       ${whereClause}
       ORDER BY i.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      items: rows.map((r) => ({
        ...r,
        evidence_url: this.storage.toPublicUrl(r.evidence_key),
        resolution_url: this.storage.toPublicUrl(r.resolution_key),
      })),
      __meta: {
        page,
        limit,
        total,
        total_pages: Math.ceil(total / limit),
      },
    };
  }

  @Post('patrol/lookup-plate')
  @Roles('ADMIN', 'OPERATOR', 'GUARD')
  @UseInterceptors(FileInterceptor('image'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary:
      'Bảo vệ tuần tra chụp ảnh biển số trên điện thoại (capture="environment") hoặc nhập mã biển số để tra cứu tức thì',
  })
  async patrolLookupPlate(
    @UploadedFile() file?: Express.Multer.File,
    @Body('plate') bodyPlate?: string,
    @Query('plate') queryPlate?: string,
  ) {
    let plateNormalized = normalizePlateCode(bodyPlate || queryPlate || '');
    let aiDetection: Record<string, any> | null = null;

    if (file && file.buffer && file.buffer.length > 0) {
      const aiUrl =
        process.env.AI_SERVICE_INTERNAL_URL || 'http://ai-service:8000';
      const form = new FormData();
      const blob = new Blob([new Uint8Array(file.buffer)], {
        type: file.mimetype || 'image/jpeg',
      });
      form.append('image', blob, file.originalname || 'patrol_capture.jpg');

      try {
        const resp = await fetch(`${aiUrl}/predict/image`, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(8000),
        });
        if (resp.ok) {
          const json: any = await resp.json();
          const first = json?.data?.detections?.[0];
          if (first) {
            aiDetection = first;
            plateNormalized = first.plate_normalized;
          }
        } else {
          this.logger.warn(`AI Service /predict/image returned ${resp.status}`);
        }
      } catch (err: any) {
        this.logger.error(`Failed calling AI Service /predict/image: ${err?.message}`);
        if (!plateNormalized) {
          throw new BadRequestException({
            code: 'AI_SERVICE_UNREACHABLE',
            message:
              'Không thể kết nối AI Service để đọc ảnh; vui lòng nhập biển số tay để tra cứu.',
          });
        }
      }
    }

    if (!plateNormalized) {
      return {
        recognized: false,
        plate_normalized: null,
        ai_detection: null,
        active_session: null,
        fuzzy_sessions: [],
        monthly_pass: null,
        open_incidents: [],
      };
    }

    const exactSessionRes = await this.db.query(
      `SELECT *
       FROM parking_sessions
       WHERE status = 'PARKED' AND plate_normalized = $1
       ORDER BY entry_at DESC
       LIMIT 1`,
      [plateNormalized],
    );

    const fuzzyRes =
      exactSessionRes.rows.length > 0
        ? { rows: [] }
        : await this.db.query(
            `SELECT id, plate_display, plate_normalized, vehicle_type, entry_at,
                    entry_panorama_key, entry_crop_key,
                    ROUND(similarity(plate_normalized, $1)::numeric, 4)::float AS similarity_score
             FROM parking_sessions
             WHERE status = 'PARKED' AND similarity(plate_normalized, $1) >= 0.35
             ORDER BY similarity_score DESC
             LIMIT 3`,
            [plateNormalized],
          );

    const passRes = await this.db.query(
      `SELECT *
       FROM monthly_passes
       WHERE plate_normalized = $1
       ORDER BY valid_until DESC
       LIMIT 1`,
      [plateNormalized],
    );

    const activeSession = exactSessionRes.rows[0]
      ? this.webhooksService.enrichSessionUrls(exactSessionRes.rows[0])
      : null;

    const incRes = activeSession
      ? await this.db.query(
          `SELECT * FROM operational_incidents
           WHERE session_id = $1 AND status IN ('OPEN', 'IN_PROGRESS')
           ORDER BY created_at DESC`,
          [activeSession.id],
        )
      : { rows: [] };

    return {
      recognized: true,
      plate_normalized: plateNormalized,
      ai_detection: aiDetection,
      active_session: activeSession,
      fuzzy_sessions: fuzzyRes.rows.map((r) =>
        this.webhooksService.enrichSessionUrls(r),
      ),
      monthly_pass: passRes.rows[0] || null,
      open_incidents: incRes.rows,
    };
  }

  @Post('incidents/:id/resolve')
  @Roles('ADMIN', 'OPERATOR', 'GUARD')
  @UseInterceptors(FileInterceptor('image'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary:
      'Bảo vệ hoặc nhân viên chụp ảnh hiện trường sau xử lý và đóng sự cố (cập nhật real-time lên ops:alerts)',
  })
  async resolveIncident(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file?: Express.Multer.File,
    @Body('resolution_note') resolutionNote?: string,
    @Body('status') nextStatusRaw?: string,
  ) {
    const existing = await this.db.query(
      `SELECT * FROM operational_incidents WHERE id = $1 LIMIT 1`,
      [id],
    );
    if (existing.rows.length === 0) {
      throw new NotFoundException({
        code: 'INCIDENT_NOT_FOUND',
        message: `Không tìm thấy sự cố ${id}`,
      });
    }

    let resolutionKey: string | null = existing.rows[0].resolution_key || null;
    if (file && file.buffer && file.buffer.length > 0) {
      const dateStr = new Date().toISOString().slice(0, 10);
      const ext = (file.mimetype || '').includes('png') ? 'png' : 'jpg';
      const safeId = id.replace(/[^a-zA-Z0-9-]/g, '');
      const objKey = `incidents/resolutions/${dateStr}/inc_${safeId}_${Date.now()}.${ext}`;
      resolutionKey = await this.storage.putObject(
        objKey,
        file.buffer,
        file.mimetype || 'image/jpeg',
      );
    }

    const nextStatus =
      nextStatusRaw === 'DISMISSED' ? 'DISMISSED' : 'RESOLVED';

    const updRes = await this.db.query(
      `UPDATE operational_incidents
       SET status = $1,
           resolution_key = COALESCE($2, resolution_key),
           resolution_note = COALESCE($3, resolution_note),
           resolved_by_user_id = $4,
           resolved_at = NOW()
       WHERE id = $5
       RETURNING *`,
      [
        nextStatus,
        resolutionKey,
        resolutionNote?.trim() || 'Đã xử lý tại hiện trường',
        user.id,
        id,
      ],
    );

    const resolved = updRes.rows[0];
    const resolutionUrl = this.storage.toPublicUrl(resolved.resolution_key);

    this.realtime.emitIncidentResolved({
      id: resolved.id,
      status: resolved.status,
      resolution_note: resolved.resolution_note,
      resolution_url: resolutionUrl,
      resolved_by_user_id: user.id,
      resolved_at: new Date(resolved.resolved_at).toISOString(),
    });

    return {
      ...resolved,
      evidence_url: this.storage.toPublicUrl(resolved.evidence_key),
      resolution_url: resolutionUrl,
    };
  }
}
