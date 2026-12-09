import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { hashPassword } from '../modules/auth/password.js';
import { signAccessToken } from '../modules/auth/tokens.js';
import { detectImageFormat, LocalTenantFileStorage } from '../utils/uploads.js';

const testEnv = loadEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  MAIN_SAAS_DOMAIN: 'library.masterdesk.in',
  TRUST_PROXY_HOPS: '1',
  JWT_ACCESS_SECRET: 'test-jwt-secret-with-at-least-32-characters-12345',
});

// Minimal valid 1x1 PNG header bytes
const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

function createInMemoryOwnerPrisma() {
  const tenants = new Map<string, any>();
  const users = new Map<string, any>();
  const sessions = new Map<string, any>();
  const librarySettings = new Map<string, any>();
  const tenantDomains = new Map<string, any>();
  const subscriptions = new Map<string, any>();
  const auditLogs: any[] = [];
  let sawReadOnlyTransaction = false;

  const tx = {
    $executeRaw: async () => 1,
    $executeRawUnsafe: async (sql: string) => {
      if (sql.includes('SET TRANSACTION READ ONLY')) {
        sawReadOnlyTransaction = true;
      }
      return 0;
    },
    tenant: {
      findUnique: async ({ where }: any) => tenants.get(where.id) ?? null,
    },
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
    librarySetting: {
      findUnique: async ({ where }: any) =>
        [...librarySettings.values()].find((s) => s.tenantId === where.tenantId) ?? null,
      update: async ({ where, data }: any) => {
        const current = [...librarySettings.values()].find((s) => s.tenantId === where.tenantId)!;
        const updated = { ...current, ...data, updatedAt: new Date() };
        librarySettings.set(current.id, updated);
        return updated;
      },
    },
    tenantDomain: {
      findFirst: async ({ where }: any) =>
        [...tenantDomains.values()].find((d) => d.tenantId === where.tenantId) ?? null,
      findMany: async ({ where }: any) =>
        [...tenantDomains.values()].filter((d) => d.tenantId === where.tenantId),
    },
    customDomain: {
      findMany: async () => [],
    },
    subscription: {
      findFirst: async ({ where }: any) =>
        [...subscriptions.values()].find((s) => s.tenantId === where.tenantId) ?? null,
    },
    seat: { count: async () => 12 },
    shift: { count: async () => 3 },
    booking: { count: async () => 9 },
    student: { count: async () => 8 },
    invoice: { findMany: async () => [{ totalAmount: '1500.00', paidAmount: '500.00' }] },
    payment: {
      findMany: async ({ take }: any) => (take ? [] : [{ amount: '4500.00' }]),
    },
    expense: { findMany: async () => [{ amount: '800.00' }] },
    notification: {
      count: async () => 1,
      findMany: async () => [],
      findFirst: async () => null,
    },
    floorPlanObject: { count: async () => 5 },
    websiteSetting: {
      findUnique: async () => ({
        isPublished: false,
        primaryColor: '#0B3954',
        accentColor: '#FF8427',
      }),
    },
    admission: { findMany: async () => [] },
    auditLog: {
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), ...data };
        auditLogs.push(record);
        return record;
      },
    },
  };

  const prisma = {
    $transaction: async <T>(cb: (clientTx: typeof tx) => Promise<T>) => cb(tx),
  } as unknown as PrismaClient;

  return {
    prisma,
    tenants,
    users,
    sessions,
    librarySettings,
    tenantDomains,
    subscriptions,
    auditLogs,
    wasReadOnlyUsed: () => sawReadOnlyTransaction,
  };
}

