import { randomUUID } from 'node:crypto';
import os from 'node:os';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { hashPassword } from '../modules/auth/password.js';
import { signAccessToken } from '../modules/auth/tokens.js';
import { analyzeAndRepairTenantSeats } from '../modules/seats/seatRepair.service.js';
import { LocalTenantFileStorage } from '../utils/uploads.js';

const testEnv = loadEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  MAIN_SAAS_DOMAIN: 'library.masterdesk.in',
  TRUST_PROXY_HOPS: '1',
  JWT_ACCESS_SECRET: 'test-jwt-secret-with-at-least-32-characters-12345',
});

function createSeatSyncInMemoryPrisma() {
  const tenants = new Map<string, any>();
  const users = new Map<string, any>();
  const sessions = new Map<string, any>();
  const branches = new Map<string, any>();
  const floors = new Map<string, any>();
  const floorPlans = new Map<string, any>();
  const floorPlanObjects = new Map<string, any>();
  const floorPlanVersions = new Map<string, any>();
  const seats = new Map<string, any>();
  const shifts = new Map<string, any>();
  const students = new Map<string, any>();
  const bookings = new Map<string, any>();
  const auditLogs: any[] = [];

  // Serialize $transaction calls when simulating advisory lock / Postgres isolation
  let lockChain = Promise.resolve();

  function makeTx() {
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
      },
      authSession: {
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
      branch: {
        findFirst: async ({ where }: any) =>
          [...branches.values()].find(
            (b) => b.tenantId === where.tenantId && (!where.isDefault || b.isDefault),
          ) ?? null,
      },
      floor: {
        count: async ({ where }: any) =>
          [...floors.values()].filter((f) => f.tenantId === where.tenantId).length,
        findFirst: async ({ where }: any) =>
          [...floors.values()]
            .filter(
              (f) =>
                f.tenantId === where.tenantId &&
                (!where.id || f.id === where.id) &&
                (!where.branchId || f.branchId === where.branchId) &&
                (!where.name || f.name === where.name),
            )
            .sort((a, b) => a.level - b.level)[0] ?? null,
        findMany: async ({ where }: any) =>
          [...floors.values()]
            .filter((f) => f.tenantId === where.tenantId)
            .sort((a, b) => a.level - b.level)
            .map((f) => {
              const fps = [...floorPlans.values()].filter((fp) => fp.floorId === f.id);
              return {
                ...f,
                floorPlans: fps.map((fp) => ({
                  ...fp,
                  _count: {
                    objects: [...floorPlanObjects.values()].filter((o) => o.floorPlanId === fp.id)
                      .length,
                  },
                })),
                _count: {
                  seats: [...seats.values()].filter((s) => s.floorId === f.id).length,
                },
              };
            }),
        create: async ({ data }: any) => {
          const record = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
          floors.set(record.id, record);
          return record;
        },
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
            objects: [...floorPlanObjects.values()]
              .filter((o) => o.floorPlanId === fp.id)
              .sort((a, b) => a.layerIndex - b.layerIndex),
            versions: [...floorPlanVersions.values()].filter((v) => v.floorPlanId === fp.id),
          };
        },
        findMany: async ({ where }: any) =>
          [...floorPlans.values()].filter((fp) => fp.tenantId === where.tenantId),
        create: async ({ data }: any) => {
          const record = {
            id: randomUUID(),
            canvasWidth: 1600,
            canvasHeight: 1000,
            gridSize: 20,
            snapToGrid: true,
            backgroundImageUrl: null,
            backgroundOpacity: 0.4,
            publishedVersionId: null,
            publishedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...data,
          };
          floorPlans.set(record.id, record);
          return record;
        },
        update: async ({ where, data }: any) => {
          const updated = { ...floorPlans.get(where.id), ...data, updatedAt: new Date() };
          floorPlans.set(where.id, updated);
          return updated;
        },
      },
      floorPlanObject: {
        findFirst: async ({ where }: any) =>
          [...floorPlanObjects.values()].find(
            (o) =>
              (!where.id || o.id === where.id) &&
              (!where.tenantId || o.tenantId === where.tenantId) &&
              (!where.floorPlanId || o.floorPlanId === where.floorPlanId) &&
              (!where.seatId || o.seatId === where.seatId),
          ) ?? null,
        findMany: async ({ where }: any) =>
          [...floorPlanObjects.values()]
            .filter(
              (o) =>
                (!where.tenantId || o.tenantId === where.tenantId) &&
                (!where.floorPlanId || o.floorPlanId === where.floorPlanId) &&
                (!where.seatId?.not || o.seatId !== null),
            )
            .sort((a, b) => a.layerIndex - b.layerIndex),
        create: async ({ data }: any) => {
          if (data.seatId) {
            const dup = [...floorPlanObjects.values()].find((o) => o.seatId === data.seatId);
            if (dup) {
              const err: any = new Error('Unique constraint on floor_plan_objects.seat_id');
              err.code = 'P2002';
              throw err;
            }
          }
          const record = {
            id: data.id ?? randomUUID(),
            createdAt: new Date(),
            updatedAt: new Date(),
            ...data,
          };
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
            if (
              (!where.floorPlanId || o.floorPlanId === where.floorPlanId) &&
              (!where.tenantId || o.tenantId === where.tenantId) &&
              (!where.seatId || o.seatId === where.seatId)
            ) {
              floorPlanObjects.delete(id);
              count++;
            }
          }
          return { count };
        },
      },
      seat: {
        findMany: async ({ where, orderBy }: any) => {
          const list = [...seats.values()].filter((s) => {
            if (s.tenantId !== where.tenantId) return false;
            if (where.floorId !== undefined && s.floorId !== where.floorId) return false;
            if (where.status && s.status !== where.status) return false;
            if (where.seatNumber?.in && !where.seatNumber.in.includes(s.seatNumber)) return false;
            if (where.id?.in && !where.id.in.includes(s.id)) return false;
            if (where.OR) {
              const matched = where.OR.some(
                (cond: any) => cond.floorId !== undefined && s.floorId === cond.floorId,
              );
              if (!matched) return false;
            }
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
          return {
            ...s,
            floor: s.floorId ? floors.get(s.floorId) ?? null : null,
            floorPlanObject: [...floorPlanObjects.values()].find((o) => o.seatId === s.id) ?? null,
          };
        },
        create: async ({ data }: any) => {
          // Enforce DB constraint: unique (tenantId, floorId, seatNumber)
          const conflict = [...seats.values()].find(
            (s) =>
              s.tenantId === data.tenantId &&
              (s.floorId ?? null) === (data.floorId ?? null) &&
              s.seatNumber === data.seatNumber,
          );
          if (conflict) {
            const err: any = new Error('Unique constraint on seats(tenant_id, floor_id, seat_number)');
            err.code = 'P2002';
            throw err;
          }
          const record = {
            id: randomUUID(),
            label: null,
            notes: null,
            lastPlacement: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...data,
          };
          seats.set(record.id, record);
          return record;
        },
        update: async ({ where, data }: any) => {
          const current = seats.get(where.id);
          const next = { ...current, ...data, updatedAt: new Date() };
          const conflict = [...seats.values()].find(
            (s) =>
              s.id !== where.id &&
              s.tenantId === next.tenantId &&
              (s.floorId ?? null) === (next.floorId ?? null) &&
              s.seatNumber === next.seatNumber,
          );
          if (conflict) {
            const err: any = new Error('Unique constraint on seats(tenant_id, floor_id, seat_number)');
            err.code = 'P2002';
            throw err;
          }
          seats.set(where.id, next);
          return next;
        },
        updateMany: async ({ where, data }: any) => {
          let count = 0;
          for (const [id, s] of seats.entries()) {
            if ((!where.id || s.id === where.id) && (!where.tenantId || s.tenantId === where.tenantId)) {
              seats.set(id, { ...s, ...data });
              count++;
            }
          }
          return { count };
        },
        delete: async ({ where }: any) => {
          seats.delete(where.id);
        },
      },
      shift: {
        findMany: async ({ where }: any) =>
          [...shifts.values()]
            .filter((s) => s.tenantId === where.tenantId && (!where.isActive || s.isActive))
            .sort((a, b) => a.sortOrder - b.sortOrder),
      },
      student: {
        findMany: async ({ where }: any) =>
          [...students.values()].filter((st) => st.tenantId === where.tenantId),
      },
      booking: {
        findMany: async ({ where }: any) =>
          [...bookings.values()]
            .filter((b) => {
              if (where?.tenantId && b.tenantId !== where.tenantId) return false;
              if (where?.seatId && b.seatId !== where.seatId) return false;
              if (where?.status?.in && !where.status.in.includes(b.status)) return false;
              return true;
            })
            .map((b) => ({
              ...b,
              student: students.get(b.studentId),
              seat: seats.get(b.seatId),
              shift: shifts.get(b.shiftId),
            })),
      },
      feeStructure: {
        count: async () => 0,
      },
      auditLog: {
        create: async ({ data }: any) => {
          const record = { id: randomUUID(), createdAt: new Date(), ...data };
          auditLogs.push(record);
          return record;
        },
      },
    };
    return tx;
  }

  const prisma = {
    $transaction: async <T>(cb: (clientTx: ReturnType<typeof makeTx>) => Promise<T>) => {
      const prev = lockChain;
      let release!: () => void;
      lockChain = new Promise<void>((res) => {
        release = res;
      });
      await prev;
      try {
        return await cb(makeTx());
      } finally {
        release();
      }
    },
  } as unknown as PrismaClient;

  return {
    prisma,
    tenants,
    users,
    branches,
    floors,
    floorPlans,
    floorPlanObjects,
    seats,
    shifts,
    students,
    bookings,
    sessions,
    auditLogs,
  };
}

