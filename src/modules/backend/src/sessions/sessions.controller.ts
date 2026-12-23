import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  Roles,
} from '../common/decorators';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import {
  formatPlateDisplay,
  NORMALIZED_PLATE_REGEX,
  normalizePlateCode,
} from '../common/plate.util';
import { calculateParkingFee } from '../common/pricing.engine';
import { DatabaseService } from '../infra/database.service';
import { StorageService } from '../infra/storage.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { WebhooksService } from '../webhooks/webhooks.service';

@ApiTags('Parking Sessions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('sessions')
export class SessionsController {
  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
    private readonly realtime: RealtimeGateway,
    private readonly webhooksService: WebhooksService,
  ) {}

  @Get()
  @Roles('ADMIN', 'OPERATOR')
  @ApiOperation({ summary: 'Danh sách phiên đỗ xe có lọc theo trạng thái, khu vực và tìm mờ biển số' })
  async listSessions(
    @Query('status') status?: string,
    @Query('plate') plate?: string,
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
      where.push(`status = $${params.length}`);
    }
    if (zoneId) {
      params.push(zoneId);
      where.push(`zone_id = $${params.length}`);
    }
    if (plate && plate.trim()) {
      const norm = normalizePlateCode(plate);
      params.push(norm);
      const pIdx = params.length;
      where.push(
        `(plate_normalized ILIKE '%' || $${pIdx} || '%' OR similarity(plate_normalized, $${pIdx}) >= 0.35)`,
      );
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const countRes = await this.db.query(
      `SELECT COUNT(*)::int AS total FROM parking_sessions ${whereClause}`,
      params,
    );
    const total = countRes.rows[0]?.total || 0;

    params.push(limit, offset);
    const listRes = await this.db.query(
      `SELECT *
       FROM parking_sessions
       ${whereClause}
       ORDER BY entry_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      items: listRes.rows.map((r) => this.webhooksService.enrichSessionUrls(r)),
      __meta: {
        page,
        limit,
        total,
        total_pages: Math.ceil(total / limit),
      },
    };
  }

  @Get('fuzzy-search')
  @Roles('ADMIN', 'OPERATOR')
  @ApiOperation({ summary: 'Truy vấn Top 3 phiên PARKED có độ tương đồng biển số cao nhất qua pg_trgm' })
  async fuzzySearch(@Query('plate') plate: string) {
    const norm = normalizePlateCode(plate || '');
    if (!norm) {
      throw new BadRequestException({
        code: 'EMPTY_PLATE_QUERY',
        message: 'Tham số plate không được để trống',
      });
    }

    const { rows } = await this.db.query(
      `SELECT id AS session_id,
              plate_display,
              plate_normalized,
              vehicle_type,
              is_monthly_pass,
              entry_at,
              entry_panorama_key,
              entry_crop_key,
              ROUND(similarity(plate_normalized, $1)::numeric, 4)::float AS similarity_score
       FROM parking_sessions
       WHERE status = 'PARKED'
       ORDER BY similarity_score DESC, entry_at DESC
       LIMIT 3`,
      [norm],
    );

    return {
      query_normalized: norm,
      candidates: rows.map((r) => ({
        ...r,
        entry_panorama_url: this.storage.toPublicUrl(r.entry_panorama_key),
        entry_crop_url: this.storage.toPublicUrl(r.entry_crop_key),
      })),
    };
  }

  @Get(':id')
  @Roles('ADMIN', 'OPERATOR')
  @ApiOperation({ summary: 'Xem chi tiết 1 phiên đỗ xe' })
  async getSession(@Param('id') id: string) {
    const { rows } = await this.db.query(
      `SELECT s.*,
              z.name AS zone_name,
              mp.owner_name AS monthly_pass_owner
       FROM parking_sessions s
       LEFT JOIN zones z ON z.id = s.zone_id
       LEFT JOIN monthly_passes mp ON mp.id = s.monthly_pass_id
       WHERE s.id = $1
       LIMIT 1`,
      [id],
    );
    if (rows.length === 0) {
      throw new NotFoundException({
        code: 'SESSION_NOT_FOUND',
        message: `Không tìm thấy phiên đỗ xe ${id}`,
      });
    }
    return this.webhooksService.enrichSessionUrls(rows[0]);
  }

  @Patch(':id/correct-plate')
  @Roles('ADMIN', 'OPERATOR')
  @ApiOperation({
    summary:
      'Sửa biển số thủ công -> Copy ảnh crop sang feedback/ trên MinIO & tự động lưu vào ocr_feedback_samples',
  })
  async correctPlate(
    @Param('id') id: string,
    @Body()
    body: {
      corrected_plate: string;
      capture_stage?: 'ENTRY' | 'EXIT';
    },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const norm = normalizePlateCode(body?.corrected_plate || '');
    if (!NORMALIZED_PLATE_REGEX.test(norm)) {
      throw new BadRequestException({
        code: 'INVALID_CORRECTED_PLATE',
        message: 'Biển số sửa tay không đúng cấu trúc biển số Việt Nam hợp lệ',
      });
    }

    const existingRes = await this.db.query(
      `SELECT * FROM parking_sessions WHERE id = $1 LIMIT 1`,
      [id],
    );
    if (existingRes.rows.length === 0) {
      throw new NotFoundException({
        code: 'SESSION_NOT_FOUND',
        message: `Không tìm thấy phiên đỗ ${id}`,
      });
    }
    const session = existingRes.rows[0];
    const stage = body.capture_stage === 'EXIT' ? 'EXIT' : 'ENTRY';
    const display = formatPlateDisplay(body.corrected_plate, session.vehicle_type);

    const sourceCropKey: string =
      stage === 'EXIT' && session.exit_crop_key
        ? session.exit_crop_key
        : session.entry_crop_key;
    const feedbackCropKey = await this.storage.copyToFeedbackPrefix(
      sourceCropKey,
      session.id,
    );

    // Kiểm tra lại vé tháng với biển số vừa sửa tay
    const passRes = await this.db.query(
      `SELECT id
       FROM monthly_passes
       WHERE plate_normalized = $1
         AND status = 'ACTIVE'
         AND NOW() BETWEEN valid_from AND valid_until
       LIMIT 1`,
      [norm],
    );
    const monthlyPassId: string | null = passRes.rows[0]?.id || session.monthly_pass_id;
    const isMonthlyPass = Boolean(monthlyPassId);

    const updRes = await this.db.query(
      `UPDATE parking_sessions
       SET plate_display = $1,
           plate_normalized = $2,
           monthly_pass_id = $3,
           is_monthly_pass = $4,
           fee_amount = CASE WHEN $4 = TRUE THEN 0 ELSE fee_amount END,
           is_manual_corrected = TRUE,
           corrected_by_user_id = $5
       WHERE id = $6
       RETURNING *`,
      [display, norm, monthlyPassId, isMonthlyPass, user.id, id],
    );
    const updated = this.webhooksService.enrichSessionUrls(updRes.rows[0]);

    const predictedPlate =
      stage === 'EXIT' && session.exit_plate_raw
        ? session.exit_plate_raw
        : session.plate_raw;
    const origConf =
      stage === 'EXIT' && session.exit_ocr_conf !== null
        ? session.exit_ocr_conf
        : session.entry_ocr_conf;
    const camId =
      stage === 'EXIT' && session.exit_camera_id
        ? session.exit_camera_id
        : session.entry_camera_id;

    const fbRes = await this.db.query(
      `INSERT INTO ocr_feedback_samples (
         session_id, camera_id, capture_stage, crop_key, plate_layout,
         predicted_plate, corrected_plate, corrected_normalized,
         original_ocr_conf, corrected_by_user_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        session.id,
        camId,
        stage,
        feedbackCropKey,
        session.plate_layout,
        predictedPlate,
        display,
        norm,
        origConf,
        user.id,
      ],
    );

    this.realtime.emitGateSessionUpdated(camId, {
      session_id: updated.id,
      plate_display: updated.plate_display,
      fee_amount: updated.fee_amount,
      status: updated.status,
      barrier_open: false,
    });

    return {
      session: updated,
      feedback_sample: fbRes.rows[0],
    };
  }

  @Post(':id/checkout')
  @Roles('ADMIN', 'OPERATOR')
  @ApiOperation({ summary: 'Xác nhận chốt phiên xe ra cổng (hỗ trợ chốt từ gợi ý Fuzzy Match & mở barrier)' })
  async checkoutSession(
    @Param('id') id: string,
    @Body()
    body: {
      exit_camera_id?: string;
      exit_panorama_key?: string;
      exit_crop_key?: string;
      override_fee_amount?: number;
      incident_id?: string;
      notes?: string;
    },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const existingRes = await this.db.query(
      `SELECT * FROM parking_sessions WHERE id = $1 LIMIT 1`,
      [id],
    );
    if (existingRes.rows.length === 0) {
      throw new NotFoundException({
        code: 'SESSION_NOT_FOUND',
        message: `Không tìm thấy phiên đỗ ${id}`,
      });
    }
    const session = existingRes.rows[0];
    const exitAt = session.exit_at ? new Date(session.exit_at) : new Date();

    let finalFee = Number(session.fee_amount || 0);
    if (
      typeof body?.override_fee_amount === 'number' &&
      body.override_fee_amount >= 0
    ) {
      finalFee = Math.round(body.override_fee_amount);
    } else if (session.status !== 'COMPLETED') {
      const rule = await this.webhooksService.loadPricingRule(
        session.pricing_rule_id,
        session.vehicle_type,
      );
      finalFee = calculateParkingFee({
        entryAt: new Date(session.entry_at),
        exitAt,
        isMonthlyPass: Boolean(session.is_monthly_pass),
        rule,
      }).feeAmount;
    }

    const exitPanoKey = body?.exit_panorama_key
      ? this.storage.validateObjectKey(body.exit_panorama_key)
      : session.exit_panorama_key;
    const exitCropKey = body?.exit_crop_key
      ? this.storage.validateObjectKey(body.exit_crop_key)
      : session.exit_crop_key;
    const exitCamId =
      body?.exit_camera_id || session.exit_camera_id || session.entry_camera_id;

    const updRes = await this.db.query(
      `UPDATE parking_sessions
       SET exit_camera_id = COALESCE($1, exit_camera_id),
           exit_panorama_key = COALESCE($2, exit_panorama_key),
           exit_crop_key = COALESCE($3, exit_crop_key),
           exit_at = COALESCE(exit_at, $4),
           fee_amount = $5,
           checkout_by_user_id = $6,
           notes = COALESCE($7, notes),
           status = 'COMPLETED'
       WHERE id = $8
       RETURNING *`,
      [
        exitCamId,
        exitPanoKey,
        exitCropKey,
        exitAt.toISOString(),
        finalFee,
        user.id,
        body?.notes || null,
        id,
      ],
    );

    const completed = this.webhooksService.enrichSessionUrls(updRes.rows[0]);

    // Tự động đóng sự cố PLATE_MISMATCH liên quan nếu truyền incident_id
    if (body?.incident_id) {
      const incUpd = await this.db.query(
        `UPDATE operational_incidents
         SET status = 'RESOLVED',
             session_id = $1,
             resolved_by_user_id = $2,
             resolution_note = 'Đã đối chiếu và chốt phiên ra cổng tại bàn trực',
             resolved_at = NOW()
         WHERE id = $3 AND status IN ('OPEN', 'IN_PROGRESS')
         RETURNING *`,
        [id, user.id, body.incident_id],
      );
      if (incUpd.rows[0]) {
        this.realtime.emitIncidentResolved({
          id: incUpd.rows[0].id,
          status: 'RESOLVED',
          resolution_note: incUpd.rows[0].resolution_note,
          resolution_url: null,
          resolved_by_user_id: user.id,
          resolved_at: new Date(incUpd.rows[0].resolved_at).toISOString(),
        });
      }
    }

    this.realtime.emitGateSessionUpdated(exitCamId, {
      session_id: completed.id,
      plate_display: completed.plate_display,
      fee_amount: completed.fee_amount,
      status: 'COMPLETED',
      barrier_open: true,
    });

    return completed;
  }
}
