import { createHash, randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import type { EmailMessage, EmailTransport } from '../modules/email/email.service.js';
import { hashPassword } from '../modules/auth/password.js';
import { sha256Hex, signAccessToken } from '../modules/auth/tokens.js';
import type { FaceEmbeddingEngine } from '../modules/gate/faceEngine.service.js';
import { AppError } from '../utils/errors.js';
import {
  ERROR_CODES,
  FACE_CONSENT_TEXT_VERSION,
  KIOSK_OWNER_SESSION_TTL_MS,
  l2NormalizeEmbedding,
  SFACE_EMBEDDING_DIM,
  SFACE_MODEL_VERSION,
  SFACE_PREPROCESS_VERSION,
} from '@librarypilot/shared';

const env = loadEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  MAIN_SAAS_DOMAIN: 'library.masterdesk.in',
  TRUST_PROXY_HOPS: '1',
  JWT_ACCESS_SECRET: 'test-jwt-secret-with-at-least-32-characters-12345',
  SMART_GATE_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
});

function makeFakeBase64Sample(tag: string, seed: number): string {
  return `data:image/jpeg;base64,${Buffer.from(`${tag}:${seed}:${'F'.repeat(64)}`, 'utf8').toString('base64')}`;
}

function makeFakeFaceEngine(): FaceEmbeddingEngine {
  return {
    getStatus: async () => ({
      available: true,
      modelVersion: SFACE_MODEL_VERSION,
      preprocessVersion: SFACE_PREPROCESS_VERSION,
      modelPath: '/mock/sface.onnx',
    }),
    validateSampleQuality: async (imageBase64: string) => {
      if (!imageBase64.startsWith('data:image/')) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid image');
      }
      const b64 = imageBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
      const decoded = Buffer.from(b64, 'base64').toString('utf8');
      const seedByte = Number(decoded.split(':')[1] ?? '0') || 0;
      const rgb112 = new Uint8Array(112 * 112 * 3);
      for (let i = 0; i < rgb112.length; i += 1) {
        rgb112[i] = (i + seedByte * 37) % 251;
      }
      return {
        rgb112,
        width: 112,
        height: 112,
        brightness: 128,
        sharpnessScore: 15,
        qualityScore: 0.92,
      };
    },
    extractEmbedding: async () => {
      const vec = new Array<number>(SFACE_EMBEDDING_DIM).fill(0);
      vec[0] = 1;
      return {
        embedding: l2NormalizeEmbedding(vec),
        qualityScore: 0.92,
        modelVersion: SFACE_MODEL_VERSION,
        preprocessVersion: SFACE_PREPROCESS_VERSION,
      };
    },
  };
}

function createFakeEmailTransport() {
  const sent: Array<{ to: string; otp: string }> = [];
  const transport: EmailTransport = {
    async sendMail(message: EmailMessage) {
      const match = /\b(\d{6})\b/.exec(message.text ?? message.html ?? '');
      if (match?.[1]) {
        sent.push({ to: message.to, otp: match[1] });
      }
      return { messageId: `msg-${sent.length}` };
    },
  };
  return { transport, sent };
}

function extractCookieValues(setCookies: string[] | string | undefined): Record<string, string> {
  const arr = Array.isArray(setCookies) ? setCookies : setCookies ? [setCookies] : [];
  const result: Record<string, string> = {};
  for (const raw of arr) {
    const [pair] = raw.split(';');
    if (!pair) continue;
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = pair.slice(0, eqIdx).trim();
    const val = decodeURIComponent(pair.slice(eqIdx + 1).trim());
    result[name] = val;
  }
  return result;
}

function toCookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .filter(([, v]) => v.length > 0)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('; ');
}

