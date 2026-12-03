import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { hashPassword } from '../modules/auth/password.js';
import { signAccessToken } from '../modules/auth/tokens.js';

const testEnv = loadEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  MAIN_SAAS_DOMAIN: 'library.masterdesk.in',
  TRUST_PROXY_HOPS: '1',
  JWT_ACCESS_SECRET: 'test-jwt-secret-with-at-least-32-characters-12345',
});

function createInMemoryShiftsFeesPrisma() {
  const tenants = new Map<string, any>();
  const users = new Map<string, any>();
  const sessions = new Map<string, any>();
  const floors = new Map<string, any>();
  const seats = new Map<string, any>();
  const shifts = new Map<string, any>();
  const students = new Map<string, any>();
  const bookings = new Map<string, any>();
  const feeStructures = new Map<string, any>();
  const admissions = new Map<string, any>();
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
    floor: {
      findMany: async ({ where }: any) =>
        [...floors.values()].filter((f) => f.tenantId === where.tenantId),
    },
    seat: {
      findFirst: async ({ where }: any) =>
        [...seats.values()].find(
          (s) => s.tenantId === where.tenantId && s.id === where.id,
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...seats.values()]
          .filter((s) => s.tenantId === where.tenantId)
          .map((s) => ({
            ...s,
            floor: s.floorId ? floors.get(s.floorId) : null,
            floorPlanObject: null,
          })),
    },
    shift: {
      findFirst: async ({ where }: any) =>
        [...shifts.values()].find(
          (s) => s.tenantId === where.tenantId && s.id === where.id,
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...shifts.values()]
          .filter((s) => s.tenantId === where.tenantId && (!where.isActive || s.isActive))
          .sort((a, b) => a.sortOrder - b.sortOrder || a.startTime.localeCompare(b.startTime)),
      create: async ({ data }: any) => {
        const record = {
          id: randomUUID(),
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        shifts.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...shifts.get(where.id), ...data, updatedAt: new Date() };
        shifts.set(where.id, updated);
        return updated;
      },
      delete: async ({ where }: any) => {
        const removed = shifts.get(where.id);
        shifts.delete(where.id);
        return removed;
      },
    },
    student: {
      findMany: async ({ where }: any) =>
        [...students.values()].filter((st) => st.tenantId === where.tenantId),
    },
    booking: {
      findMany: async ({ where }: any) =>
        [...bookings.values()]
          .filter((b) => {
            if (b.tenantId !== where.tenantId) return false;
            if (where.shiftId && b.shiftId !== where.shiftId) return false;
            if (where.status?.in && !where.status.in.includes(b.status)) return false;
            return true;
          })
          .map((b) => ({
            ...b,
            student: students.get(b.studentId),
          })),
    },
    feeStructure: {
      findFirst: async ({ where }: any) =>
        [...feeStructures.values()].find(
          (f) => f.tenantId === where.tenantId && f.id === where.id,
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...feeStructures.values()]
          .filter((f) => f.tenantId === where.tenantId)
          .map((f) => ({
            ...f,
            shift: f.shiftId ? shifts.get(f.shiftId) ?? null : null,
            seat: f.seatId ? seats.get(f.seatId) ?? null : null,
          })),
      create: async ({ data }: any) => {
        const record = {
          id: randomUUID(),
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        feeStructures.set(record.id, record);
        return {
          ...record,
          shift: record.shiftId ? shifts.get(record.shiftId) ?? null : null,
          seat: record.seatId ? seats.get(record.seatId) ?? null : null,
        };
      },
      update: async ({ where, data }: any) => {
        const updated = { ...feeStructures.get(where.id), ...data, updatedAt: new Date() };
        feeStructures.set(where.id, updated);
        return {
          ...updated,
          shift: updated.shiftId ? shifts.get(updated.shiftId) ?? null : null,
          seat: updated.seatId ? seats.get(updated.seatId) ?? null : null,
        };
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const [id, f] of feeStructures.entries()) {
          if (f.tenantId === where.tenantId && f.shiftId === where.shiftId) {
            feeStructures.set(id, { ...f, ...data });
            count++;
          }
        }
        return { count };
      },
      delete: async ({ where }: any) => {
        const removed = feeStructures.get(where.id);
        feeStructures.delete(where.id);
        return removed;
      },
    },
    admission: {
      findMany: async ({ where }: any) =>
        [...admissions.values()].filter(
          (a) =>
            a.tenantId === where.tenantId &&
            (!where.feeStructureId || a.feeStructureId === where.feeStructureId),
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
    floors,
    seats,
    shifts,
    students,
    sessions,
    bookings,
    feeStructures,
    admissions,
  };
}

describe('Phase 8 Custom Shifts & Fee Structures API', () => {
  let db: ReturnType<typeof createInMemoryShiftsFeesPrisma>;
  let app: ReturnType<typeof createApp>;
  let ownerToken: string;
  let adminToken: string;
  const tenantId = randomUUID();
  const seatId = randomUUID();
  const shiftMorningId = randomUUID();
  const shiftAfternoonId = randomUUID();

  beforeEach(async () => {
    db = createInMemoryShiftsFeesPrisma();
    app = createApp(testEnv, db.prisma);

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

    const floorId = randomUUID();
    db.floors.set(floorId, { id: floorId, tenantId, name: 'Ground Floor', level: 0, sortOrder: 0 });
    db.seats.set(seatId, {
      id: seatId,
      tenantId,
      floorId,
      seatNumber: 1,
      label: 'Window AC',
      status: 'ACTIVE',
    });

    db.shifts.set(shiftMorningId, {
      id: shiftMorningId,
      tenantId,
      name: 'Morning',
      shortLabel: 'M',
      startTime: '06:00',
      endTime: '12:00',
      isOvernight: false,
      workingDays: [1, 2, 3, 4, 5, 6, 7],
      isActive: true,
      sortOrder: 0,
    });
    db.shifts.set(shiftAfternoonId, {
      id: shiftAfternoonId,
      tenantId,
      name: 'Afternoon',
      shortLabel: 'A',
      startTime: '12:00',
      endTime: '18:00',
      isOvernight: false,
      workingDays: [1, 2, 3, 4, 5, 6, 7],
      isActive: true,
      sortOrder: 1,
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

  it('creates composite Full Day & overnight shifts, blocks duplicate names, and syncs live to seats', async () => {
    // Reject duplicate shift name
    const dupRes = await request(app)
      .post('/api/v1/owner/shifts')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Morning',
        shortLabel: 'M2',
        startTime: '06:00',
        endTime: '11:00',
        workingDays: [1, 2, 3],
      });
    expect(dupRes.status).toBe(409);

    // Adjacent 18:00-23:00 shift succeeds
    const eveningRes = await request(app)
      .post('/api/v1/owner/shifts')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Evening',
        shortLabel: 'E',
        startTime: '18:00',
        endTime: '23:00',
        workingDays: [1, 2, 3, 4, 5, 6, 7],
        sortOrder: 2,
      });
    expect(eveningRes.status).toBe(201);
    expect(eveningRes.body.shift.isOvernight).toBe(false);

    // Composite Full Day 06:00-23:00 shift spanning Morning/Afternoon/Evening succeeds
    const fullDayRes = await request(app)
      .post('/api/v1/owner/shifts')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Full Day',
        shortLabel: 'F',
        startTime: '06:00',
        endTime: '23:00',
        workingDays: [1, 2, 3, 4, 5, 6, 7],
        sortOrder: 3,
      });
    expect(fullDayRes.status).toBe(201);
    expect(fullDayRes.body.shift.isOvernight).toBe(false);

    // Overnight 23:00-06:00 shift succeeds and marks isOvernight = true
    const nightRes = await request(app)
      .post('/api/v1/owner/shifts')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Night Owl',
        shortLabel: 'N',
        startTime: '23:00',
        endTime: '06:00',
        workingDays: [1, 2, 3, 4, 5, 6, 7],
        sortOrder: 4,
      });
    expect(nightRes.status).toBe(201);
    expect(nightRes.body.shift.isOvernight).toBe(true);

    // Seat endpoint reflects 5 active shifts dynamically
    const seatsRes = await request(app)
      .get('/api/v1/owner/seats')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(seatsRes.status).toBe(200);
    expect(seatsRes.body.shifts).toHaveLength(5);
    expect(seatsRes.body.seats[0].shifts).toHaveLength(5);
  });

  it('protects active bookings from shift deactivation, timing changes, and deletion', async () => {
    const studentId = randomUUID();
    db.students.set(studentId, {
      id: studentId,
      tenantId,
      fullName: 'Riya Sharma',
      mobile: '9876543210',
      isActive: true,
    });
    db.bookings.set(randomUUID(), {
      id: randomUUID(),
      tenantId,
      seatId,
      shiftId: shiftMorningId,
      studentId,
      status: 'BOOKED',
      reservedUntil: null,
    });

    const deactivateRes = await request(app)
      .patch(`/api/v1/owner/shifts/${shiftMorningId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ isActive: false });
    expect(deactivateRes.status).toBe(409);

    const changeTimeRes = await request(app)
      .patch(`/api/v1/owner/shifts/${shiftMorningId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ startTime: '07:00' });
    expect(changeTimeRes.status).toBe(409);

    const deleteBookedRes = await request(app)
      .delete(`/api/v1/owner/shifts/${shiftMorningId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(deleteBookedRes.status).toBe(409);

    // Unbooked afternoon shift can be safely deleted
    const deleteFreeRes = await request(app)
      .delete(`/api/v1/owner/shifts/${shiftAfternoonId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(deleteFreeRes.status).toBe(200);
  });

  it('supports fee structure CRUD across durations/shift/seat scopes and guards admissions', async () => {
    const createRes = await request(app)
      .post('/api/v1/owner/fees')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Morning Window AC - Custom 45d',
        shiftId: shiftMorningId,
        seatId,
        durationType: 'CUSTOM',
        durationDays: 45,
        baseAmount: 1800,
        admissionFee: 200,
        securityDeposit: 500,
        lateFeePerDay: 25,
      });
    expect(createRes.status).toBe(201);
    const feeId = createRes.body.feeStructure.id;
    expect(createRes.body.feeStructure.durationDays).toBe(45);
    expect(createRes.body.feeStructure.baseAmount).toBe(1800);
    expect(createRes.body.feeStructure.shift.shortLabel).toBe('M');
    expect(createRes.body.feeStructure.seat.seatNumber).toBe(1);

    const patchRes = await request(app)
      .patch(`/api/v1/owner/fees/${feeId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ baseAmount: 1950 });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.feeStructure.baseAmount).toBe(1950);

    // Admission linked to this fee plan prevents deletion
    const admissionId = randomUUID();
    db.admissions.set(admissionId, {
      id: admissionId,
      tenantId,
      feeStructureId: feeId,
    });
    const blockedDeleteRes = await request(app)
      .delete(`/api/v1/owner/fees/${feeId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(blockedDeleteRes.status).toBe(409);

    db.admissions.delete(admissionId);
    const deleteRes = await request(app)
      .delete(`/api/v1/owner/fees/${feeId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(deleteRes.status).toBe(200);
  });

  it('blocks shift and fee mutations during Supreme Admin read-only inspection', async () => {
    const inspectRes = await request(app)
      .post('/api/v1/auth/inspection/start')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tenantId });
    expect(inspectRes.status).toBe(200);
    const inspectionToken = inspectRes.body.accessToken;

    const getShiftsRes = await request(app)
      .get('/api/v1/owner/shifts')
      .set('Authorization', `Bearer ${inspectionToken}`);
    expect(getShiftsRes.status).toBe(200);

    const postShiftRes = await request(app)
      .post('/api/v1/owner/shifts')
      .set('Authorization', `Bearer ${inspectionToken}`)
      .send({
        name: 'Blocked Shift',
        shortLabel: 'B',
        startTime: '18:00',
        endTime: '21:00',
      });
    expect(postShiftRes.status).toBe(403);
    expect(postShiftRes.body.error.code).toBe('READ_ONLY_ACCESS_DENIED');

    const postFeeRes = await request(app)
      .post('/api/v1/owner/fees')
      .set('Authorization', `Bearer ${inspectionToken}`)
      .send({
        name: 'Blocked Fee',
        durationType: 'MONTHLY',
        baseAmount: 1200,
      });
    expect(postFeeRes.status).toBe(403);
    expect(postFeeRes.body.error.code).toBe('READ_ONLY_ACCESS_DENIED');
  });
});
