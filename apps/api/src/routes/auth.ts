import type { PrismaClient } from '@prisma/client';
import { Router, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import {
  activateAccountSchema,
  forgotPasswordSchema,
  loginSchema,
  resendLoginOtpSchema,
  resetPasswordSchema,
  startInspectionSchema,
  verifyLoginOtpSchema,
} from '@librarypilot/shared';
import { z } from 'zod';
import type { AppEnv } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import {
  createRequireAuth,
  requireRole,
} from '../middleware/auth.js';
import { AuthService } from '../modules/auth/auth.service.js';
import { EmailService } from '../modules/email/email.service.js';

const REFRESH_COOKIE_NAME = 'lp_refresh_token';

const hostLoginSchema = loginSchema.extend({
  tenantSlug: z.string().trim().min(1).max(63).optional(),
  portal: z.enum(['admin', 'owner']).optional(),
});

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
  emailService?: EmailService,
): Router {
  const router = Router();
  const resolvedEmail = emailService ?? new EmailService(env, prisma);
  const authService = new AuthService(env, prisma, resolvedEmail);
  const requireAuth = createRequireAuth(env, prisma);

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.NODE_ENV === 'test' ? 500 : 30,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
  });

  const otpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.NODE_ENV === 'test' ? 500 : 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
  });

  router.post('/login', authLimiter, async (req, res) => {
    const input = hostLoginSchema.parse(req.body);
    const result = await authService.login(input, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      hostContext: req.hostContext,
    });

    res.json(result);
  });

  router.post('/admin/login', authLimiter, async (req, res) => {
    const input = loginSchema.parse(req.body);
    const result = await authService.login(
      { ...input, portal: 'admin' },
      {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        hostContext: req.hostContext,
      },
    );

    res.json(result);
  });

  router.post('/owner/login', authLimiter, async (req, res) => {
    const input = hostLoginSchema.parse(req.body);
    const result = await authService.login(
      { ...input, portal: 'owner' },
      {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        hostContext: req.hostContext,
      },
    );

    res.json(result);
  });

  router.post('/login/verify-otp', otpLimiter, async (req, res) => {
    const input = verifyLoginOtpSchema.parse(req.body);
    const result = await authService.verifyLoginOtp(input, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      hostContext: req.hostContext,
    });

    setRefreshCookie(res, result.refreshToken, env);
    res.json({
      accessToken: result.accessToken,
      user: result.user,
    });
  });

  router.post('/login/resend-otp', otpLimiter, async (req, res) => {
    const input = resendLoginOtpSchema.parse(req.body);
    const result = await authService.resendLoginOtp(input, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      hostContext: req.hostContext,
    });

    res.json(result);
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
    const resetReq = await authService.requestPasswordReset(input.email, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
    });

    if (resetReq.rawToken && resetReq.email) {
      const originHeader = req.header('origin');
      const base =
        originHeader && originHeader.startsWith('http')
          ? originHeader.replace(/\/+$/, '')
          : env.APP_BASE_URL.replace(/\/+$/, '');
      const resetUrl = `${base}/reset-password?token=${encodeURIComponent(resetReq.rawToken)}`;
      await resolvedEmail.sendPlatformEmail({
        tenantId: resetReq.tenantId,
        to: resetReq.email,
        subject: 'LibraryPilot Password Reset Request',
        template: 'PASSWORD_RESET',
        text: `Hello ${resetReq.name ?? 'User'},\n\nReset your LibraryPilot password using this one-time link:\n${resetUrl}\n\nThis link expires in ${env.ACCOUNT_TOKEN_TTL_HOURS} hours.`,
      });
    }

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
