import type { NextFunction, Request, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { ERROR_CODES, type AppRole } from '@librarypilot/shared';
import type { AppEnv } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import { withPlatformContext } from '../db/tenantContext.js';
import { AppError, ReadOnlyAccessError } from '../utils/errors.js';
import { verifyAccessToken } from '../modules/auth/tokens.js';

export interface RequestAuthContext {
  userId: string;
  role: AppRole;
  tenantId: string | null;
  sessionId: string;
  inspectingTenantId?: string;
  readOnly: boolean;
  sessionScope?: 'PORTAL' | 'KIOSK_ENROLLMENT';
  kioskDeviceId?: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: RequestAuthContext;
    }
  }
}

const SAFE_READ_ONLY_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function createRequireAuth(
  env: AppEnv,
  prisma: PrismaClient = getPrismaClient(),
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Authentication required');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Authentication required');
    }

    let claims;
    try {
      claims = await verifyAccessToken(token, env);
    } catch {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid or expired access token');
    }

    // Verify user/session/tenant state server-side so suspended/revoked accounts cannot use cached JWTs
    await withPlatformContext(async (tx) => {
      const session = await tx.authSession.findUnique({
        where: { id: claims.sid },
        include: { user: { include: { tenant: true } } },
      });

      if (claims.sessionScope === 'KIOSK_ENROLLMENT') {
        throw new AppError(
          403,
          ERROR_CODES.FORBIDDEN,
          'Kiosk enrollment sessions are restricted to Smart Gate enrollment APIs.',
        );
      }

      if (
        !session ||
        session.revokedAt !== null ||
        session.expiresAt <= new Date() ||
        (session.absoluteExpiresAt && session.absoluteExpiresAt <= new Date()) ||
        (session as { sessionScope?: string }).sessionScope === 'KIOSK_ENROLLMENT' ||
        session.userId !== claims.sub ||
        !session.user.isActive
      ) {
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Session is invalid or revoked');
      }

      if (
        session.user.role === 'LIBRARY_OWNER' &&
        session.user.tenant?.status === 'SUSPENDED'
      ) {
        throw new AppError(403, ERROR_CODES.TENANT_SUSPENDED, 'Library account is suspended');
      }
    }, prisma);

    req.auth = {
      userId: claims.sub,
      role: claims.role,
      tenantId: claims.tenantId,
      sessionId: claims.sid,
      inspectingTenantId: claims.inspectingTenantId,
      readOnly: claims.readOnly === true,
    };

    next();
  };
}

export function requireRole(...allowedRoles: AppRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Authentication required');
    }
    if (!allowedRoles.includes(req.auth.role)) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Insufficient role permissions');
    }
    next();
  };
}

/**
 * Blocks all state-changing HTTP methods when Supreme Admin is inspecting a tenant
 * in Read-Only mode, returning 403 READ_ONLY_ACCESS_DENIED.
 */
export function enforceReadOnlyInspection(
  prisma: PrismaClient = getPrismaClient(),
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    if (!req.auth?.readOnly || SAFE_READ_ONLY_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    if (req.auth.inspectingTenantId) {
      await withPlatformContext(async (tx) => {
        await tx.auditLog.create({
          data: {
            tenantId: req.auth!.inspectingTenantId,
            actorId: req.auth!.userId,
            actorRole: req.auth!.role,
            action: 'READ_ONLY_MUTATION_BLOCKED',
            entityType: 'HttpRequest',
            entityId: `${req.method} ${req.originalUrl}`.slice(0, 120),
            ipAddress: req.ip?.slice(0, 64),
          },
        });
      }, prisma).catch(() => undefined);
    }

    next(new ReadOnlyAccessError());
  };
}

/**
 * Resolves the authoritative tenant context from the authenticated session —
 * never from client-supplied tenant_id headers, query params, or request bodies.
 */
export function resolveEffectiveTenant(req: Request): {
  tenantId: string;
  readOnly: boolean;
} {
  if (!req.auth) {
    throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Authentication required');
  }

  if (req.auth.role === 'LIBRARY_OWNER') {
    if (!req.auth.tenantId) {
      throw new AppError(403, ERROR_CODES.TENANT_NOT_FOUND, 'Owner has no assigned library');
    }
    return { tenantId: req.auth.tenantId, readOnly: false };
  }

  if (req.auth.role === 'SUPREME_ADMIN' && req.auth.inspectingTenantId) {
    return { tenantId: req.auth.inspectingTenantId, readOnly: true };
  }

  throw new AppError(
    403,
    ERROR_CODES.FORBIDDEN,
    'Start a read-only inspection session to view library data',
  );
}
