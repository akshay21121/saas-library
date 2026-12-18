import { createHash, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import {
  ERROR_CODES,
  OTP_CONFIG,
  type AuthUser,
  type HostClassification,
} from '@librarypilot/shared';
import type { AppEnv } from '../../config/env.js';
import { getPrismaClient } from '../../db/prisma.js';
import { withPlatformContext } from '../../db/tenantContext.js';
import { AppError } from '../../utils/errors.js';
import { EmailService } from '../email/email.service.js';
import { hashPassword, verifyPassword } from './password.js';
import { generateOpaqueToken, sha256Hex, signAccessToken } from './tokens.js';

export interface AuthSessionResult {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
  sessionId?: string;
  expiresAt?: Date;
}

export interface OtpChallengeResult {
  otpRequired: true;
  challengeToken: string;
  maskedEmail: string;
  expiresInSeconds: number;
  resendCooldownSeconds: number;
  role: 'SUPREME_ADMIN' | 'LIBRARY_OWNER';
  libraryName: string | null;
}

export interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
  hostContext?: HostClassification;
}

export interface PublicAuthContextResult {
  hostKind: HostClassification['kind'];
  isMainDomain: boolean;
  isTenantHost: boolean;
  library: {
    id: string;
    name: string;
    subdomainSlug: string;
    logoUrl: string | null;
    primaryColor: string;
    accentColor: string;
    tagline: string | null;
  } | null;
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const visible = local.length <= 2 ? local[0] ?? '*' : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

function safeOtpHashMatch(storedHex: string, candidateOtp: string): boolean {
  const candidateHex = createHash('sha256').update(candidateOtp).digest('hex');
  const a = Buffer.from(storedHex, 'utf8');
  const b = Buffer.from(candidateHex, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function buildAuthUserDto(
  user: {
    id: string;
    email: string;
    name: string;
    role: 'SUPREME_ADMIN' | 'LIBRARY_OWNER';
    tenantId: string | null;
    tenant?: { id: string; name: string; subdomainSlug: string } | null;
  },
  inspection: AuthUser['inspection'] = null,
): AuthUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    tenantId: user.tenantId,
    tenantName: user.tenant?.name ?? null,
    subdomainSlug: user.tenant?.subdomainSlug ?? null,
    inspection,
  };
}

export class AuthService {
  private readonly emailService: EmailService;

  constructor(
    private readonly env: AppEnv,
    private readonly prisma: PrismaClient = getPrismaClient(),
    emailService?: EmailService,
  ) {
    this.emailService = emailService ?? new EmailService(env, prisma);
  }

  private async resolveHostTenant(
    tx: any,
    hostContext?: HostClassification,
    localSlug?: string,
  ): Promise<{
    tenant: { id: string; name: string; subdomainSlug: string; status: string } | null;
    source: 'SAAS_MAIN' | 'SUBDOMAIN' | 'CUSTOM_DOMAIN' | 'LOCAL_DEV';
  }> {
    if (hostContext?.kind === 'TENANT_SUBDOMAIN' && hostContext.slug) {
      const tenant = await tx.tenant.findFirst({
        where: { subdomainSlug: hostContext.slug.toLowerCase() },
      });
      if (!tenant) {
        throw new AppError(404, ERROR_CODES.TENANT_NOT_FOUND, 'Library domain not found');
      }
      if (tenant.status === 'SUSPENDED') {
        throw new AppError(
          403,
          ERROR_CODES.TENANT_SUSPENDED,
          'This library account is currently suspended. Contact support.',
        );
      }
      return { tenant, source: 'SUBDOMAIN' };
    }

    if (hostContext?.kind === 'CUSTOM_DOMAIN') {
      const customDomain = await tx.customDomain.findFirst({
        where: { hostname: hostContext.host.toLowerCase() },
      });
      if (!customDomain || customDomain.verificationStatus !== 'VERIFIED') {
        throw new AppError(
          403,
          ERROR_CODES.DOMAIN_NOT_VERIFIED,
          'This custom domain is not verified for library access.',
        );
      }
      const tenant = await tx.tenant.findUnique({ where: { id: customDomain.tenantId } });
      if (!tenant) {
        throw new AppError(404, ERROR_CODES.TENANT_NOT_FOUND, 'Library domain not found');
      }
      if (tenant.status === 'SUSPENDED') {
        throw new AppError(
          403,
          ERROR_CODES.TENANT_SUSPENDED,
          'This library account is currently suspended. Contact support.',
        );
      }
      return { tenant, source: 'CUSTOM_DOMAIN' };
    }

    if (hostContext?.kind === 'SAAS_MAIN') {
      return { tenant: null, source: 'SAAS_MAIN' };
    }

    if (localSlug) {
      const tenant = await tx.tenant.findFirst({
        where: { subdomainSlug: localSlug.trim().toLowerCase() },
      });
      if (!tenant) {
        throw new AppError(404, ERROR_CODES.TENANT_NOT_FOUND, 'Library slug not found');
      }
      if (tenant.status === 'SUSPENDED') {
        throw new AppError(
          403,
          ERROR_CODES.TENANT_SUSPENDED,
          'This library account is currently suspended. Contact support.',
        );
      }
      return { tenant, source: 'LOCAL_DEV' };
    }

    return { tenant: null, source: 'LOCAL_DEV' };
  }

