import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { AuthService } from '../modules/auth/auth.service.js';
import { hashPassword, verifyPassword } from '../modules/auth/password.js';
import { sha256Hex, signAccessToken, verifyAccessToken } from '../modules/auth/tokens.js';

const testEnv = loadEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  MAIN_SAAS_DOMAIN: 'library.masterdesk.in',
  TRUST_PROXY_HOPS: '1',
  JWT_ACCESS_SECRET: 'test-jwt-secret-with-at-least-32-characters-12345',
});

interface MemUser {
  id: string;
  tenantId: string | null;
  role: 'SUPREME_ADMIN' | 'LIBRARY_OWNER';
  name: string;
  email: string;
  passwordHash: string | null;
  isActive: boolean;
  activatedAt: Date | null;
  lastLoginAt: Date | null;
}

interface MemTenant {
  id: string;
  name: string;
  subdomainSlug: string;
  status: 'ACTIVE' | 'TRIAL' | 'SUSPENDED';
}

interface MemSession {
  id: string;
  userId: string;
  tokenFamily: string;
  refreshTokenHash: string;
  userAgent?: string;
  ipAddress?: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedById: string | null;
}

interface MemToken {
  id: string;
  userId: string;
  type: 'OWNER_ACTIVATION' | 'PASSWORD_RESET';
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
}

interface MemAudit {
  id: string;
  tenantId: string | null;
  actorId: string | null;
  actorRole: 'SUPREME_ADMIN' | 'LIBRARY_OWNER' | null;
  action: string;
  entityType: string;
  entityId: string | null;
  ipAddress: string | null;
}

function createInMemoryAuthPrisma() {
  const tenants = new Map<string, MemTenant>();
  const users = new Map<string, MemUser>();
  const sessions = new Map<string, MemSession>();
  const tokens = new Map<string, MemToken>();
  const auditLogs: MemAudit[] = [];

  const tx = {
    $executeRaw: async () => 1,
    $executeRawUnsafe: async () => 0,
    tenant: {
      findUnique: async ({ where }: { where: { id: string } }) => tenants.get(where.id) ?? null,
    },
    user: {
      findUnique: async ({
        where,
        include,
      }: {
        where: { id?: string; email?: string };
        include?: { tenant?: boolean };
      }) => {
        const user = where.id
          ? users.get(where.id)
          : [...users.values()].find((u) => u.email === where.email);
        if (!user) return null;
        return {
          ...user,
          ...(include?.tenant
            ? { tenant: user.tenantId ? tenants.get(user.tenantId) ?? null : null }
            : {}),
        };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<MemUser>;
      }) => {
        const user = users.get(where.id)!;
        const updated = { ...user, ...data };
        users.set(where.id, updated);
        return updated;
      },
    },
    authSession: {
      create: async ({ data }: { data: Omit<MemSession, 'id' | 'revokedAt' | 'replacedById'> }) => {
        const record: MemSession = {
          id: randomUUID(),
          revokedAt: null,
          replacedById: null,
          ...data,
        };
        sessions.set(record.id, record);
        return record;
      },
      findUnique: async ({
        where,
        include,
      }: {
        where: { id: string };
        include?: { user?: { include?: { tenant?: boolean } } };
      }) => {
        const s = sessions.get(where.id);
        if (!s) return null;
        if (!include?.user) return s;
        const user = users.get(s.userId)!;
        return {
          ...s,
          user: {
            ...user,
            tenant: user.tenantId ? tenants.get(user.tenantId) ?? null : null,
          },
        };
      },
      findFirst: async ({
        where,
        include,
      }: {
        where: { refreshTokenHash: string };
        include?: { user?: { include?: { tenant?: boolean } } };
      }) => {
        const s = [...sessions.values()].find(
          (item) => item.refreshTokenHash === where.refreshTokenHash,
        );
        if (!s) return null;
        if (!include?.user) return s;
        const user = users.get(s.userId)!;
        return {
          ...s,
          user: {
            ...user,
            tenant: user.tenantId ? tenants.get(user.tenantId) ?? null : null,
          },
        };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<MemSession>;
      }) => {
        const s = sessions.get(where.id)!;
        const updated = { ...s, ...data };
        sessions.set(where.id, updated);
        return updated;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id?: string; tokenFamily?: string; userId?: string; revokedAt?: null };
        data: Partial<MemSession>;
      }) => {
        let count = 0;
        for (const [id, s] of sessions.entries()) {
          if (where.id && s.id !== where.id) continue;
          if (where.tokenFamily && s.tokenFamily !== where.tokenFamily) continue;
          if (where.userId && s.userId !== where.userId) continue;
          if (where.revokedAt === null && s.revokedAt !== null) continue;
          sessions.set(id, { ...s, ...data });
          count++;
        }
        return { count };
      },
    },
    accountToken: {
      create: async ({ data }: { data: Omit<MemToken, 'id' | 'usedAt'> }) => {
        const record: MemToken = { id: randomUUID(), usedAt: null, ...data };
        tokens.set(record.id, record);
        return record;
      },
      findUnique: async ({
        where,
      }: {
        where: { tokenHash: string };
      }) => {
        const t = [...tokens.values()].find((item) => item.tokenHash === where.tokenHash);
        if (!t) return null;
        return { ...t, user: users.get(t.userId)! };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<MemToken>;
      }) => {
        const t = tokens.get(where.id)!;
        const updated = { ...t, ...data };
        tokens.set(where.id, updated);
        return updated;
      },
    },
    auditLog: {
      create: async ({ data }: { data: Partial<MemAudit> & { action: string; entityType: string } }) => {
        const log: MemAudit = {
          id: randomUUID(),
          tenantId: data.tenantId ?? null,
          actorId: data.actorId ?? null,
          actorRole: data.actorRole ?? null,
          action: data.action,
          entityType: data.entityType,
          entityId: data.entityId ?? null,
          ipAddress: data.ipAddress ?? null,
        };
        auditLogs.push(log);
        return log;
      },
    },
  };

  const prisma = {
    $transaction: async <T>(cb: (clientTx: typeof tx) => Promise<T>) => cb(tx),
  } as unknown as PrismaClient;

  return { prisma, tenants, users, sessions, tokens, auditLogs };
}

