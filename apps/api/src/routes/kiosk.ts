import type { PrismaClient } from '@prisma/client';
import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import {
  enrollStudentFaceSchema,
  ERROR_CODES,
  KIOSK_OWNER_SESSION_TTL_MS,
  kioskOwnerLoginSchema,
  kioskOwnerResendOtpSchema,
  kioskOwnerVerifyOtpSchema,
  kioskVerifyFaceSchema,
  kioskVerifyPinSchema,
  pairKioskDeviceSchema,
  updateOwnerKioskPinSchema,
} from '@librarypilot/shared';
import type { AppEnv } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import type { EmailService } from '../modules/email/email.service.js';
import type { FaceEmbeddingEngine } from '../modules/gate/faceEngine.service.js';
import { KioskOwnerAccessService } from '../modules/gate/kioskOwnerAccess.service.js';
import type { FacePadEngine } from '../modules/gate/padEngine.service.js';
import { SmartGateService } from '../modules/gate/smartGate.service.js';

const KIOSK_OWNER_COOKIE_NAME = 'lp_kiosk_owner_token';
const KIOSK_PIN_WINDOW_COOKIE_NAME = 'lp_kiosk_pin_window';
const KIOSK_COOKIE_PATH = '/api/v1/kiosk/owner-access';

function setKioskOwnerCookies(
  res: Response,
  env: AppEnv,
  opts: {
    refreshToken?: string;
    sessionExpiresAt?: Date;
    pinWindowToken?: string;
    pinWindowTtlSeconds?: number;
  },
): void {
  const isSecure = env.NODE_ENV === 'production';
  if (opts.refreshToken && opts.sessionExpiresAt) {
    const remainingMs = Math.max(1000, opts.sessionExpiresAt.getTime() - Date.now());
    res.cookie(KIOSK_OWNER_COOKIE_NAME, opts.refreshToken, {
      httpOnly: true,
      secure: isSecure,
      sameSite: 'lax',
      path: KIOSK_COOKIE_PATH,
      maxAge: Math.min(KIOSK_OWNER_SESSION_TTL_MS, remainingMs),
    });
  }
  if (opts.pinWindowToken && opts.pinWindowTtlSeconds) {
    res.cookie(KIOSK_PIN_WINDOW_COOKIE_NAME, opts.pinWindowToken, {
      httpOnly: true,
      secure: isSecure,
      sameSite: 'strict',
      path: KIOSK_COOKIE_PATH,
      maxAge: opts.pinWindowTtlSeconds * 1000,
    });
  }
}

function clearKioskPinWindowCookie(res: Response, env: AppEnv): void {
  res.clearCookie(KIOSK_PIN_WINDOW_COOKIE_NAME, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: KIOSK_COOKIE_PATH,
  });
}

function clearAllKioskOwnerCookies(res: Response, env: AppEnv): void {
  res.clearCookie(KIOSK_OWNER_COOKIE_NAME, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: KIOSK_COOKIE_PATH,
  });
  clearKioskPinWindowCookie(res, env);
}