  async getPublicAuthContext(params: {
    hostContext?: HostClassification;
    slug?: string;
  }): Promise<PublicAuthContextResult> {
    return withPlatformContext(async (tx) => {
      const effectiveSlug =
        params.hostContext?.kind === 'LOCAL_DEV' ? params.slug : undefined;
      const { tenant } = await this.resolveHostTenant(tx, params.hostContext, effectiveSlug);

      if (!tenant) {
        return {
          hostKind: params.hostContext?.kind ?? 'LOCAL_DEV',
          isMainDomain: true,
          isTenantHost: false,
          library: null,
        };
      }

      const [librarySetting, websiteSetting] = await Promise.all([
        tx.librarySetting.findFirst({ where: { tenantId: tenant.id } }),
        tx.websiteSetting.findFirst({ where: { tenantId: tenant.id } }),
      ]);

      return {
        hostKind: params.hostContext?.kind ?? 'LOCAL_DEV',
        isMainDomain: false,
        isTenantHost: true,
        library: {
          id: tenant.id,
          name: librarySetting?.libraryDisplayName ?? tenant.name,
          subdomainSlug: tenant.subdomainSlug,
          logoUrl: librarySetting?.logoUrl ?? null,
          primaryColor: websiteSetting?.primaryColor ?? '#2563eb',
          accentColor: websiteSetting?.accentColor ?? '#0f172a',
          tagline: websiteSetting?.tagline ?? null,
        },
      };
    }, this.prisma);
  }

  async login(
    input: {
      email: string;
      password: string;
      portal?: 'admin' | 'owner';
      tenantSlug?: string;
    },
    meta: RequestMeta = {},
  ): Promise<OtpChallengeResult> {
    const challengeSetup = await withPlatformContext(async (tx) => {
      const resolvedHost = await this.resolveHostTenant(
        tx,
        meta.hostContext,
        meta.hostContext?.kind === 'LOCAL_DEV' ? input.tenantSlug : undefined,
      );

      const user = await tx.user.findUnique({
        where: { email: input.email.toLowerCase() },
        include: { tenant: true },
      });

      if (!user || !user.passwordHash) {
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid email or password');
      }

      const validPassword = await verifyPassword(user.passwordHash, input.password);
      if (!validPassword) {
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid email or password');
      }

      if (!user.isActive) {
        throw new AppError(
          403,
          ERROR_CODES.FORBIDDEN,
          'Account is not activated yet. Complete activation from your welcome email.',
        );
      }

      if (user.role === 'LIBRARY_OWNER') {
        if (!user.tenant) {
          throw new AppError(403, ERROR_CODES.TENANT_NOT_FOUND, 'Library account is missing');
        }
        if (user.tenant.status === 'SUSPENDED') {
          throw new AppError(
            403,
            ERROR_CODES.TENANT_SUSPENDED,
            'This library account is currently suspended. Contact support.',
          );
        }
      }

      // Enforce strict hostname + portal role isolation
      if (resolvedHost.tenant) {
        if (user.role !== 'LIBRARY_OWNER' || user.tenantId !== resolvedHost.tenant.id) {
          throw new AppError(
            403,
            ERROR_CODES.HOST_MISMATCH,
            'Access denied: this account is not authorized for this library domain.',
          );
        }
        if (input.portal === 'admin') {
          throw new AppError(
            403,
            ERROR_CODES.HOST_MISMATCH,
            'Super Admin portal is only accessible on the main SaaS domain.',
          );
        }
      } else if (meta.hostContext?.kind === 'SAAS_MAIN') {
        if (user.role === 'LIBRARY_OWNER') {
          throw new AppError(
            403,
            ERROR_CODES.HOST_MISMATCH,
            'Library owners must sign in on their library domain (e.g. https://{slug}.library.masterdesk.in/login).',
          );
        }
        if (input.portal === 'owner') {
          throw new AppError(
            403,
            ERROR_CODES.HOST_MISMATCH,
            'Use your library domain to access the Library Owner portal.',
          );
        }
      } else {
        if (input.portal === 'admin' && user.role !== 'SUPREME_ADMIN') {
          throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Super Admin credentials required.');
        }
        if (input.portal === 'owner' && user.role !== 'LIBRARY_OWNER') {
          throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Library Owner credentials required.');
        }
      }

      const now = new Date();
      // Invalidate any prior active OTP challenges for this user
      await tx.loginOtpChallenge.updateMany({
        where: {
          userId: user.id,
          usedAt: null,
          invalidatedAt: null,
        },
        data: { invalidatedAt: now },
      });

      const otp = String(randomInt(100000, 1000000));
      const challengeToken = generateOpaqueToken(32);
      const expiresAt = new Date(now.getTime() + OTP_CONFIG.EXPIRY_SECONDS * 1000);

      const challenge = await tx.loginOtpChallenge.create({
        data: {
          userId: user.id,
          tenantId: user.tenantId,
          role: user.role,
          challengeTokenHash: sha256Hex(challengeToken),
          otpHash: sha256Hex(otp),
          attempts: 0,
          maxAttempts: OTP_CONFIG.MAX_ATTEMPTS,
          resendCount: 0,
          lastSentAt: now,
          expiresAt,
          hostname: meta.hostContext?.host?.slice(0, 255) ?? null,
          ipAddress: meta.ipAddress?.slice(0, 64) ?? null,
          userAgent: meta.userAgent?.slice(0, 512) ?? null,
        },
      });

      return {
        challengeId: challenge.id,
        challengeToken,
        otp,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          tenantId: user.tenantId,
          libraryName: user.tenant?.name ?? null,
        },
      };
    }, this.prisma);

