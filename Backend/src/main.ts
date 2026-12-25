import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Logger, ValidationPipe, VersioningType } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import { AppModule } from './app.module';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { InFlightRequestTracker } from './common/shutdown/in-flight-tracker.service';
import { ShutdownService } from './common/shutdown/shutdown.service';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(WINSTON_MODULE_NEST_PROVIDER));
  app.enableVersioning({ type: VersioningType.URI });

  // CORS
  const allowedOrigins = process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : ['http://localhost:3001', 'http://localhost:8081'];

  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    maxAge: 86400,
  });

  // Validation
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  // Logging
  app.useGlobalInterceptors(new LoggingInterceptor());
  app.useGlobalFilters(new AllExceptionsFilter());

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Gist API')
    .setDescription('Anonymous hyperlocal messaging on Stellar')
    .setVersion('1.0')
    .addServer('/v1', 'Version 1')
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('v1/docs', app, document);

  // Issue 99 — graceful shutdown handling.
  const tracker = app.get(InFlightRequestTracker);
  const configService = app.get(ConfigService);
  const shutdownService = new ShutdownService(app, tracker, configService);

  const handle = (signal: NodeJS.Signals): void => {
    void shutdownService.handleSignal(signal);
  };
  process.on('SIGTERM', handle);
  process.on('SIGINT', handle);

  await app.listen(process.env.PORT ?? 3000);
  const logger = new Logger('Bootstrap');
  logger.log(`Gist API running on port ${process.env.PORT ?? 3000}`);
  logger.log(`Swagger docs → http://localhost:${process.env.PORT ?? 3000}/v1/docs`);
  logger.log(
    `Graceful shutdown armed (SHUTDOWN_TIMEOUT_MS=${configService.get<number>('SHUTDOWN_TIMEOUT_MS', 25000)})`,
  );
}

void bootstrap();
