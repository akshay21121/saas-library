import { randomUUID } from 'node:crypto';
import os from 'node:os';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { hashPassword } from '../modules/auth/password.js';
import { signAccessToken } from '../modules/auth/tokens.js';
import { LocalTenantFileStorage } from '../utils/uploads.js';

const testEnv = loadEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  MAIN_SAAS_DOMAIN: 'library.masterdesk.in',
  TRUST_PROXY_HOPS: '1',
  JWT_ACCESS_SECRET: 'test-jwt-secret-with-at-least-32-characters-12345',
});

function createSecurityAuditPrisma() {
  const tenants = new Map<string, any>();
  const users = new Map<string, any>();
  const sessions = new Map<string, any>();
  const shifts = new Map<string, any>();
  const auditLogs: any[] = [];

  const tx = {
    $executeRaw: async () => 1,
    $executeRawUnsafe: async () => 0,
    tenant: { findUnique: async ({ where }: any) => tenants.get(where.id) ?? null, findFirst: async ({ where }: any) => [...tenants.values()].find((t) => t.subdomainSlug === where.subdomainSlug) ?? null },
    user: {
      findUnique: async ({ where, include }: any) => {
        const u = where.id
          ? users.get(where.id)
          : [...users.values()].find((item) => item.email === where.email);
        if (!u) return null;
        return {
          ...u,
          ...(include?.tenant ? { tenant: u.tenantId ? tenants.get(u.tenantId) : null } : {}),
        };
      },
      update: async ({ where, data }: any) => {
        const updated = { ...users.get(where.id), ...data };
        users.set(where.id, updated);
        return updated;
      },
    },
    authSession: {
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), revokedAt: null, replacedById: null, ...data };
        sessions.set(record.id, record);
        return record;
      },
      findUnique: async ({ where, include }: any) => {
        const s = sessions.get(where.id);
        if (!s) return null;
        if (!include?.user) return s;
        const user = users.get(s.userId);
        return {
          ...s,
          user: { ...user, tenant: user.tenantId ? tenants.get(user.tenantId) : null },
        };
      },
    },
    shift: {
      findMany: async ({ where }: any) => [...shifts.values()].filter((s) => s.tenantId === where.tenantId),
    },
    booking: { findMany: async () => [] },
    feeStructure: { findMany: async () => [] },
    auditLog: {
      create: async ({ data }: any) => {
        const rec = { id: randomUUID(), ...data };
        auditLogs.push(rec);
        return rec;
      },
    },
  };

  return {
    prisma: {
      $transaction: async <T>(cb: (clientTx: typeof tx) => Promise<T>) => cb(tx),
    } as unknown as PrismaClient,
    tenants,
    users,
    sessions,
    shifts,
  };
}

describe('Phase 15 Security & Isolation Audit', () => {
  let db: ReturnType<typeof createSecurityAuditPrisma>;
  let app: ReturnType<typeof createApp>;
  let ownerAToken: string;
  let adminToken: string;
  const tenantA = randomUUID();
  const tenantB = randomUUID();

  beforeEach(async () => {
    db = createSecurityAuditPrisma();
    app = createApp(testEnv, db.prisma, undefined, new LocalTenantFileStorage(os.tmpdir()));

    db.tenants.set(tenantA, { id: tenantA, name: 'Tenant A', subdomainSlug: 'tenanta', status: 'ACTIVE' });
    db.tenants.set(tenantB, { id: tenantB, name: 'Suspended B', subdomainSlug: 'suspendedb', status: 'SUSPENDED' });
    db.shifts.set('sh-b', { id: 'sh-b', tenantId: tenantB, name: 'Secret B Shift', shortLabel: 'B' });

    db.users.set('u-a', {
      id: 'u-a',
      tenantId: tenantA,
      name: 'Owner A',
      email: 'a@apex.com',
      passwordHash: await hashPassword('PassA123!'),
      role: 'LIBRARY_OWNER',
      isActive: true,
    });
    db.users.set('u-admin', {
      id: 'u-admin',
      tenantId: null,
      name: 'Admin',
      email: 'admin@librarypilot.in',
      passwordHash: await hashPassword('AdminPass123!'),
      role: 'SUPREME_ADMIN',
      isActive: true,
    });

    const ownerASid = randomUUID();
    db.sessions.set(ownerASid, {
      id: ownerASid,
      userId: 'u-a',
      tokenFamily: randomUUID(),
      refreshTokenHash: ownerASid,
      expiresAt: new Date(Date.now() + 86_400_000),
      revokedAt: null,
      replacedById: null,
    });
    ownerAToken = await signAccessToken(
      { sub: 'u-a', role: 'LIBRARY_OWNER', tenantId: tenantA, sid: ownerASid },
      testEnv,
    );

    const adminSid = randomUUID();
    db.sessions.set(adminSid, {
      id: adminSid,
      userId: 'u-admin',
      tokenFamily: randomUUID(),
      refreshTokenHash: adminSid,
      expiresAt: new Date(Date.now() + 86_400_000),
      revokedAt: null,
      replacedById: null,
    });
    adminToken = await signAccessToken(
      { sub: 'u-admin', role: 'SUPREME_ADMIN', tenantId: null, sid: adminSid },
      testEnv,
    );
  });

  it('ignores client-supplied tenantId overrides and blocks cross-role & path-traversal access', async () => {
    // Owner A tries passing tenantB in query/headers -> still receives only Tenant A context (0 shifts, never B's shift)
    const shiftsRes = await request(app)
      .get(`/api/v1/owner/shifts?tenantId=${tenantB}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantB);
    expect(shiftsRes.status).toBe(200);
    expect(shiftsRes.body.shifts).toHaveLength(0);

    // Owner A blocked from Supreme Admin endpoints (403)
    const adminBlocked = await request(app)
      .get('/api/v1/admin/analytics/revenue')
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(adminBlocked.status).toBe(403);

    // Suspended tenant public site blocked (403 TENANT_SUSPENDED)
    const suspendedSite = await request(app)
      .get('/api/v1/public/site')
      .set('Host', 'suspendedb.library.masterdesk.in');
    expect(suspendedSite.status).toBe(403);
    expect(suspendedSite.body.error.code).toBe('TENANT_SUSPENDED');

    // Path traversal upload retrieval rejected
    const traversal = await request(app).get(
      `/api/v1/uploads/tenants/${tenantA}/logo/..%2F..%2Fpackage.json`,
    );
    expect(traversal.status).toBe(404);

    // Read-only inspection blocks Phase 11 website mutations
    const inspectStart = await request(app)
      .post('/api/v1/auth/inspection/start')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tenantId: tenantA });
    const inspectToken = inspectStart.body.accessToken as string;

    const websiteBlocked = await request(app)
      .patch('/api/v1/owner/website/settings')
      .set('Authorization', `Bearer ${inspectToken}`)
      .send({ isPublished: true });
    expect(websiteBlocked.status).toBe(403);
    expect(websiteBlocked.body.error.code).toBe('READ_ONLY_ACCESS_DENIED');
  });
});