    // Send OTP strictly to user.email stored in DB
    const delivery = await this.emailService.sendLoginOtpEmail({
      tenantId: challengeSetup.user.tenantId,
      userName: challengeSetup.user.name,
      email: challengeSetup.user.email,
      libraryName: challengeSetup.user.libraryName,
      otp: challengeSetup.otp,
      expiryMinutes: Math.floor(OTP_CONFIG.EXPIRY_SECONDS / 60),
    });

    if (delivery.status === 'FAILED') {
      await withPlatformContext(async (tx) => {
        await tx.loginOtpChallenge.update({
          where: { id: challengeSetup.challengeId },
          data: { invalidatedAt: new Date() },
        });
        await tx.auditLog.create({
          data: {
            tenantId: challengeSetup.user.tenantId,
            actorId: challengeSetup.user.id,
            actorRole: challengeSetup.user.role,
            action: 'AUTH_LOGIN_OTP_EMAIL_FAILED',
            entityType: 'LoginOtpChallenge',
            entityId: challengeSetup.challengeId,
            ipAddress: meta.ipAddress?.slice(0, 64),
          },
        });
      }, this.prisma);

      throw new AppError(
        503,
        ERROR_CODES.EMAIL_DELIVERY_FAILED,
        delivery.errorMessage
          ? `Unable to deliver login OTP email: ${delivery.errorMessage}`
          : 'Unable to deliver login verification code. Please check SMTP configuration and retry.',
      );
    }

    await withPlatformContext(async (tx) => {
      await tx.auditLog.create({
        data: {
          tenantId: challengeSetup.user.tenantId,
          actorId: challengeSetup.user.id,
          actorRole: challengeSetup.user.role,
          action: 'AUTH_LOGIN_OTP_SENT',
          entityType: 'LoginOtpChallenge',
          entityId: challengeSetup.challengeId,
          ipAddress: meta.ipAddress?.slice(0, 64),
        },
      });
    }, this.prisma);

    return {
      otpRequired: true,
      challengeToken: challengeSetup.challengeToken,
      maskedEmail: maskEmail(challengeSetup.user.email),
      expiresInSeconds: OTP_CONFIG.EXPIRY_SECONDS,
      resendCooldownSeconds: OTP_CONFIG.RESEND_COOLDOWN_SECONDS,
      role: challengeSetup.user.role,
      libraryName: challengeSetup.user.libraryName,
    };
  }

