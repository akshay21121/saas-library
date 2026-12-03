import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { AuthService } from '../modules/auth/auth.service.js';
import type { EmailMessage, EmailTransport } from '../modules/email/email.service.js';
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

interface MemOtpChallenge {
  id: string;
  userId: string;
  tenantId: string | null;
  role: 'SUPREME_ADMIN' | 'LIBRARY_OWNER';
  challengeTokenHash: string;
  otpHash: string;
  attempts: number;
  maxAttempts: number;
  resendCount: number;
  lastSentAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
  invalidatedAt: Date | null;
  hostname: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

interface MemCustomDomain {
  id: string;
  tenantId: string;
  hostname: string;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'FAILED';
}

function createInMemoryAuthPrisma() {
  const tenants = new Map<string, MemTenant>();
  const users = new Map<string, MemUser>();
  const sessions = new Map<string, MemSession>();
  const tokens = new Map<string, MemToken>();
  const otpChallenges = new Map<string, MemOtpChallenge>();
  const customDomains = new Map<string, MemCustomDomain>();
  const librarySettings = new Map<string, { id: string; tenantId: string; libraryDisplayName: string; logoUrl: string | null }>();
  const websiteSettings = new Map<string, { id: string; tenantId: string; primaryColor: string; accentColor: string; tagline: string | null }>();
  const emailLogs = new Map<string, Record<string, unknown>>();
  const auditLogs: MemAudit[] = [];

  const tx = {
    $executeRaw: async () => 1,
    $executeRawUnsafe: async () => 0,
    tenant: {
      findUnique: async ({ where }: { where: { id: string } }) => tenants.get(where.id) ?? null,
      findFirst: async ({ where }: { where: { id?: string; subdomainSlug?: string } }) => {
        return (
          [...tenants.values()].find(
            (t) =>
              (!where.id || t.id === where.id) &&
              (!where.subdomainSlug || t.subdomainSlug === where.subdomainSlug),
          ) ?? null
        );
      },
    },
    customDomain: {
      findFirst: async ({ where }: { where: { hostname?: string } }) =>
        [...customDomains.values()].find((d) => !where.hostname || d.hostname === where.hostname) ?? null,
    },
    librarySetting: {
      findFirst: async ({ where }: { where: { tenantId: string } }) =>
        [...librarySettings.values()].find((s) => s.tenantId === where.tenantId) ?? null,
    },
    websiteSetting: {
      findFirst: async ({ where }: { where: { tenantId: string } }) =>
        [...websiteSettings.values()].find((s) => s.tenantId === where.tenantId) ?? null,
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
    emailLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const rec = { id: randomUUID(), createdAt: new Date(), ...data };
        emailLogs.set(rec.id, rec);
        return rec;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const existing = emailLogs.get(where.id) ?? { id: where.id };
        const updated = { ...existing, ...data };
        emailLogs.set(where.id, updated);
        return updated;
      },
    },
    loginOtpChallenge: {
      create: async ({ data }: { data: Partial<MemOtpChallenge> & { userId: string; role: 'SUPREME_ADMIN' | 'LIBRARY_OWNER'; challengeTokenHash: string; otpHash: string; expiresAt: Date } }) => {
        const record: MemOtpChallenge = {
          id: randomUUID(),
          tenantId: null,
          attempts: 0,
          maxAttempts: 5,
          resendCount: 0,
          lastSentAt: new Date(),
          usedAt: null,
          invalidatedAt: null,
          hostname: null,
          ipAddress: null,
          userAgent: null,
          createdAt: new Date(),
          ...data,
        };
        otpChallenges.set(record.id, record);
        return record;
      },
      findUnique: async ({
        where,
      }: {
        where: { id?: string; challengeTokenHash?: string };
      }) => {
        const ch = where.id
          ? otpChallenges.get(where.id)
          : [...otpChallenges.values()].find(
              (c) => c.challengeTokenHash === where.challengeTokenHash,
            );
        if (!ch) return null;
        const user = users.get(ch.userId)!;
        return {
          ...ch,
          user: {
            ...user,
            tenant: user.tenantId ? tenants.get(user.tenantId) ?? null : null,
          },
        };
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<MemOtpChallenge> }) => {
        const existing = otpChallenges.get(where.id)!;
        const updated = { ...existing, ...data };
        otpChallenges.set(where.id, updated);
        return updated;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { userId?: string; usedAt?: null; invalidatedAt?: null };
        data: Partial<MemOtpChallenge>;
      }) => {
        let count = 0;
        for (const [id, ch] of otpChallenges.entries()) {
          if (where.userId && ch.userId !== where.userId) continue;
          if (where.usedAt === null && ch.usedAt !== null) continue;
          if (where.invalidatedAt === null && ch.invalidatedAt !== null) continue;
          otpChallenges.set(id, { ...ch, ...data });
          count++;
        }
        return { count };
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

  return {
    prisma,
    tenants,
    users,
    sessions,
    tokens,
    otpChallenges,
    customDomains,
    librarySettings,
    websiteSettings,
    emailLogs,
    auditLogs,
  };
}

function extractOtpFromEmails(emails: EmailMessage[]): string {
  const latest = emails[emails.length - 1];
  const match = latest?.text.match(/\b(\d{6})\b/);
  if (!match?.[1]) {
    throw new Error('OTP code was not found in dispatched email');
  }
  return match[1];
}

async function completeLoginWithOtp(
  app: ReturnType<typeof createApp>,
  emails: EmailMessage[],
  payload: { email: string; password: string; portal?: 'admin' | 'owner'; tenantSlug?: string },
  hostHeader?: string,
) {
  const req1 = request(app).post('/api/v1/auth/login');
  if (hostHeader) req1.set('Host', hostHeader);
  const step1 = await req1.send(payload);
  expect(step1.status).toBe(200);
  expect(step1.body.otpRequired).toBe(true);
  expect(JSON.stringify(step1.body)).not.toMatch(/\b\d{6}\b/);

  const otp = extractOtpFromEmails(emails);
  const req2 = request(app).post('/api/v1/auth/login/verify-otp');
  if (hostHeader) req2.set('Host', hostHeader);
  return req2.send({
    challengeToken: step1.body.challengeToken,
    otp,
  });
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

describe('Phase 3 & Phase E Auth, Email OTP, Hostname Isolation & Inspection', () => {
  let db: ReturnType<typeof createInMemoryAuthPrisma>;
  let app: ReturnType<typeof createApp>;
  let sentEmails: EmailMessage[];
  let shouldFailEmail: boolean;
  let adminId: string;
  let ownerId: string;
  let tenantId: string;

  beforeEach(async () => {
    db = createInMemoryAuthPrisma();
    sentEmails = [];
    shouldFailEmail = false;
    const mockTransport: EmailTransport = {
      async sendMail(msg) {
        if (shouldFailEmail) {
          throw new Error('Simulated SMTP outage');
        }
        sentEmails.push(msg);
        return { messageId: `msg-${sentEmails.length}` };
      },
    };
    app = createApp(testEnv, db.prisma, mockTransport);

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

  it('authenticates users with mandatory Email OTP, rotates refresh tokens, and revokes family on token reuse', async () => {
    const loginRes = await completeLoginWithOtp(
      app,
      sentEmails,
      { email: 'owner@apex.com', password: 'OwnerPass123' },
      'apex.library.masterdesk.in',
    );

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.role).toBe('LIBRARY_OWNER');
    expect(loginRes.body.user.tenantId).toBe(tenantId);
    expect(sentEmails[sentEmails.length - 1]?.to).toBe('owner@apex.com');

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
    const loginRes = await completeLoginWithOtp(app, sentEmails, {
      email: 'owner@apex.com',
      password: 'OwnerPass123',
    });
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

    // Can now log in via mandatory Email OTP
    const loginRes = await completeLoginWithOtp(app, sentEmails, {
      email: 'new@apex.com',
      password: 'NewOwnerPass123',
    });
    expect(loginRes.status).toBe(200);

    // Password reset flow
    const authService = new AuthService(testEnv, db.prisma);
    const { rawToken } = await authService.requestPasswordReset('new@apex.com');
    expect(rawToken).toBeTruthy();

    const resetRes = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: rawToken, password: 'ResetPass456' });
    expect(resetRes.status).toBe(200);

    const newLoginRes = await completeLoginWithOtp(app, sentEmails, {
      email: 'new@apex.com',
      password: 'ResetPass456',
    });
    expect(newLoginRes.status).toBe(200);
  });

  it('enforces RBAC and strictly rejects mutations during Supreme Admin Read-Only Inspection', async () => {
    const ownerLogin = await completeLoginWithOtp(app, sentEmails, {
      email: 'owner@apex.com',
      password: 'OwnerPass123',
    });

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

    // Supreme Admin logs in via /admin/login + Email OTP on main platform domain
    const adminStep1 = await request(app)
      .post('/api/v1/auth/admin/login')
      .set('Host', 'library.masterdesk.in')
      .send({ email: 'admin@library.masterdesk.in', password: 'AdminPass123' });
    expect(adminStep1.status).toBe(200);
    const adminLogin = await request(app)
      .post('/api/v1/auth/login/verify-otp')
      .set('Host', 'library.masterdesk.in')
      .send({
        challengeToken: adminStep1.body.challengeToken,
        otp: extractOtpFromEmails(sentEmails),
      });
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

  it('enforces OTP expiry, single-use replay prevention, 60s resend cooldown, max 5 attempts, and SMTP failure block', async () => {
    // 1. Fails login when email dispatch fails
    shouldFailEmail = true;
    const emailFailRes = await request(app)
      .post('/api/v1/auth/owner/login')
      .set('Host', 'apex.library.masterdesk.in')
      .send({ email: 'owner@apex.com', password: 'OwnerPass123' });
    expect(emailFailRes.status).toBe(503);
    expect(emailFailRes.body.error.code).toBe('EMAIL_DELIVERY_FAILED');
    expect(db.sessions.size).toBe(0);
    shouldFailEmail = false;

    // 2. Resend cooldown (60s) then fresh OTP invalidates prior OTP
    const s1 = await request(app)
      .post('/api/v1/auth/owner/login')
      .set('Host', 'apex.library.masterdesk.in')
      .send({ email: 'owner@apex.com', password: 'OwnerPass123' });
    expect(s1.status).toBe(200);
    const firstOtp = extractOtpFromEmails(sentEmails);

    const earlyResend = await request(app)
      .post('/api/v1/auth/login/resend-otp')
      .set('Host', 'apex.library.masterdesk.in')
      .send({ challengeToken: s1.body.challengeToken });
    expect(earlyResend.status).toBe(429);
    expect(earlyResend.body.error.code).toBe('OTP_COOLDOWN');

    // Age lastSentAt beyond 60s
    const ch1 = [...db.otpChallenges.values()][db.otpChallenges.size - 1]!;
    ch1.lastSentAt = new Date(Date.now() - 65_000);

    const validResend = await request(app)
      .post('/api/v1/auth/login/resend-otp')
      .set('Host', 'apex.library.masterdesk.in')
      .send({ challengeToken: s1.body.challengeToken });
    expect(validResend.status).toBe(200);
    const secondOtp = extractOtpFromEmails(sentEmails);

    // Old challenge token must now be invalid/expired
    const oldVerify = await request(app)
      .post('/api/v1/auth/login/verify-otp')
      .set('Host', 'apex.library.masterdesk.in')
      .send({ challengeToken: s1.body.challengeToken, otp: firstOtp });
    expect(oldVerify.status).toBe(401);
    expect(oldVerify.body.error.code).toBe('OTP_INVALID');

    // 3. Single-use OTP: verify succeeds once, second attempt rejected
    const okVerify = await request(app)
      .post('/api/v1/auth/login/verify-otp')
      .set('Host', 'apex.library.masterdesk.in')
      .send({ challengeToken: validResend.body.challengeToken, otp: secondOtp });
    expect(okVerify.status).toBe(200);

    const replayVerify = await request(app)
      .post('/api/v1/auth/login/verify-otp')
      .set('Host', 'apex.library.masterdesk.in')
      .send({ challengeToken: validResend.body.challengeToken, otp: secondOtp });
    expect(replayVerify.status).toBe(401);
    expect(replayVerify.body.error.code).toBe('OTP_INVALID');

    // 4. Max 5 wrong attempts locks the challenge
    const s2 = await request(app)
      .post('/api/v1/auth/owner/login')
      .set('Host', 'apex.library.masterdesk.in')
      .send({ email: 'owner@apex.com', password: 'OwnerPass123' });
    const s2Otp = extractOtpFromEmails(sentEmails);
    const wrongOtp = s2Otp === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) {
      const bad = await request(app)
        .post('/api/v1/auth/login/verify-otp')
        .set('Host', 'apex.library.masterdesk.in')
        .send({ challengeToken: s2.body.challengeToken, otp: wrongOtp });
      expect(bad.status).toBe(401);
    }
    const fifthLock = await request(app)
      .post('/api/v1/auth/login/verify-otp')
      .set('Host', 'apex.library.masterdesk.in')
      .send({ challengeToken: s2.body.challengeToken, otp: wrongOtp });
    expect(fifthLock.status).toBe(429);
    expect(fifthLock.body.error.code).toBe('OTP_LOCKED');

    // 5. Expired OTP is rejected
    const s3 = await request(app)
      .post('/api/v1/auth/owner/login')
      .set('Host', 'apex.library.masterdesk.in')
      .send({ email: 'owner@apex.com', password: 'OwnerPass123' });
    const latestCh = [...db.otpChallenges.values()].find((c) => c.usedAt === null && c.invalidatedAt === null)!;
    latestCh.expiresAt = new Date(Date.now() - 1000);
    const expiredRes = await request(app)
      .post('/api/v1/auth/login/verify-otp')
      .set('Host', 'apex.library.masterdesk.in')
      .send({ challengeToken: s3.body.challengeToken, otp: extractOtpFromEmails(sentEmails) });
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.error.code).toBe('OTP_EXPIRED');
  });

  it('enforces strict hostname & portal role isolation across /admin/login, subdomains, and custom domains', async () => {
    // Second tenant & verified custom domain
    const brightId = randomUUID();
    db.tenants.set(brightId, {
      id: brightId,
      name: 'Bright Study Hall',
      subdomainSlug: 'bright',
      status: 'ACTIVE',
    });
    db.customDomains.set('cd-1', {
      id: 'cd-1',
      tenantId,
      hostname: 'www.apexlibrary.com',
      verificationStatus: 'VERIFIED',
    });
    db.librarySettings.set('ls-1', {
      id: 'ls-1',
      tenantId,
      libraryDisplayName: 'Apex Official Study Hall',
      logoUrl: '/api/v1/uploads/apex.png',
    });

    // Public auth-context resolves verified custom domain branding
    const ctxRes = await request(app)
      .get('/api/v1/public/auth-context')
      .set('Host', 'www.apexlibrary.com');
    expect(ctxRes.status).toBe(200);
    expect(ctxRes.body.isTenantHost).toBe(true);
    expect(ctxRes.body.library.name).toBe('Apex Official Study Hall');

    // Owner rejected from /admin/login
    const ownerOnAdmin = await request(app)
      .post('/api/v1/auth/admin/login')
      .set('Host', 'library.masterdesk.in')
      .send({ email: 'owner@apex.com', password: 'OwnerPass123' });
    expect(ownerOnAdmin.status).toBe(403);
    expect(ownerOnAdmin.body.error.code).toBe('HOST_MISMATCH');

    // Supreme Admin rejected on tenant subdomain & /owner/login
    const adminOnSubdomain = await request(app)
      .post('/api/v1/auth/login')
      .set('Host', 'apex.library.masterdesk.in')
      .send({ email: 'admin@library.masterdesk.in', password: 'AdminPass123' });
    expect(adminOnSubdomain.status).toBe(403);
    expect(adminOnSubdomain.body.error.code).toBe('HOST_MISMATCH');

    // Apex Owner rejected on Bright subdomain
    const crossTenant = await request(app)
      .post('/api/v1/auth/owner/login')
      .set('Host', 'bright.library.masterdesk.in')
      .send({ email: 'owner@apex.com', password: 'OwnerPass123' });
    expect(crossTenant.status).toBe(403);
    expect(crossTenant.body.error.code).toBe('HOST_MISMATCH');

    // Apex Owner blocked on main domain owner portal if accessing directly on library.masterdesk.in
    const ownerOnMainDomain = await request(app)
      .post('/api/v1/auth/owner/login')
      .set('Host', 'library.masterdesk.in')
      .send({ email: 'owner@apex.com', password: 'OwnerPass123' });
    expect(ownerOnMainDomain.status).toBe(403);
    expect(ownerOnMainDomain.body.error.code).toBe('HOST_MISMATCH');

    // Apex Owner succeeds on verified custom domain www.apexlibrary.com
    const customDomainLogin = await completeLoginWithOtp(
      app,
      sentEmails,
      { email: 'owner@apex.com', password: 'OwnerPass123', portal: 'owner' },
      'www.apexlibrary.com',
    );
    expect(customDomainLogin.status).toBe(200);
    expect(customDomainLogin.body.user.tenantId).toBe(tenantId);
  });
});
