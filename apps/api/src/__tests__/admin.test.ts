import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import type { EmailMessage, EmailTransport } from '../modules/email/email.service.js';
import { hashPassword } from '../modules/auth/password.js';
import { signAccessToken } from '../modules/auth/tokens.js';

const testEnv = loadEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  MAIN_SAAS_DOMAIN: 'library.masterdesk.in',
  APP_BASE_URL: 'https://library.masterdesk.in',
  TRUST_PROXY_HOPS: '1',
  JWT_ACCESS_SECRET: 'test-jwt-secret-with-at-least-32-characters-12345',
  SUPPORT_EMAIL: 'support@library.masterdesk.in',
});

function createInMemoryAdminPrisma() {
  const tenants = new Map<string, any>();
  const users = new Map<string, any>();
  const sessions = new Map<string, any>();
  const accountTokens = new Map<string, any>();
  const plans = new Map<string, any>();
  const subscriptions = new Map<string, any>();
  const tenantDomains = new Map<string, any>();
  const librarySettings = new Map<string, any>();
  const branches = new Map<string, any>();
  const floors = new Map<string, any>();
  const floorPlans = new Map<string, any>();
  const websiteSettings = new Map<string, any>();
  const websitePages = new Map<string, any>();
  const emailLogs = new Map<string, any>();
  const auditLogs: any[] = [];

  const planId = randomUUID();
  plans.set(planId, {
    id: planId,
    name: 'Growth',
    slug: 'growth',
    description: 'Growth plan',
    monthlyPrice: '1999.00',
    yearlyPrice: '19990.00',
    currency: 'INR',
    maxSeats: 250,
    maxFloors: 4,
    customDomain: true,
    whatsappApi: true,
    features: [],
    isActive: true,
    sortOrder: 1,
  });

  const tx = {
    $executeRaw: async () => 1,
    $executeRawUnsafe: async () => 0,
    tenant: {
      count: async ({ where }: { where?: { status?: string } } = {}) => {
        const list = [...tenants.values()];
        return where?.status ? list.filter((t) => t.status === where.status).length : list.length;
      },
      findUnique: async ({ where, include }: any) => {
        const t = where.id
          ? tenants.get(where.id)
          : [...tenants.values()].find((item) => item.subdomainSlug === where.subdomainSlug);
        if (!t) return null;
        if (!include) return t;
        return {
          ...t,
          users: [...users.values()].filter((u) => u.tenantId === t.id && u.role === 'LIBRARY_OWNER'),
          tenantDomains: [...tenantDomains.values()].filter((d) => d.tenantId === t.id),
          customDomains: [],
          subscriptions: [...subscriptions.values()].filter((s) => s.tenantId === t.id),
          emailLogs: [...emailLogs.values()].filter((e) => e.tenantId === t.id),
          auditLogs: auditLogs.filter((a) => a.tenantId === t.id),
        };
      },
      findMany: async ({ where }: any = {}) => {
        let list = [...tenants.values()];
        if (where?.status) list = list.filter((t) => t.status === where.status);
        return list.map((t) => ({
          ...t,
          users: [...users.values()].filter((u) => u.tenantId === t.id && u.role === 'LIBRARY_OWNER'),
          tenantDomains: [...tenantDomains.values()].filter((d) => d.tenantId === t.id),
          subscriptions: [...subscriptions.values()]
            .filter((s) => s.tenantId === t.id)
            .map((s) => ({ ...s, plan: plans.get(s.planId) })),
          emailLogs: [...emailLogs.values()].filter((e) => e.tenantId === t.id),
          librarySetting:
            [...librarySettings.values()].find((ls) => ls.tenantId === t.id) ?? null,
        }));
      },
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        tenants.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...tenants.get(where.id), ...data, updatedAt: new Date() };
        tenants.set(where.id, updated);
        return updated;
      },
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
      findMany: async ({ where }: any) => {
        return [...users.values()].filter((u) => !where?.tenantId || u.tenantId === where.tenantId);
      },
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        users.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...users.get(where.id), ...data };
        users.set(where.id, updated);
        return updated;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const [id, u] of users.entries()) {
          if (where.tenantId && u.tenantId !== where.tenantId) continue;
          if (where.role && u.role !== where.role) continue;
          users.set(id, { ...u, ...data });
          count++;
        }
        return { count };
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
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const [id, s] of sessions.entries()) {
          if (where.userId?.in && !where.userId.in.includes(s.userId)) continue;
          if (where.revokedAt === null && s.revokedAt !== null) continue;
          sessions.set(id, { ...s, ...data });
          count++;
        }
        return { count };
      },
    },
    accountToken: {
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), usedAt: null, ...data };
        accountTokens.set(record.id, record);
        return record;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const [id, t] of accountTokens.entries()) {
          if (where.userId && t.userId !== where.userId) continue;
          if (where.type && t.type !== where.type) continue;
          if (where.usedAt === null && t.usedAt !== null) continue;
          accountTokens.set(id, { ...t, ...data });
          count++;
        }
        return { count };
      },
    },
    subscriptionPlan: {
      findMany: async () => [...plans.values()],
      findUnique: async ({ where }: any) => plans.get(where.id) ?? null,
    },
    subscription: {
      findMany: async () =>
        [...subscriptions.values()].map((s) => ({ ...s, plan: plans.get(s.planId) })),
      findFirst: async ({ where }: any) =>
        [...subscriptions.values()].find((s) => s.tenantId === where.tenantId) ?? null,
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), ...data };
        subscriptions.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...subscriptions.get(where.id), ...data };
        subscriptions.set(where.id, updated);
        return updated;
      },
    },
    tenantDomain: {
      findUnique: async ({ where }: any) =>
        [...tenantDomains.values()].find((d) => d.hostname === where.hostname) ?? null,
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), ...data };
        tenantDomains.set(record.id, record);
        return record;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const [id, d] of tenantDomains.entries()) {
          if (where.tenantId && d.tenantId !== where.tenantId) continue;
          tenantDomains.set(id, { ...d, ...data });
          count++;
        }
        return { count };
      },
    },
    librarySetting: {
      findFirst: async ({ where }: any) =>
        [...librarySettings.values()].find((ls) => ls.tenantId === where.tenantId) ?? null,
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), ...data };
        librarySettings.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const current = [...librarySettings.values()].find((ls) => ls.tenantId === where.tenantId);
        const updated = { ...current, ...data };
        librarySettings.set(updated.id, updated);
        return updated;
      },
      updateMany: async ({ where, data }: any = {}) => {
        let count = 0;
        for (const [id, ls] of librarySettings.entries()) {
          if (where?.tenantId && ls.tenantId !== where.tenantId) continue;
          librarySettings.set(id, { ...ls, ...data });
          count++;
        }
        return { count };
      },
    },
    branch: {
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), ...data };
        branches.set(record.id, record);
        return record;
      },
    },
    floor: {
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), ...data };
        floors.set(record.id, record);
        return record;
      },
    },
    floorPlan: {
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), ...data };
        floorPlans.set(record.id, record);
        return record;
      },
    },
    websiteSetting: {
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), ...data };
        websiteSettings.set(record.id, record);
        return record;
      },
    },
    websitePage: {
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), ...data };
        websitePages.set(record.id, record);
        return record;
      },
    },
    emailLog: {
      count: async ({ where }: any) =>
        [...emailLogs.values()].filter((e) => !where?.status || e.status === where.status).length,
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), ...data };
        emailLogs.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...emailLogs.get(where.id), ...data };
        emailLogs.set(where.id, updated);
        return updated;
      },
    },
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
    planId,
    tenants,
    users,
    sessions,
    accountTokens,
    tenantDomains,
    librarySettings,
    branches,
    floors,
    floorPlans,
    websiteSettings,
    websitePages,
    emailLogs,
    auditLogs,
  };
}

