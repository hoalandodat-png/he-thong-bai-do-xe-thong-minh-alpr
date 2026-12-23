import { Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';
import { AnalyticsController } from './analytics/analytics.controller';
import { AuthController } from './auth/auth.controller';
import { BillingController } from './billing/billing.controller';
import { InternalApiKeyGuard } from './common/guards/internal-api-key.guard';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { GlobalHttpExceptionFilter } from './common/http-exception.filter';
import { ResponseEnvelopeInterceptor } from './common/response.interceptor';
import { FacilityController } from './facility/facility.controller';
import { DatabaseService } from './infra/database.service';
import { StorageService } from './infra/storage.service';
import { OpsCronService } from './ops/ops-cron.service';
import { OpsController } from './ops/ops.controller';
import { RealtimeGateway } from './realtime/realtime.gateway';
import { SessionsController } from './sessions/sessions.controller';
import { WebhooksController } from './webhooks/webhooks.controller';
import { WebhooksService } from './webhooks/webhooks.service';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    JwtModule.register({
      global: true,
      secret:
        process.env.JWT_SECRET ||
        'alpr_jwt_secret_key_change_me_in_production_2026',
      signOptions: {
        expiresIn: (process.env.JWT_EXPIRES_IN || '12h') as any,
      },
    }),
  ],
  controllers: [
    AuthController,
    WebhooksController,
    SessionsController,
    FacilityController,
    BillingController,
    OpsController,
    AnalyticsController,
  ],
  providers: [
    DatabaseService,
    StorageService,
    RealtimeGateway,
    WebhooksService,
    OpsCronService,
    InternalApiKeyGuard,
    JwtAuthGuard,
    RolesGuard,
    {
      provide: APP_INTERCEPTOR,
      useClass: ResponseEnvelopeInterceptor,
    },
    {
      provide: APP_FILTER,
      useClass: GlobalHttpExceptionFilter,
    },
  ],
})
export class AppModule {}
