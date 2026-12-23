import {
  Controller,
  Get,
  Logger,
  NotFoundException,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import archiver from 'archiver';
import { Request, Response } from 'express';
import { Roles, SkipEnvelope } from '../common/decorators';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { DatabaseService } from '../infra/database.service';
import { StorageService } from '../infra/storage.service';

@ApiTags('Analytics, Storage Proxy & OCR Feedback Export')
@Controller()
export class AnalyticsController {
  private readonly logger = new Logger(AnalyticsController.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
  ) {}

  @Get('health')
  @ApiOperation({ summary: 'Kiểm tra sức khỏe dịch vụ Backend' })
  getHealth() {
    return {
      service: 'backend',
      status: 'UP',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('storage/*')
  @SkipEnvelope()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Stream trực tiếp ảnh từ MinIO theo object_key (bắt buộc Bearer JWT hoặc ?token=...) để Desktop và Điện thoại LAN không bị lỗi hostname minio:9000',
  })
  async streamStorageObject(@Req() req: Request, @Res() res: Response) {
    const marker = '/storage/';
    const idx = req.path.indexOf(marker);
    const rawKey =
      idx >= 0
        ? decodeURIComponent(req.path.slice(idx + marker.length))
        : (req.params as any)?.[0] || '';

    const cleanKey = this.storage.validateObjectKey(rawKey);
    try {
      const stream = await this.storage.getObjectStream(cleanKey);
      const contentType = cleanKey.endsWith('.png')
        ? 'image/png'
        : 'image/jpeg';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      stream.on('error', () => {
        if (!res.headersSent) {
          res.status(404).end();
        }
      });
      stream.pipe(res);
    } catch {
      throw new NotFoundException({
        code: 'STORAGE_OBJECT_NOT_FOUND',
        message: `Không tìm thấy file ảnh ${cleanKey}`,
      });
    }
  }

  @Get('analytics/overview')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'OPERATOR')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tổng quan số xe đang gửi, tỷ lệ lấp đầy, doanh thu hôm nay và sự cố đang mở' })
  async getOverview() {
    const [sessionsStats, revenueToday, openIncidents, camerasStats, feedbackStats] =
      await Promise.all([
        this.db.query(
          `SELECT COUNT(*) FILTER (WHERE status = 'PARKED')::int AS parked_count,
                  COUNT(*) FILTER (WHERE entry_at >= CURRENT_DATE)::int AS entries_today,
                  COUNT(*) FILTER (WHERE exit_at >= CURRENT_DATE AND status = 'COMPLETED')::int AS exits_today
           FROM parking_sessions`,
        ),
        this.db.query(
          `SELECT COALESCE(SUM(fee_amount), 0)::int AS revenue_today
           FROM parking_sessions
           WHERE status = 'COMPLETED' AND exit_at >= CURRENT_DATE`,
        ),
        this.db.query(
          `SELECT COUNT(*)::int AS open_incidents,
                  COUNT(*) FILTER (WHERE severity IN ('HIGH', 'CRITICAL'))::int AS high_priority_incidents
           FROM operational_incidents
           WHERE status IN ('OPEN', 'IN_PROGRESS')`,
        ),
        this.db.query(
          `SELECT COUNT(*)::int AS total_cameras,
                  COUNT(*) FILTER (WHERE status = 'ONLINE')::int AS online_cameras
           FROM cameras`,
        ),
        this.db.query(
          `SELECT COUNT(*)::int AS total_samples,
                  COUNT(*) FILTER (WHERE is_exported = FALSE)::int AS pending_export_samples
           FROM ocr_feedback_samples`,
        ),
      ]);

    return {
      parked_count: sessionsStats.rows[0]?.parked_count || 0,
      entries_today: sessionsStats.rows[0]?.entries_today || 0,
      exits_today: sessionsStats.rows[0]?.exits_today || 0,
      revenue_today: revenueToday.rows[0]?.revenue_today || 0,
      open_incidents: openIncidents.rows[0]?.open_incidents || 0,
      high_priority_incidents:
        openIncidents.rows[0]?.high_priority_incidents || 0,
      total_cameras: camerasStats.rows[0]?.total_cameras || 0,
      online_cameras: camerasStats.rows[0]?.online_cameras || 0,
      ocr_feedback_total: feedbackStats.rows[0]?.total_samples || 0,
      ocr_feedback_pending_export:
        feedbackStats.rows[0]?.pending_export_samples || 0,
    };
  }

  @Get('analytics/traffic')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'OPERATOR')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Dữ liệu biểu đồ lưu lượng vào/ra theo khung giờ và doanh thu cho Recharts' })
  async getTraffic(@Query('days') daysRaw?: string) {
    const days = Math.min(30, Math.max(1, Number(daysRaw || 7)));

    const hourlyRes = await this.db.query(
      `SELECT EXTRACT(HOUR FROM entry_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::int AS hour_of_day,
              COUNT(*)::int AS entries_count
       FROM parking_sessions
       WHERE entry_at >= NOW() - ($1::text || ' days')::interval
       GROUP BY hour_of_day
       ORDER BY hour_of_day ASC`,
      [days],
    );

    const dailyRevenueRes = await this.db.query(
      `SELECT TO_CHAR(exit_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS day,
              COUNT(*)::int AS completed_sessions,
              COALESCE(SUM(fee_amount), 0)::int AS revenue
       FROM parking_sessions
       WHERE status = 'COMPLETED'
         AND exit_at >= NOW() - ($1::text || ' days')::interval
       GROUP BY day
       ORDER BY day ASC`,
      [days],
    );

    return {
      days,
      hourly_entries: hourlyRes.rows,
      daily_revenue: dailyRevenueRes.rows,
    };
  }

  @Get('ocr-feedback/export')
  @SkipEnvelope()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Đóng gói mẫu ảnh biển số sửa tay (Human-in-the-loop) thành file ZIP (images/ + labels.csv) để retrain trên Colab',
  })
  async exportOcrFeedback(
    @Query('only_unexported') onlyUnexportedRaw: string | undefined,
    @Res() res: Response,
  ) {
    const onlyUnexported =
      onlyUnexportedRaw === 'true' || onlyUnexportedRaw === '1';
    const whereClause = onlyUnexported ? `WHERE is_exported = FALSE` : '';

    const { rows } = await this.db.query(
      `SELECT id, session_id, capture_stage, crop_key, plate_layout,
              predicted_plate, corrected_plate, corrected_normalized,
              original_ocr_conf, created_at
       FROM ocr_feedback_samples
       ${whereClause}
       ORDER BY created_at ASC`,
    );

    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="ocr_feedback_dataset_${stamp}.zip"`,
    );

    const archive = archiver('zip', { zlib: { level: 6 } });
    archive.pipe(res);

    const csvLines = [
      'id,image_file,plate_layout,predicted_plate,corrected_plate,corrected_normalized,original_ocr_conf,capture_stage,created_at',
    ];

    const exportedIds: string[] = [];
    for (const sample of rows) {
      const ext = String(sample.crop_key).endsWith('.png') ? 'png' : 'jpg';
      const imgFilename = `images/${sample.id}.${ext}`;
      const csvEsc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;

      csvLines.push(
        [
          csvEsc(sample.id),
          csvEsc(imgFilename),
          csvEsc(sample.plate_layout),
          csvEsc(sample.predicted_plate),
          csvEsc(sample.corrected_plate),
          csvEsc(sample.corrected_normalized),
          csvEsc(sample.original_ocr_conf ?? ''),
          csvEsc(sample.capture_stage),
          csvEsc(new Date(sample.created_at).toISOString()),
        ].join(','),
      );
      exportedIds.push(sample.id);

      try {
        const imgStream = await this.storage.getObjectStream(sample.crop_key);
        archive.append(imgStream, { name: imgFilename });
      } catch (err: any) {
        this.logger.warn(
          `Skipping missing MinIO object ${sample.crop_key} in export ZIP: ${err?.message}`,
        );
      }
    }

    archive.append(csvLines.join('\n') + '\n', { name: 'labels.csv' });

    if (exportedIds.length > 0) {
      await this.db.query(
        `UPDATE ocr_feedback_samples
         SET is_exported = TRUE, exported_at = NOW()
         WHERE id = ANY($1::uuid[])`,
        [exportedIds],
      );
    }

    await archive.finalize();
  }
}