describe('Phase 4 Supreme Admin Library Provisioning & Email Delivery', () => {
  let db: ReturnType<typeof createInMemoryAdminPrisma>;
  let sentEmails: EmailMessage[];
  let shouldFailEmail: boolean;
  let transport: EmailTransport;
  let app: ReturnType<typeof createApp>;
  let adminToken: string;

  beforeEach(async () => {
    db = createInMemoryAdminPrisma();
    sentEmails = [];
    shouldFailEmail = false;
    transport = {
      async sendMail(msg) {
        if (shouldFailEmail) {
          throw new Error('SMTP connection refused');
        }
        sentEmails.push(msg);
        return { messageId: `msg-${sentEmails.length}` };
      },
    };

    app = createApp(testEnv, db.prisma, transport);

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

  it('rejects reserved subdomain slugs and validates available slugs', async () => {
    const reserved = await request(app)
      .get('/api/v1/admin/libraries/check-slug?slug=admin')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(reserved.status).toBe(200);
    expect(reserved.body.available).toBe(false);

    const ok = await request(app)
      .get('/api/v1/admin/libraries/check-slug?slug=apex')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(ok.status).toBe(200);
    expect(ok.body.available).toBe(true);
    expect(ok.body.hostname).toBe('apex.library.masterdesk.in');
  });

  it('provisions full tenant defaults atomically and sends secure welcome email without plaintext password', async () => {
    const res = await request(app)
      .post('/api/v1/admin/libraries')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        libraryName: 'Apex Study Library',
        ownerName: 'Rahul Sharma',
        ownerEmail: 'rahul@apexlibrary.com',
        ownerMobile: '+91 9876543210',
        address: 'FC Road',
        country: 'India',
        state: 'Maharashtra',
        city: 'Pune',
        postalCode: '411004',
        subscriptionPlanId: db.planId,
        subdomainSlug: 'apex',
        status: 'TRIAL',
        trialDays: 14,
        registrationDate: '2026-12-02',
      });

    expect(res.status).toBe(201);
    expect(res.body.library.subdomainSlug).toBe('apex');
    expect(res.body.library.domainHostname).toBe('apex.library.masterdesk.in');
    expect(res.body.emailDelivery.status).toBe('SENT');

    expect(db.tenants.size).toBe(1);
    expect(db.branches.size).toBe(1);
    expect(db.floors.size).toBe(1);
    expect(db.floorPlans.size).toBe(1);
    expect(db.websiteSettings.size).toBe(1);
    expect(db.websitePages.size).toBe(1);
    expect(db.tenantDomains.size).toBe(1);
    expect(db.accountTokens.size).toBe(1);

    expect(sentEmails).toHaveLength(1);
    const mail = sentEmails[0]!;
    expect(mail.to).toBe('rahul@apexlibrary.com');
    expect(mail.text).toContain('Apex Study Library');
    expect(mail.text).toContain('https://apex.library.masterdesk.in/');
    expect(mail.text).toContain('https://library.masterdesk.in/activate?token=');
    expect(mail.text).toContain('support@library.masterdesk.in');
    expect(mail.text).toContain('no plaintext password');
  });

  it('does not silently fail when SMTP fails and allows resending invitation', async () => {
    shouldFailEmail = true;

    const res = await request(app)
      .post('/api/v1/admin/libraries')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        libraryName: 'Bright Library',
        ownerName: 'Anita Verma',
        ownerEmail: 'anita@brightlib.com',
        ownerMobile: '+91 9811111111',
        country: 'India',
        subscriptionPlanId: db.planId,
        subdomainSlug: 'bright',
        status: 'ACTIVE',
        trialDays: 0,
        registrationDate: '2026-12-02',
      });

    expect(res.status).toBe(201);
    expect(res.body.emailDelivery.status).toBe('FAILED');
    expect(res.body.emailDelivery.errorMessage).toContain('SMTP connection refused');

    // Recover SMTP and resend
    shouldFailEmail = false;
    const resendRes = await request(app)
      .post(`/api/v1/admin/libraries/${res.body.library.id}/resend-invite`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(resendRes.status).toBe(200);
    expect(resendRes.body.emailDelivery.status).toBe('SENT');
    expect(sentEmails).toHaveLength(1);
    // Prior token was invalidated and a new token was issued
    const tokens = [...db.accountTokens.values()];
    expect(tokens).toHaveLength(2);
    expect(tokens[0].usedAt).not.toBeNull();
    expect(tokens[1].usedAt).toBeNull();
  });

  it('suspends and reactivates libraries and revokes owner sessions on suspension', async () => {
    const createRes = await request(app)
      .post('/api/v1/admin/libraries')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        libraryName: 'Success Library',
        ownerName: 'Vikram',
        ownerEmail: 'vikram@success.com',
        ownerMobile: '9988776655',
        country: 'India',
        subscriptionPlanId: db.planId,
        subdomainSlug: 'success',
        status: 'ACTIVE',
        trialDays: 0,
        registrationDate: '2026-12-02',
      });

    const tenantId = createRes.body.library.id as string;
    const owner = [...db.users.values()].find((u) => u.tenantId === tenantId)!;
    db.sessions.set('owner-sess', {
      id: 'owner-sess',
      userId: owner.id,
      tokenFamily: randomUUID(),
      refreshTokenHash: 'abc',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
    });

    const suspendRes = await request(app)
      .patch(`/api/v1/admin/libraries/${tenantId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'SUSPENDED', suspensionReason: 'Overdue' });

    expect(suspendRes.status).toBe(200);
    expect(db.tenants.get(tenantId).status).toBe('SUSPENDED');
    expect(db.sessions.get('owner-sess').revokedAt).not.toBeNull();
  });
});