  async verifyLoginOtp(
    input: { challengeToken: string; otp: string },
    meta: RequestMeta = {},
    sessionOptions?: {
      sessionScope?: 'PORTAL' | 'KIOSK_ENROLLMENT';
      kioskDeviceId?: string;
      fixedExpiresMs?: number;
      expectedTenantId?: string;
    },
  ): Promise<AuthSessionResult> {
    const tokenHash = sha256Hex(input.challengeToken);

    return withPlatformContext(async (tx) => {
      const challenge = await tx.loginOtpChallenge.findUnique({
        where: { challengeTokenHash: tokenHash },
        include: { user: { include: { tenant: true } } },
      });

      if (!challenge || challenge.usedAt !== null || challenge.invalidatedAt !== null) {
        throw new AppError(
          401,
          ERROR_CODES.OTP_INVALID,
          'Verification challenge is invalid or has already been used.',
        );
      }

      const now = new Date();
      if (challenge.expiresAt <= now) {
        await tx.loginOtpChallenge.update({
          where: { id: challenge.id },
          data: { invalidatedAt: now },
        });
        throw new AppError(
          401,
          ERROR_CODES.OTP_EXPIRED,
          'Verification code has expired. Please sign in again or resend a fresh OTP.',
        );
      }

      if (challenge.attempts >= challenge.maxAttempts) {
        await tx.loginOtpChallenge.update({
          where: { id: challenge.id },
          data: { invalidatedAt: now },
        });
        throw new AppError(
          429,
          ERROR_CODES.OTP_LOCKED,
          'Maximum OTP attempts exceeded. Please start a fresh sign-in.',
        );
      }

      if (
        meta.hostContext?.host &&
        challenge.hostname &&
        meta.hostContext.host !== challenge.hostname
      ) {
        throw new AppError(
          403,
          ERROR_CODES.HOST_MISMATCH,
          'OTP verification must be completed on the same domain where login started.',
        );
      }

      const isMatch = safeOtpHashMatch(challenge.otpHash, input.otp);
      if (!isMatch) {
        const nextAttempts = challenge.attempts + 1;
        const locked = nextAttempts >= challenge.maxAttempts;
        await tx.loginOtpChallenge.update({
          where: { id: challenge.id },
          data: {
            attempts: nextAttempts,
            ...(locked ? { invalidatedAt: now } : {}),
          },
        });
        await tx.auditLog.create({
          data: {
            tenantId: challenge.user.tenantId,
            actorId: challenge.user.id,
            actorRole: challenge.user.role,
            action: 'AUTH_LOGIN_OTP_FAILED',
            entityType: 'LoginOtpChallenge',
            entityId: challenge.id,
            ipAddress: meta.ipAddress?.slice(0, 64),
          },
        });

        if (locked) {
          throw new AppError(
            429,
            ERROR_CODES.OTP_LOCKED,
            'Maximum 5 incorrect OTP attempts reached. Please sign in again.',
          );
        }

        throw new AppError(
          401,
          ERROR_CODES.OTP_INVALID,
          `Incorrect OTP. ${challenge.maxAttempts - nextAttempts} attempt(s) remaining.`,
        );
      }

      const user = challenge.user;
      if (!user || !user.isActive) {
        throw new AppError(403, ERROR_CODES.FORBIDDEN, 'User account is inactive.');
      }
      if (user.role === 'LIBRARY_OWNER' && user.tenant?.status === 'SUSPENDED') {
        throw new AppError(
          403,
          ERROR_CODES.TENANT_SUSPENDED,
          'This library account is currently suspended.',
        );
      }
      if (
        sessionOptions?.expectedTenantId &&
        (user.role !== 'LIBRARY_OWNER' || user.tenantId !== sessionOptions.expectedTenantId)
      ) {
        throw new AppError(
          403,
          ERROR_CODES.FORBIDDEN,
          'Only an active Library Owner of this library can access Kiosk Enrollment.',
        );
      }

      // Mark challenge single-use & invalidate any remaining active challenges
      await tx.loginOtpChallenge.update({
        where: { id: challenge.id },
        data: { usedAt: now },
      });

      const refreshToken = generateOpaqueToken(48);
      const tokenFamily = randomUUID();
      const fixedTtl = sessionOptions?.fixedExpiresMs;
      const sessionExpiresAt = new Date(
        now.getTime() +
          (fixedTtl ?? this.env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000),
      );

      const session = await tx.authSession.create({
        data: {
          userId: user.id,
          tokenFamily,
          refreshTokenHash: sha256Hex(refreshToken),
          userAgent: meta.userAgent?.slice(0, 512),
          ipAddress: meta.ipAddress?.slice(0, 64),
          expiresAt: sessionExpiresAt,
          ...(fixedTtl ? { absoluteExpiresAt: sessionExpiresAt } : {}),
          ...(sessionOptions?.sessionScope ? { sessionScope: sessionOptions.sessionScope } : {}),
          ...(sessionOptions?.kioskDeviceId ? { kioskDeviceId: sessionOptions.kioskDeviceId } : {}),
        },
      });

      await tx.user.update({
        where: { id: user.id },
        data: { lastLoginAt: now },
      });

      await tx.auditLog.create({
        data: {
          tenantId: user.tenantId,
          actorId: user.id,
          actorRole: user.role,
          action:
            sessionOptions?.sessionScope === 'KIOSK_ENROLLMENT'
              ? 'KIOSK_OWNER_SESSION_STARTED'
              : 'AUTH_LOGIN',
          entityType: 'AuthSession',
          entityId: session.id,
          ipAddress: meta.ipAddress?.slice(0, 64),
          ...(sessionOptions?.kioskDeviceId
            ? { metadata: { kioskDeviceId: sessionOptions.kioskDeviceId } }
            : {}),
        },
      });

      const accessToken = await signAccessToken(
        {
          sub: user.id,
          role: user.role,
          tenantId: user.tenantId,
          sid: session.id,
          ...(sessionOptions?.sessionScope ? { sessionScope: sessionOptions.sessionScope } : {}),
          ...(sessionOptions?.kioskDeviceId ? { kioskDeviceId: sessionOptions.kioskDeviceId } : {}),
        },
        this.env,
      );

      return {
        accessToken,
        refreshToken,
        user: buildAuthUserDto(user),
        sessionId: session.id,
        expiresAt: sessionExpiresAt,
      };
    }, this.prisma);
  }

