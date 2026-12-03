import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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

const VALID_PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de',
  'hex',
);

function createInMemoryStudentsAttendancePrisma() {
  const tenants = new Map<string, any>();
  const users = new Map<string, any>();
  const sessions = new Map<string, any>();
  const seats = new Map<string, any>();
  const shifts = new Map<string, any>();
  const feeStructures = new Map<string, any>();
  const students = new Map<string, any>();
  const admissions = new Map<string, any>();
  const bookings = new Map<string, any>();
  const attendance = new Map<string, any>();
  const invoices = new Map<string, any>();
  const payments = new Map<string, any>();
  const auditLogs: any[] = [];

  const tx = {
    $executeRaw: async () => 1,
    $executeRawUnsafe: async () => 0,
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
    seat: {
      findFirst: async ({ where }: any) =>
        [...seats.values()].find(
          (s) => s.tenantId === where.tenantId && s.id === where.id,
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...seats.values()].filter(
          (s) => s.tenantId === where.tenantId && (!where.status || s.status === where.status),
        ),
    },
    shift: {
      findFirst: async ({ where }: any) =>
        [...shifts.values()].find(
          (s) =>
            s.tenantId === where.tenantId &&
            s.id === where.id &&
            (where.isActive === undefined || s.isActive === where.isActive),
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...shifts.values()].filter(
          (s) => s.tenantId === where.tenantId && (!where.isActive || s.isActive),
        ),
    },
    feeStructure: {
      findFirst: async ({ where }: any) =>
        [...feeStructures.values()].find(
          (f) => f.tenantId === where.tenantId && f.id === where.id,
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...feeStructures.values()].filter(
          (f) => f.tenantId === where.tenantId && (!where.isActive || f.isActive),
        ),
    },
    student: {
      findFirst: async ({ where }: any) =>
        [...students.values()].find(
          (st) => st.tenantId === where.tenantId && st.id === where.id,
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...students.values()].filter((st) => {
          if (st.tenantId !== where.tenantId) return false;
          if (where.isActive !== undefined && st.isActive !== where.isActive) return false;
          if (where.id?.in && !where.id.in.includes(st.id)) return false;
          return true;
        }),
      create: async ({ data }: any) => {
        const record = {
          id: randomUUID(),
          email: null,
          guardianName: null,
          guardianMobile: null,
          address: null,
          idProofType: null,
          idProofNumber: null,
          photoUrl: null,
          examPreparing: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        students.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...students.get(where.id), ...data, updatedAt: new Date() };
        students.set(where.id, updated);
        return updated;
      },
    },
    admission: {
      findFirst: async ({ where }: any) =>
        [...admissions.values()].find(
          (a) => a.tenantId === where.tenantId && a.id === where.id,
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...admissions.values()]
          .filter(
            (a) =>
              a.tenantId === where.tenantId &&
              (!where.studentId || a.studentId === where.studentId),
          )
          .map((a) => ({
            ...a,
            feeStructure: a.feeStructureId ? feeStructures.get(a.feeStructureId) ?? null : null,
          })),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        admissions.set(record.id, record);
        return {
          ...record,
          feeStructure: record.feeStructureId
            ? feeStructures.get(record.feeStructureId) ?? null
            : null,
        };
      },
      update: async ({ where, data }: any) => {
        const updated = { ...admissions.get(where.id), ...data, updatedAt: new Date() };
        admissions.set(where.id, updated);
        return updated;
      },
    },
    booking: {
      findMany: async ({ where }: any) =>
        [...bookings.values()]
          .filter((b) => {
            if (b.tenantId !== where.tenantId) return false;
            if (where.studentId && b.studentId !== where.studentId) return false;
            if (where.seatId && b.seatId !== where.seatId) return false;
            if (where.shiftId && b.shiftId !== where.shiftId) return false;
            if (where.status?.in && !where.status.in.includes(b.status)) return false;
            return true;
          })
          .map((b) => ({
            ...b,
            seat: seats.get(b.seatId) ?? null,
            shift: shifts.get(b.shiftId) ?? null,
          })),
      create: async ({ data }: any) => {
        const record = {
          id: randomUUID(),
          reservedUntil: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        bookings.set(record.id, record);
        return record;
      },
    },
    attendance: {
      findFirst: async ({ where }: any) =>
        [...attendance.values()].find(
          (r) =>
            r.tenantId === where.tenantId &&
            r.studentId === where.studentId &&
            (r.shiftId ?? null) === (where.shiftId ?? null) &&
            r.date.getTime() === where.date.getTime(),
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...attendance.values()]
          .filter((r) => {
            if (r.tenantId !== where.tenantId) return false;
            if (where.studentId && r.studentId !== where.studentId) return false;
            if (where.shiftId && r.shiftId !== where.shiftId) return false;
            if (where.date instanceof Date && r.date.getTime() !== where.date.getTime()) {
              return false;
            }
            if (where.date?.gte && r.date < where.date.gte) return false;
            if (where.date?.lt && r.date >= where.date.lt) return false;
            return true;
          })
          .map((r) => ({
            ...r,
            shift: r.shiftId ? shifts.get(r.shiftId) ?? null : null,
          })),
      create: async ({ data }: any) => {
        const record = {
          id: randomUUID(),
          checkInAt: null,
          checkOutAt: null,
          notes: null,
          createdAt: new Date(),
          ...data,
        };
        attendance.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...attendance.get(where.id), ...data };
        attendance.set(where.id, updated);
        return updated;
      },
    },
    invoice: {
      findMany: async ({ where }: any) =>
        [...invoices.values()].filter(
          (i) => i.tenantId === where.tenantId && i.studentId === where.studentId,
        ),
    },
    payment: {
      findMany: async ({ where }: any) =>
        [...payments.values()].filter(
          (p) => p.tenantId === where.tenantId && p.studentId === where.studentId,
        ),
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
    tenants,
    users,
    seats,
    shifts,
    feeStructures,
    students,
    sessions,
    admissions,
    bookings,
    attendance,
  };
}

