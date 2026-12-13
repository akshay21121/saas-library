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
  const invoiceItems = new Map<string, any>();
  const payments = new Map<string, any>();
  const receipts = new Map<string, any>();
  const notifications = new Map<string, any>();
  const auditLogs: any[] = [];
  let failNextInvoiceCreate = false;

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
      findFirst: async ({ where, include }: any) => {
        const adm =
          [...admissions.values()].find(
            (a) =>
              a.tenantId === where.tenantId &&
              a.id === where.id &&
              (!where.studentId || a.studentId === where.studentId),
          ) ?? null;
        if (!adm) return null;
        return {
          ...adm,
          ...(include?.feeStructure
            ? {
                feeStructure: adm.feeStructureId
                  ? feeStructures.get(adm.feeStructureId) ?? null
                  : null,
              }
            : {}),
        };
      },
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
      findFirst: async ({ where, include }: any) => {
        const bk =
          [...bookings.values()].find(
            (b) =>
              b.tenantId === where.tenantId &&
              (!where.admissionId || b.admissionId === where.admissionId) &&
              (!where.id || b.id === where.id),
          ) ?? null;
        if (!bk) return null;
        return {
          ...bk,
          ...(include?.seat ? { seat: seats.get(bk.seatId) ?? null } : {}),
          ...(include?.shift ? { shift: shifts.get(bk.shiftId) ?? null } : {}),
        };
      },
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
      update: async ({ where, data }: any) => {
        const updated = { ...bookings.get(where.id), ...data, updatedAt: new Date() };
        bookings.set(where.id, updated);
        return updated;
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
    librarySetting: {
      findFirst: async ({ where }: any) =>
        tenants.has(where.tenantId)
          ? {
              tenantId: where.tenantId,
              currency: 'INR',
              timezone: 'Asia/Kolkata',
              libraryDisplayName: 'Apex Study Library',
              whatsappReminderMode: 'MANUAL',
              whatsappManualNumber: '',
              whatsappCustomMessage: '',
            }
          : null,
    },
    invoice: {
      findFirst: async ({ where }: any) =>
        [...invoices.values()].find(
          (i) =>
            i.tenantId === where.tenantId &&
            (!where.id || i.id === where.id) &&
            (!where.admissionId || i.admissionId === where.admissionId) &&
            (!where.status?.notIn || !where.status.notIn.includes(i.status)),
        ) ?? null,
      findMany: async ({ where, include }: any) =>
        [...invoices.values()]
          .filter(
            (i) =>
              i.tenantId === where.tenantId &&
              (!where.studentId || i.studentId === where.studentId) &&
              (!where.status?.notIn || !where.status.notIn.includes(i.status)),
          )
          .map((i) => {
            const adm = i.admissionId ? admissions.get(i.admissionId) ?? null : null;
            return {
              ...i,
              ...(include?.student ? { student: students.get(i.studentId) ?? null } : {}),
              ...(include?.admission
                ? {
                    admission: adm
                      ? {
                          ...adm,
                          feeStructure: adm.feeStructureId
                            ? feeStructures.get(adm.feeStructureId) ?? null
                            : null,
                        }
                      : null,
                  }
                : {}),
              ...(include?.items
                ? { items: [...invoiceItems.values()].filter((it) => it.invoiceId === i.id) }
                : {}),
              ...(include?.payments
                ? {
                    payments: [...payments.values()]
                      .filter((p) => p.invoiceId === i.id)
                      .map((p) => ({
                        ...p,
                        receipt: [...receipts.values()].find((r) => r.paymentId === p.id) ?? null,
                      })),
                  }
                : {}),
            };
          }),
      create: async ({ data }: any) => {
        if (failNextInvoiceCreate) {
          failNextInvoiceCreate = false;
          throw new Error('Simulated invoice creation DB error');
        }
        const record = {
          id: randomUUID(),
          issueDate: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        invoices.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...invoices.get(where.id), ...data, updatedAt: new Date() };
        invoices.set(where.id, updated);
        return updated;
      },
    },
    invoiceItem: {
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), ...data };
        invoiceItems.set(record.id, record);
        return record;
      },
    },
    payment: {
      findMany: async ({ where }: any) =>
        [...payments.values()].filter(
          (p) => p.tenantId === where.tenantId && (!where.studentId || p.studentId === where.studentId),
        ),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        payments.set(record.id, record);
        return record;
      },
    },
    receipt: {
      findMany: async ({ where }: any) =>
        [...receipts.values()].filter((r) => r.tenantId === where.tenantId),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), pdfUrl: null, ...data };
        receipts.set(record.id, record);
        return record;
      },
    },
    notification: {
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), isRead: false, createdAt: new Date(), ...data };
        notifications.set(record.id, record);
        return record;
      },
      updateMany: async () => ({ count: 0 }),
    },
    auditLog: {
      findMany: async ({ where }: any) =>
        auditLogs.filter(
          (l) => l.tenantId === where.tenantId && (!where.action || l.action === where.action),
        ),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), ...data };
        auditLogs.push(record);
        return record;
      },
    },
  };

  const cloneMap = (m: Map<string, any>) => new Map([...m.entries()].map(([k, v]) => [k, { ...v }]));

  const prisma = {
    $transaction: async <T>(cb: (clientTx: typeof tx) => Promise<T>) => {
      const snapAdm = cloneMap(admissions);
      const snapBk = cloneMap(bookings);
      const snapInv = cloneMap(invoices);
      const snapItems = cloneMap(invoiceItems);
      const snapPay = cloneMap(payments);
      const snapRcp = cloneMap(receipts);
      const snapNotif = cloneMap(notifications);
      const snapLogsLen = auditLogs.length;
      try {
        return await cb(tx);
      } catch (err) {
        admissions.clear();
        snapAdm.forEach((v, k) => admissions.set(k, v));
        bookings.clear();
        snapBk.forEach((v, k) => bookings.set(k, v));
        invoices.clear();
        snapInv.forEach((v, k) => invoices.set(k, v));
        invoiceItems.clear();
        snapItems.forEach((v, k) => invoiceItems.set(k, v));
        payments.clear();
        snapPay.forEach((v, k) => payments.set(k, v));
        receipts.clear();
        snapRcp.forEach((v, k) => receipts.set(k, v));
        notifications.clear();
        snapNotif.forEach((v, k) => notifications.set(k, v));
        auditLogs.length = snapLogsLen;
        throw err;
      }
    },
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
    invoices,
    payments,
    receipts,
    notifications,
    triggerNextInvoiceFailure: () => {
      failNextInvoiceCreate = true;
    },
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
    expect(admRes.body.admission.endDate.slice(0, 10)).toBe('2026-12-31');
    expect(admRes.body.booking).toBeTruthy();
    expect(admRes.body.invoice).toBeTruthy();
    expect(admRes.body.invoice.totalAmount).toBe(1400);
    expect(admRes.body.invoice.paidAmount).toBe(0);
    expect(admRes.body.invoice.status).toBe('UNPAID');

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

  it('auto-generates separate monthly/weekly/daily/custom invoices on admission, supports discounts + partial initial payment, handles future starts, prevents duplicates/conflicts, rolls back atomically on failure, and enforces tenant isolation', async () => {
    const monthlyMId = randomUUID();
    const weeklyId = randomUUID();
    const dailyId = randomUUID();
    const customId = randomUUID();
    db.feeStructures.set(monthlyMId, {
      id: monthlyMId, tenantId, name: 'Monthly-M', durationType: 'MONTHLY', durationDays: null, baseAmount: 500, shiftId, seatId: null, isActive: true,
    });
    db.feeStructures.set(weeklyId, {
      id: weeklyId, tenantId, name: 'Weekly Plan', durationType: 'WEEKLY', durationDays: null, baseAmount: 200, shiftId, seatId: null, isActive: true,
    });
    db.feeStructures.set(dailyId, {
      id: dailyId, tenantId, name: 'Daily Pass', durationType: 'DAILY', durationDays: null, baseAmount: 50, shiftId, seatId: null, isActive: true,
    });
    db.feeStructures.set(customId, {
      id: customId, tenantId, name: 'Custom 45d', durationType: 'CUSTOM', durationDays: 45, baseAmount: 900, shiftId, seatId: null, isActive: true,
    });

    const seat2Id = randomUUID();
    const seat3Id = randomUUID();
    const seat4Id = randomUUID();
    db.seats.set(seat2Id, { id: seat2Id, tenantId, seatNumber: 2, label: 'A2', status: 'ACTIVE' });
    db.seats.set(seat3Id, { id: seat3Id, tenantId, seatNumber: 3, label: 'A3', status: 'ACTIVE' });
    db.seats.set(seat4Id, { id: seat4Id, tenantId, seatNumber: 4, label: 'A4', status: 'ACTIVE' });

    const createStu = async (name: string, mobile: string) => {
      const r = await request(app)
        .post('/api/v1/owner/students')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ fullName: name, mobile });
      return r.body.student.id as string;
    };

    const rahulId = await createStu('Rahul Sharma', '9800000001');
    const weeklyStuId = await createStu('Weekly Student', '9800000002');
    const dailyStuId = await createStu('Daily Student', '9800000003');
    const customStuId = await createStu('Custom Student', '9800000004');
    const futureStuId = await createStu('Future Student', '9800000005');

    // 1) Monthly plan 29 Dec 2026 -> 28 Jan 2027 (₹500 UNPAID) + idempotencyKey retry check
    const idemp = `adm-${randomUUID()}`;
    const admMonthly = await request(app)
      .post(`/api/v1/owner/students/${rahulId}/admissions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        feeStructureId: monthlyMId,
        startDate: '2026-12-29',
        seatId,
        shiftId,
        idempotencyKey: idemp,
      });
    expect(admMonthly.status).toBe(201);
    expect(admMonthly.body.admission.endDate.slice(0, 10)).toBe('2027-01-28');
    expect(admMonthly.body.invoice).toMatchObject({
      totalAmount: 500,
      paidAmount: 0,
      status: 'UNPAID',
    });

    // Retry with same idempotencyKey -> 200 idempotent, ZERO duplicate invoice!
    const retryDup = await request(app)
      .post(`/api/v1/owner/students/${rahulId}/admissions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        feeStructureId: monthlyMId,
        startDate: '2026-12-29',
        seatId,
        shiftId,
        idempotencyKey: idemp,
      });
    expect(retryDup.status).toBe(200);
    expect(retryDup.body.idempotent).toBe(true);
    expect(retryDup.body.invoice.id).toBe(admMonthly.body.invoice.id);

    // Renewal on Rahul creates separate second invoice 29 Jan 2027 -> 28 Feb 2027!
    const renewRahul = await request(app)
      .post(`/api/v1/owner/students/${rahulId}/renew`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        durationOption: '1_MONTH',
        seatId,
        shiftId,
        feeStructureId: monthlyMId,
        generateInvoice: true,
      });
    expect(renewRahul.status).toBe(201);
    expect(renewRahul.body.admission.startDate.slice(0, 10)).toBe('2027-01-29');
    expect(renewRahul.body.admission.endDate.slice(0, 10)).toBe('2027-02-28');
    expect(renewRahul.body.invoice.id).not.toBe(admMonthly.body.invoice.id);

    // 2) Weekly plan + partial initial payment (₹200 total, ₹50 discount + ₹50 extra = ₹200, ₹80 paid -> PARTIAL ₹120 pending)
    const admWeekly = await request(app)
      .post(`/api/v1/owner/students/${weeklyStuId}/admissions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        feeStructureId: weeklyId,
        startDate: '2026-12-10',
        discountAmount: 50,
        extraCharges: 50,
        initialPaymentAmount: 80,
        initialPaymentMethod: 'UPI',
        seatId: seat2Id,
        shiftId,
      });
    expect(admWeekly.status).toBe(201);
    expect(admWeekly.body.admission.endDate.slice(0, 10)).toBe('2026-12-16');
    expect(admWeekly.body.invoice).toMatchObject({
      totalAmount: 200,
      paidAmount: 80,
      status: 'PARTIAL',
    });
    expect(admWeekly.body.receipt).toBeTruthy();

    // 3) Daily plan + discount without payment (₹50 - ₹10 = ₹40 UNPAID)
    const admDaily = await request(app)
      .post(`/api/v1/owner/students/${dailyStuId}/admissions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        feeStructureId: dailyId,
        startDate: '2026-12-10',
        discountAmount: 10,
      });
    expect(admDaily.status).toBe(201);
    expect(admDaily.body.admission.endDate.slice(0, 10)).toBe('2026-12-10');
    expect(admDaily.body.invoice).toMatchObject({
      totalAmount: 40,
      paidAmount: 0,
      status: 'UNPAID',
    });

    // 4) Custom 45d plan
    const admCustom = await request(app)
      .post(`/api/v1/owner/students/${customStuId}/admissions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        feeStructureId: customId,
        startDate: '2026-12-01',
        seatId: seat3Id,
        shiftId,
      });
    expect(admCustom.status).toBe(201);
    expect(admCustom.body.admission.endDate.slice(0, 10)).toBe('2027-01-14');
    expect(admCustom.body.invoice.totalAmount).toBe(900);

    // 5) Future-dated admission -> NOT shown as currently active in listStudents!
    const admFuture = await request(app)
      .post(`/api/v1/owner/students/${futureStuId}/admissions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        feeStructureId: monthlyMId,
        startDate: '2030-01-15',
      });
    expect(admFuture.status).toBe(201);
    expect(admFuture.body.isFutureScheduled).toBe(true);
    const listStu = await request(app)
      .get('/api/v1/owner/students')
      .set('Authorization', `Bearer ${ownerToken}`);
    const fStuRow = listStu.body.students.find((s: any) => s.id === futureStuId);
    expect(fStuRow.activeAdmission).toBeNull();
    expect(fStuRow.scheduledAdmission).toMatchObject({ status: 'SCHEDULED' });

    // 6) Seat conflict fails 409 and leaves zero orphan admission/invoice; Invoice failure rolls back cleanly!
    const conflictStuId = await createStu('Conflict Student', '9800000006');
    const seatConflict = await request(app)
      .post(`/api/v1/owner/students/${conflictStuId}/admissions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        feeStructureId: monthlyMId,
        startDate: '2026-12-10',
        seatId: seat2Id,
        shiftId,
      });
    expect(seatConflict.status).toBe(409);
    expect([...db.admissions.values()].filter((a) => a.studentId === conflictStuId)).toHaveLength(0);
    expect([...db.invoices.values()].filter((i) => i.studentId === conflictStuId)).toHaveLength(0);

    db.triggerNextInvoiceFailure();
    const invFail = await request(app)
      .post(`/api/v1/owner/students/${conflictStuId}/admissions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        feeStructureId: monthlyMId,
        startDate: '2026-12-10',
        seatId: seat4Id,
        shiftId,
      });
    expect(invFail.status).toBe(500);
    expect([...db.admissions.values()].filter((a) => a.studentId === conflictStuId)).toHaveLength(0);
    expect([...db.bookings.values()].filter((b) => b.studentId === conflictStuId)).toHaveLength(0);
    expect([...db.invoices.values()].filter((i) => i.studentId === conflictStuId)).toHaveLength(0);

    // 7) Invoices & Receipts API totals reflect all 6 valid invoices accurately!
    // (500 + 500 + 200 + 40 + 900 + 500 = 2640 billed, 80 collected, 2560 outstanding)
    const allInvRes = await request(app)
      .get('/api/v1/owner/invoices')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(allInvRes.status).toBe(200);
    expect(allInvRes.body.invoices).toHaveLength(6);
    expect(allInvRes.body.summary).toEqual({
      totalBilled: 2640,
      totalCollected: 80,
      totalOutstanding: 2560,
    });
    const rahulAdmInv = allInvRes.body.invoices.find(
      (i: any) => i.id === admMonthly.body.invoice.id,
    );
    expect(rahulAdmInv).toMatchObject({
      membershipPlan: 'Monthly-M',
      billingPeriodStart: '2026-12-29',
      billingPeriodEnd: '2027-01-28',
    });

    // 8) Tenant isolation: tenant B cannot create admission for tenant A's student
    const tenantB = randomUUID();
    const ownerB = randomUUID();
    const sidB = randomUUID();
    db.tenants.set(tenantB, { id: tenantB, name: 'Tenant B', subdomainSlug: 'tb', status: 'ACTIVE' });
    db.users.set(ownerB, { id: ownerB, tenantId: tenantB, name: 'Owner B', email: 'ob@b.com', role: 'LIBRARY_OWNER', isActive: true });
    db.sessions.set(sidB, { id: sidB, userId: ownerB, tokenFamily: randomUUID(), refreshTokenHash: sidB, expiresAt: new Date(Date.now() + 86_400_000), revokedAt: null, replacedById: null });
    const ownerBToken = await signAccessToken({ sub: ownerB, role: 'LIBRARY_OWNER', tenantId: tenantB, sid: sidB }, testEnv);
    const crossAdm = await request(app)
      .post(`/api/v1/owner/students/${rahulId}/admissions`)
      .set('Authorization', `Bearer ${ownerBToken}`)
      .send({ feeStructureId: monthlyMId, startDate: '2026-12-29' });
    expect(crossAdm.status).toBe(404);
  });
});