  async resendLoginOtp(
    input: { challengeToken: string },
    meta: RequestMeta = {},
  ): Promise<OtpChallengeResult> {
    const tokenHash = sha256Hex(input.challengeToken);

    const nextChallenge = await withPlatformContext(async (tx) => {
      const challenge = await tx.loginOtpChallenge.findUnique({
        where: { challengeTokenHash: tokenHash },
        include: { user: { include: { tenant: true } } },
      });

      if (!challenge || challenge.usedAt !== null || challenge.invalidatedAt !== null) {
        throw new AppError(
          401,
          ERROR_CODES.OTP_INVALID,
          'Verification challenge is no longer valid. Please sign in again.',
        );
      }

      if (challenge.attempts >= challenge.maxAttempts) {
        await tx.loginOtpChallenge.update({
          where: { id: challenge.id },
          data: { invalidatedAt: new Date() },
        });
        throw new AppError(
          429,
          ERROR_CODES.OTP_LOCKED,
          'Maximum OTP attempts exceeded. Please sign in again.',
        );
      }

      const now = new Date();
      const elapsedMs = now.getTime() - challenge.lastSentAt.getTime();
      const cooldownMs = OTP_CONFIG.RESEND_COOLDOWN_SECONDS * 1000;
      if (elapsedMs < cooldownMs) {
        const waitSec = Math.ceil((cooldownMs - elapsedMs) / 1000);
        throw new AppError(
          429,
          ERROR_CODES.OTP_COOLDOWN,
          `Please wait ${waitSec} seconds before requesting a new verification code.`,
        );
      }

      const user = challenge.user;
      if (!user || !user.isActive) {
        throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Account is inactive.');
      }
      if (user.role === 'LIBRARY_OWNER' && user.tenant?.status === 'SUSPENDED') {
        throw new AppError(403, ERROR_CODES.TENANT_SUSPENDED, 'Library account is suspended.');
      }

      // Invalidate old challenge & create fresh single-use OTP challenge
      await tx.loginOtpChallenge.update({
        where: { id: challenge.id },
        data: { invalidatedAt: now },
      });

      const otp = String(randomInt(100000, 1000000));
      const newChallengeToken = generateOpaqueToken(32);
      const expiresAt = new Date(now.getTime() + OTP_CONFIG.EXPIRY_SECONDS * 1000);

      const created = await tx.loginOtpChallenge.create({
        data: {
          userId: user.id,
          tenantId: user.tenantId,
          role: user.role,
          challengeTokenHash: sha256Hex(newChallengeToken),
          otpHash: sha256Hex(otp),
          attempts: 0,
          maxAttempts: OTP_CONFIG.MAX_ATTEMPTS,
          resendCount: challenge.resendCount + 1,
          lastSentAt: now,
          expiresAt,
          hostname: challenge.hostname ?? meta.hostContext?.host?.slice(0, 255) ?? null,
          ipAddress: meta.ipAddress?.slice(0, 64) ?? null,
          userAgent: meta.userAgent?.slice(0, 512) ?? null,
        },
      });

      return {
        challengeId: created.id,
        challengeToken: newChallengeToken,
        otp,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          tenantId: user.tenantId,
          libraryName: user.tenant?.name ?? null,
        },
      };
    }, this.prisma);