describe('Phase 9 Students, Admissions, Photos & Attendance API', () => {
  let tmpUploadDir: string;
  let db: ReturnType<typeof createInMemoryStudentsAttendancePrisma>;
  let app: ReturnType<typeof createApp>;
  let ownerToken: string;
  let adminToken: string;
  const tenantId = randomUUID();
  const seatId = randomUUID();
  const shiftId = randomUUID();
  const feeId = randomUUID();

  beforeEach(async () => {
    tmpUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'librarypilot-p9-'));
    const env = { ...testEnv, UPLOAD_DIR: tmpUploadDir };
    db = createInMemoryStudentsAttendancePrisma();
    app = createApp(env, db.prisma, undefined, new LocalTenantFileStorage(tmpUploadDir));

    db.tenants.set(tenantId, {
      id: tenantId,
      name: 'Apex Study Library',
      subdomainSlug: 'apex',
      status: 'ACTIVE',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
    });

    const ownerId = randomUUID();
    const adminId = randomUUID();
    db.users.set(ownerId, {
      id: ownerId,
      tenantId,
      name: 'Owner',
      email: 'owner@apex.com',
      passwordHash: await hashPassword('OwnerPass123!'),
      role: 'LIBRARY_OWNER',
      isActive: true,
    });
    db.users.set(adminId, {
      id: adminId,
      tenantId: null,
      name: 'Supreme Admin',
      email: 'supreme@librarypilot.in',
      passwordHash: await hashPassword('AdminPass123!'),
      role: 'SUPREME_ADMIN',
      isActive: true,
    });

    db.seats.set(seatId, {
      id: seatId,
      tenantId,
      seatNumber: 1,
      label: 'A1',
      status: 'ACTIVE',
    });
    db.shifts.set(shiftId, {
      id: shiftId,
      tenantId,
      name: 'Morning',
      shortLabel: 'M',
      startTime: '06:00',
      endTime: '12:00',
      isActive: true,
      sortOrder: 0,
    });
    db.feeStructures.set(feeId, {
      id: feeId,
      tenantId,
      name: 'Monthly Morning Plan',
      durationType: 'MONTHLY',
      durationDays: null,
      baseAmount: 1500,
      shiftId,
      seatId: null,
      isActive: true,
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

  afterEach(async () => {
    await fs.rm(tmpUploadDir, { recursive: true, force: true });
  });

  it('creates students, uploads tenant-scoped photo, admits with seat assignment, and guards deactivation', async () => {
    const createRes = await request(app)
      .post('/api/v1/owner/students')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fullName: 'Ananya Verma',
        mobile: '9876543210',
        examPreparing: 'UPSC CSE',
        idProofType: 'Aadhaar',
        idProofNumber: '1234-5678-9012',
      });
    expect(createRes.status).toBe(201);
    const studentId = createRes.body.student.id as string;

    // Upload invalid non-image disguised as png -> rejected 400
    const badPhoto = await request(app)
      .post(`/api/v1/owner/students/${studentId}/photo`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('not-an-image'), 'fake.png');
    expect(badPhoto.status).toBe(400);

    // Upload valid PNG photo -> stored & served
    const photoRes = await request(app)
      .post(`/api/v1/owner/students/${studentId}/photo`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', VALID_PNG_BYTES, 'avatar.png');
    expect(photoRes.status).toBe(200);
    expect(photoRes.body.photoUrl).toContain(`/api/v1/uploads/tenants/${tenantId}/student-photo/`);

    const getUploaded = await request(app).get(photoRes.body.photoUrl);
    expect(getUploaded.status).toBe(200);

    // Create Admission + direct Seat Assignment
    const admRes = await request(app)
      .post(`/api/v1/owner/students/${studentId}/admissions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        feeStructureId: feeId,
        startDate: '2026-12-01',
        discountAmount: 100,
        seatId,
        shiftId,
      });
    expect(admRes.status).toBe(201);
    expect(admRes.body.admission.admissionNo).toMatch(/^ADM-\d{4}-0001$/);
    expect(admRes.body.booking).toBeTruthy();

    // Deactivating student while holding active seat booking fails 409
    const deactivateBlocked = await request(app)
      .patch(`/api/v1/owner/students/${studentId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ isActive: false });
    expect(deactivateBlocked.status).toBe(409);

    // Profile shows admission, booking, and uploaded photo
    const profileRes = await request(app)
      .get(`/api/v1/owner/students/${studentId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(profileRes.status).toBe(200);
    expect(profileRes.body.student.photoUrl).toBe(photoRes.body.photoUrl);
    expect(profileRes.body.admissions).toHaveLength(1);
    expect(profileRes.body.bookings).toHaveLength(1);
  });

  it('marks daily & shift attendance, records check-in/out, and computes monthly summary', async () => {
    const s1 = await request(app)
      .post('/api/v1/owner/students')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ fullName: 'Kabir Mehta', mobile: '9111111111' });
    const s2 = await request(app)
      .post('/api/v1/owner/students')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ fullName: 'Neha Joshi', mobile: '9222222222' });

    const s1Id = s1.body.student.id;
    const s2Id = s2.body.student.id;

    // Mark bulk attendance for 2026-12-03 on Morning shift
    const markRes = await request(app)
      .post('/api/v1/owner/attendance/mark')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        date: '2026-12-03',
        shiftId,
        records: [
          { studentId: s1Id, status: 'PRESENT' },
          { studentId: s2Id, status: 'ABSENT' },
        ],
      });
    expect(markRes.status).toBe(200);
    expect(markRes.body.count).toBe(2);

    // Check-out on already-present Kabir works; check-out on absent Neha fails 400
    const checkOutOk = await request(app)
      .post('/api/v1/owner/attendance/check-in-out')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ studentId: s1Id, date: '2026-12-03', shiftId, action: 'CHECK_OUT' });
    expect(checkOutOk.status).toBe(200);
    expect(checkOutOk.body.record.checkOutAt).toBeTruthy();

    const checkOutBlocked = await request(app)
      .post('/api/v1/owner/attendance/check-in-out')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ studentId: s2Id, date: '2026-12-03', shiftId, action: 'CHECK_OUT' });
    expect(checkOutBlocked.status).toBe(400);

    // Fetch daily register stats
    const dailyRes = await request(app)
      .get(`/api/v1/owner/attendance?date=2026-12-03&shiftId=${shiftId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(dailyRes.status).toBe(200);
    expect(dailyRes.body.stats).toMatchObject({
      present: 1,
      absent: 1,
      late: 0,
      unmarked: 0,
    });

    // Monthly summary returns 100% for Kabir, 0% for Neha
    const summaryRes = await request(app)
      .get(`/api/v1/owner/attendance/summary?month=2026-12&shiftId=${shiftId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(summaryRes.status).toBe(200);
    const kabirRow = summaryRes.body.students.find((x: any) => x.studentId === s1Id);
    const nehaRow = summaryRes.body.students.find((x: any) => x.studentId === s2Id);
    expect(kabirRow.attendancePercent).toBe(100);
    expect(nehaRow.attendancePercent).toBe(0);
  });

  it('rejects student & attendance mutations during Supreme Admin read-only inspection', async () => {
    const inspectStart = await request(app)
      .post('/api/v1/auth/inspection/start')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tenantId });
    expect(inspectStart.status).toBe(200);
    const inspectToken = inspectStart.body.accessToken as string;

    const getRes = await request(app)
      .get('/api/v1/owner/students')
      .set('Authorization', `Bearer ${inspectToken}`);
    expect(getRes.status).toBe(200);

    const postStudentBlocked = await request(app)
      .post('/api/v1/owner/students')
      .set('Authorization', `Bearer ${inspectToken}`)
      .send({ fullName: 'Blocked', mobile: '9999999999' });
    expect(postStudentBlocked.status).toBe(403);
    expect(postStudentBlocked.body.error.code).toBe('READ_ONLY_ACCESS_DENIED');

    const markBlocked = await request(app)
      .post('/api/v1/owner/attendance/mark')
      .set('Authorization', `Bearer ${inspectToken}`)
      .send({
        date: '2026-12-03',
        records: [{ studentId: randomUUID(), status: 'PRESENT' }],
      });
    expect(markBlocked.status).toBe(403);
    expect(markBlocked.body.error.code).toBe('READ_ONLY_ACCESS_DENIED');
  });
});