export function createKioskRouter(
  env: AppEnv,
  prisma: PrismaClient = getPrismaClient(),
  customFaceEngine?: FaceEmbeddingEngine,
  customPadEngine?: FacePadEngine,
  emailService?: EmailService,
): Router {
  const router = Router();
  const service = new SmartGateService(env, prisma, customFaceEngine, customPadEngine);
  const ownerAccess = new KioskOwnerAccessService(env, prisma, service, emailService);

  // Strict brute-force limiter specifically protecting 6-character kiosk pairing endpoint
  const pairLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: env.SMART_GATE_PAIRING_LIMIT_PER_10M,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      code: ERROR_CODES.RATE_LIMITED,
      message: 'Too many pairing attempts from this IP. Wait 10 minutes and generate a new pairing code.',
    },
  });

  const pinLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.NODE_ENV === 'test' ? 500 : 25,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      code: ERROR_CODES.RATE_LIMITED,
      message: 'Too many PIN verification requests. Please wait before trying again.',
    },
  });

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.NODE_ENV === 'test' ? 500 : 25,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
  });

  const authKiosk = async (req: Request) => {
    const authHeader = req.header('authorization');
    const rawToken =
      req.header('x-kiosk-token') ??
      (authHeader?.startsWith('Kiosk ') ? authHeader.slice('Kiosk '.length).trim() : undefined);
    return service.authenticateKiosk(rawToken);
  };

  router.post('/pair', pairLimiter, async (req, res) => {
    const input = pairKioskDeviceSchema.parse(req.body);
    const result = await service.pairKioskDevice(input);
    res.json(result);
  });

  router.post('/heartbeat', async (req, res) => {
    const kiosk = await authKiosk(req);
    const result = await service.recordHeartbeat(kiosk);
    res.json(result);
  });

  router.post('/challenge', async (req, res) => {
    const kiosk = await authKiosk(req);
    const result = await service.issueLivenessChallenge(kiosk.tenantId, kiosk.deviceId);
    res.json(result);
  });

  router.post('/verify-face', async (req, res) => {
    const kiosk = await authKiosk(req);
    // Live kiosk endpoint strictly rejects simulatedDate/simulatedTime & sets allowTimeSimulation: false
    const input = kioskVerifyFaceSchema.parse(req.body);
    const result = await service.verifyFaceVirtualGate({
      tenantId: kiosk.tenantId,
      deviceId: kiosk.deviceId,
      input,
      allowTimeSimulation: false,
    });
    res.json(result);
  });

  // =========================================================================
  // Scoped Kiosk Owner Access (8-Digit Server PIN + 12h Fixed Session + Face Enrollment Only)
  // =========================================================================

  router.get('/owner-access/status', async (req, res) => {
    const kiosk = await authKiosk(req);
    const status = await ownerAccess.getPinStatus(kiosk.tenantId);
    res.json(status);
  });

  router.post('/owner-access/verify-pin', pinLimiter, async (req, res) => {
    const kiosk = await authKiosk(req);
    const input = kioskVerifyPinSchema.parse(req.body);
    const rawRefreshCookie =
      typeof req.cookies?.[KIOSK_OWNER_COOKIE_NAME] === 'string'
        ? req.cookies[KIOSK_OWNER_COOKIE_NAME]
        : undefined;

    const result = await ownerAccess.verifyPinAndCheckSession({
      kiosk,
      pin: input.pin,
      rawRefreshCookie,
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
    });

    if (result.status === 'AUTHENTICATED') {
      setKioskOwnerCookies(res, env, {
        refreshToken: result.refreshToken,
        sessionExpiresAt: result.sessionExpiresAt,
        pinWindowToken: result.pinWindowToken,
        pinWindowTtlSeconds: result.pinWindowTtlSeconds,
      });
      res.json({
        status: 'AUTHENTICATED',
        accessToken: result.accessToken,
        user: result.user,
        sessionExpiresAt: result.sessionExpiresAt,
      });
      return;
    }

    clearKioskPinWindowCookie(res, env);
    res.json({
      status: 'NEEDS_CREDENTIALS',
      pinGrantToken: result.pinGrantToken,
    });
  });

  router.post('/owner-access/login', authLimiter, async (req, res) => {
    const kiosk = await authKiosk(req);
    const input = kioskOwnerLoginSchema.parse(req.body);
    const challenge = await ownerAccess.loginWithCredentials({
      kiosk,
      email: input.email,
      password: input.password,
      pinGrantToken: input.pinGrantToken,
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      hostContext: req.hostContext,
    });
    res.json(challenge);
  });

  router.post('/owner-access/verify-otp', authLimiter, async (req, res) => {
    const kiosk = await authKiosk(req);
    const input = kioskOwnerVerifyOtpSchema.parse(req.body);
    const authRes = await ownerAccess.verifyOtpAndEstablish12hSession({
      kiosk,
      challengeToken: input.challengeToken,
      otp: input.otp,
      pinGrantToken: input.pinGrantToken,
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      hostContext: req.hostContext,
    });

    setKioskOwnerCookies(res, env, {
      refreshToken: authRes.refreshToken,
      sessionExpiresAt: authRes.sessionExpiresAt,
      pinWindowToken: authRes.pinWindowToken,
      pinWindowTtlSeconds: authRes.pinWindowTtlSeconds,
    });

    res.json({
      accessToken: authRes.accessToken,
      user: authRes.user,
      sessionExpiresAt: authRes.sessionExpiresAt,
      pinConfigured: authRes.pinConfigured,
    });
  });

  router.post('/owner-access/resend-otp', authLimiter, async (req, res) => {
    await authKiosk(req);
    const input = kioskOwnerResendOtpSchema.parse(req.body);
    const challenge = await ownerAccess.resendOtp({
      challengeToken: input.challengeToken,
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      hostContext: req.hostContext,
    });
    res.json(challenge);
  });

  router.post('/owner-access/resume', async (req, res) => {
    const kiosk = await authKiosk(req);
    const rawRefreshCookie =
      typeof req.cookies?.[KIOSK_OWNER_COOKIE_NAME] === 'string'
        ? req.cookies[KIOSK_OWNER_COOKIE_NAME]
        : undefined;
    const rawPinWindowCookie =
      typeof req.cookies?.[KIOSK_PIN_WINDOW_COOKIE_NAME] === 'string'
        ? req.cookies[KIOSK_PIN_WINDOW_COOKIE_NAME]
        : undefined;

    const resumed = await ownerAccess.resumeOnBrowserRefresh({
      kiosk,
      rawRefreshCookie,
      rawPinWindowCookie,
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
    });

    setKioskOwnerCookies(res, env, {
      refreshToken: resumed.refreshToken,
      sessionExpiresAt: resumed.sessionExpiresAt,
      pinWindowToken: resumed.pinWindowToken,
      pinWindowTtlSeconds: resumed.pinWindowTtlSeconds,
    });

    res.json({
      accessToken: resumed.accessToken,
      user: resumed.user,
      sessionExpiresAt: resumed.sessionExpiresAt,
      pinConfigured: resumed.pinConfigured,
    });
  });

  router.post('/owner-access/setup-pin', async (req, res) => {
    const kiosk = await authKiosk(req);
    const owner = await ownerAccess.authenticateKioskOwnerBearer(
      kiosk,
      req.header('authorization'),
    );
    const input = updateOwnerKioskPinSchema.parse(req.body);
    const result = await ownerAccess.setKioskPin(kiosk.tenantId, input.pin, {
      userId: owner.userId,
      role: owner.role,
      ipAddress: req.ip,
    });
    res.json(result);
  });

  router.post('/owner-access/lock', async (req, res) => {
    await authKiosk(req);
    // Lock clears only the active PIN unlock window while preserving the 12h Owner HttpOnly session
    clearKioskPinWindowCookie(res, env);
    res.json({ ok: true });
  });

  router.post('/owner-access/logout', async (req, res) => {
    await authKiosk(req);
    const rawRefreshCookie =
      typeof req.cookies?.[KIOSK_OWNER_COOKIE_NAME] === 'string'
        ? req.cookies[KIOSK_OWNER_COOKIE_NAME]
        : undefined;
    await ownerAccess.logoutKioskOwner(rawRefreshCookie);
    clearAllKioskOwnerCookies(res, env);
    res.json({ ok: true });
  });

  router.get('/owner-access/students', async (req, res) => {
    const kiosk = await authKiosk(req);
    const owner = await ownerAccess.authenticateKioskOwnerBearer(
      kiosk,
      req.header('authorization'),
    );
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const data = await ownerAccess.listStudentsForEnrollment(kiosk, owner, q);
    res.json(data);
  });

  router.post('/owner-access/students/:studentId/face-enroll', async (req, res) => {
    const kiosk = await authKiosk(req);
    const owner = await ownerAccess.authenticateKioskOwnerBearer(
      kiosk,
      req.header('authorization'),
    );
    const input = enrollStudentFaceSchema.parse(req.body);
    const result = await ownerAccess.enrollStudentFaceViaKiosk({
      kiosk,
      owner,
      studentId: String(req.params.studentId),
      input,
      ipAddress: req.ip,
    });
    res.status(201).json(result);
  });

  return router;
}