    const delivery = await this.emailService.sendLoginOtpEmail({
      tenantId: nextChallenge.user.tenantId,
      userName: nextChallenge.user.name,
      email: nextChallenge.user.email,
      libraryName: nextChallenge.user.libraryName,
      otp: nextChallenge.otp,
      expiryMinutes: Math.floor(OTP_CONFIG.EXPIRY_SECONDS / 60),
    });

    if (delivery.status === 'FAILED') {
      await withPlatformContext(async (tx) => {
        await tx.loginOtpChallenge.update({
          where: { id: nextChallenge.challengeId },
          data: { invalidatedAt: new Date() },
        });
      }, this.prisma);
      throw new AppError(
        503,
        ERROR_CODES.EMAIL_DELIVERY_FAILED,
        delivery.errorMessage
          ? `Unable to deliver login OTP email: ${delivery.errorMessage}`
          : 'Unable to deliver login verification code.',
      );
    }

    await withPlatformContext(async (tx) => {
      await tx.auditLog.create({
        data: {
          tenantId: nextChallenge.user.tenantId,
          actorId: nextChallenge.user.id,
          actorRole: nextChallenge.user.role,
          action: 'AUTH_LOGIN_OTP_RESENT',
          entityType: 'LoginOtpChallenge',
          entityId: nextChallenge.challengeId,
          ipAddress: meta.ipAddress?.slice(0, 64),
        },
      });
    }, this.prisma);