describe('Phase 5 Tenant File Storage & Owner Dashboard APIs', () => {
  let tempUploadDir: string;
  let db: ReturnType<typeof createInMemoryOwnerPrisma>;
  let app: ReturnType<typeof createApp>;
  let tenantId: string;
  let ownerToken: string;
  let adminToken: string;

  beforeEach(async () => {
    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lp-uploads-'));
    db = createInMemoryOwnerPrisma();
    const storage = new LocalTenantFileStorage(tempUploadDir);
    app = createApp({ ...testEnv, UPLOAD_DIR: tempUploadDir }, db.prisma, undefined, storage);

    tenantId = randomUUID();
    db.tenants.set(tenantId, {
      id: tenantId,
      name: 'Apex Study Library',
      subdomainSlug: 'apex',
      status: 'ACTIVE',
    });

    const settingId = randomUUID();
    db.librarySettings.set(settingId, {
      id: settingId,
      tenantId,
      libraryDisplayName: 'Apex Study Library',
      logoUrl: null,
      signatureUrl: null,
      stampUrl: null,
      address: 'FC Road, Pune',
      contactNumber: '9876543210',
      email: 'hello@apex.com',
      gstin: null,
      receiptHeader: null,
      receiptFooter: null,
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      directoryListed: false,
      adminDirectoryAllow: true,
    });

    db.tenantDomains.set('dom-1', {
      id: 'dom-1',
      tenantId,
      hostname: 'apex.library.masterdesk.in',
      isPrimary: true,
      isActive: true,
    });

    db.subscriptions.set('sub-1', {
      id: 'sub-1',
      tenantId,
      status: 'ACTIVE',
      trialEndsAt: null,
      plan: { name: 'Growth', maxSeats: 250, maxFloors: 4 },
    });

    const ownerId = randomUUID();
    db.users.set(ownerId, {
      id: ownerId,
      tenantId,
      role: 'LIBRARY_OWNER',
      name: 'Apex Owner',
      email: 'owner@apex.com',
      passwordHash: await hashPassword('OwnerPass123'),
      isActive: true,
      activatedAt: new Date(),
    });

    const adminId = randomUUID();
    db.users.set(adminId, {
      id: adminId,
      tenantId: null,
      role: 'SUPREME_ADMIN',
      name: 'Supreme Admin',
      email: 'admin@library.masterdesk.in',
      passwordHash: await hashPassword('AdminPass123'),
      isActive: true,
      activatedAt: new Date(),
    });

    const ownerSid = randomUUID();
    db.sessions.set(ownerSid, {
      id: ownerSid,
      userId: ownerId,
      tokenFamily: randomUUID(),
      refreshTokenHash: ownerSid,
      expiresAt: new Date(Date.now() + 86_400_000),
      revokedAt: null,
      replacedById: null,
    });
    ownerToken = await signAccessToken(
      { sub: ownerId, role: 'LIBRARY_OWNER', tenantId, sid: ownerSid },
      testEnv,
    );

    const adminSid = randomUUID();
    db.sessions.set(adminSid, {
      id: adminSid,
      userId: adminId,
      tokenFamily: randomUUID(),
      refreshTokenHash: adminSid,
      expiresAt: new Date(Date.now() + 86_400_000),
      revokedAt: null,
      replacedById: null,
    });
    adminToken = await signAccessToken(
      { sub: adminId, role: 'SUPREME_ADMIN', tenantId: null, sid: adminSid },
      testEnv,
    );
  });

  afterAll(async () => {
    if (tempUploadDir) {
      await fs.rm(tempUploadDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('validates image magic bytes and rejects disguised non-image files', async () => {
    expect(detectImageFormat(VALID_PNG_BYTES)?.ext).toBe('png');
    expect(detectImageFormat(Buffer.from('<html>not a png</html>'))).toBeNull();

    const badUpload = await request(app)
      .post('/api/v1/owner/uploads/logo')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('not-an-image-payload'), 'fake.png');

    expect(badUpload.status).toBe(400);
    expect(badUpload.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('serves owner overview metrics and updates branding settings & tenant-scoped logo', async () => {
    const overviewRes = await request(app)
      .get('/api/v1/owner/overview')
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.library.name).toBe('Apex Study Library');
    expect(overviewRes.body.theme).toEqual({
      primaryColor: '#0B3954',
      accentColor: '#FF8427',
    });
    expect(overviewRes.body.metrics.totalSeats).toBe(12);
    expect(overviewRes.body.metrics.monthlyCollections).toBe(4500);
    expect(overviewRes.body.metrics.pendingAmount).toBe(1000);
    expect(overviewRes.body.analytics.occupancyTrend.daily).toHaveLength(7);
    expect(overviewRes.body.analytics.monthlyRevenue).toHaveLength(6);

    const patchRes = await request(app)
      .patch('/api/v1/owner/settings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        libraryDisplayName: 'Apex Elite Library',
        gstin: '27AAAAA0000A1Z5',
        receiptFooter: 'Thank you!',
        directoryListed: true,
        currency: 'INR',
        timezone: 'Asia/Kolkata',
      });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.setting.libraryDisplayName).toBe('Apex Elite Library');
    expect(patchRes.body.setting.directoryListed).toBe(true);

    const uploadRes = await request(app)
      .post('/api/v1/owner/uploads/logo')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', VALID_PNG_BYTES, 'logo.png');

    expect(uploadRes.status).toBe(201);
    const logoUrl = uploadRes.body.asset.publicUrl as string;
    expect(logoUrl).toMatch(new RegExp(`^/api/v1/uploads/tenants/${tenantId}/logo/.+\\.png$`));

    // Verify stored file is served securely
    const fileRes = await request(app).get(logoUrl);
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers['x-content-type-options']).toBe('nosniff');
  });

  it('allows read-only inspection views and rejects branding mutations/uploads with 403 READ_ONLY_ACCESS_DENIED', async () => {
    const inspectStart = await request(app)
      .post('/api/v1/auth/inspection/start')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tenantId });

    const inspectToken = inspectStart.body.accessToken as string;

    const overviewRes = await request(app)
      .get('/api/v1/owner/overview')
      .set('Authorization', `Bearer ${inspectToken}`);
    expect(overviewRes.status).toBe(200);
    expect(db.wasReadOnlyUsed()).toBe(true);

    const blockedPatch = await request(app)
      .patch('/api/v1/owner/settings')
      .set('Authorization', `Bearer ${inspectToken}`)
      .send({
        libraryDisplayName: 'Hacked',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        directoryListed: false,
      });
    expect(blockedPatch.status).toBe(403);
    expect(blockedPatch.body.error.code).toBe('READ_ONLY_ACCESS_DENIED');

    const blockedUpload = await request(app)
      .post('/api/v1/owner/uploads/logo')
      .set('Authorization', `Bearer ${inspectToken}`)
      .attach('file', VALID_PNG_BYTES, 'logo.png');
    expect(blockedUpload.status).toBe(403);
    expect(blockedUpload.body.error.code).toBe('READ_ONLY_ACCESS_DENIED');
  });
});