async function createKioskOwnerHarness() {
  const tenantAId = 'aaaaaaaa-0000-4000-8000-000000000010';
  const tenantBId = 'bbbbbbbb-0000-4000-8000-000000000010';
  const ownerAId = 'aaaaaaaa-0000-4000-8000-000000000011';
  const portalSessionAId = 'aaaaaaaa-1111-4111-8111-000000000011';
  const deviceAId = 'aaaaaaaa-4444-4444-8444-000000000011';
  const deviceBId = 'bbbbbbbb-4444-4444-8444-000000000011';
  const kioskRawA = 'lp_kiosk_a_secret_token_for_tests_12345';
  const kioskRawB = 'lp_kiosk_b_secret_token_for_tests_12345';
  const studentAId = 'aaaaaaaa-2222-4222-8222-000000000011';
  const studentBId = 'bbbbbbbb-2222-4222-8222-000000000011';

  const ownerPasswordHash = await hashPassword('OwnerPass@2026!');

  const tenants = new Map<string, any>([
    [tenantAId, { id: tenantAId, name: 'Test5 Library', subdomainSlug: 'test5', status: 'ACTIVE' }],
    [tenantBId, { id: tenantBId, name: 'Other Library', subdomainSlug: 'other', status: 'ACTIVE' }],
  ]);

  const users = new Map<string, any>([
    [
      ownerAId,
      {
        id: ownerAId,
        tenantId: tenantAId,
        role: 'LIBRARY_OWNER',
        name: 'Test5 Owner',
        email: 'owner@test5.in',
        passwordHash: ownerPasswordHash,
        isActive: true,
        activatedAt: new Date(),
        lastLoginAt: null,
      },
    ],
  ]);

  const sessions = new Map<string, any>([
    [
      portalSessionAId,
      {
        id: portalSessionAId,
        userId: ownerAId,
        tokenFamily: 'portal-fam-a',
        refreshTokenHash: sha256Hex('portal-refresh-a'),
        sessionScope: 'PORTAL',
        kioskDeviceId: null,
        expiresAt: new Date(Date.now() + 7 * 86_400_000),
        absoluteExpiresAt: null,
        revokedAt: null,
        replacedById: null,
      },
    ],
  ]);

  const librarySettings = new Map<string, any>([
    [
      'ls-a',
      {
        id: 'ls-a',
        tenantId: tenantAId,
        libraryDisplayName: 'Test5 Library',
        logoUrl: null,
        timezone: 'Asia/Kolkata',
        gateFaceEnabled: true,
        gateFaceAutoAttendanceEnabled: false,
        gateFaceThreshold: 0.42,
        gateFaceMarginGap: 0.08,
        gateFaceLivenessRequired: true,
        gateFacePadMode: 'OFF',
        gateFacePadThreshold: 0.7,
        gateFaceRetentionDays: 30,
        biometricAccessEnabled: false,
        biometricEarlyEntryMinutes: 15,
        biometricEntryCutoffMode: 'SHIFT_END',
        biometricEntryCutoffMinutes: null,
        biometricDuplicateCooldownSeconds: 60,
        gateKioskPinHash: null,
        gateKioskPinUpdatedAt: null,
        gateKioskPinFailedAttempts: 0,
        gateKioskPinLockedUntil: null,
      },
    ],
    [
      'ls-b',
      {
        id: 'ls-b',
        tenantId: tenantBId,
        libraryDisplayName: 'Other Library',
        logoUrl: null,
        timezone: 'Asia/Kolkata',
        gateFaceEnabled: true,
        gateFaceAutoAttendanceEnabled: false,
        gateKioskPinHash: null,
        gateKioskPinUpdatedAt: null,
        gateKioskPinFailedAttempts: 0,
        gateKioskPinLockedUntil: null,
      },
    ],
  ]);

  const devices = new Map<string, any>([
    [
      deviceAId,
      {
        id: deviceAId,
        tenantId: tenantAId,
        name: 'Front Kiosk A',
        deviceCode: 'KIOSK-A',
        deviceRole: 'KIOSK_SCANNER',
        isActive: true,
        apiKeyHash: createHash('sha256').update(kioskRawA).digest('hex'),
        pairingCodeHash: null,
        pairingExpiresAt: null,
        pairedAt: new Date(),
        lastHeartbeatAt: null,
      },
    ],
    [
      deviceBId,
      {
        id: deviceBId,
        tenantId: tenantBId,
        name: 'Front Kiosk B',
        deviceCode: 'KIOSK-B',
        deviceRole: 'KIOSK_SCANNER',
        isActive: true,
        apiKeyHash: createHash('sha256').update(kioskRawB).digest('hex'),
        pairingCodeHash: null,
        pairingExpiresAt: null,
        pairedAt: new Date(),
        lastHeartbeatAt: null,
      },
    ],
  ]);

  const students = new Map<string, any>([
    [
      studentAId,
      {
        id: studentAId,
        tenantId: tenantAId,
        fullName: 'Aarav Sharma',
        mobile: '9800000001',
        isActive: true,
        admissions: [{ admissionNo: 'ADM-2026-001', status: 'ACTIVE', createdAt: new Date() }],
      },
    ],
    [
      studentBId,
      {
        id: studentBId,
        tenantId: tenantBId,
        fullName: 'Other Tenant Student',
        mobile: '9800000002',
        isActive: true,
        admissions: [{ admissionNo: 'ADM-2026-999', status: 'ACTIVE', createdAt: new Date() }],
      },
    ],
  ]);

  const bookings = new Map<string, any>([
    [
      'bk-1',
      {
        id: 'bk-1',
        tenantId: tenantAId,
        studentId: studentAId,
        status: 'BOOKED',
        shift: { id: 'sh-1', name: 'Morning', shortLabel: 'M', startTime: '06:00', endTime: '12:00' },
      },
    ],
  ]);

  const faceProfiles = new Map<string, any>();
  const otpChallenges = new Map<string, any>();
  const emailLogs = new Map<string, any>();
  const auditLogs: any[] = [];

  const tx: any = {
    $executeRaw: async () => 1,
    $executeRawUnsafe: async () => 0,
    tenant: {
      findUnique: async ({ where }: any) => tenants.get(where.id) ?? null,
      findFirst: async ({ where }: any) =>
        [...tenants.values()].find(
          (t) =>
            (!where.id || t.id === where.id) &&
            (!where.subdomainSlug || t.subdomainSlug === where.subdomainSlug),
        ) ?? null,
    },
    customDomain: { findFirst: async () => null },
    websiteSetting: { findFirst: async () => null },
    librarySetting: {
      findFirst: async ({ where }: any) =>
        [...librarySettings.values()].find((s) => s.tenantId === where.tenantId) ?? null,
      findUnique: async ({ where }: any) =>
        [...librarySettings.values()].find((s) => s.tenantId === where.tenantId || s.id === where.id) ?? null,
      update: async ({ where, data }: any) => {
        const cur = librarySettings.get(where.id)!;
        const next = { ...cur, ...data };
        librarySettings.set(where.id, next);
        return next;
      },
    },
    user: {
      findUnique: async ({ where, include }: any) => {
        const u = where.id
          ? users.get(where.id)
          : [...users.values()].find((x) => x.email === where.email);
        if (!u) return null;
        return {
          ...u,
          ...(include?.tenant ? { tenant: u.tenantId ? tenants.get(u.tenantId) ?? null : null } : {}),
        };
      },
      update: async ({ where, data }: any) => {
        const u = users.get(where.id)!;
        const next = { ...u, ...data };
        users.set(where.id, next);
        return next;
      },
    },
    authSession: {
      create: async ({ data }: any) => {
        const rec = { id: randomUUID(), revokedAt: null, replacedById: null, ...data };
        sessions.set(rec.id, rec);
        return rec;
      },
      findUnique: async ({ where, include }: any) => {
        const s = sessions.get(where.id);
        if (!s) return null;
        if (!include?.user) return s;
        const u = users.get(s.userId)!;
        return { ...s, user: { ...u, tenant: u.tenantId ? tenants.get(u.tenantId) ?? null : null } };
      },
      findFirst: async ({ where, include }: any) => {
        const s = [...sessions.values()].find((x) => x.refreshTokenHash === where.refreshTokenHash);
        if (!s) return null;
        if (!include?.user) return s;
        const u = users.get(s.userId)!;
        return { ...s, user: { ...u, tenant: u.tenantId ? tenants.get(u.tenantId) ?? null : null } };
      },
      update: async ({ where, data }: any) => {
        const s = sessions.get(where.id)!;
        const next = { ...s, ...data };
        sessions.set(where.id, next);
        return next;
      },
      updateMany: async ({ where, data }: any) => {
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
    loginOtpChallenge: {
      create: async ({ data }: any) => {
        const rec = {
          id: randomUUID(),
          attempts: 0,
          maxAttempts: 5,
          resendCount: 0,
          usedAt: null,
          invalidatedAt: null,
          createdAt: new Date(),
          ...data,
        };
        otpChallenges.set(rec.id, rec);
        return rec;
      },
      findUnique: async ({ where }: any) => {
        const c = where.id
          ? otpChallenges.get(where.id)
          : [...otpChallenges.values()].find((x) => x.challengeTokenHash === where.challengeTokenHash);
        if (!c) return null;
        const u = users.get(c.userId)!;
        return { ...c, user: { ...u, tenant: u.tenantId ? tenants.get(u.tenantId) ?? null : null } };
      },
      update: async ({ where, data }: any) => {
        const cur = otpChallenges.get(where.id)!;
        const next = { ...cur, ...data };
        otpChallenges.set(where.id, next);
        return next;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const [id, c] of otpChallenges.entries()) {
          if (where.userId && c.userId !== where.userId) continue;
          if (where.usedAt === null && c.usedAt !== null) continue;
          if (where.invalidatedAt === null && c.invalidatedAt !== null) continue;
          otpChallenges.set(id, { ...c, ...data });
          count++;
        }
        return { count };
      },
    },
    emailLog: {
      create: async ({ data }: any) => {
        const rec = { id: randomUUID(), ...data };
        emailLogs.set(rec.id, rec);
        return rec;
      },
      update: async ({ where, data }: any) => {
        const next = { ...(emailLogs.get(where.id) ?? {}), ...data };
        emailLogs.set(where.id, next);
        return next;
      },
    },
    auditLog: {
      create: async ({ data }: any) => {
        const rec = { id: randomUUID(), createdAt: new Date(), ...data };
        auditLogs.push(rec);
        return rec;
      },
    },
    biometricDevice: {
      findFirst: async ({ where }: any) => {
        const dev = [...devices.values()].find(
          (d) =>
            (!where.apiKeyHash || d.apiKeyHash === where.apiKeyHash) &&
            (!where.id || d.id === where.id) &&
            (!where.tenantId || d.tenantId === where.tenantId) &&
            (!where.deviceRole || d.deviceRole === where.deviceRole) &&
            (where.isActive === undefined || d.isActive === where.isActive),
        );
        if (!dev) return null;
        return { ...dev, tenant: tenants.get(dev.tenantId) ?? null };
      },
      update: async ({ where, data }: any) => {
        const cur = devices.get(where.id)!;
        const next = { ...cur, ...data };
        devices.set(where.id, next);
        return next;
      },
    },
    student: {
      findMany: async ({ where }: any) =>
        [...students.values()].filter((s) => s.tenantId === where.tenantId),
      findFirst: async ({ where }: any) =>
        [...students.values()].find(
          (s) => s.id === where.id && (!where.tenantId || s.tenantId === where.tenantId),
        ) ?? null,
    },
    booking: {
      findMany: async ({ where }: any) =>
        [...bookings.values()].filter((b) => b.tenantId === where.tenantId),
    },
    studentFaceProfile: {
      findMany: async ({ where }: any) =>
        [...faceProfiles.values()].filter((f) => f.tenantId === where.tenantId),
      findFirst: async ({ where }: any) =>
        [...faceProfiles.values()].find(
          (f) => f.studentId === where.studentId && (!where.tenantId || f.tenantId === where.tenantId),
        ) ?? null,
      create: async ({ data }: any) => {
        const rec = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        faceProfiles.set(rec.id, rec);
        return rec;
      },
      update: async ({ where, data }: any) => {
        const existing = faceProfiles.get(where.id)!;
        const next = { ...existing, ...data, updatedAt: new Date() };
        faceProfiles.set(where.id, next);
        return next;
      },
    },
  };

  const prisma = {
    ...tx,
    $transaction: async (cb: (client: any) => Promise<any>) => cb(tx),
  } as unknown as PrismaClient;

  const { transport, sent } = createFakeEmailTransport();
  const app = createApp(env, prisma, transport, undefined, undefined, undefined, makeFakeFaceEngine());
  const portalToken = await signAccessToken(
    { sub: ownerAId, sid: portalSessionAId, role: 'LIBRARY_OWNER', tenantId: tenantAId },
    env,
  );

  return {
    app,
    portalToken,
    kioskRawA,
    kioskRawB,
    tenantAId,
    ownerAId,
    studentAId,
    studentBId,
    sent,
    auditLogs,
    users,
    sessions,
  };
}

describe('Kiosk Owner Access — Server 8-Digit PIN, 12h Fixed Session & Scoped Enrollment', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('enforces first-time PIN + credentials + OTP, re-entry PIN within 12h, lock on scanner return, and strict 12h expiry', async () => {
    const baseNow = new Date('2026-12-18T08:00:00.000Z');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(baseNow);

    const h = await createKioskOwnerHarness();

    // 1. Owner configures valid 8-digit PIN; invalid PIN rejected
    const badPinRes = await request(h.app)
      .patch('/api/v1/owner/gate/kiosk-pin')
      .set('Authorization', `Bearer ${h.portalToken}`)
      .send({ pin: '1234' });
    expect(badPinRes.status).toBe(400);

    const setPinRes = await request(h.app)
      .patch('/api/v1/owner/gate/kiosk-pin')
      .set('Authorization', `Bearer ${h.portalToken}`)
      .send({ pin: '24681357' });
    expect(setPinRes.status).toBe(200);
    expect(setPinRes.body.pinConfigured).toBe(true);

    // 2. First kiosk entry: PIN -> NEEDS_CREDENTIALS + pinGrantToken -> Email+Password+OTP -> 12h session
    const pinRes = await request(h.app)
      .post('/api/v1/kiosk/owner-access/verify-pin')
      .set('X-Kiosk-Token', h.kioskRawA)
      .send({ pin: '24681357' });
    expect(pinRes.status).toBe(200);
    expect(pinRes.body.status).toBe('NEEDS_CREDENTIALS');
    const pinGrantToken = pinRes.body.pinGrantToken as string;

    // Cannot login without pinGrantToken once PIN is configured
    const bypassPinLogin = await request(h.app)
      .post('/api/v1/kiosk/owner-access/login')
      .set('X-Kiosk-Token', h.kioskRawA)
      .send({ email: 'owner@test5.in', password: 'OwnerPass@2026!' });
    expect(bypassPinLogin.status).toBe(401);

    const loginRes = await request(h.app)
      .post('/api/v1/kiosk/owner-access/login')
      .set('X-Kiosk-Token', h.kioskRawA)
      .send({ email: 'owner@test5.in', password: 'OwnerPass@2026!', pinGrantToken });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.otpRequired).toBe(true);
    const otpCode = h.sent.at(-1)!.otp;

    const otpRes = await request(h.app)
      .post('/api/v1/kiosk/owner-access/verify-otp')
      .set('X-Kiosk-Token', h.kioskRawA)
      .send({ challengeToken: loginRes.body.challengeToken, otp: otpCode, pinGrantToken });
    expect(otpRes.status).toBe(200);
    const firstAccessToken = otpRes.body.accessToken as string;
    let cookies = extractCookieValues(otpRes.headers['set-cookie']);
    expect(cookies.lp_kiosk_owner_token).toBeTruthy();
    expect(cookies.lp_kiosk_pin_window).toBeTruthy();
    const initialExpiryMs = new Date(otpRes.body.sessionExpiresAt).getTime();
    expect(initialExpiryMs).toBe(baseNow.getTime() + KIOSK_OWNER_SESSION_TTL_MS);

    // Browser refresh while unlocked succeeds via /resume
    const resumeUnlocked = await request(h.app)
      .post('/api/v1/kiosk/owner-access/resume')
      .set('X-Kiosk-Token', h.kioskRawA)
      .set('Cookie', toCookieHeader(cookies))
      .send({});
    expect(resumeUnlocked.status).toBe(200);
    cookies = { ...cookies, ...extractCookieValues(resumeUnlocked.headers['set-cookie']) };

    // 3. Returning to Scanner (/lock) clears PIN window cookie -> Back /resume must fail -> PIN only at 2s, 30m, 11h
    const lockRes = await request(h.app)
      .post('/api/v1/kiosk/owner-access/lock')
      .set('X-Kiosk-Token', h.kioskRawA)
      .set('Cookie', toCookieHeader(cookies))
      .send({});
    expect(lockRes.status).toBe(200);
    const afterLockCookies = extractCookieValues(lockRes.headers['set-cookie']);
    expect(afterLockCookies.lp_kiosk_pin_window).toBe('');
    cookies.lp_kiosk_pin_window = '';

    const blockedResume = await request(h.app)
      .post('/api/v1/kiosk/owner-access/resume')
      .set('X-Kiosk-Token', h.kioskRawA)
      .set('Cookie', toCookieHeader(cookies))
      .send({});
    expect(blockedResume.status).toBe(401);

    let latestAccessToken = firstAccessToken;
    for (const offsetMs of [2_000, 30 * 60_000, 11 * 3_600_000]) {
      vi.setSystemTime(new Date(baseNow.getTime() + offsetMs));
      const reEnterRes = await request(h.app)
        .post('/api/v1/kiosk/owner-access/verify-pin')
        .set('X-Kiosk-Token', h.kioskRawA)
        .set('Cookie', toCookieHeader(cookies))
        .send({ pin: '24681357' });
      expect(reEnterRes.status).toBe(200);
      expect(reEnterRes.body.status).toBe('AUTHENTICATED');
      // Fixed 12h expiry NEVER extends on re-entry
      expect(new Date(reEnterRes.body.sessionExpiresAt).getTime()).toBe(initialExpiryMs);
      latestAccessToken = reEnterRes.body.accessToken as string;
      cookies = { ...cookies, ...extractCookieValues(reEnterRes.headers['set-cookie']) };
    }

    // 4. Scoped KIOSK_ENROLLMENT token MUST be blocked (403) on Owner Dashboard endpoints
    const ownerPortalBlocked = await request(h.app)
      .get('/api/v1/owner/gate/workspace')
      .set('Authorization', `Bearer ${latestAccessToken}`);
    expect(ownerPortalBlocked.status).toBe(403);

    // 5. At 12h + 1m, fixed 12h session expires completely -> PIN alone requires fresh credentials + OTP
    vi.setSystemTime(new Date(baseNow.getTime() + KIOSK_OWNER_SESSION_TTL_MS + 60_000));
    const expiredPinRes = await request(h.app)
      .post('/api/v1/kiosk/owner-access/verify-pin')
      .set('X-Kiosk-Token', h.kioskRawA)
      .set('Cookie', toCookieHeader(cookies))
      .send({ pin: '24681357' });
    expect(expiredPinRes.status).toBe(200);
    expect(expiredPinRes.body.status).toBe('NEEDS_CREDENTIALS');

    const expiredStudentList = await request(h.app)
      .get('/api/v1/kiosk/owner-access/students')
      .set('X-Kiosk-Token', h.kioskRawA)
      .set('Authorization', `Bearer ${firstAccessToken}`);
    expect(expiredStudentList.status).toBe(401);
  });

  it('locks out after 5 wrong PINs with audit trail and enforces cross-tenant + re-enroll safety', async () => {
    const h = await createKioskOwnerHarness();
    await request(h.app)
      .patch('/api/v1/owner/gate/kiosk-pin')
      .set('Authorization', `Bearer ${h.portalToken}`)
      .send({ pin: '87654321' });

    // 5 failed PIN attempts -> audit entries + 429 lockout
    for (let i = 1; i <= 4; i++) {
      const fail = await request(h.app)
        .post('/api/v1/kiosk/owner-access/verify-pin')
        .set('X-Kiosk-Token', h.kioskRawA)
        .send({ pin: '11111111' });
      expect(fail.status).toBe(401);
    }
    const fifthFail = await request(h.app)
      .post('/api/v1/kiosk/owner-access/verify-pin')
      .set('X-Kiosk-Token', h.kioskRawA)
      .send({ pin: '11111111' });
    expect(fifthFail.status).toBe(429);
    expect(h.auditLogs.filter((a) => a.action === 'KIOSK_OWNER_PIN_FAILED')).toHaveLength(5);

    // Unlock via Owner PIN reset -> login -> OTP -> enroll -> explicit re-enroll check -> cross-tenant check
    await request(h.app)
      .patch('/api/v1/owner/gate/kiosk-pin')
      .set('Authorization', `Bearer ${h.portalToken}`)
      .send({ pin: '87654321' });

    const pinGrant = await request(h.app)
      .post('/api/v1/kiosk/owner-access/verify-pin')
      .set('X-Kiosk-Token', h.kioskRawA)
      .send({ pin: '87654321' });
    const loginRes = await request(h.app)
      .post('/api/v1/kiosk/owner-access/login')
      .set('X-Kiosk-Token', h.kioskRawA)
      .send({ email: 'owner@test5.in', password: 'OwnerPass@2026!', pinGrantToken: pinGrant.body.pinGrantToken });
    const otpRes = await request(h.app)
      .post('/api/v1/kiosk/owner-access/verify-otp')
      .set('X-Kiosk-Token', h.kioskRawA)
      .send({
        challengeToken: loginRes.body.challengeToken,
        otp: h.sent.at(-1)!.otp,
        pinGrantToken: pinGrant.body.pinGrantToken,
      });
    const kioskOwnerBearer = otpRes.body.accessToken as string;
    const cookies = extractCookieValues(otpRes.headers['set-cookie']);

    // Cross-tenant kiosk B CANNOT use kiosk A owner bearer token
    const crossTenantRes = await request(h.app)
      .get('/api/v1/kiosk/owner-access/students')
      .set('X-Kiosk-Token', h.kioskRawB)
      .set('Authorization', `Bearer ${kioskOwnerBearer}`);
    expect(crossTenantRes.status).toBe(403);

    // Scoped search finds Aarav and NEVER leaks Tenant B student
    const searchRes = await request(h.app)
      .get('/api/v1/kiosk/owner-access/students?q=Aarav')
      .set('X-Kiosk-Token', h.kioskRawA)
      .set('Authorization', `Bearer ${kioskOwnerBearer}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.students).toHaveLength(1);
    expect(searchRes.body.students[0].id).toBe(h.studentAId);

    const samplePayload = {
      consentAccepted: true,
      consentTextVersion: FACE_CONSENT_TEXT_VERSION,
      samples: [
        { poseLabel: 'CENTER', faceCount: 1, imageBase64: makeFakeBase64Sample('A', 1), centeredScore: 0.9, yawDeg: 0, eyeOpenScore: 0.9 },
        { poseLabel: 'LEFT', faceCount: 1, imageBase64: makeFakeBase64Sample('A', 2), centeredScore: 0.9, yawDeg: -12, eyeOpenScore: 0.9 },
        { poseLabel: 'RIGHT', faceCount: 1, imageBase64: makeFakeBase64Sample('A', 3), centeredScore: 0.9, yawDeg: 12, eyeOpenScore: 0.9 },
      ],
    };

    // Initial enroll succeeds
    const enroll1 = await request(h.app)
      .post(`/api/v1/kiosk/owner-access/students/${h.studentAId}/face-enroll`)
      .set('X-Kiosk-Token', h.kioskRawA)
      .set('Authorization', `Bearer ${kioskOwnerBearer}`)
      .send({ ...samplePayload, replaceExisting: false });
    expect(enroll1.status).toBe(201);

    // Re-enroll without explicit confirmation is rejected (409)
    const enrollConflict = await request(h.app)
      .post(`/api/v1/kiosk/owner-access/students/${h.studentAId}/face-enroll`)
      .set('X-Kiosk-Token', h.kioskRawA)
      .set('Authorization', `Bearer ${kioskOwnerBearer}`)
      .send({ ...samplePayload, replaceExisting: false });
    expect(enrollConflict.status).toBe(409);

    // Re-enroll WITH explicit confirmation succeeds
    const enrollConfirm = await request(h.app)
      .post(`/api/v1/kiosk/owner-access/students/${h.studentAId}/face-enroll`)
      .set('X-Kiosk-Token', h.kioskRawA)
      .set('Authorization', `Bearer ${kioskOwnerBearer}`)
      .send({ ...samplePayload, replaceExisting: true });
    expect(enrollConfirm.status).toBe(201);

    // Explicit logout revokes 12h session immediately
    const logoutRes = await request(h.app)
      .post('/api/v1/kiosk/owner-access/logout')
      .set('X-Kiosk-Token', h.kioskRawA)
      .set('Cookie', toCookieHeader(cookies))
      .send({});
    expect(logoutRes.status).toBe(200);

    const postLogoutUse = await request(h.app)
      .get('/api/v1/kiosk/owner-access/students')
      .set('X-Kiosk-Token', h.kioskRawA)
      .set('Authorization', `Bearer ${kioskOwnerBearer}`);
    expect(postLogoutUse.status).toBe(401);
  });
});