    return {
      otpRequired: true,
      challengeToken: nextChallenge.challengeToken,
      maskedEmail: maskEmail(nextChallenge.user.email),
      expiresInSeconds: OTP_CONFIG.EXPIRY_SECONDS,
      resendCooldownSeconds: OTP_CONFIG.RESEND_COOLDOWN_SECONDS,
      role: nextChallenge.user.role,
      libraryName: nextChallenge.user.libraryName,
    };
  }

  async refresh(
    rawRefreshToken: string,
    meta: RequestMeta = {},
  ): Promise<AuthSessionResult> {
    const tokenHash = sha256Hex(rawRefreshToken);

    return withPlatformContext(async (tx) => {
      const existing = await tx.authSession.findFirst({
        where: { refreshTokenHash: tokenHash },
        include: { user: { include: { tenant: true } } },
      });

      if (!existing) {
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid refresh session');
      }

      if (existing.revokedAt) {
        await tx.authSession.updateMany({
          where: { tokenFamily: existing.tokenFamily, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.auditLog.create({
          data: {
            tenantId: existing.user.tenantId,
            actorId: existing.userId,
            actorRole: existing.user.role,
            action: 'AUTH_REFRESH_REUSE_DETECTED',
            entityType: 'AuthSession',
            entityId: existing.id,
            ipAddress: meta.ipAddress?.slice(0, 64),
          },
        });
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Session revoked due to token reuse');
      }

      const now = new Date();
      const absExp = (existing as { absoluteExpiresAt?: Date | null }).absoluteExpiresAt ?? null;
      if (
        existing.expiresAt <= now ||
        (absExp && absExp <= now) ||
        !existing.user.isActive
      ) {
        await tx.authSession.update({
          where: { id: existing.id },
          data: { revokedAt: now },
        });
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Refresh session expired');
      }

      if (
        existing.user.role === 'LIBRARY_OWNER' &&
        existing.user.tenant?.status === 'SUSPENDED'
      ) {
        await tx.authSession.update({
          where: { id: existing.id },
          data: { revokedAt: now },
        });
        throw new AppError(
          403,
          ERROR_CODES.TENANT_SUSPENDED,
          'This library account is currently suspended.',
        );
      }

      const nextRefreshToken = generateOpaqueToken(48);
      const slidingExpiresAt = new Date(
        now.getTime() + this.env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
      );
      const nextExpiresAt = absExp && absExp < slidingExpiresAt ? absExp : slidingExpiresAt;
      const scopeVal =
        (existing as { sessionScope?: string }).sessionScope === 'KIOSK_ENROLLMENT'
          ? 'KIOSK_ENROLLMENT'
          : undefined;
      const deviceVal = (existing as { kioskDeviceId?: string | null }).kioskDeviceId ?? undefined;

      const nextSession = await tx.authSession.create({
        data: {
          userId: existing.userId,
          tokenFamily: existing.tokenFamily,
          refreshTokenHash: sha256Hex(nextRefreshToken),
          userAgent: meta.userAgent?.slice(0, 512),
          ipAddress: meta.ipAddress?.slice(0, 64),
          expiresAt: nextExpiresAt,
          ...(absExp ? { absoluteExpiresAt: absExp } : {}),
          ...(scopeVal ? { sessionScope: scopeVal } : {}),
          ...(deviceVal ? { kioskDeviceId: deviceVal } : {}),
        },
      });

      await tx.authSession.update({
        where: { id: existing.id },
        data: { revokedAt: now, replacedById: nextSession.id },
      });

      const accessToken = await signAccessToken(
        {
          sub: existing.user.id,
          role: existing.user.role,
          tenantId: existing.user.tenantId,
          sid: nextSession.id,
          ...(scopeVal ? { sessionScope: scopeVal } : {}),
          ...(deviceVal ? { kioskDeviceId: deviceVal } : {}),
        },
        this.env,
      );

      return {
        accessToken,
        refreshToken: nextRefreshToken,
        user: buildAuthUserDto(existing.user),
      };
    }, this.prisma);
  }

  async logout(rawRefreshToken: string | undefined, sessionId?: string): Promise<void> {
    if (!rawRefreshToken && !sessionId) return;

    await withPlatformContext(async (tx) => {
      if (rawRefreshToken) {
        const tokenHash = sha256Hex(rawRefreshToken);
        const session = await tx.authSession.findFirst({ where: { refreshTokenHash: tokenHash } });
        if (session) {
          await tx.authSession.updateMany({
            where: { tokenFamily: session.tokenFamily, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
      } else if (sessionId) {
        await tx.authSession.updateMany({
          where: { id: sessionId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
    }, this.prisma);
  }

  async getCurrentUser(
    userId: string,
    inspectingTenantId?: string,
  ): Promise<AuthUser> {
    return withPlatformContext(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        include: { tenant: true },
      });

      if (!user || !user.isActive) {
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'User session is no longer active');
      }

      if (user.role === 'LIBRARY_OWNER' && user.tenant?.status === 'SUSPENDED') {
        throw new AppError(403, ERROR_CODES.TENANT_SUSPENDED, 'Library account is suspended');
      }

      let inspection: AuthUser['inspection'] = null;
      if (user.role === 'SUPREME_ADMIN' && inspectingTenantId) {
        const inspectedTenant = await tx.tenant.findUnique({
          where: { id: inspectingTenantId },
          select: { id: true, name: true, subdomainSlug: true },
        });
        if (inspectedTenant) {
          inspection = {
            tenantId: inspectedTenant.id,
            tenantName: inspectedTenant.name,
            subdomainSlug: inspectedTenant.subdomainSlug,
            readOnly: true,
          };
        }
      }

      return buildAuthUserDto(user, inspection);
    }, this.prisma);
  }

  async activateAccount(
    input: { token: string; password: string },
    meta: RequestMeta = {},
  ): Promise<{ email: string }> {
    const tokenHash = sha256Hex(input.token);

    return withPlatformContext(async (tx) => {
      const record = await tx.accountToken.findUnique({
        where: { tokenHash },
        include: { user: true },
      });

      if (
        !record ||
        record.type !== 'OWNER_ACTIVATION' ||
        record.usedAt !== null ||
        record.expiresAt <= new Date()
      ) {
        throw new AppError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          'Activation link is invalid or has expired',
        );
      }

      const passwordHash = await hashPassword(input.password);
      const now = new Date();

      await tx.user.update({
        where: { id: record.userId },
        data: {
          passwordHash,
          isActive: true,
          activatedAt: now,
        },
      });

      await tx.accountToken.update({
        where: { id: record.id },
        data: { usedAt: now },
      });

      await tx.auditLog.create({
        data: {
          tenantId: record.user.tenantId,
          actorId: record.userId,
          actorRole: record.user.role,
          action: 'OWNER_ACCOUNT_ACTIVATED',
          entityType: 'User',
          entityId: record.userId,
          ipAddress: meta.ipAddress?.slice(0, 64),
        },
      });

      return { email: record.user.email };
    }, this.prisma);
  }

  async requestPasswordReset(
    email: string,
    meta: RequestMeta = {},
  ): Promise<{ rawToken: string | null; email: string | null; name: string | null; tenantId: string | null }> {
    return withPlatformContext(async (tx) => {
      const user = await tx.user.findUnique({
        where: { email: email.toLowerCase() },
      });

      if (!user || !user.isActive) {
        return { rawToken: null, email: null, name: null, tenantId: null };
      }

      const rawToken = generateOpaqueToken(36);
      const expiresAt = new Date(
        Date.now() + this.env.ACCOUNT_TOKEN_TTL_HOURS * 60 * 60 * 1000,
      );

      await tx.accountToken.create({
        data: {
          userId: user.id,
          type: 'PASSWORD_RESET',
          tokenHash: sha256Hex(rawToken),
          expiresAt,
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId: user.tenantId,
          actorId: user.id,
          actorRole: user.role,
          action: 'PASSWORD_RESET_REQUESTED',
          entityType: 'User',
          entityId: user.id,
          ipAddress: meta.ipAddress?.slice(0, 64),
        },
      });

      return { rawToken, email: user.email, name: user.name, tenantId: user.tenantId };
    }, this.prisma);
  }

  async resetPassword(
    input: { token: string; password: string },
    meta: RequestMeta = {},
  ): Promise<void> {
    const tokenHash = sha256Hex(input.token);

    await withPlatformContext(async (tx) => {
      const record = await tx.accountToken.findUnique({
        where: { tokenHash },
        include: { user: true },
      });

      if (
        !record ||
        record.type !== 'PASSWORD_RESET' ||
        record.usedAt !== null ||
        record.expiresAt <= new Date()
      ) {
        throw new AppError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          'Password reset link is invalid or has expired',
        );
      }

      const passwordHash = await hashPassword(input.password);
      const now = new Date();

      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash },
      });

      await tx.accountToken.update({
        where: { id: record.id },
        data: { usedAt: now },
      });

      await tx.authSession.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: now },
      });

      await tx.auditLog.create({
        data: {
          tenantId: record.user.tenantId,
          actorId: record.userId,
          actorRole: record.user.role,
          action: 'PASSWORD_RESET_COMPLETED',
          entityType: 'User',
          entityId: record.userId,
          ipAddress: meta.ipAddress?.slice(0, 64),
        },
      });
    }, this.prisma);
  }

  async startInspection(
    input: { adminUserId: string; sessionId: string; tenantId: string },
    meta: RequestMeta = {},
  ): Promise<{ accessToken: string; user: AuthUser }> {
    return withPlatformContext(async (tx) => {
      const admin = await tx.user.findUnique({
        where: { id: input.adminUserId },
      });
      if (!admin || admin.role !== 'SUPREME_ADMIN' || !admin.isActive) {
        throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Only Supreme Admin can inspect libraries');
      }

      const tenant = await tx.tenant.findUnique({
        where: { id: input.tenantId },
        select: { id: true, name: true, subdomainSlug: true },
      });
      if (!tenant) {
        throw new AppError(404, ERROR_CODES.TENANT_NOT_FOUND, 'Library not found');
      }

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          actorId: admin.id,
          actorRole: 'SUPREME_ADMIN',
          action: 'INSPECTION_STARTED',
          entityType: 'Tenant',
          entityId: tenant.id,
          ipAddress: meta.ipAddress?.slice(0, 64),
          metadata: { readOnly: true },
        },
      });

      const accessToken = await signAccessToken(
        {
          sub: admin.id,
          role: 'SUPREME_ADMIN',
          tenantId: null,
          sid: input.sessionId,
          inspectingTenantId: tenant.id,
          readOnly: true,
        },
        this.env,
      );

      return {
        accessToken,
        user: buildAuthUserDto(admin, {
          tenantId: tenant.id,
          tenantName: tenant.name,
          subdomainSlug: tenant.subdomainSlug,
          readOnly: true,
        }),
      };
    }, this.prisma);
  }

  async stopInspection(
    input: { adminUserId: string; sessionId: string; inspectingTenantId?: string },
    meta: RequestMeta = {},
  ): Promise<{ accessToken: string; user: AuthUser }> {
    return withPlatformContext(async (tx) => {
      const admin = await tx.user.findUnique({
        where: { id: input.adminUserId },
      });
      if (!admin || admin.role !== 'SUPREME_ADMIN' || !admin.isActive) {
        throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Forbidden');
      }

      if (input.inspectingTenantId) {
        await tx.auditLog.create({
          data: {
            tenantId: input.inspectingTenantId,
            actorId: admin.id,
            actorRole: 'SUPREME_ADMIN',
            action: 'INSPECTION_ENDED',
            entityType: 'Tenant',
            entityId: input.inspectingTenantId,
            ipAddress: meta.ipAddress?.slice(0, 64),
          },
        });
      }

      const accessToken = await signAccessToken(
        {
          sub: admin.id,
          role: 'SUPREME_ADMIN',
          tenantId: null,
          sid: input.sessionId,
        },
        this.env,
      );

      return {
        accessToken,
        user: buildAuthUserDto(admin, null),
      };
    }, this.prisma);
  }
}
