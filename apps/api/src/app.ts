import type { PrismaClient } from '@prisma/client';
import cookieParser from 'cookie-parser';
import express, { type Express, Router } from 'express';
import { loadEnv, type AppEnv } from './config/env.js';
import { getPrismaClient } from './db/prisma.js';
import {
  createRequireAuth,
  enforceReadOnlyInspection,
  requireRole,
  resolveEffectiveTenant,
} from './middleware/auth.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createHostResolverMiddleware } from './middleware/hostResolver.js';
import { createSecurityMiddleware } from './middleware/security.js';
import { createAuthRouter } from './routes/auth.js';
import { createHealthRouter } from './routes/health.js';

export function createApp(customEnv?: AppEnv, customPrisma?: PrismaClient): Express {
  const env = customEnv ?? loadEnv();
  const prisma = customPrisma ?? getPrismaClient();
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY_HOPS);

  const { helmetMiddleware, corsMiddleware, apiLimiter } = createSecurityMiddleware(env);
  app.use(helmetMiddleware);
  app.use(corsMiddleware);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use('/api', apiLimiter);
  app.use(createHostResolverMiddleware(env.MAIN_SAAS_DOMAIN));

  app.use('/api/v1/health', createHealthRouter(env));
  app.use('/api/v1/auth', createAuthRouter(env, prisma));

  const requireAuth = createRequireAuth(env, prisma);
  const readOnlyGuard = enforceReadOnlyInspection(prisma);

  const adminRouter = Router();
  adminRouter.use(requireAuth, requireRole('SUPREME_ADMIN'));
  adminRouter.get('/session', (req, res) => {
    res.json({ ok: true, userId: req.auth!.userId, role: req.auth!.role });
  });
  app.use('/api/v1/admin', adminRouter);

  const ownerRouter = Router();
  ownerRouter.use(
    requireAuth,
    requireRole('LIBRARY_OWNER', 'SUPREME_ADMIN'),
    readOnlyGuard,
  );
  ownerRouter.get('/context', (req, res) => {
    const context = resolveEffectiveTenant(req);
    res.json({ ok: true, ...context });
  });
  ownerRouter.post('/context', (req, res) => {
    const context = resolveEffectiveTenant(req);
    res.json({ ok: true, mutated: true, ...context });
  });
  app.use('/api/v1/owner', ownerRouter);

  app.use(notFoundHandler);
  app.use(createErrorHandler(env.NODE_ENV === 'production'));

  return app;
}
