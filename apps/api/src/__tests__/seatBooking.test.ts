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

function createInMemorySeatBookingPrisma() {
  const tenants = new Map<string, any>();
  const users = new Map<string, any>();
  const sessions = new Map<string, any>();
  const floors = new Map<string, any>();
  const floorPlans = new Map<string, any>();
  const floorPlanObjects = new Map<string, any>();
  const seats = new Map<string, any>();
  const shifts = new Map<string, any>();
  const students = new Map<string, any>();
  const bookings = new Map<string, any>();
  const auditLogs: any[] = [];

  const tx = {
    $executeRaw: async () => 1,
    $executeRawUnsafe: async () => 0,
    tenant: { findUnique: async ({ where }: any) => tenants.get(where.id) ?? null },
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
      findFirst: async ({ where }: any) =>
        [...floors.values()].find(
          (f) => f.tenantId === where.tenantId && (!where.id || f.id === where.id),
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...floors.values()].filter((f) => f.tenantId === where.tenantId),
    },
    floorPlan: {
      findFirst: async ({ where, include }: any) => {
        const fp = [...floorPlans.values()].find(
          (item) => item.tenantId === where.tenantId && item.floorId === where.floorId,
        );
        if (!fp) return null;
        if (!include) return fp;
        return {
          ...fp,
          objects: [...floorPlanObjects.values()].filter((o) => o.floorPlanId === fp.id),
          versions: [],
        };
      },
    },
    floorPlanObject: {
      findFirst: async ({ where }: any) =>
        [...floorPlanObjects.values()].find(
          (o) =>
            (!where.tenantId || o.tenantId === where.tenantId) &&
            (!where.seatId || o.seatId === where.seatId) &&
            (!where.floorPlanId || o.floorPlanId === where.floorPlanId),
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...floorPlanObjects.values()].filter(
          (o) =>
            (!where.tenantId || o.tenantId === where.tenantId) &&
            (!where.floorPlanId || o.floorPlanId === where.floorPlanId) &&
            (!where.seatId?.not || o.seatId !== null),
        ),
      create: async ({ data }: any) => {
        const record = { id: data.id ?? randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        floorPlanObjects.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...floorPlanObjects.get(where.id), ...data, updatedAt: new Date() };
        floorPlanObjects.set(where.id, updated);
        return updated;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const [id, o] of floorPlanObjects.entries()) {
          if (o.tenantId === where.tenantId && o.seatId === where.seatId) {
            floorPlanObjects.set(id, { ...o, ...data });
            count++;
          }
        }
        return { count };
      },
      delete: async ({ where }: any) => {
        floorPlanObjects.delete(where.id);
      },
      deleteMany: async ({ where }: any) => {
        let count = 0;
        for (const [id, o] of floorPlanObjects.entries()) {
          if (o.tenantId === where.tenantId && o.seatId === where.seatId) {
            floorPlanObjects.delete(id);
            count++;
          }
        }
        return { count };
      },
    },
    feeStructure: {
      count: async () => 0,
    },
    seat: {
      findMany: async ({ where, orderBy }: any) => {
        let list = [...seats.values()].filter((s) => {
          if (s.tenantId !== where.tenantId) return false;
          if (where.floorId !== undefined && s.floorId !== where.floorId) return false;
          if (where.status && s.status !== where.status) return false;
          if (where.seatNumber?.in && !where.seatNumber.in.includes(s.seatNumber)) return false;
          return true;
        });
        if (orderBy?.seatNumber === 'desc') list.sort((a, b) => b.seatNumber - a.seatNumber);
        else list.sort((a, b) => a.seatNumber - b.seatNumber);
        return list.map((s) => ({
          ...s,
          floor: s.floorId ? floors.get(s.floorId) ?? null : null,
          floorPlanObject: [...floorPlanObjects.values()].find((o) => o.seatId === s.id) ?? null,
        }));
      },
      findFirst: async ({ where }: any) => {
        const s = [...seats.values()].find((item) => {
          if (item.tenantId !== where.tenantId) return false;
          if (where.floorId !== undefined && item.floorId !== where.floorId) return false;
          if (where.id) {
            if (typeof where.id === 'string' && item.id !== where.id) return false;
            if (typeof where.id === 'object' && where.id.not && item.id === where.id.not) return false;
          }
          if (where.seatNumber !== undefined && item.seatNumber !== where.seatNumber) return false;
          return true;
        });
        if (!s) return null;
        return { ...s, floor: s.floorId ? floors.get(s.floorId) ?? null : null };
      },
      create: async ({ data }: any) => {
        const record = { lastPlacement: null, id: randomUUID(), label: null, notes: null, createdAt: new Date(), updatedAt: new Date(), ...data };
        seats.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...seats.get(where.id), ...data, updatedAt: new Date() };
        seats.set(where.id, updated);
        return updated;
      },
      delete: async ({ where }: any) => {
        seats.delete(where.id);
      },
    },
    shift: {
      findFirst: async ({ where }: any) =>
        [...shifts.values()].find(
          (s) => s.tenantId === where.tenantId && s.id === where.id,
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...shifts.values()]
          .filter((s) => s.tenantId === where.tenantId && (!where.isActive || s.isActive))
          .sort((a, b) => a.sortOrder - b.sortOrder),
    },
    student: {
      findFirst: async ({ where }: any) =>
        [...students.values()].find(
          (st) => st.tenantId === where.tenantId && st.id === where.id,
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...students.values()].filter((st) => st.tenantId === where.tenantId),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        students.set(record.id, record);
        return record;
      },
    },
    booking: {
      findFirst: async ({ where }: any) =>
        [...bookings.values()].find((b) => {
          if (b.tenantId !== where.tenantId) return false;
          if (where.id && b.id !== where.id) return false;
          if (where.seatId && b.seatId !== where.seatId) return false;
          if (where.shiftId && b.shiftId !== where.shiftId) return false;
          if (where.status?.in && !where.status.in.includes(b.status)) return false;
          return true;
        }) ?? null,
      findMany: async ({ where }: any) =>
        [...bookings.values()]
          .filter((b) => {
            if (b.tenantId !== where.tenantId) return false;
            if (where.seatId && b.seatId !== where.seatId) return false;
            if (where.status?.in && !where.status.in.includes(b.status)) return false;
            return true;
          })
          .map((b) => ({
            ...b,
            student: students.get(b.studentId),
            seat: seats.get(b.seatId),
            shift: shifts.get(b.shiftId),
          })),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        bookings.set(record.id, record);
        return {
          ...record,
          student: students.get(record.studentId),
          seat: seats.get(record.seatId),
          shift: shifts.get(record.shiftId),
        };
      },
      update: async ({ where, data }: any) => {
        const updated = { ...bookings.get(where.id), ...data, updatedAt: new Date() };
        bookings.set(where.id, updated);
        return updated;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const [id, b] of bookings.entries()) {
          if (where.tenantId && b.tenantId !== where.tenantId) continue;
          if (where.seatId && b.seatId !== where.seatId) continue;
          if (where.shiftId && b.shiftId !== where.shiftId) continue;
          if (where.status && b.status !== where.status) continue;
          if (where.reservedUntil?.lte && (!b.reservedUntil || b.reservedUntil > where.reservedUntil.lte)) {
            continue;
          }
          bookings.set(id, { ...b, ...data });
          count++;
        }
        return { count };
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
    tenants,
    users,
    floors,
    floorPlans,
    floorPlanObjects,
    seats,
    shifts,
    students,
    sessions,
    bookings,
  };
}

