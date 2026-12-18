import type { PrismaClient } from '@prisma/client';
import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import { loadEnv, type AppEnv } from './config/env.js';
import { getPrismaClient } from './db/prisma.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createHostResolverMiddleware } from './middleware/hostResolver.js';
import { createSecurityMiddleware } from './middleware/security.js';
import { EmailService, type EmailTransport } from './modules/email/email.service.js';
import {
  WhatsappService,
  type WhatsappTransport,
} from './modules/whatsapp/whatsapp.service.js';
import type { DnsResolver } from './modules/website/website.service.js';
import { createAdminRouter } from './routes/admin.js';
import { createAuthRouter } from './routes/auth.js';
import { createBiometricGatewayRouter } from './routes/biometricGateway.js';
import { createHealthRouter } from './routes/health.js';
import { createKioskRouter } from './routes/kiosk.js';
import type { FaceEmbeddingEngine } from './modules/gate/faceEngine.service.js';
import type { FacePadEngine } from './modules/gate/padEngine.service.js';
import { createOwnerRouter } from './routes/owner.js';
import { createPublicSiteRouter } from './routes/publicSite.js';
import { createWebhooksRouter } from './routes/webhooks.js';
import {
  createUploadsRouter,
  LocalTenantFileStorage,
  type TenantFileStorage,
} from './utils/uploads.js';

export function createApp(
  customEnv?: AppEnv,
  customPrisma?: PrismaClient,
  customEmailTransport?: EmailTransport,
  customFileStorage?: TenantFileStorage,
  customWhatsappTransport?: WhatsappTransport,
  customDnsResolver?: DnsResolver,
  customFaceEngine?: FaceEmbeddingEngine,
  customPadEngine?: FacePadEngine,
): Express {
  const env = customEnv ?? loadEnv();
  const prisma = customPrisma ?? getPrismaClient();
  const emailService = new EmailService(env, prisma, customEmailTransport);
  const whatsappService = new WhatsappService(env, prisma, customWhatsappTransport);
  const fileStorage = customFileStorage ?? new LocalTenantFileStorage(env.UPLOAD_DIR);
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY_HOPS);

  const { helmetMiddleware, corsMiddleware, apiLimiter } = createSecurityMiddleware(env);
  app.use(helmetMiddleware);
  app.use(corsMiddleware);
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );
  app.use(cookieParser());
  app.use('/api', apiLimiter);
  app.use(createHostResolverMiddleware(env.MAIN_SAAS_DOMAIN));

  app.use('/api/v1/health', createHealthRouter(env));
  app.use('/api/v1/auth', createAuthRouter(env, prisma, emailService));
  app.use('/api/v1/admin', createAdminRouter(env, prisma, emailService));
  app.use(
    '/api/v1/owner',
    createOwnerRouter(
      env,
      prisma,
      fileStorage,
      whatsappService,
      emailService,
      customDnsResolver,
      customFaceEngine,
      customPadEngine,
    ),
  );
  app.use(
    '/api/v1/public',
    createPublicSiteRouter(env, prisma, fileStorage, emailService, customDnsResolver),
  );
  app.use('/api/v1/webhooks', createWebhooksRouter(env, whatsappService));
  app.use('/api/v1/biometric', createBiometricGatewayRouter(env, prisma));
  app.use('/api/v1/kiosk', createKioskRouter(env, prisma, customFaceEngine, customPadEngine, emailService));
  app.use('/api/v1/uploads', createUploadsRouter(env.UPLOAD_DIR));

  app.use(notFoundHandler);
  app.use(createErrorHandler(env.NODE_ENV === 'production'));

  return app;
}
