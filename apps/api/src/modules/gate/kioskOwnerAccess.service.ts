import type { PrismaClient } from '@prisma/client';
import {
  ERROR_CODES,
  KIOSK_OWNER_SESSION_TTL_MS,
  type AuthUser,
  type EnrollStudentFaceInput,
  type HostClassification,
} from '@librarypilot/shared';
import type { AppEnv } from '../../config/env.js';
import { getPrismaClient } from '../../db/prisma.js';
import { withPlatformContext, withTenantContext } from '../../db/tenantContext.js';
import { AppError } from '../../utils/errors.js';
import { AuthService } from '../auth/auth.service.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import {
  sha256Hex,
  signKioskPinTicket,
  verifyAccessToken,
  verifyKioskPinTicket,
} from '../auth/tokens.js';
import type { EmailService } from '../email/email.service.js';
import type { AuthenticatedKioskContext, SmartGateService } from './smartGate.service.js';

const PIN_MAX_ATTEMPTS = 5;
const PIN_LOCKOUT_MS = 10 * 60 * 1000;
const PIN_GRANT_TTL_SEC = 5 * 60;
const PIN_WINDOW_MAX_SEC = 15 * 60;

export interface AuthenticatedKioskOwner {
  userId: string;
  role: 'LIBRARY_OWNER';
  tenantId: string;
  sessionId: string;
  name: string;
  email: string;
  sessionExpiresAt: Date;
}

export class KioskOwnerAccessService {
  private readonly authService: AuthService;

  constructor(
    private readonly env: AppEnv,
    private readonly prisma: PrismaClient = getPrismaClient(),
    private readonly smartGateService: SmartGateService,
    emailService?: EmailService,
  ) {
    this.authService = new AuthService(env, prisma, emailService);
  }

