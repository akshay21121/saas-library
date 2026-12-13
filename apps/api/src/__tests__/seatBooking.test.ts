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
  const feeStructures = new Map<string, any>();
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
      findMany: async ({ where }: any) =>
        [...feeStructures.values()].filter(
          (f) => f.tenantId === where.tenantId && (!where.isActive || f.isActive),
        ),
    },
    librarySetting: {
      findFirst: async ({ where }: any) =>
        tenants.has(where.tenantId)
          ? { tenantId: where.tenantId, currency: 'INR', timezone: 'Asia/Kolkata' }
          : null,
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
        if (data.status === 'BOOKED' || data.status === 'RESERVED') {
          const dup = [...bookings.values()].find(
            (b) =>
              b.tenantId === data.tenantId &&
              b.seatId === data.seatId &&
              b.shiftId === data.shiftId &&
              (b.status === 'BOOKED' || b.status === 'RESERVED'),
          );
          if (dup) {
            const err: any = new Error('Unique constraint bookings_active_seat_shift_unique');
            err.code = 'P2002';
            throw err;
          }
        }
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
    feeStructures,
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

  it('finds seats by single/multi shift, overnight/custom time range, date overlap, inactive/maintenance status, visual floor layout, concurrent booking protection, and tenant isolation', async () => {
    const afternoonId = randomUUID();
    const eveningId = randomUUID();
    const nightId = randomUUID();
    db.shifts.set(afternoonId, {
      id: afternoonId,
      tenantId,
      name: 'Afternoon',
      shortLabel: 'A',
      startTime: '12:00',
      endTime: '18:00',
      isOvernight: false,
      workingDays: [1, 2, 3, 4, 5, 6, 7],
      isActive: true,
      sortOrder: 2,
    });
    db.shifts.set(eveningId, {
      id: eveningId,
      tenantId,
      name: 'Evening',
      shortLabel: 'E',
      startTime: '18:00',
      endTime: '23:00',
      isOvernight: false,
      workingDays: [1, 2, 3, 4, 5, 6, 7],
      isActive: true,
      sortOrder: 3,
    });
    db.shifts.set(nightId, {
      id: nightId,
      tenantId,
      name: 'Night Owl',
      shortLabel: 'N',
      startTime: '22:00',
      endTime: '06:00',
      isOvernight: true,
      workingDays: [1, 2, 3, 4, 5, 6, 7],
      isActive: true,
      sortOrder: 4,
    });

    const floor2Id = randomUUID();
    db.floors.set(floor2Id, { id: floor2Id, tenantId, name: 'First Floor', level: 1, sortOrder: 1 });

    const seatA12Id = randomUUID();
    const seatOpenId = randomUUID();
    const seatMaintId = randomUUID();
    db.seats.set(seatA12Id, { id: seatA12Id, tenantId, floorId, seatNumber: 12, label: 'A-12', status: 'ACTIVE' });
    db.seats.set(seatOpenId, { id: seatOpenId, tenantId, floorId: floor2Id, seatNumber: 20, label: 'B-20', status: 'ACTIVE' });
    db.seats.set(seatMaintId, { id: seatMaintId, tenantId, floorId, seatNumber: 99, label: null, status: 'MAINTENANCE' });

    const fp = [...db.floorPlans.values()].find((x) => x.floorId === floorId)!;
    db.floorPlanObjects.set(randomUUID(), {
      id: randomUUID(),
      tenantId,
      floorPlanId: fp.id,
      seatId: seatA12Id,
      type: 'BOOKABLE_SEAT',
      name: '12',
      x: 160,
      y: 120,
      width: 60,
      height: 50,
      rotation: 0,
      layerIndex: 1,
    });

    db.feeStructures.set(randomUUID(), {
      id: randomUUID(),
      tenantId,
      name: 'Afternoon Plan',
      shiftId: afternoonId,
      seatId: null,
      durationType: 'MONTHLY',
      durationDays: null,
      baseAmount: 600,
      admissionFee: 0,
      securityDeposit: 0,
      isActive: true,
    });

    // Book Seat A-12 for Morning (2026-12-01 to 2026-12-20)
    const morningBook = await request(app)
      .post('/api/v1/owner/bookings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        seatId: seatA12Id,
        shiftId: shiftMorningId,
        quickStudent: { fullName: 'Morning Holder', mobile: '9100000001' },
        bookingStatus: 'BOOKED',
        startDate: '2026-12-01',
        endDate: '2026-12-20',
      });
    expect(morningBook.status).toBe(201);

    // 1) Searching Afternoon shift (2026-12-05..2026-12-15) -> Seat #12 is AVAILABLE with applicable fee & utilizes existing seat!
    const afRes = await request(app)
      .get(`/api/v1/owner/seats/finder?shiftIds=${afternoonId}&startDate=2026-12-05&endDate=2026-12-15`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(afRes.status).toBe(200);
    const a12Af = afRes.body.seats.find((s: any) => s.id === seatA12Id);
    expect(a12Af.finderStatus).toBe('AVAILABLE');
    expect(a12Af.estimatedMonthlyFee).toBe(600);
    expect(afRes.body.recommendedSeats.some((s: any) => s.id === seatA12Id)).toBe(true);
    // Privacy: booking summaries in finder MUST NOT expose student mobile numbers!
    expect(a12Af.currentBookings[0].studentMobile).toBeUndefined();

    // 2) Searching Morning + Afternoon together -> Seat #12 detects Morning conflict -> PARTIAL!
    const multiRes = await request(app)
      .get(`/api/v1/owner/seats/finder?shiftIds=${shiftMorningId},${afternoonId}&startDate=2026-12-05&endDate=2026-12-15`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(multiRes.status).toBe(200);
    const a12Multi = multiRes.body.seats.find((s: any) => s.id === seatA12Id);
    expect(a12Multi.finderStatus).toBe('PARTIAL');
    expect(a12Multi.conflictedRequestedShifts).toHaveLength(1);
    expect(a12Multi.conflictedRequestedShifts[0].shiftId).toBe(shiftMorningId);
    expect(multiRes.body.recommendedSeats.some((s: any) => s.id === seatA12Id)).toBe(false);

    // 3) Date range separation: searching after Morning booking endDate (2026-12-25..2027-01-10) -> Seat #12 has zero conflict!
    const futureRes = await request(app)
      .get(`/api/v1/owner/seats/finder?shiftIds=${shiftMorningId}&startDate=2026-12-25&endDate=2027-01-10`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(futureRes.status).toBe(200);
    expect(futureRes.body.seats.find((s: any) => s.id === seatA12Id).finderStatus).toBe('AVAILABLE');

    // 4) Custom time range (09:00-13:00 overlaps Morning 06:00-12:00 -> conflict; 13:00-17:00 -> available!)
    const customConflict = await request(app)
      .get('/api/v1/owner/seats/finder?customStartTime=09:00&customEndTime=13:00&startDate=2026-12-05')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(customConflict.status).toBe(200);
    expect(customConflict.body.seats.find((s: any) => s.id === seatA12Id).finderStatus).toBe('PARTIAL');

    const customFree = await request(app)
      .get('/api/v1/owner/seats/finder?customStartTime=13:00&customEndTime=17:00&startDate=2026-12-05')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(customFree.status).toBe(200);
    expect(customFree.body.seats.find((s: any) => s.id === seatA12Id).finderStatus).toBe('AVAILABLE');

    // 5) Overnight shift overlap: book Night Owl (22:00-06:00) on Seat #20 -> Evening (18:00-23:00) becomes BOOKED!
    const nightBook = await request(app)
      .post('/api/v1/owner/bookings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        seatId: seatOpenId,
        shiftId: nightId,
        quickStudent: { fullName: 'Night Holder', mobile: '9100000002' },
        bookingStatus: 'BOOKED',
        startDate: '2026-12-05',
      });
    expect(nightBook.status).toBe(201);
    const eveFinder = await request(app)
      .get(`/api/v1/owner/seats/finder?shiftIds=${eveningId}&startDate=2026-12-05`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(eveFinder.body.seats.find((s: any) => s.id === seatOpenId).finderStatus).toBe('BOOKED');

    // 6) Maintenance seat is INACTIVE, never recommended, and floor plan coordinates remain intact
    expect(afRes.body.seats.find((s: any) => s.id === seatMaintId).finderStatus).toBe('INACTIVE');
    expect(afRes.body.recommendedSeats.some((s: any) => s.id === seatMaintId)).toBe(false);
    expect(afRes.body.visualFloorPlan.objects.find((o: any) => o.seatId === seatA12Id)).toMatchObject({
      x: 160,
      y: 120,
    });

    // 7) Concurrent booking attempt on Seat #12 Afternoon -> one succeeds 201, one fails 409!
    const [conc1, conc2] = await Promise.all([
      request(app)
        .post('/api/v1/owner/bookings')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          seatId: seatA12Id,
          shiftId: afternoonId,
          quickStudent: { fullName: 'Conc 1', mobile: '9100000011' },
          bookingStatus: 'BOOKED',
          startDate: '2026-12-05',
          endDate: '2026-12-20',
        }),
      request(app)
        .post('/api/v1/owner/bookings')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          seatId: seatA12Id,
          shiftId: afternoonId,
          quickStudent: { fullName: 'Conc 2', mobile: '9100000012' },
          bookingStatus: 'BOOKED',
          startDate: '2026-12-05',
          endDate: '2026-12-20',
        }),
    ]);
    expect([conc1.status, conc2.status].sort()).toEqual([201, 409]);

    // 8) Tenant isolation: Tenant B cannot see Tenant A's seats in /owner/seats/finder
    const tenantB = randomUUID();
    const ownerB = randomUUID();
    const sidB = randomUUID();
    db.tenants.set(tenantB, { id: tenantB, name: 'Tenant B', subdomainSlug: 'tb', status: 'ACTIVE' });
    db.users.set(ownerB, { id: ownerB, tenantId: tenantB, name: 'Owner B', email: 'ob@b.com', role: 'LIBRARY_OWNER', isActive: true });
    db.sessions.set(sidB, { id: sidB, userId: ownerB, tokenFamily: randomUUID(), refreshTokenHash: sidB, expiresAt: new Date(Date.now() + 86_400_000), revokedAt: null, replacedById: null });
    const ownerBToken = await signAccessToken({ sub: ownerB, role: 'LIBRARY_OWNER', tenantId: tenantB, sid: sidB }, testEnv);
    const crossFinder = await request(app)
      .get('/api/v1/owner/seats/finder')
      .set('Authorization', `Bearer ${ownerBToken}`);
    expect(crossFinder.status).toBe(200);
    expect(crossFinder.body.seats).toHaveLength(0);
  });
});
