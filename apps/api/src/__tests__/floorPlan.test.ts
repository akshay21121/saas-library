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

function createInMemoryFloorPlanPrisma() {
  const tenants = new Map<string, any>();
  const users = new Map<string, any>();
  const sessions = new Map<string, any>();
  const branches = new Map<string, any>();
  const floors = new Map<string, any>();
  const floorPlans = new Map<string, any>();
  const floorPlanVersions = new Map<string, any>();
  const floorPlanObjects = new Map<string, any>();
  const seats = new Map<string, any>();
  const shifts = new Map<string, any>();
  const bookings = new Map<string, any>();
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
        [...floors.values()].find(
          (f) =>
            f.tenantId === where.tenantId &&
            (!where.id || f.id === where.id) &&
            (!where.branchId || f.branchId === where.branchId) &&
            (!where.name || f.name === where.name),
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...floors.values()]
          .filter((f) => f.tenantId === where.tenantId)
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
      update: async ({ where, data }: any) => {
        const updated = { ...floors.get(where.id), ...data };
        floors.set(where.id, updated);
        return updated;
      },
      delete: async ({ where }: any) => {
        floors.delete(where.id);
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
          versions: [...floorPlanVersions.values()]
            .filter((v) => v.floorPlanId === fp.id)
            .sort((a, b) => b.versionNumber - a.versionNumber),
        };
      },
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
    floorPlanVersion: {
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), ...data };
        floorPlanVersions.set(record.id, record);
        return record;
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
        const record = { id: data.id ?? randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        floorPlanObjects.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...floorPlanObjects.get(where.id), ...data, updatedAt: new Date() };
        floorPlanObjects.set(where.id, updated);
        return updated;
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
        let list = [...seats.values()].filter((s) => {
          if (s.tenantId !== where.tenantId) return false;
          if (where.floorId !== undefined && s.floorId !== where.floorId) return false;
          if (where.OR) {
            const matched = where.OR.some(
              (cond: any) => cond.floorId !== undefined && s.floorId === cond.floorId,
            );
            if (!matched) return false;
          }
          if (where.id?.in && !where.id.in.includes(s.id)) return false;
          return true;
        });
        if (orderBy?.seatNumber === 'desc') {
          list.sort((a, b) => b.seatNumber - a.seatNumber);
        } else {
          list.sort((a, b) => a.seatNumber - b.seatNumber);
        }
        return list;
      },
      findFirst: async ({ where }: any) =>
        [...seats.values()].find(
          (s) =>
            s.tenantId === where.tenantId &&
            (where.floorId === undefined || s.floorId === where.floorId) &&
            (!where.id || (typeof where.id === 'string' ? s.id === where.id : s.id !== where.id.not)) &&
            (where.seatNumber === undefined || s.seatNumber === where.seatNumber),
        ) ?? null,
      create: async ({ data }: any) => {
        const record = { lastPlacement: null, id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        seats.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...seats.get(where.id), ...data };
        seats.set(where.id, updated);
        return updated;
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
    },
    shift: {
      count: async ({ where }: any) =>
        [...shifts.values()].filter((s) => s.tenantId === where.tenantId).length,
      findMany: async ({ where }: any) =>
        [...shifts.values()]
          .filter((s) => s.tenantId === where.tenantId && (!where.isActive || s.isActive))
          .sort((a, b) => a.sortOrder - b.sortOrder),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        shifts.set(record.id, record);
        return record;
      },
    },
    booking: {
      count: async ({ where }: any) => {
        return [...bookings.values()].filter(
          (b) => b.tenantId === where.tenantId && where.status?.in?.includes(b.status),
        ).length;
      },
      findMany: async ({ where }: any) =>
        [...bookings.values()].filter(
          (b) =>
            b.tenantId === where.tenantId &&
            (!where.status?.in || where.status.in.includes(b.status)),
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
    branches,
    floors,
    floorPlans,
    floorPlanVersions,
    floorPlanObjects,
    seats,
    shifts,
    bookings,
    sessions,
    auditLogs,
  };
}

