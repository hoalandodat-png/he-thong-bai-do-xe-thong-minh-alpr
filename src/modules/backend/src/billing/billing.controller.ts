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
import { Roles } from '../common/decorators';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import {
  formatPlateDisplay,
  NORMALIZED_PLATE_REGEX,
  normalizePlateCode,
} from '../common/plate.util';
import { DatabaseService } from '../infra/database.service';

@ApiTags('Monthly Passes & Pricing Rules')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class BillingController {
  constructor(private readonly db: DatabaseService) {}

  @Get('monthly-passes')
  @Roles('ADMIN', 'OPERATOR')
  @ApiOperation({ summary: 'Danh sách và tìm kiếm vé tháng theo biển số, SĐT hoặc trạng thái' })
  async listMonthlyPasses(
    @Query('search') search?: string,
    @Query('status') status?: string,
  ) {
    const where: string[] = [];
    const params: any[] = [];

    if (status) {
      params.push(status.toUpperCase());
      where.push(`mp.status = $${params.length}`);
    }
    if (search && search.trim()) {
      const q = search.trim();
      const norm = normalizePlateCode(q);
      params.push(`%${q}%`, `%${norm}%`);
      where.push(
        `(mp.owner_name ILIKE $${params.length - 1} OR mp.owner_phone ILIKE $${params.length - 1} OR mp.plate_normalized ILIKE $${params.length})`,
      );
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const { rows } = await this.db.query(
      `SELECT mp.*, z.name AS zone_name
       FROM monthly_passes mp
       LEFT JOIN zones z ON z.id = mp.zone_id
       ${whereClause}
       ORDER BY mp.valid_until DESC`,
      params,
    );
    return rows;
  }

  @Post('monthly-passes')
  @Roles('ADMIN', 'OPERATOR')
  @ApiOperation({ summary: 'Đăng ký vé tháng mới (tự động chuẩn hóa plate_normalized)' })
  async createMonthlyPass(
    @Body()
    body: {
      plate_display: string;
      vehicle_type: 'CAR' | 'MOTORBIKE';
      owner_name: string;
      owner_phone?: string;
      zone_id?: string | null;
      valid_from: string;
      valid_until: string;
    },
  ) {
    const norm = normalizePlateCode(body?.plate_display || '');
    if (!NORMALIZED_PLATE_REGEX.test(norm)) {
      throw new BadRequestException({
        code: 'INVALID_PLATE',
        message: 'Biển số đăng ký vé tháng không hợp lệ',
      });
    }
    if (!body?.owner_name?.trim()) {
      throw new BadRequestException({
        code: 'MISSING_OWNER_NAME',
        message: 'Tên chủ xe là bắt buộc',
      });
    }

    const validFrom = new Date(body.valid_from);
    const validUntil = new Date(body.valid_until);
    if (
      Number.isNaN(validFrom.getTime()) ||
      Number.isNaN(validUntil.getTime()) ||
      validUntil <= validFrom
    ) {
      throw new BadRequestException({
        code: 'INVALID_VALIDITY_RANGE',
        message: 'valid_until phải lớn hơn valid_from',
      });
    }

    const display = formatPlateDisplay(body.plate_display, body.vehicle_type);
    const { rows } = await this.db.query(
      `INSERT INTO monthly_passes (
         plate_display, plate_normalized, vehicle_type,
         owner_name, owner_phone, zone_id, valid_from, valid_until, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ACTIVE')
       RETURNING *`,
      [
        display,
        norm,
        body.vehicle_type || 'CAR',
        body.owner_name.trim(),
        body.owner_phone?.trim() || null,
        body.zone_id || null,
        validFrom.toISOString(),
        validUntil.toISOString(),
      ],
    );
    return rows[0];
  }

  @Patch('monthly-passes/:id')
  @Roles('ADMIN', 'OPERATOR')
  @ApiOperation({ summary: 'Gia hạn hoặc cập nhật trạng thái vé tháng' })
  async updateMonthlyPass(
    @Param('id') id: string,
    @Body()
    body: {
      owner_name?: string;
      owner_phone?: string;
      valid_until?: string;
      status?: 'ACTIVE' | 'EXPIRED' | 'SUSPENDED';
    },
  ) {
    const { rows } = await this.db.query(
      `UPDATE monthly_passes
       SET owner_name = COALESCE($1, owner_name),
           owner_phone = COALESCE($2, owner_phone),
           valid_until = COALESCE($3::timestamptz, valid_until),
           status = COALESCE($4, status)
       WHERE id = $5
       RETURNING *`,
      [
        body.owner_name?.trim() || null,
        body.owner_phone?.trim() || null,
        body.valid_until ? new Date(body.valid_until).toISOString() : null,
        body.status || null,
        id,
      ],
    );
    if (rows.length === 0) {
      throw new NotFoundException({
        code: 'MONTHLY_PASS_NOT_FOUND',
        message: `Không tìm thấy vé tháng ${id}`,
      });
    }
    return rows[0];
  }

  @Get('pricing-rules')
  @Roles('ADMIN', 'OPERATOR')
  @ApiOperation({ summary: 'Danh sách biểu phí hiện hành' })
  async listPricingRules() {
    const { rows } = await this.db.query(
      `SELECT * FROM pricing_rules ORDER BY vehicle_type ASC, created_at DESC`,
    );
    return rows;
  }

  @Patch('pricing-rules/:id')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Cập nhật biểu phí (chỉ dành cho ADMIN)' })
  async updatePricingRule(
    @Param('id') id: string,
    @Body()
    body: {
      name?: string;
      billing_mode?: 'PER_BLOCK' | 'FLAT_TURN' | 'DAY_NIGHT';
      free_minutes?: number;
      first_block_minutes?: number;
      first_block_fee?: number;
      next_block_minutes?: number;
      next_block_fee?: number;
      night_surcharge?: number;
      daily_cap_fee?: number | null;
      is_active?: boolean;
    },
  ) {
    const { rows } = await this.db.query(
      `UPDATE pricing_rules
       SET name = COALESCE($1, name),
           billing_mode = COALESCE($2, billing_mode),
           free_minutes = COALESCE($3, free_minutes),
           first_block_minutes = COALESCE($4, first_block_minutes),
           first_block_fee = COALESCE($5, first_block_fee),
           next_block_minutes = COALESCE($6, next_block_minutes),
           next_block_fee = COALESCE($7, next_block_fee),
           night_surcharge = COALESCE($8, night_surcharge),
           daily_cap_fee = CASE WHEN $9::boolean THEN $10::int ELSE daily_cap_fee END,
           is_active = COALESCE($11, is_active)
       WHERE id = $12
       RETURNING *`,
      [
        body.name ?? null,
        body.billing_mode ?? null,
        body.free_minutes ?? null,
        body.first_block_minutes ?? null,
        body.first_block_fee ?? null,
        body.next_block_minutes ?? null,
        body.next_block_fee ?? null,
        body.night_surcharge ?? null,
        Object.prototype.hasOwnProperty.call(body, 'daily_cap_fee'),
        body.daily_cap_fee ?? null,
        body.is_active ?? null,
        id,
      ],
    );
    if (rows.length === 0) {
      throw new NotFoundException({
        code: 'PRICING_RULE_NOT_FOUND',
        message: `Không tìm thấy biểu phí ${id}`,
      });
    }
    return rows[0];
  }
}
