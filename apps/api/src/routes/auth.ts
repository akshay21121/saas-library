import type { PrismaClient } from '@prisma/client';
import { Router, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import {
  activateAccountSchema,
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
  startInspectionSchema,
} from '@librarypilot/shared';
import type { AppEnv } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import {
  createRequireAuth,
  requireRole,
} from '../middleware/auth.js';
import { AuthService } from '../modules/auth/auth.service.js';

const REFRESH_COOKIE_NAME = 'lp_refresh_token';

function setRefreshCookie(res: Response, token: string, env: AppEnv): void {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/v1/auth',
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}

function clearRefreshCookie(res: Response, env: AppEnv): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/v1/auth',
  });
}

export function createAuthRouter(
  env: AppEnv,
  prisma: PrismaClient = getPrismaClient(),
): Router {
  const router = Router();
  const authService = new AuthService(env, prisma);
  const requireAuth = createRequireAuth(env, prisma);

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.NODE_ENV === 'test' ? 500 : 30,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
  });

  router.post('/login', authLimiter, async (req, res) => {
    const input = loginSchema.parse(req.body);
    const result = await authService.login(input, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
    });

    setRefreshCookie(res, result.refreshToken, env);
    res.json({
      accessToken: result.accessToken,
      user: result.user,
    });
  });

  router.post('/refresh', async (req, res) => {
    const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME];
    const token = typeof rawCookie === 'string' ? rawCookie : '';
    if (!token) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Missing refresh token cookie' },
      });
      return;
    }

    const result = await authService.refresh(token, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
    });

    setRefreshCookie(res, result.refreshToken, env);
    res.json({
      accessToken: result.accessToken,
      user: result.user,
    });
  });

  router.post('/logout', async (req, res) => {
    const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME];
    await authService.logout(typeof rawCookie === 'string' ? rawCookie : undefined);
    clearRefreshCookie(res, env);
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, async (req, res) => {
    const user = await authService.getCurrentUser(
      req.auth!.userId,
      req.auth!.inspectingTenantId,
    );
    res.json({ user });
  });

  router.post('/activate', authLimiter, async (req, res) => {
    const input = activateAccountSchema.parse(req.body);
    const result = await authService.activateAccount(input, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
    });
    res.json({ ok: true, email: result.email });
  });

  router.post('/forgot-password', authLimiter, async (req, res) => {
    const input = forgotPasswordSchema.parse(req.body);
    await authService.requestPasswordReset(input.email, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
    });
    // Never reveal whether the email exists
    res.json({
      ok: true,
      message: 'If an active account exists for this email, reset instructions have been queued.',
    });
  });

  router.post('/reset-password', authLimiter, async (req, res) => {
    const input = resetPasswordSchema.parse(req.body);
    await authService.resetPassword(input, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
    });
    res.json({ ok: true });
  });

  router.post(
    '/inspection/start',
    requireAuth,
    requireRole('SUPREME_ADMIN'),
    async (req, res) => {
      const input = startInspectionSchema.parse(req.body);
      const result = await authService.startInspection(
        {
          adminUserId: req.auth!.userId,
          sessionId: req.auth!.sessionId,
          tenantId: input.tenantId,
        },
        { ipAddress: req.ip, userAgent: req.header('user-agent') },
      );
      res.json(result);
    },
  );

  router.post(
    '/inspection/stop',
    requireAuth,
    requireRole('SUPREME_ADMIN'),
    async (req, res) => {
      const result = await authService.stopInspection(
        {
          adminUserId: req.auth!.userId,
          sessionId: req.auth!.sessionId,
          inspectingTenantId: req.auth!.inspectingTenantId,
        },
        { ipAddress: req.ip, userAgent: req.header('user-agent') },
      );
      res.json(result);
    },
  );

  return router;
}