describe('Phase 6 Visual Floor Plan Builder APIs', () => {
  let db: ReturnType<typeof createInMemoryFloorPlanPrisma>;
  let app: ReturnType<typeof createApp>;
  let tenantId: string;
  let groundFloorId: string;
  let ownerToken: string;
  let adminToken: string;

  beforeEach(async () => {
    db = createInMemoryFloorPlanPrisma();
    app = createApp(testEnv, db.prisma, undefined, new LocalTenantFileStorage(os.tmpdir()));

    tenantId = randomUUID();
    db.tenants.set(tenantId, {
      id: tenantId,
      name: 'Apex Study Library',
      subdomainSlug: 'apex',
      status: 'ACTIVE',
    });

    const branchId = randomUUID();
    db.branches.set(branchId, {
      id: branchId,
      tenantId,
      name: 'Main Branch',
      code: 'MAIN',
      isDefault: true,
    });

    groundFloorId = randomUUID();
    db.floors.set(groundFloorId, {
      id: groundFloorId,
      tenantId,
      branchId,
      name: 'Ground Floor',
      level: 0,
      sortOrder: 0,
    });

    const fpId = randomUUID();
    db.floorPlans.set(fpId, {
      id: fpId,
      tenantId,
      floorId: groundFloorId,
      canvasWidth: 1600,
      canvasHeight: 1000,
      gridSize: 20,
      snapToGrid: true,
      backgroundImageUrl: null,
      backgroundOpacity: 0.4,
      publishedVersionId: null,
      publishedAt: null,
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

  it('creates sequential numeric bookable seats (1, 2, ...) and converts normal chairs without duplicate seat records', async () => {
    const seat1 = await request(app)
      .post(`/api/v1/owner/floor-plans/${groundFloorId}/seats`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ x: 100, y: 120 });

    expect(seat1.status).toBe(201);
    expect(seat1.body.seat.seatNumber).toBe(1);
    expect(seat1.body.object.name).toBe('1');
    expect(seat1.body.object.type).toBe('BOOKABLE_SEAT');

    // Save layout including a decorative Normal Chair and a Wall
    const chairId = randomUUID();
    const wallId = randomUUID();
    const saveRes = await request(app)
      .put(`/api/v1/owner/floor-plans/${groundFloorId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        canvasWidth: 1600,
        canvasHeight: 1000,
        gridSize: 20,
        snapToGrid: true,
        backgroundOpacity: 0.4,
        objects: [
          seat1.body.object,
          {
            id: chairId,
            seatId: null,
            type: 'NORMAL_CHAIR',
            name: 'Normal Chair',
            x: 240,
            y: 120,
            width: 44,
            height: 44,
            rotation: 0,
            layerIndex: 2,
            isLocked: false,
          },
          {
            id: wallId,
            seatId: null,
            type: 'WALL',
            name: 'Wall',
            x: 20,
            y: 20,
            width: 300,
            height: 16,
            rotation: 0,
            layerIndex: 0,
            isLocked: true,
          },
        ],
      });

    expect(saveRes.status).toBe(200);
    expect(db.seats.size).toBe(1);

    // Convert the Normal Chair to Bookable Seat -> automatically becomes Seat #2
    const convertRes = await request(app)
      .post(`/api/v1/owner/floor-plans/${groundFloorId}/convert-chair`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ objectId: chairId });

    expect(convertRes.status).toBe(201);
    expect(convertRes.body.seat.seatNumber).toBe(2);
    expect(convertRes.body.object.type).toBe('BOOKABLE_SEAT');
    expect(convertRes.body.object.seatId).toBe(convertRes.body.seat.id);

    // Re-converting the already converted object must fail cleanly
    const secondConvert = await request(app)
      .post(`/api/v1/owner/floor-plans/${groundFloorId}/convert-chair`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ objectId: chairId });
    expect(secondConvert.status).toBe(400);
  });

  it('computes dynamic N-shift availability from live bookings and supports publishing & multi-floor', async () => {
    // Configure 4 custom shifts (M, A, E, N) — proving no hardcoded 3-shift limit
    const s1 = { id: randomUUID(), tenantId, name: 'Morning', shortLabel: 'M', startTime: '06:00', endTime: '11:00', isActive: true, sortOrder: 0 };
    const s2 = { id: randomUUID(), tenantId, name: 'Afternoon', shortLabel: 'A', startTime: '11:00', endTime: '16:00', isActive: true, sortOrder: 1 };
    const s3 = { id: randomUUID(), tenantId, name: 'Evening', shortLabel: 'E', startTime: '16:00', endTime: '21:00', isActive: true, sortOrder: 2 };
    const s4 = { id: randomUUID(), tenantId, name: 'Night', shortLabel: 'N', startTime: '21:00', endTime: '05:00', isActive: true, sortOrder: 3 };
    [s1, s2, s3, s4].forEach((s) => db.shifts.set(s.id, s));

    const seatRes = await request(app)
      .post(`/api/v1/owner/floor-plans/${groundFloorId}/seats`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ x: 100, y: 100 });
    const seatId = seatRes.body.seat.id as string;

    // Book Afternoon (BOOKED) and reserve Night (RESERVED)
    db.bookings.set('b1', {
      id: 'b1',
      tenantId,
      seatId,
      shiftId: s2.id,
      status: 'BOOKED',
      student: { fullName: 'Aman' },
    });
    db.bookings.set('b2', {
      id: 'b2',
      tenantId,
      seatId,
      shiftId: s4.id,
      status: 'RESERVED',
      student: { fullName: 'Priya' },
    });

    const wsRes = await request(app)
      .get(`/api/v1/owner/floor-plans/${groundFloorId}`)
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(wsRes.status).toBe(200);
    expect(wsRes.body.shifts).toHaveLength(4);
    expect(wsRes.body.seatStatuses[seatId].shifts.map((x: any) => x.status)).toEqual([
      'AVAILABLE',
      'BOOKED',
      'AVAILABLE',
      'RESERVED',
    ]);

    // Publish floor plan version
    const pubRes = await request(app)
      .post(`/api/v1/owner/floor-plans/${groundFloorId}/publish`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(pubRes.status).toBe(201);
    expect(pubRes.body.version.versionNumber).toBe(1);

    // Create First Floor
    const floor2Res = await request(app)
      .post('/api/v1/owner/floors')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'First Floor', level: 1 });
    expect(floor2Res.status).toBe(201);
    expect(floor2Res.body.floor.name).toBe('First Floor');
  });

  it('rejects floor plan mutations during Supreme Admin Read-Only Inspection with 403 READ_ONLY_ACCESS_DENIED', async () => {
    const inspectStart = await request(app)
      .post('/api/v1/auth/inspection/start')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tenantId });
    const inspectToken = inspectStart.body.accessToken as string;

    const getRes = await request(app)
      .get(`/api/v1/owner/floor-plans/${groundFloorId}`)
      .set('Authorization', `Bearer ${inspectToken}`);
    expect(getRes.status).toBe(200);

    const saveBlocked = await request(app)
      .put(`/api/v1/owner/floor-plans/${groundFloorId}`)
      .set('Authorization', `Bearer ${inspectToken}`)
      .send({ objects: [] });
    expect(saveBlocked.status).toBe(403);
    expect(saveBlocked.body.error.code).toBe('READ_ONLY_ACCESS_DENIED');

    const publishBlocked = await request(app)
      .post(`/api/v1/owner/floor-plans/${groundFloorId}/publish`)
      .set('Authorization', `Bearer ${inspectToken}`);
    expect(publishBlocked.status).toBe(403);
    expect(publishBlocked.body.error.code).toBe('READ_ONLY_ACCESS_DENIED');
  });
});
