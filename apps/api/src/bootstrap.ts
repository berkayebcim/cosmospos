import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { BRAND } from '@cosmospos/shared';
import type { ApiEnv } from './config/env.js';
import { HttpExceptionFilter } from './common/http-exception.filter.js';
import { requestIdMiddleware } from './common/request-id.middleware.js';
import { APP_VERSION } from './common/version.js';

/** Shared HTTP configuration for main.ts and integration tests. */
export function configureApp(app: INestApplication, env: ApiEnv): void {
  // Behind one load balancer hop, take the client IP from X-Forwarded-For
  // (rate limiting, audit). Never trust the header when directly exposed.
  if (env.TRUST_PROXY) (app as NestExpressApplication).set('trust proxy', 1);
  app.use(requestIdMiddleware);
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: env.CORS_ORIGINS,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Idempotency-Key',
      'X-Request-Id',
      'X-Requested-With',
    ],
    exposedHeaders: ['X-Request-Id'],
    maxAge: 600,
  });
  app.setGlobalPrefix(env.API_GLOBAL_PREFIX);
  app.useGlobalFilters(new HttpExceptionFilter());
  app.enableShutdownHooks();

  if (env.SWAGGER_ENABLED) {
    const config = new DocumentBuilder()
      .setTitle(`${BRAND.productName} API`)
      .setDescription(`${BRAND.category} — ${BRAND.signature}`)
      .setVersion(APP_VERSION)
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup(`${env.API_GLOBAL_PREFIX}/docs`, app, document, {
      jsonDocumentUrl: `${env.API_GLOBAL_PREFIX}/docs/openapi.json`,
    });
  }
}