describe('Phase 7 Seat Management, Bookings & Floor Plan Sync', () => {
  let db: ReturnType<typeof createInMemorySeatBookingPrisma>;
  let app: ReturnType<typeof createApp>;
  let tenantId: string;
  let floorId: string;
  let shiftMorningId: string;
  let shiftEveningId: string;
  let ownerToken: string;
  let adminToken: string;

  beforeEach(async () => {
    db = createInMemorySeatBookingPrisma();
    app = createApp(testEnv, db.prisma, undefined, new LocalTenantFileStorage(os.tmpdir()));

    tenantId = randomUUID();
    db.tenants.set(tenantId, {
      id: tenantId,
      name: 'Apex Study Library',
      subdomainSlug: 'apex',
      status: 'ACTIVE',
    });

    floorId = randomUUID();
    db.floors.set(floorId, { id: floorId, tenantId, name: 'Ground Floor', level: 0 });
    db.floorPlans.set('fp1', {
      id: 'fp1',
      tenantId,
      floorId,
      canvasWidth: 1600,
      canvasHeight: 1000,
      gridSize: 20,
      snapToGrid: true,
      backgroundImageUrl: null,
      backgroundOpacity: 0.4,
      publishedVersionId: null,
      publishedAt: null,
    });

    shiftMorningId = randomUUID();
    shiftEveningId = randomUUID();
    db.shifts.set(shiftMorningId, {
      id: shiftMorningId,
      tenantId,
      name: 'Morning',
      shortLabel: 'M',
      startTime: '06:00',
      endTime: '12:00',
      isActive: true,
      sortOrder: 0,
    });
    db.shifts.set(shiftEveningId, {
      id: shiftEveningId,
      tenantId,
      name: 'Evening',
      shortLabel: 'E',
      startTime: '16:00',
      endTime: '22:00',
      isActive: true,
      sortOrder: 1,
    });

    const ownerId = randomUUID();
    db.users.set(ownerId, {
      id: ownerId,
      tenantId,
      role: 'LIBRARY_OWNER',
      name: 'Owner',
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
      name: 'Admin',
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

  it('bulk creates seats, books a seat, prevents double booking, syncs with floor plan, vacates, and transfers atomically', async () => {
    const bulkRes = await request(app)
      .post('/api/v1/owner/seats/bulk')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ count: 3, floorId });

    expect(bulkRes.status).toBe(201);
    expect(bulkRes.body.seats.map((s: any) => s.seatNumber)).toEqual([1, 2, 3]);
    const seat1Id = bulkRes.body.seats[0].id as string;
    const seat2Id = bulkRes.body.seats[1].id as string;

    // Assign student to Seat #1 Morning
    const bookRes = await request(app)
      .post('/api/v1/owner/bookings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        seatId: seat1Id,
        shiftId: shiftMorningId,
        quickStudent: { fullName: 'Aman Verma', mobile: '9876543210' },
        bookingStatus: 'BOOKED',
        startDate: '2026-12-03',
      });

    expect(bookRes.status).toBe(201);
    const bookingId = bookRes.body.booking.id as string;

    // Double booking same seat + shift must fail with 409 CONFLICT
    const doubleBookRes = await request(app)
      .post('/api/v1/owner/bookings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        seatId: seat1Id,
        shiftId: shiftMorningId,
        quickStudent: { fullName: 'Other Student', mobile: '9999999999' },
        bookingStatus: 'RESERVED',
        startDate: '2026-12-03',
      });
    expect(doubleBookRes.status).toBe(409);

    // Floor Plan workspace immediately reflects Seat #1 Morning as BOOKED (RED)
    const fpRes = await request(app)
      .get(`/api/v1/owner/floor-plans/${floorId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(fpRes.status).toBe(200);
    expect(fpRes.body.seatStatuses[seat1Id].shifts[0].status).toBe('BOOKED');
    expect(fpRes.body.seatStatuses[seat1Id].shifts[1].status).toBe('AVAILABLE');

    // Transfer student from Seat #1 Morning to Seat #2 Evening
    const transferRes = await request(app)
      .post(`/api/v1/owner/bookings/${bookingId}/transfer`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ targetSeatId: seat2Id, targetShiftId: shiftEveningId });
    expect(transferRes.status).toBe(200);
    const transferredBookingId = transferRes.body.booking.id as string;

    // Seat #1 Morning is now AVAILABLE and Seat #2 Evening is BOOKED in both Seat List & Floor Plan
    const seatsRes = await request(app)
      .get('/api/v1/owner/seats')
      .set('Authorization', `Bearer ${ownerToken}`);
    const s1 = seatsRes.body.seats.find((s: any) => s.id === seat1Id);
    const s2 = seatsRes.body.seats.find((s: any) => s.id === seat2Id);
    expect(s1.shifts[0].status).toBe('AVAILABLE');
    expect(s2.shifts[1].status).toBe('BOOKED');

    // Vacate Seat #2 Evening
    const vacateRes = await request(app)
      .post(`/api/v1/owner/bookings/${transferredBookingId}/vacate`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reason: 'Course finished' });
    expect(vacateRes.status).toBe(200);

    // Seat history includes the vacated booking
    const histRes = await request(app)
      .get(`/api/v1/owner/seats/${seat2Id}/history`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.history).toHaveLength(1);
    expect(histRes.body.history[0].status).toBe('COMPLETED');
  });

  it('expires stale temporary reservations and blocks booking inactive seats', async () => {
    const createRes = await request(app)
      .post('/api/v1/owner/seats')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ seatNumber: 1, floorId });
    const seatId = createRes.body.seat.id as string;

    // Seed an already-expired RESERVED booking
    const stId = randomUUID();
    db.students.set(stId, { id: stId, tenantId, fullName: 'Old Hold', mobile: '9111111111' });
    db.bookings.set('expired-hold', {
      id: 'expired-hold',
      tenantId,
      seatId,
      shiftId: shiftMorningId,
      studentId: stId,
      status: 'RESERVED',
      startDate: new Date('2026-12-01'),
      endDate: null,
      reservedUntil: new Date(Date.now() - 60_000),
    });

    // Assigning a new booking succeeds because the expired reservation clears
    const bookRes = await request(app)
      .post('/api/v1/owner/bookings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        seatId,
        shiftId: shiftMorningId,
        quickStudent: { fullName: 'Fresh Student', mobile: '9222222222' },
        bookingStatus: 'BOOKED',
        startDate: '2026-12-03',
      });
    expect(bookRes.status).toBe(201);

    // Mark seat INACTIVE -> Floor Plan reports INACTIVE (GRAY) and cannot book Evening shift
    await request(app)
      .patch(`/api/v1/owner/seats/${seatId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'INACTIVE' });

    const inactiveBook = await request(app)
      .post('/api/v1/owner/bookings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        seatId,
        shiftId: shiftEveningId,
        studentId: stId,
        bookingStatus: 'BOOKED',
        startDate: '2026-12-03',
      });
    expect(inactiveBook.status).toBe(409);
  });

  it('prevents double-booking overlapping shifts (Full Day vs Morning) on the same seat and reflects overlap in seat status', async () => {
    const fullDayId = randomUUID();
    db.shifts.set(fullDayId, {
      id: fullDayId,
      tenantId,
      name: 'Full Day',
      shortLabel: 'F',
      startTime: '06:00',
      endTime: '22:00',
      isActive: true,
      sortOrder: 2,
    });

    const seatRes = await request(app)
      .post('/api/v1/owner/seats')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ seatNumber: 10, status: 'ACTIVE' });
    expect(seatRes.status).toBe(201);
    const seatId = seatRes.body.seat.id as string;

    const fullDayBook = await request(app)
      .post('/api/v1/owner/bookings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        seatId,
        shiftId: fullDayId,
        quickStudent: { fullName: 'Full Day Student', mobile: '9333333333' },
        bookingStatus: 'BOOKED',
        startDate: '2026-12-03',
      });
    expect(fullDayBook.status).toBe(201);

    // Attempting to book Morning (06:00-12:00) on same seat overlaps Full Day (06:00-22:00)
    const morningOverlap = await request(app)
      .post('/api/v1/owner/bookings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        seatId,
        shiftId: shiftMorningId,
        quickStudent: { fullName: 'Overlap Student', mobile: '9444444444' },
        bookingStatus: 'BOOKED',
        startDate: '2026-12-03',
      });
    expect(morningOverlap.status).toBe(409);

    // Seat list reflects both Morning and Evening as BOOKED due to Full Day overlap
    const listRes = await request(app)
      .get('/api/v1/owner/seats')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(listRes.status).toBe(200);
    const seat10 = listRes.body.seats.find((s: any) => s.id === seatId);
    expect(seat10.shifts.every((cell: any) => cell.status === 'BOOKED')).toBe(true);
  });

  it('rejects seat & booking mutations during Supreme Admin Read-Only Inspection with 403 READ_ONLY_ACCESS_DENIED', async () => {
    const inspectStart = await request(app)
      .post('/api/v1/auth/inspection/start')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tenantId });
    const inspectToken = inspectStart.body.accessToken as string;

    const getRes = await request(app)
      .get('/api/v1/owner/seats')
      .set('Authorization', `Bearer ${inspectToken}`);
    expect(getRes.status).toBe(200);

    const postBlocked = await request(app)
      .post('/api/v1/owner/seats')
      .set('Authorization', `Bearer ${inspectToken}`)
      .send({ seatNumber: 1 });
    expect(postBlocked.status).toBe(403);
    expect(postBlocked.body.error.code).toBe('READ_ONLY_ACCESS_DENIED');
  });
});