describe('Argon2id & JWT utilities', () => {
  it('hashes and verifies passwords with Argon2id', async () => {
    const hashed = await hashPassword('StrongPass123');
    expect(hashed.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hashed, 'StrongPass123')).toBe(true);
    expect(await verifyPassword(hashed, 'WrongPass123')).toBe(false);
  });

  it('signs and verifies access token claims including inspection flags', async () => {
    const token = await signAccessToken(
      {
        sub: 'user-1',
        role: 'SUPREME_ADMIN',
        tenantId: null,
        sid: 'sess-1',
        inspectingTenantId: 'tenant-1',
        readOnly: true,
      },
      testEnv,
    );
    const decoded = await verifyAccessToken(token, testEnv);
    expect(decoded).toEqual({
      sub: 'user-1',
      role: 'SUPREME_ADMIN',
      tenantId: null,
      sid: 'sess-1',
      inspectingTenantId: 'tenant-1',
      readOnly: true,
    });
  });
});

describe('Phase 3 Auth, RBAC, Refresh Rotation & Read-Only Inspection', () => {
  let db: ReturnType<typeof createInMemoryAuthPrisma>;
  let app: ReturnType<typeof createApp>;
  let adminId: string;
  let ownerId: string;
  let tenantId: string;

  beforeEach(async () => {
    db = createInMemoryAuthPrisma();
    app = createApp(testEnv, db.prisma);

    tenantId = randomUUID();
    db.tenants.set(tenantId, {
      id: tenantId,
      name: 'Apex Study Library',
      subdomainSlug: 'apex',
      status: 'ACTIVE',
    });

    adminId = randomUUID();
    db.users.set(adminId, {
      id: adminId,
      tenantId: null,
      role: 'SUPREME_ADMIN',
      name: 'Supreme Admin',
      email: 'admin@library.masterdesk.in',
      passwordHash: await hashPassword('AdminPass123'),
      isActive: true,
      activatedAt: new Date(),
      lastLoginAt: null,
    });

    ownerId = randomUUID();
    db.users.set(ownerId, {
      id: ownerId,
      tenantId,
      role: 'LIBRARY_OWNER',
      name: 'Apex Owner',
      email: 'owner@apex.com',
      passwordHash: await hashPassword('OwnerPass123'),
      isActive: true,
      activatedAt: new Date(),
      lastLoginAt: null,
    });
  });

  it('authenticates users, rotates refresh tokens, and revokes family on token reuse', async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@apex.com', password: 'OwnerPass123' });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.role).toBe('LIBRARY_OWNER');
    expect(loginRes.body.user.tenantId).toBe(tenantId);

    const firstCookies = loginRes.headers['set-cookie'] as unknown as string[];
    expect(firstCookies[0]).toContain('lp_refresh_token=');
    expect(firstCookies[0]).toContain('HttpOnly');

    // Rotate once
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', firstCookies);

    expect(refreshRes.status).toBe(200);
    const rotatedCookies = refreshRes.headers['set-cookie'] as unknown as string[];
    expect(rotatedCookies[0]).not.toEqual(firstCookies[0]);

    // Replay old token -> triggers reuse detection and revokes the family
    const replayRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', firstCookies);

    expect(replayRes.status).toBe(401);
    expect(db.auditLogs.some((a) => a.action === 'AUTH_REFRESH_REUSE_DETECTED')).toBe(true);

    // Even the newer rotated token in that family is now revoked
    const afterRevokeRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', rotatedCookies);
    expect(afterRevokeRes.status).toBe(401);
  });

  it('blocks suspended tenants on login and authenticated requests', async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@apex.com', password: 'OwnerPass123' });
    expect(loginRes.status).toBe(200);

    db.tenants.get(tenantId)!.status = 'SUSPENDED';

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginRes.body.accessToken}`);
    expect(meRes.status).toBe(403);
    expect(meRes.body.error.code).toBe('TENANT_SUSPENDED');

    const blockedLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@apex.com', password: 'OwnerPass123' });
    expect(blockedLogin.status).toBe(403);
    expect(blockedLogin.body.error.code).toBe('TENANT_SUSPENDED');
  });

  it('activates owner accounts via single-use expiring token and supports password reset', async () => {
    const invitedOwnerId = randomUUID();
    db.users.set(invitedOwnerId, {
      id: invitedOwnerId,
      tenantId,
      role: 'LIBRARY_OWNER',
      name: 'New Owner',
      email: 'new@apex.com',
      passwordHash: null,
      isActive: false,
      activatedAt: null,
      lastLoginAt: null,
    });

    const rawActivationToken = 'activation-token-value-1234567890';
    db.tokens.set('tok-1', {
      id: 'tok-1',
      userId: invitedOwnerId,
      type: 'OWNER_ACTIVATION',
      tokenHash: sha256Hex(rawActivationToken),
      expiresAt: new Date(Date.now() + 60_000),
      usedAt: null,
    });

    const activateRes = await request(app)
      .post('/api/v1/auth/activate')
      .send({ token: rawActivationToken, password: 'NewOwnerPass123' });
    expect(activateRes.status).toBe(200);
    expect(activateRes.body.email).toBe('new@apex.com');

    // Second use of same activation token must fail
    const replayActivate = await request(app)
      .post('/api/v1/auth/activate')
      .send({ token: rawActivationToken, password: 'AnotherPass123' });
    expect(replayActivate.status).toBe(400);

    // Can now log in
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'new@apex.com', password: 'NewOwnerPass123' });
    expect(loginRes.status).toBe(200);

    // Password reset flow
    const authService = new AuthService(testEnv, db.prisma);
    const { rawToken } = await authService.requestPasswordReset('new@apex.com');
    expect(rawToken).toBeTruthy();

    const resetRes = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: rawToken, password: 'ResetPass456' });
    expect(resetRes.status).toBe(200);

    const newLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'new@apex.com', password: 'ResetPass456' });
    expect(newLoginRes.status).toBe(200);
  });

  it('enforces RBAC and strictly rejects mutations during Supreme Admin Read-Only Inspection', async () => {
    const ownerLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@apex.com', password: 'OwnerPass123' });

    // Owner cannot access Supreme Admin endpoint
    const ownerToAdmin = await request(app)
      .get('/api/v1/admin/session')
      .set('Authorization', `Bearer ${ownerLogin.body.accessToken}`);
    expect(ownerToAdmin.status).toBe(403);

    // Owner can mutate their own workspace
    const ownerPost = await request(app)
      .post('/api/v1/owner/context')
      .set('Authorization', `Bearer ${ownerLogin.body.accessToken}`);
    expect(ownerPost.status).toBe(200);
    expect(ownerPost.body.readOnly).toBe(false);

    // Supreme Admin logs in
    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@library.masterdesk.in', password: 'AdminPass123' });
    expect(adminLogin.status).toBe(200);

    // Supreme Admin cannot access owner context without starting inspection
    const adminNoInspect = await request(app)
      .get('/api/v1/owner/context')
      .set('Authorization', `Bearer ${adminLogin.body.accessToken}`);
    expect(adminNoInspect.status).toBe(403);

    // Start Read-Only Inspection
    const inspectStart = await request(app)
      .post('/api/v1/auth/inspection/start')
      .set('Authorization', `Bearer ${adminLogin.body.accessToken}`)
      .send({ tenantId });
    expect(inspectStart.status).toBe(200);
    expect(inspectStart.body.user.inspection.readOnly).toBe(true);

    const inspectToken = inspectStart.body.accessToken as string;

    // GET succeeds in read-only mode
    const inspectGet = await request(app)
      .get('/api/v1/owner/context')
      .set('Authorization', `Bearer ${inspectToken}`);
    expect(inspectGet.status).toBe(200);
    expect(inspectGet.body).toEqual({ ok: true, tenantId, readOnly: true });

    // Any mutation is rejected with 403 READ_ONLY_ACCESS_DENIED and logged
    const inspectPost = await request(app)
      .post('/api/v1/owner/context')
      .set('Authorization', `Bearer ${inspectToken}`);
    expect(inspectPost.status).toBe(403);
    expect(inspectPost.body.error.code).toBe('READ_ONLY_ACCESS_DENIED');

    expect(db.auditLogs.some((a) => a.action === 'INSPECTION_STARTED')).toBe(true);
    expect(db.auditLogs.some((a) => a.action === 'READ_ONLY_MUTATION_BLOCKED')).toBe(true);

    // Stop inspection
    const inspectStop = await request(app)
      .post('/api/v1/auth/inspection/stop')
      .set('Authorization', `Bearer ${inspectToken}`);
    expect(inspectStop.status).toBe(200);
    expect(inspectStop.body.user.inspection).toBeNull();
    expect(db.auditLogs.some((a) => a.action === 'INSPECTION_ENDED')).toBe(true);
  });
});
