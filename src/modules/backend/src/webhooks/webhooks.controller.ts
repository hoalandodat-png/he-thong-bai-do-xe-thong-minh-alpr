import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { InternalApiKeyGuard } from '../common/guards/internal-api-key.guard';
import {
  AlprGateWebhookPayload,
  CameraHeartbeatPayload,
  SlotsStatusWebhookPayload,
  WebhooksService,
} from './webhooks.service';

@ApiTags('AI Internal Webhooks')
@ApiHeader({
  name: 'X-Internal-API-Key',
  required: true,
  description: 'Khóa bảo mật nội bộ giữa ai-service và backend',
})
@UseGuards(InternalApiKeyGuard)
@Controller()
export class WebhooksController {
  constructor(private readonly webhooksService: WebhooksService) {}

  @Post('alpr/entry')
  @ApiOperation({ summary: 'AI Service đẩy sự kiện xe vào cổng (kèm chống trùng 15s tầng DB)' })
  handleEntry(@Body() body: AlprGateWebhookPayload) {
    return this.webhooksService.handleGateEntry(body);
  }

  @Post('alpr/exit')
  @ApiOperation({ summary: 'AI Service đẩy sự kiện xe ra cổng (tính phí hoặc trả Top 3 Fuzzy Match)' })
  handleExit(@Body() body: AlprGateWebhookPayload) {
    return this.webhooksService.handleGateExit(body);
  }

  @Post('vision/slots-status')
  @ApiOperation({ summary: 'AI Service cập nhật trạng thái đa giác ô đỗ từ camera toàn cảnh' })
  handleSlotsStatus(@Body() body: SlotsStatusWebhookPayload) {
    return this.webhooksService.handleSlotsStatus(body);
  }

  @Post('cameras/:id/heartbeat')
  @ApiOperation({ summary: 'AI Service gửi heartbeat định kỳ 30s cho worker camera RTSP' })
  handleHeartbeat(
    @Param('id') cameraId: string,
    @Body() body: CameraHeartbeatPayload,
  ) {
    return this.webhooksService.handleCameraHeartbeat(cameraId, body);
  }
}
