import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { ERROR_CODES, type AuthUser } from '@librarypilot/shared';
import type { AppEnv } from '../../config/env.js';
import { getPrismaClient } from '../../db/prisma.js';
import { withPlatformContext } from '../../db/tenantContext.js';
import { AppError } from '../../utils/errors.js';
import { hashPassword, verifyPassword } from './password.js';
import { generateOpaqueToken, sha256Hex, signAccessToken } from './tokens.js';

export interface AuthSessionResult {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

export interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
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
  constructor(
    private readonly env: AppEnv,
    private readonly prisma: PrismaClient = getPrismaClient(),
  ) {}

  async login(
    input: { email: string; password: string },
    meta: RequestMeta = {},
  ): Promise<AuthSessionResult> {
    return withPlatformContext(async (tx) => {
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

      const refreshToken = generateOpaqueToken(48);
      const tokenFamily = randomUUID();
      const expiresAt = new Date(
        Date.now() + this.env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
      );

      const session = await tx.authSession.create({
        data: {
          userId: user.id,
          tokenFamily,
          refreshTokenHash: sha256Hex(refreshToken),
          userAgent: meta.userAgent?.slice(0, 512),
          ipAddress: meta.ipAddress?.slice(0, 64),
          expiresAt,
        },
      });

      await tx.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      });

      await tx.auditLog.create({
        data: {
          tenantId: user.tenantId,
          actorId: user.id,
          actorRole: user.role,
          action: 'AUTH_LOGIN',
          entityType: 'AuthSession',
          entityId: session.id,
          ipAddress: meta.ipAddress?.slice(0, 64),
        },
      });

      const accessToken = await signAccessToken(
        {
          sub: user.id,
          role: user.role,
          tenantId: user.tenantId,
          sid: session.id,
        },
        this.env,
      );

      return {
        accessToken,
        refreshToken,
        user: buildAuthUserDto(user),
      };
    }, this.prisma);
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

      // Reuse detection: if a rotated/revoked token is replayed, revoke the entire token family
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

      if (existing.expiresAt <= new Date() || !existing.user.isActive) {
        await tx.authSession.update({
          where: { id: existing.id },
          data: { revokedAt: new Date() },
        });
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Refresh session expired');
      }

      if (
        existing.user.role === 'LIBRARY_OWNER' &&
        existing.user.tenant?.status === 'SUSPENDED'
      ) {
        await tx.authSession.update({
          where: { id: existing.id },
          data: { revokedAt: new Date() },
        });
        throw new AppError(
          403,
          ERROR_CODES.TENANT_SUSPENDED,
          'This library account is currently suspended.',
        );
      }

      const nextRefreshToken = generateOpaqueToken(48);
      const nextExpiresAt = new Date(
        Date.now() + this.env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
      );

      const nextSession = await tx.authSession.create({
        data: {
          userId: existing.userId,
          tokenFamily: existing.tokenFamily,
          refreshTokenHash: sha256Hex(nextRefreshToken),
          userAgent: meta.userAgent?.slice(0, 512),
          ipAddress: meta.ipAddress?.slice(0, 64),
          expiresAt: nextExpiresAt,
        },
      });

      await tx.authSession.update({
        where: { id: existing.id },
        data: { revokedAt: new Date(), replacedById: nextSession.id },
      });

      const accessToken = await signAccessToken(
        {
          sub: existing.user.id,
          role: existing.user.role,
          tenantId: existing.user.tenantId,
          sid: nextSession.id,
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
  ): Promise<{ rawToken: string | null }> {
    return withPlatformContext(async (tx) => {
      const user = await tx.user.findUnique({
        where: { email: email.toLowerCase() },
      });

      if (!user || !user.isActive) {
        return { rawToken: null };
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

      return { rawToken };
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