async function seedTenant(
  db: ReturnType<typeof createSeatSyncInMemoryPrisma>,
  slug: string,
) {
  const tenantId = randomUUID();
  db.tenants.set(tenantId, {
    id: tenantId,
    name: `${slug} Library`,
    subdomainSlug: slug,
    status: 'ACTIVE',
  });
  const branchId = randomUUID();
  db.branches.set(branchId, {
    id: branchId,
    tenantId,
    name: 'Main',
    isDefault: true,
  });
  const groundFloorId = randomUUID();
  db.floors.set(groundFloorId, {
    id: groundFloorId,
    tenantId,
    branchId,
    name: 'Ground Floor',
    level: 0,
    sortOrder: 0,
  });
  db.floorPlans.set(randomUUID(), {
    id: randomUUID(),
    tenantId,
    floorId: groundFloorId,
    canvasWidth: 1600,
    canvasHeight: 1000,
    gridSize: 20,
    snapToGrid: true,
    backgroundOpacity: 0.4,
    backgroundImageUrl: null,
  });

  const ownerId = randomUUID();
  db.users.set(ownerId, {
    id: ownerId,
    tenantId,
    role: 'LIBRARY_OWNER',
    name: 'Owner',
    email: `owner@${slug}.com`,
    passwordHash: await hashPassword('OwnerPass123'),
    isActive: true,
    activatedAt: new Date(),
  });
  const sid = randomUUID();
  db.sessions.set(sid, {
    id: sid,
    userId: ownerId,
    tokenFamily: randomUUID(),
    refreshTokenHash: sid,
    expiresAt: new Date(Date.now() + 86_400_000),
    revokedAt: null,
  });
  const token = await signAccessToken(
    { sub: ownerId, role: 'LIBRARY_OWNER', tenantId, sid },
    testEnv,
  );
  return { tenantId, groundFloorId, token };
}