  async getPinStatus(tenantId: string) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const setting = await tx.librarySetting.findFirst({
          where: { tenantId },
          select: {
            gateKioskPinHash: true,
            gateKioskPinUpdatedAt: true,
            gateKioskPinLockedUntil: true,
          },
        });
        const now = new Date();
        const lockedUntil =
          setting?.gateKioskPinLockedUntil && setting.gateKioskPinLockedUntil > now
            ? setting.gateKioskPinLockedUntil
            : null;
        return {
          pinConfigured: Boolean(setting?.gateKioskPinHash),
          pinUpdatedAt: setting?.gateKioskPinUpdatedAt ?? null,
          lockedUntil,
        };
      },
      { readOnly: true, client: this.prisma },
    );
  }

  async setKioskPin(
    tenantId: string,
    pin: string,
    actor: { userId: string; role: 'LIBRARY_OWNER' | 'SUPREME_ADMIN'; ipAddress?: string },
  ) {
    const pinHash = await hashPassword(pin);
    const now = new Date();
    return withTenantContext(
      tenantId,
      async (tx) => {
        const setting = await tx.librarySetting.findFirst({
          where: { tenantId },
          select: { id: true },
        });
        if (!setting) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Library settings not found.');
        }

        await tx.librarySetting.update({
          where: { id: setting.id },
          data: {
            gateKioskPinHash: pinHash,
            gateKioskPinUpdatedAt: now,
            gateKioskPinFailedAttempts: 0,
            gateKioskPinLockedUntil: null,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'KIOSK_OWNER_PIN_CONFIGURED',
            entityType: 'LibrarySetting',
            entityId: setting.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
          },
        });

        return { pinConfigured: true, pinUpdatedAt: now };
      },
      { client: this.prisma },
    );
  }

  async verifyPinAndCheckSession(params: {
    kiosk: AuthenticatedKioskContext;
    pin: string;
    rawRefreshCookie?: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const { kiosk, pin, rawRefreshCookie, ipAddress, userAgent } = params;
    const now = new Date();

    // 1. Verify server-side 8-digit PIN with lockout & audit trail
    await withTenantContext(
      kiosk.tenantId,
      async (tx) => {
        const setting = await tx.librarySetting.findFirst({
          where: { tenantId: kiosk.tenantId },
          select: {
            id: true,
            gateKioskPinHash: true,
            gateKioskPinFailedAttempts: true,
            gateKioskPinLockedUntil: true,
          },
        });

        if (!setting?.gateKioskPinHash) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Kiosk 8-digit PIN is not set yet. Sign in with Owner credentials to configure your PIN.',
          );
        }

        if (setting.gateKioskPinLockedUntil && setting.gateKioskPinLockedUntil > now) {
          const waitSec = Math.ceil((setting.gateKioskPinLockedUntil.getTime() - now.getTime()) / 1000);
          throw new AppError(
            429,
            ERROR_CODES.RATE_LIMITED,
            `Too many invalid PIN attempts. Try again in ${waitSec}s.`,
          );
        }

        const matches = await verifyPassword(setting.gateKioskPinHash, pin);
        if (!matches) {
          const nextAttempts = (setting.gateKioskPinFailedAttempts ?? 0) + 1;
          const shouldLock = nextAttempts >= PIN_MAX_ATTEMPTS;
          await tx.librarySetting.update({
            where: { id: setting.id },
            data: {
              gateKioskPinFailedAttempts: shouldLock ? 0 : nextAttempts,
              gateKioskPinLockedUntil: shouldLock
                ? new Date(now.getTime() + PIN_LOCKOUT_MS)
                : null,
            },
          });

          await tx.auditLog.create({
            data: {
              tenantId: kiosk.tenantId,
              action: 'KIOSK_OWNER_PIN_FAILED',
              entityType: 'BiometricDevice',
              entityId: kiosk.deviceId,
              ipAddress: ipAddress?.slice(0, 64),
              metadata: {
                attempts: nextAttempts,
                locked: shouldLock,
              },
            },
          });

          if (shouldLock) {
            throw new AppError(
              429,
              ERROR_CODES.RATE_LIMITED,
              'Maximum PIN attempts reached. Owner Access locked for 10 minutes.',
            );
          }
          throw new AppError(
            401,
            ERROR_CODES.UNAUTHORIZED,
            `Invalid 8-digit PIN. ${PIN_MAX_ATTEMPTS - nextAttempts} attempt(s) remaining.`,
          );
        }

        await tx.librarySetting.update({
          where: { id: setting.id },
          data: {
            gateKioskPinFailedAttempts: 0,
            gateKioskPinLockedUntil: null,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId: kiosk.tenantId,
            action: 'KIOSK_OWNER_PIN_VERIFIED',
            entityType: 'BiometricDevice',
            entityId: kiosk.deviceId,
            ipAddress: ipAddress?.slice(0, 64),
          },
        });
      },
      { client: this.prisma },
    );

    // 2. If valid, non-expired 12-hour KIOSK_ENROLLMENT session exists for this tenant+device, reuse it!
    if (rawRefreshCookie) {
      const reused = await this.tryReuseExistingKioskSession({
        kiosk,
        rawRefreshCookie,
        ipAddress,
        userAgent,
      });
      if (reused) {
        return {
          status: 'AUTHENTICATED' as const,
          ...reused,
        };
      }
    }

    // 3. Otherwise require fresh Owner credentials + OTP (fixed 12h expiry begins after OTP verification)
    const pinGrantToken = await signKioskPinTicket(
      {
        purpose: 'kiosk_pin_grant',
        tenantId: kiosk.tenantId,
        deviceId: kiosk.deviceId,
      },
      PIN_GRANT_TTL_SEC,
      this.env,
    );

    return {
      status: 'NEEDS_CREDENTIALS' as const,
      pinGrantToken,
    };
  }

  private async tryReuseExistingKioskSession(params: {
    kiosk: AuthenticatedKioskContext;
    rawRefreshCookie: string;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<{
    accessToken: string;
    refreshToken: string;
    user: AuthUser;
    sessionExpiresAt: Date;
    pinWindowToken: string;
    pinWindowTtlSeconds: number;
  } | null> {
    const { kiosk, rawRefreshCookie, ipAddress, userAgent } = params;
    const now = new Date();
    const tokenHash = sha256Hex(rawRefreshCookie);

    const validSession = await withPlatformContext(async (tx) => {
      const existing = await tx.authSession.findFirst({
        where: { refreshTokenHash: tokenHash },
        include: { user: { include: { tenant: true } } },
      });
      if (!existing) return null;
      const absExp = (existing as { absoluteExpiresAt?: Date | null }).absoluteExpiresAt ?? null;
      const scope = (existing as { sessionScope?: string }).sessionScope;
      const boundDevice = (existing as { kioskDeviceId?: string | null }).kioskDeviceId;
      if (
        existing.revokedAt !== null ||
        scope !== 'KIOSK_ENROLLMENT' ||
        boundDevice !== kiosk.deviceId ||
        existing.user.role !== 'LIBRARY_OWNER' ||
        existing.user.tenantId !== kiosk.tenantId ||
        !existing.user.isActive ||
        existing.user.tenant?.status === 'SUSPENDED' ||
        existing.expiresAt <= now ||
        !absExp ||
        absExp <= now
      ) {
        return null;
      }
      return { id: existing.id, absoluteExpiresAt: absExp };
    }, this.prisma);

    if (!validSession) {
      return null;
    }

    const refreshed = await this.authService.refresh(rawRefreshCookie, {
      ipAddress,
      userAgent,
    });

    const remainingMs = validSession.absoluteExpiresAt.getTime() - Date.now();
    if (remainingMs <= 1000) {
      return null;
    }

    const pinWindowTtlSeconds = Math.min(
      PIN_WINDOW_MAX_SEC,
      Math.max(1, Math.floor(remainingMs / 1000)),
    );
    const pinWindowToken = await signKioskPinTicket(
      {
        purpose: 'kiosk_pin_window',
        tenantId: kiosk.tenantId,
        deviceId: kiosk.deviceId,
      },
      pinWindowTtlSeconds,
      this.env,
    );

    return {
      accessToken: refreshed.accessToken,
      refreshToken: refreshed.refreshToken,
      user: refreshed.user,
      sessionExpiresAt: validSession.absoluteExpiresAt,
      pinWindowToken,
      pinWindowTtlSeconds,
    };
  }

  private async verifyPinGrantIfConfigured(kiosk: AuthenticatedKioskContext, pinGrantToken?: string) {
    const status = await this.getPinStatus(kiosk.tenantId);
    if (!status.pinConfigured) {
      return { pinConfigured: false };
    }
    if (!pinGrantToken) {
      throw new AppError(
        401,
        ERROR_CODES.UNAUTHORIZED,
        'Verify the 8-digit Kiosk PIN before signing in.',
      );
    }
    let claims;
    try {
      claims = await verifyKioskPinTicket(pinGrantToken, 'kiosk_pin_grant', this.env);
    } catch {
      throw new AppError(
        401,
        ERROR_CODES.UNAUTHORIZED,
        'PIN verification expired. Re-enter the 8-digit Kiosk PIN.',
      );
    }
    if (claims.tenantId !== kiosk.tenantId || claims.deviceId !== kiosk.deviceId) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'PIN ticket does not match this kiosk device.');
    }
    return { pinConfigured: true };
  }

  async loginWithCredentials(params: {
    kiosk: AuthenticatedKioskContext;
    email: string;
    password: string;
    pinGrantToken?: string;
    ipAddress?: string;
    userAgent?: string;
    hostContext?: HostClassification;
  }) {
    await this.verifyPinGrantIfConfigured(params.kiosk, params.pinGrantToken);
    return this.authService.login(
      {
        email: params.email,
        password: params.password,
        portal: 'owner',
        tenantSlug: params.kiosk.subdomainSlug,
      },
      {
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        hostContext: params.hostContext,
      },
    );
  }

  async resendOtp(params: {
    challengeToken: string;
    ipAddress?: string;
    userAgent?: string;
    hostContext?: HostClassification;
  }) {
    return this.authService.resendLoginOtp(
      { challengeToken: params.challengeToken },
      {
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        hostContext: params.hostContext,
      },
    );
  }

  async verifyOtpAndEstablish12hSession(params: {
    kiosk: AuthenticatedKioskContext;
    challengeToken: string;
    otp: string;
    pinGrantToken?: string;
    ipAddress?: string;
    userAgent?: string;
    hostContext?: HostClassification;
  }) {
    const { pinConfigured } = await this.verifyPinGrantIfConfigured(
      params.kiosk,
      params.pinGrantToken,
    );

    const authRes = await this.authService.verifyLoginOtp(
      {
        challengeToken: params.challengeToken,
        otp: params.otp,
      },
      {
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        hostContext: params.hostContext,
      },
      {
        sessionScope: 'KIOSK_ENROLLMENT',
        kioskDeviceId: params.kiosk.deviceId,
        fixedExpiresMs: KIOSK_OWNER_SESSION_TTL_MS,
        expectedTenantId: params.kiosk.tenantId,
      },
    );

    const sessionExpiresAt =
      authRes.expiresAt ?? new Date(Date.now() + KIOSK_OWNER_SESSION_TTL_MS);
    const pinWindowTtlSeconds = Math.min(
      PIN_WINDOW_MAX_SEC,
      Math.max(1, Math.floor((sessionExpiresAt.getTime() - Date.now()) / 1000)),
    );
    const pinWindowToken = await signKioskPinTicket(
      {
        purpose: 'kiosk_pin_window',
        tenantId: params.kiosk.tenantId,
        deviceId: params.kiosk.deviceId,
      },
      pinWindowTtlSeconds,
      this.env,
    );

    return {
      accessToken: authRes.accessToken,
      refreshToken: authRes.refreshToken,
      user: authRes.user,
      sessionExpiresAt,
      pinWindowToken,
      pinWindowTtlSeconds,
      pinConfigured,
    };
  }

  async resumeOnBrowserRefresh(params: {
    kiosk: AuthenticatedKioskContext;
    rawRefreshCookie?: string;
    rawPinWindowCookie?: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    if (!params.rawPinWindowCookie) {
      throw new AppError(
        401,
        ERROR_CODES.UNAUTHORIZED,
        'Enter the 8-digit Kiosk PIN to unlock Owner Enrollment.',
      );
    }

    try {
      const claims = await verifyKioskPinTicket(
        params.rawPinWindowCookie,
        'kiosk_pin_window',
        this.env,
      );
      if (
        claims.tenantId !== params.kiosk.tenantId ||
        claims.deviceId !== params.kiosk.deviceId
      ) {
        throw new Error('Device mismatch');
      }
    } catch {
      throw new AppError(
        401,
        ERROR_CODES.UNAUTHORIZED,
        'Kiosk Owner unlock expired or locked. Re-enter the 8-digit PIN.',
      );
    }

    if (!params.rawRefreshCookie) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Owner session expired. Sign in again.');
    }

    const reused = await this.tryReuseExistingKioskSession({
      kiosk: params.kiosk,
      rawRefreshCookie: params.rawRefreshCookie,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });
    if (!reused) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Owner 12-hour session expired. Sign in again.');
    }
    const pinStatus = await this.getPinStatus(params.kiosk.tenantId);
    return {
      ...reused,
      pinConfigured: pinStatus.pinConfigured,
    };
  }

  async logoutKioskOwner(rawRefreshCookie?: string, sessionId?: string) {
    await this.authService.logout(rawRefreshCookie, sessionId);
  }

  async authenticateKioskOwnerBearer(
    kiosk: AuthenticatedKioskContext,
    rawBearerToken?: string,
  ): Promise<AuthenticatedKioskOwner> {
    if (!rawBearerToken || !rawBearerToken.startsWith('Bearer ')) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Owner kiosk session authentication required.');
    }
    const token = rawBearerToken.slice('Bearer '.length).trim();
    if (!token) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Missing bearer token.');
    }

    let claims;
    try {
      claims = await verifyAccessToken(token, this.env);
    } catch {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Expired or invalid kiosk owner access token.');
    }

    if (
      claims.sessionScope !== 'KIOSK_ENROLLMENT' ||
      claims.kioskDeviceId !== kiosk.deviceId ||
      claims.role !== 'LIBRARY_OWNER' ||
      claims.tenantId !== kiosk.tenantId
    ) {
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        'Token is not authorized for this kiosk enrollment device.',
      );
    }

    const now = new Date();
    const verified = await withPlatformContext(async (tx) => {
      const session = await tx.authSession.findUnique({
        where: { id: claims.sid },
        include: { user: { include: { tenant: true } } },
      });

      const absExp = (session as { absoluteExpiresAt?: Date | null } | null)?.absoluteExpiresAt ?? null;
      const scope = (session as { sessionScope?: string } | null)?.sessionScope;
      const boundDevice = (session as { kioskDeviceId?: string | null } | null)?.kioskDeviceId;

      if (
        !session ||
        session.revokedAt !== null ||
        scope !== 'KIOSK_ENROLLMENT' ||
        boundDevice !== kiosk.deviceId ||
        session.expiresAt <= now ||
        !absExp ||
        absExp <= now ||
        session.userId !== claims.sub ||
        !session.user.isActive ||
        session.user.role !== 'LIBRARY_OWNER' ||
        session.user.tenantId !== kiosk.tenantId
      ) {
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Kiosk owner session has expired or been revoked.');
      }

      if (session.user.tenant?.status === 'SUSPENDED') {
        throw new AppError(403, ERROR_CODES.TENANT_SUSPENDED, 'Library account is suspended.');
      }

      return {
        userId: session.user.id,
        role: 'LIBRARY_OWNER' as const,
        tenantId: kiosk.tenantId,
        sessionId: session.id,
        name: session.user.name,
        email: session.user.email,
        sessionExpiresAt: absExp,
      };
    }, this.prisma);

    return verified;
  }

  async listStudentsForEnrollment(
    kiosk: AuthenticatedKioskContext,
    owner: AuthenticatedKioskOwner,
    query?: string,
  ) {
    return withTenantContext(
      kiosk.tenantId,
      async (tx) => {
        const [students, faceProfiles, bookings] = await Promise.all([
          tx.student.findMany({
            where: { tenantId: kiosk.tenantId },
            orderBy: { fullName: 'asc' },
            select: {
              id: true,
              fullName: true,
              mobile: true,
              isActive: true,
              admissions: {
                where: { status: 'ACTIVE' },
                orderBy: { createdAt: 'desc' },
                take: 1,
                select: { admissionNo: true },
              },
            },
          }),
          tx.studentFaceProfile.findMany({
            where: { tenantId: kiosk.tenantId },
            select: {
              id: true,
              studentId: true,
              status: true,
              sampleCount: true,
              qualityScore: true,
              modelVersion: true,
              updatedAt: true,
            },
          }),
          tx.booking.findMany({
            where: { tenantId: kiosk.tenantId, status: { in: ['BOOKED', 'RESERVED'] } },
            include: {
              shift: { select: { id: true, name: true, shortLabel: true, startTime: true, endTime: true } },
            },
          }),
        ]);

        const profileMap = new Map(faceProfiles.map((p) => [p.studentId, p]));
        const shiftMap = new Map<
          string,
          Array<{ shiftId: string; shiftName: string; shiftShortLabel: string; startTime: string; endTime: string }>
        >();
        for (const b of bookings) {
          if (!b.shift) continue;
          const arr = shiftMap.get(b.studentId) ?? [];
          arr.push({
            shiftId: b.shift.id,
            shiftName: b.shift.name,
            shiftShortLabel: b.shift.shortLabel ?? b.shift.name.slice(0, 1).toUpperCase(),
            startTime: b.shift.startTime,
            endTime: b.shift.endTime,
          });
          shiftMap.set(b.studentId, arr);
        }

        const q = query?.trim().toLowerCase() ?? '';
        const filtered = students
          .filter((s) => {
            if (!q) return true;
            const admNo = s.admissions[0]?.admissionNo?.toLowerCase() ?? '';
            return (
              s.fullName.toLowerCase().includes(q) ||
              s.mobile.toLowerCase().includes(q) ||
              s.id.toLowerCase().includes(q) ||
              admNo.includes(q)
            );
          })
          .map((s) => ({
            id: s.id,
            fullName: s.fullName,
            mobile: s.mobile,
            isActive: s.isActive,
            admissionNo: s.admissions[0]?.admissionNo ?? null,
            activeShifts: shiftMap.get(s.id) ?? [],
            faceProfile: profileMap.get(s.id) ?? null,
          }));

        return {
          owner: { name: owner.name, email: owner.email },
          libraryName: kiosk.tenantName,
          sessionExpiresAt: owner.sessionExpiresAt,
          students: filtered,
        };
      },
      { readOnly: true, client: this.prisma },
    );
  }

  async enrollStudentFaceViaKiosk(params: {
    kiosk: AuthenticatedKioskContext;
    owner: AuthenticatedKioskOwner;
    studentId: string;
    input: EnrollStudentFaceInput;
    ipAddress?: string;
  }) {
    return this.smartGateService.enrollStudentFace(
      params.kiosk.tenantId,
      params.studentId,
      params.input,
      {
        userId: params.owner.userId,
        role: params.owner.role,
        ipAddress: params.ipAddress,
      },
    );
  }
}
