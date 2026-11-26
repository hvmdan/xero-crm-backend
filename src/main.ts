import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { validateEnvironment } from './config/env.validation';
import { parseAllowedOrigins } from './common/utils/origins';
import { registerShutdownSignals } from './common/utils/shutdown';

async function bootstrap(): Promise<void> {
  validateEnvironment();
  const app = await NestFactory.create(AppModule, { bufferLogs: false, rawBody: true });
  const config = app.get(ConfigService);

  const trustProxy = (config.get<string>('app.trustProxy') ?? 'false').trim();
  if (trustProxy !== 'false') {
    const parsed = trustProxy === 'true' ? 1 : /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy.split(',').map((value) => value.trim());
    (app.getHttpAdapter().getInstance() as unknown as { set: (name: string, value: unknown) => void }).set('trust proxy', parsed);
  }

  const allowedOrigins = parseAllowedOrigins(config.get<string>('app.frontendUrl'));
  app.use(helmet());
  app.enableCors({
    origin: allowedOrigins.length ? allowedOrigins : false,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'x-webhook-secret',
      'x-webhook-signature',
      'x-webhook-id',
      'x-webhook-timestamp',
      'x-api-key',
    ],
  });

  app.setGlobalPrefix(config.get<string>('app.apiPrefix') ?? 'api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  const swagger = new DocumentBuilder()
    .setTitle(`${config.get<string>('app.name') ?? 'CRM'} API`)
    .setDescription(
      'Multi-tenant CRM API. All responses are wrapped as { success, data, meta?, timestamp, path }. ' +
        'Errors use { success: false, statusCode, message, error, path, timestamp }. ' +
        'Authenticate with a Bearer access token from POST /api/v1/auth/login.',
    )
    .setVersion('1.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'access-token')
    .addApiKey({ type: 'apiKey', name: 'x-api-key', in: 'header' }, 'api-key')
    .addTag('Authentication')
    .addTag('Health')
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, swagger));

  const port = config.get<number>('app.port') ?? 3000;
  await app.listen(port, '0.0.0.0');
  registerShutdownSignals(async () => {
    await app.close();
  });
  // eslint-disable-next-line no-console
  console.log(`CRM API listening on http://0.0.0.0:${port}/api/v1 (docs: /api/docs)`);
}

void bootstrap();