describe('Seat Numbering, Deleted Seat Restoration & Floor Plan Synchronization', () => {
  let db: ReturnType<typeof createSeatSyncInMemoryPrisma>;
  let app: ReturnType<typeof createApp>;
  let tenantId: string;
  let groundFloorId: string;
  let ownerToken: string;

  beforeEach(async () => {
    db = createSeatSyncInMemoryPrisma();
    app = createApp(testEnv, db.prisma, undefined, new LocalTenantFileStorage(os.tmpdir()));
    const seeded = await seedTenant(db, 'apex');
    tenantId = seeded.tenantId;
    groundFloorId = seeded.groundFloorId;
    ownerToken = seeded.token;
  });

  it('removes a booked seat from the visual floor plan safely and restores it with the exact ID, saved position, and intact bookings', async () => {
    const bulk = await request(app)
      .post('/api/v1/owner/seats/bulk')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ count: 3, floorId: groundFloorId });
    expect(bulk.status).toBe(201);
    const [seat1, seat2, seat3] = bulk.body.seats;

    // Seed an active Morning booking on Seat #2 and an Evening booking on Seat #3
    const stA = randomUUID();
    const stB = randomUUID();
    db.students.set(stA, { id: stA, tenantId, fullName: 'Aarav', mobile: '9111111111' });
    db.students.set(stB, { id: stB, tenantId, fullName: 'Diya', mobile: '9222222222' });
    const shMorning = randomUUID();
    const shEvening = randomUUID();
    db.shifts.set(shMorning, {
      id: shMorning,
      tenantId,
      name: 'Morning',
      shortLabel: 'M',
      startTime: '06:00',
      endTime: '12:00',
      isActive: true,
      sortOrder: 0,
    });
    db.shifts.set(shEvening, {
      id: shEvening,
      tenantId,
      name: 'Evening',
      shortLabel: 'E',
      startTime: '18:00',
      endTime: '23:00',
      isActive: true,
      sortOrder: 1,
    });
    db.bookings.set('bk-2', {
      id: 'bk-2',
      tenantId,
      seatId: seat2.id,
      shiftId: shMorning,
      studentId: stA,
      status: 'BOOKED',
      startDate: new Date('2026-12-01'),
    });
    db.bookings.set('bk-3', {
      id: 'bk-3',
      tenantId,
      seatId: seat3.id,
      shiftId: shEvening,
      studentId: stB,
      status: 'BOOKED',
      startDate: new Date('2026-12-01'),
    });

    // Save custom coordinates for Seat #2 before removing it
    const beforeWs = await request(app)
      .get(`/api/v1/owner/floor-plans/${groundFloorId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    const obj2Before = beforeWs.body.objects.find((o: any) => o.seatId === seat2.id);
    expect(obj2Before).toBeDefined();

    // Remove Seat #2 from Floor Plan (visual removal only)
    const rm2 = await request(app)
      .delete(`/api/v1/owner/floor-plans/${groundFloorId}/seats/${seat2.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(rm2.status).toBe(200);

    // Permanent delete on Seat #3 with active booking must be blocked
    const permDelBlocked = await request(app)
      .delete(`/api/v1/owner/seats/${seat3.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(permDelBlocked.status).toBe(409);

    // Remove Seat #3 via Save Layout (omitting obj3)
    const keepObjs = beforeWs.body.objects.filter(
      (o: any) => o.seatId !== seat2.id && o.seatId !== seat3.id,
    );
    const saveRes = await request(app)
      .put(`/api/v1/owner/floor-plans/${groundFloorId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ objects: keepObjs });
    expect(saveRes.status).toBe(200);

    // Normal Seat Management still sees Seats #1, #2, #3 + active bookings untouched
    const listRes = await request(app)
      .get('/api/v1/owner/seats')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(listRes.body.seats.map((s: any) => s.seatNumber)).toEqual([1, 2, 3]);
    expect(listRes.body.seats.find((s: any) => s.id === seat2.id).onFloorPlan).toBe(false);
    expect(listRes.body.seats.find((s: any) => s.id === seat2.id).shifts[0].status).toBe('BOOKED');
    expect(listRes.body.seats.find((s: any) => s.id === seat3.id).onFloorPlan).toBe(false);
    expect(listRes.body.seats.find((s: any) => s.id === seat3.id).shifts[1].status).toBe('BOOKED');

    // Floor Plan workspace reports Seats #2 and #3 under unplacedSeats (Missing Seats)
    const wsAfter = await request(app)
      .get(`/api/v1/owner/floor-plans/${groundFloorId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(wsAfter.body.unplacedSeats.map((s: any) => s.seatNumber)).toEqual([2, 3]);

    // Creating a genuinely new seat now skips existing missing seats #2 & #3 -> assigns #4!
    const genuineNew = await request(app)
      .post(`/api/v1/owner/floor-plans/${groundFloorId}/seats`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ x: 500, y: 200 });
    expect(genuineNew.status).toBe(201);
    expect(genuineNew.body.seat.seatNumber).toBe(4);
    expect(db.seats.size).toBe(4);

    // Restore Seat #2 onto Floor Plan (saved coordinates reused, same seatId, zero duplicate!)
    const restore2 = await request(app)
      .post(`/api/v1/owner/floor-plans/${groundFloorId}/seats/restore`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ seatId: seat2.id });
    expect(restore2.status).toBe(201);
    expect(restore2.body.seat.id).toBe(seat2.id);
    expect(restore2.body.object.x).toBe(obj2Before.x);
    expect(restore2.body.object.y).toBe(obj2Before.y);
    expect(db.seats.size).toBe(4);

    // Re-adding Seat #3 by number OR via Restore Missing Seats reuses existing Seat #3 without duplicate
    const reAdd3 = await request(app)
      .post(`/api/v1/owner/floor-plans/${groundFloorId}/seats`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ seatNumber: 3, x: 420, y: 120 });
    expect(reAdd3.status).toBe(201);
    expect(reAdd3.body.restored).toBe(true);
    expect(reAdd3.body.seat.id).toBe(seat3.id);
    expect(db.seats.size).toBe(4);

    // Reload workspace -> all 4 seats visible + bookings unchanged
    const wsReloaded = await request(app)
      .get(`/api/v1/owner/floor-plans/${groundFloorId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(wsReloaded.body.objects.map((o: any) => o.name).sort()).toEqual(['1', '2', '3', '4']);
    expect(wsReloaded.body.unplacedSeats).toHaveLength(0);
    expect(wsReloaded.body.seatStatuses[seat2.id].shifts[0].studentName).toBe('Aarav');
    expect(wsReloaded.body.seatStatuses[seat3.id].shifts[1].studentName).toBe('Diya');
    expect(seat1.id).toBeTruthy();
  });

  it('assigns the lowest unused seat numbers when permanently deleting unbooked seats (e.g. 1, 4, 5, 6 -> 2, then 3)', async () => {
    const bulk = await request(app)
      .post('/api/v1/owner/seats/bulk')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ count: 6, floorId: groundFloorId });
    expect(bulk.status).toBe(201);

    const seat2 = bulk.body.seats.find((s: any) => s.seatNumber === 2);
    const seat3 = bulk.body.seats.find((s: any) => s.seatNumber === 3);

    // Permanently delete unbooked Seat #2 and Seat #3 -> leaves 1, 4, 5, 6
    expect(
      (await request(app).delete(`/api/v1/owner/seats/${seat2.id}`).set('Authorization', `Bearer ${ownerToken}`)).status,
    ).toBe(200);
    expect(
      (await request(app).delete(`/api/v1/owner/seats/${seat3.id}`).set('Authorization', `Bearer ${ownerToken}`)).status,
    ).toBe(200);

    // Next new seat created from Floor Plan Builder picks 2
    const nextA = await request(app)
      .post(`/api/v1/owner/floor-plans/${groundFloorId}/seats`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ x: 300, y: 100 });
    expect(nextA.status).toBe(201);
    expect(nextA.body.seat.seatNumber).toBe(2);

    // Next new seat created from Normal Seat Management picks 3 AND appears immediately on Floor Plan
    const nextB = await request(app)
      .post('/api/v1/owner/seats')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ floorId: groundFloorId });
    expect(nextB.status).toBe(201);
    expect(nextB.body.seat.seatNumber).toBe(3);

    const ws = await request(app)
      .get(`/api/v1/owner/floor-plans/${groundFloorId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(ws.body.objects.map((o: any) => Number(o.name)).sort((a: number, b: number) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
  });

  it('supports independent per-floor numbering across multiple floors and isolates multiple tenants cleanly', async () => {
    const floor2Res = await request(app)
      .post('/api/v1/owner/floors')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'First Floor', level: 1 });
    expect(floor2Res.status).toBe(201);
    const firstFloorId = floor2Res.body.floor.id as string;

    // Create Seat #1 on Ground Floor and Seat #1 on First Floor
    const g1 = await request(app)
      .post(`/api/v1/owner/floor-plans/${groundFloorId}/seats`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ x: 100, y: 100 });
    const f1 = await request(app)
      .post(`/api/v1/owner/floor-plans/${firstFloorId}/seats`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ x: 100, y: 100 });

    expect(g1.status).toBe(201);
    expect(g1.body.seat.seatNumber).toBe(1);
    expect(f1.status).toBe(201);
    expect(f1.body.seat.seatNumber).toBe(1);
    expect(g1.body.seat.id).not.toBe(f1.body.seat.id);

    // Second library tenant has independent numbering and sees zero cross-tenant seats
    const tenantB = await seedTenant(db, 'zenith');
    const b1 = await request(app)
      .post('/api/v1/owner/seats')
      .set('Authorization', `Bearer ${tenantB.token}`)
      .send({ floorId: tenantB.groundFloorId });
    expect(b1.status).toBe(201);
    expect(b1.body.seat.seatNumber).toBe(1);

    const listB = await request(app)
      .get('/api/v1/owner/seats')
      .set('Authorization', `Bearer ${tenantB.token}`);
    expect(listB.body.seats).toHaveLength(1);
  });

  it('prevents duplicate seat numbers during simultaneous concurrent creation requests', async () => {
    const results = await Promise.all([
      request(app)
        .post(`/api/v1/owner/floor-plans/${groundFloorId}/seats`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ x: 100, y: 100 }),
      request(app)
        .post(`/api/v1/owner/floor-plans/${groundFloorId}/seats`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ x: 200, y: 100 }),
      request(app)
        .post('/api/v1/owner/seats')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ floorId: groundFloorId }),
      request(app)
        .post('/api/v1/owner/seats')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ floorId: groundFloorId }),
    ]);

    expect(results.every((r) => r.status === 201)).toBe(true);
    const numbers = results.map((r) => r.body.seat.seatNumber).sort((a, b) => a - b);
    expect(numbers).toEqual([1, 2, 3, 4]);
  });

  it('repairs orphaned visual placements, unassigned floors, and missing seats safely in dryRun and apply modes without renumbering', async () => {
    const fp = [...db.floorPlans.values()].find((item) => item.floorId === groundFloorId)!;
    const missingSeatId = randomUUID();
    const unassignedSeatId = randomUUID();
    const orphanSeatId = randomUUID();

    // Missing from floor plan (#2), unassigned floor (#5), and orphaned visual placement (#7 -> unplaced Seat #7)
    db.seats.set(missingSeatId, {
      id: missingSeatId,
      tenantId,
      floorId: groundFloorId,
      seatNumber: 2,
      status: 'ACTIVE',
      lastPlacement: null,
    });
    db.seats.set(unassignedSeatId, {
      id: unassignedSeatId,
      tenantId,
      floorId: null,
      seatNumber: 5,
      status: 'ACTIVE',
      lastPlacement: null,
    });
    db.seats.set(orphanSeatId, {
      id: orphanSeatId,
      tenantId,
      floorId: groundFloorId,
      seatNumber: 7,
      status: 'ACTIVE',
      lastPlacement: null,
    });

    db.floorPlanObjects.set('orphan-obj', {
      id: 'orphan-obj',
      tenantId,
      floorPlanId: fp.id,
      seatId: null,
      type: 'BOOKABLE_SEAT',
      name: '7',
      x: 320,
      y: 140,
      width: 76,
      height: 64,
      rotation: 0,
      layerIndex: 1,
      metadata: { seatNumber: 7 },
    });

    // Dry run must detect all anomalies and write nothing
    const dryReport = await analyzeAndRepairTenantSeats(db.prisma, tenantId, { dryRun: true });
    expect(dryReport.orphanedObjectsFound).toBe(1);
    expect(dryReport.unassignedFloorSeatsFound).toBe(1);
    expect(dryReport.missingFromFloorPlanFound).toBe(2);
    expect(db.floorPlanObjects.get('orphan-obj')?.seatId).toBeNull();
    expect(db.seats.get(unassignedSeatId)?.floorId).toBeNull();

    // Apply repair -> reconnects orphan-obj -> Seat #7, anchors Seat #5 -> Ground Floor, restores #2 and #5
    const applyReport = await analyzeAndRepairTenantSeats(db.prisma, tenantId, { dryRun: false });
    expect(applyReport.reconnectedObjects).toBe(1);
    expect(applyReport.reassignedFloorSeats).toBe(1);
    expect(applyReport.restoredMissingSeats).toBe(2);
    expect(db.floorPlanObjects.get('orphan-obj')?.seatId).toBe(orphanSeatId);
    expect(db.seats.get(unassignedSeatId)?.floorId).toBe(groundFloorId);
    expect(db.seats.get(missingSeatId)?.seatNumber).toBe(2);
    expect([...db.floorPlanObjects.values()].map((o) => o.seatId).sort()).toEqual(
      [missingSeatId, unassignedSeatId, orphanSeatId].sort(),
    );
  });
});
