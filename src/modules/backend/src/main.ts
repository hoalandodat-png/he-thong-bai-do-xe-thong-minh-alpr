import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule);

  app.enableCors({
    origin: true,
    credentials: true,
  });

  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: false,
    }),
  );

  const swaggerCfg = new DocumentBuilder()
    .setTitle('Smart Parking ALPR & Operations API')
    .setDescription(
      'Hệ thống Backend NestJS quản lý vào/ra biển số VN, pg_trgm Fuzzy Match, Sơ đồ ô đỗ Polygon, Sự cố & Mobile PWA',
    )
    .setVersion('1.0.0')
    .addBearerAuth()
    .addApiKey(
      { type: 'apiKey', in: 'header', name: 'X-Internal-API-Key' },
      'internal-api-key',
    )
    .build();
  const document = SwaggerModule.createDocument(app, swaggerCfg);
  SwaggerModule.setup('api/docs', app, document);

  const port = Number(process.env.PORT || process.env.BACKEND_PORT || 4000);
  await app.listen(port, '0.0.0.0');
  logger.log(`Backend API running on http://0.0.0.0:${port}/api/v1`);
  logger.log(`Swagger UI available at http://0.0.0.0:${port}/api/docs`);
}

bootstrap();
