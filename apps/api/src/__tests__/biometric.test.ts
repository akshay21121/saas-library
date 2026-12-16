import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { signAccessToken } from '../modules/auth/tokens.js';

function createBiometricMockPrisma() {
  const tenantA = '11111111-1111-4111-8111-111111111111';
  const tenantB = '22222222-2222-4222-8222-222222222222';
  const ownerAId = 'aaaaaaaa-0000-4000-8000-000000000001';
  const ownerBId = 'bbbbbbbb-0000-4000-8000-000000000001';
  const adminId = '99999999-0000-4000-8000-000000000001';
  const sessionAId = 'aaaaaaaa-1111-4111-8111-000000000001';
  const sessionBId = 'bbbbbbbb-1111-4111-8111-000000000001';
  const sessionAdminId = '99999999-1111-4111-8111-000000000001';

  const studentAId = 'aaaaaaaa-2222-4222-8222-000000000001'; // Active 12:00-18:00
  const studentBId = 'aaaaaaaa-2222-4222-8222-000000000002'; // Expired membership
  const studentNightId = 'aaaaaaaa-2222-4222-8222-000000000003'; // Active Night + Morning
  const studentOtherTenantId = 'bbbbbbbb-2222-4222-8222-000000000001';

  const shiftAfternoonId = 'aaaaaaaa-3333-4333-8333-000000000001';
  const shiftNightId = 'aaaaaaaa-3333-4333-8333-000000000002';
  const shiftFullDayId = 'aaaaaaaa-3333-4333-8333-000000000003';

  const todayIso = new Date().toISOString().slice(0, 10);
  const nextMonthIso = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const pastStartIso = new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10);
  const expiredEndIso = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10);

  const tenants = new Map<string, any>([
    [tenantA, { id: tenantA, name: 'Test5 Library', subdomainSlug: 'test5', status: 'ACTIVE' }],
    [tenantB, { id: tenantB, name: 'Other Library', subdomainSlug: 'other', status: 'ACTIVE' }],
  ]);

  const users = new Map<string, any>([
    [ownerAId, { id: ownerAId, tenantId: tenantA, role: 'LIBRARY_OWNER', isActive: true, tenant: tenants.get(tenantA) }],
    [ownerBId, { id: ownerBId, tenantId: tenantB, role: 'LIBRARY_OWNER', isActive: true, tenant: tenants.get(tenantB) }],
    [adminId, { id: adminId, tenantId: null, role: 'SUPREME_ADMIN', isActive: true, tenant: null }],
  ]);

  const sessions = new Map<string, any>([
    [sessionAId, { id: sessionAId, userId: ownerAId, revokedAt: null, expiresAt: new Date(Date.now() + 3600_000), user: users.get(ownerAId) }],
    [sessionBId, { id: sessionBId, userId: ownerBId, revokedAt: null, expiresAt: new Date(Date.now() + 3600_000), user: users.get(ownerBId) }],
    [sessionAdminId, { id: sessionAdminId, userId: adminId, revokedAt: null, expiresAt: new Date(Date.now() + 3600_000), user: users.get(adminId) }],
  ]);

  const librarySettings = new Map<string, any>([
    [
      'ls-a',
      {
        id: 'ls-a',
        tenantId: tenantA,
        timezone: 'Asia/Kolkata',
        biometricAccessEnabled: false, // disabled by default!
        biometricEarlyEntryMinutes: 15,
        biometricEntryCutoffMode: 'SHIFT_END',
        biometricEntryCutoffMinutes: null,
        biometricDuplicateCooldownSeconds: 60,
      },
    ],
    [
      'ls-b',
      {
        id: 'ls-b',
        tenantId: tenantB,
        timezone: 'Asia/Kolkata',
        biometricAccessEnabled: false,
        biometricEarlyEntryMinutes: 15,
        biometricEntryCutoffMode: 'SHIFT_END',
        biometricEntryCutoffMinutes: null,
        biometricDuplicateCooldownSeconds: 60,
      },
    ],
  ]);

  const shifts = new Map<string, any>([
    [
      shiftAfternoonId,
      {
        id: shiftAfternoonId,
        tenantId: tenantA,
        name: 'Afternoon',
        shortLabel: 'A',
        startTime: '12:00',
        endTime: '18:00',
        isOvernight: false,
        workingDays: [1, 2, 3, 4, 5, 6, 7],
        isActive: true,
      },
    ],
    [
      shiftNightId,
      {
        id: shiftNightId,
        tenantId: tenantA,
        name: 'Night Owl',
        shortLabel: 'N',
        startTime: '22:00',
        endTime: '05:00',
        isOvernight: true,
        workingDays: [1, 2, 3, 4, 5, 6, 7],
        isActive: true,
      },
    ],
    [
      shiftFullDayId,
      {
        id: shiftFullDayId,
        tenantId: tenantA,
        name: 'Full Day',
        shortLabel: 'F',
        startTime: '06:00',
        endTime: '23:00',
        isOvernight: false,
        workingDays: [1, 2, 3, 4, 5, 6, 7],
        isActive: true,
      },
    ],
  ]);

  const students = new Map<string, any>([
    [studentAId, { id: studentAId, tenantId: tenantA, fullName: 'Student A (Active)', mobile: '9876543210', isActive: true }],
    [studentBId, { id: studentBId, tenantId: tenantA, fullName: 'Student B (Expired)', mobile: '9876543211', isActive: true }],
    [studentNightId, { id: studentNightId, tenantId: tenantA, fullName: 'Student C (Night+FullDay)', mobile: '9876543212', isActive: true }],
    [studentOtherTenantId, { id: studentOtherTenantId, tenantId: tenantB, fullName: 'Other Tenant Student', mobile: '9876500001', isActive: true }],
  ]);

  const admissions = new Map<string, any>([
    [
      'adm-a',
      {
        id: 'adm-a',
        tenantId: tenantA,
        studentId: studentAId,
        status: 'ACTIVE',
        startDate: new Date(`${todayIso}T00:00:00.000Z`),
        endDate: new Date(`${nextMonthIso}T00:00:00.000Z`),
        createdAt: new Date(),
      },
    ],
    [
      'adm-b-exp',
      {
        id: 'adm-b-exp',
        tenantId: tenantA,
        studentId: studentBId,
        status: 'ACTIVE',
        startDate: new Date(`${pastStartIso}T00:00:00.000Z`),
        endDate: new Date(`${expiredEndIso}T00:00:00.000Z`),
        createdAt: new Date(),
      },
    ],
    [
      'adm-night',
      {
        id: 'adm-night',
        tenantId: tenantA,
        studentId: studentNightId,
        status: 'ACTIVE',
        startDate: new Date(`${pastStartIso}T00:00:00.000Z`),
        endDate: new Date(`${nextMonthIso}T00:00:00.000Z`),
        createdAt: new Date(),
      },
    ],
  ]);

  const bookings = new Map<string, any>([
    [
      'bk-a',
      {
        id: 'bk-a',
        tenantId: tenantA,
        studentId: studentAId,
        seatId: 'seat-1',
        shiftId: shiftAfternoonId,
        admissionId: 'adm-a',
        status: 'BOOKED',
        startDate: new Date(`${todayIso}T00:00:00.000Z`),
        endDate: new Date(`${nextMonthIso}T00:00:00.000Z`),
        reservedUntil: null,
      },
    ],
    [
      'bk-b-exp',
      {
        id: 'bk-b-exp',
        tenantId: tenantA,
        studentId: studentBId,
        seatId: 'seat-2',
        shiftId: shiftAfternoonId,
        admissionId: 'adm-b-exp',
        status: 'BOOKED',
        startDate: new Date(`${pastStartIso}T00:00:00.000Z`),
        endDate: new Date(`${expiredEndIso}T00:00:00.000Z`),
        reservedUntil: null,
      },
    ],
    [
      'bk-night',
      {
        id: 'bk-night',
        tenantId: tenantA,
        studentId: studentNightId,
        seatId: 'seat-3',
        shiftId: shiftNightId,
        admissionId: 'adm-night',
        status: 'BOOKED',
        startDate: new Date(`${pastStartIso}T00:00:00.000Z`),
        endDate: new Date(`${nextMonthIso}T00:00:00.000Z`),
        reservedUntil: null,
      },
    ],
  ]);

  const devices = new Map<string, any>();
  const identities = new Map<string, any>();
  const commands = new Map<string, any>();
  const events = new Map<string, any>();
  const attendances = new Map<string, any>();
  const auditLogs: any[] = [];

  const matches = (row: any, where?: any): boolean => {
    if (!where) return true;
    for (const [k, v] of Object.entries(where)) {
      if (v === undefined) continue;
      if (v instanceof Date) {
        if (!(row[k] instanceof Date) || row[k].getTime() !== v.getTime()) return false;
        continue;
      }
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
        const obj = v as any;
        if ('in' in obj && !obj.in.includes(row[k])) return false;
        continue;
      }
      if (row[k] !== v) return false;
    }
    return true;
  };

  let txReadOnly = false;

  const tx: any = {
    $executeRaw: async () => 1,
    $executeRawUnsafe: async (sql: string) => {
      if (sql.includes('READ ONLY')) txReadOnly = true;
      return 1;
    },
    authSession: {
      findUnique: async ({ where }: any) => sessions.get(where.id) ?? null,
    },
    librarySetting: {
      findFirst: async ({ where }: any) => [...librarySettings.values()].find((s) => matches(s, where)) ?? null,
      update: async ({ where, data }: any) => {
        if (txReadOnly) throw new Error('cannot execute UPDATE in a read-only transaction');
        const cur = librarySettings.get(where.id);
        const nxt = { ...cur, ...data };
        librarySettings.set(where.id, nxt);
        return nxt;
      },
    },
    biometricDevice: {
      findMany: async ({ where }: any) => [...devices.values()].filter((d) => matches(d, where)),
      findFirst: async ({ where }: any) => {
        const d = [...devices.values()].find((x) => matches(x, where));
        if (!d) return null;
        return { ...d, tenant: tenants.get(d.tenantId) };
      },
      create: async ({ data }: any) => {
        if (txReadOnly) throw new Error('read-only');
        const row = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), lastHeartbeatAt: null, ...data };
        devices.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = { ...devices.get(where.id), ...data, updatedAt: new Date() };
        devices.set(where.id, row);
        return row;
      },
    },
    studentBiometricIdentity: {
      findMany: async ({ where }: any) =>
        [...identities.values()]
          .filter((i) => matches(i, where))
          .map((i) => ({
            ...i,
            student: students.get(i.studentId),
            device: i.deviceId ? devices.get(i.deviceId) ?? null : null,
          })),
      findFirst: async ({ where }: any) => {
        const i = [...identities.values()].find((x) => matches(x, where));
        if (!i) return null;
        return {
          ...i,
          student: students.get(i.studentId),
          device: i.deviceId ? devices.get(i.deviceId) ?? null : null,
        };
      },
      create: async ({ data }: any) => {
        const row = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        identities.set(row.id, row);
        return {
          ...row,
          student: students.get(row.studentId),
          device: row.deviceId ? devices.get(row.deviceId) ?? null : null,
        };
      },
      update: async ({ where, data }: any) => {
        const row = { ...identities.get(where.id), ...data, updatedAt: new Date() };
        identities.set(where.id, row);
        return {
          ...row,
          student: students.get(row.studentId),
          device: row.deviceId ? devices.get(row.deviceId) ?? null : null,
        };
      },
      delete: async ({ where }: any) => {
        identities.delete(where.id);
      },
    },
    student: {
      findMany: async ({ where }: any) => [...students.values()].filter((s) => matches(s, where)),
      findFirst: async ({ where }: any) => [...students.values()].find((s) => matches(s, where)) ?? null,
    },
    admission: {
      findMany: async ({ where }: any) => [...admissions.values()].filter((a) => matches(a, where)),
    },
    booking: {
      findMany: async ({ where }: any) =>
        [...bookings.values()]
          .filter((b) => matches(b, where))
          .map((b) => ({
            ...b,
            shift: shifts.get(b.shiftId) ?? null,
            seat: { seatNumber: 1 },
          })),
    },
    shift: {
      findMany: async ({ where }: any) => [...shifts.values()].filter((s) => matches(s, where)),
    },
    membershipRenewal: {
      findMany: async () => [],
    },
    doorAccessCommand: {
      findMany: async ({ where }: any) => [...commands.values()].filter((c) => matches(c, where)),
      findFirst: async ({ where }: any) => [...commands.values()].find((c) => matches(c, where)) ?? null,
      create: async ({ data }: any) => {
        const row = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), confirmedAt: null, attendanceId: null, ...data };
        commands.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = { ...commands.get(where.id), ...data, updatedAt: new Date() };
        commands.set(where.id, row);
        return row;
      },
    },
    accessGateEvent: {
      findMany: async ({ where }: any) =>
        [...events.values()]
          .filter((e) => matches(e, where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .map((e) => ({
            ...e,
            student: e.studentId ? students.get(e.studentId) ?? null : null,
            device: e.deviceId ? devices.get(e.deviceId) ?? null : null,
          })),
      findFirst: async ({ where, orderBy }: any) => {
        let list = [...events.values()].filter((e) => matches(e, where));
        if (orderBy?.evaluatedAt === 'desc') {
          list = list.sort((a, b) => b.evaluatedAt.getTime() - a.evaluatedAt.getTime());
        }
        return list[0] ?? null;
      },
      create: async ({ data }: any) => {
        const row = { id: randomUUID(), createdAt: new Date(), entryConfirmedAt: null, ...data };
        events.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = { ...events.get(where.id), ...data };
        events.set(where.id, row);
        return row;
      },
    },
    attendance: {
      findFirst: async ({ where }: any) => [...attendances.values()].find((a) => matches(a, where)) ?? null,
      create: async ({ data }: any) => {
        const key = `${data.tenantId}:${data.studentId}:${data.shiftId}:${data.date.toISOString().slice(0, 10)}`;
        if ([...attendances.values()].some((a) => `${a.tenantId}:${a.studentId}:${a.shiftId}:${a.date.toISOString().slice(0, 10)}` === key)) {
          throw new Error('Unique constraint violation on attendance');
        }
        const row = { id: randomUUID(), createdAt: new Date(), checkOutAt: null, ...data };
        attendances.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = { ...attendances.get(where.id), ...data };
        attendances.set(where.id, row);
        return row;
      },
    },
    auditLog: {
      create: async ({ data }: any) => {
        const row = { id: randomUUID(), createdAt: new Date(), ...data };
        auditLogs.push(row);
        return row;
      },
    },
  };

  return {
    prisma: {
      $transaction: async (fn: any) => {
        txReadOnly = false;
        return fn(tx);
      },
    } as any,
    ids: {
      tenantA,
      tenantB,
      ownerAId,
      ownerBId,
      adminId,
      sessionAId,
      sessionBId,
      sessionAdminId,
      studentAId,
      studentBId,
      studentNightId,
      studentOtherTenantId,
      shiftAfternoonId,
      shiftNightId,
      todayIso,
    },
    stores: { attendances, events, commands, librarySettings, identities },
  };
}

describe('Biometric Fingerprint Gate POC (Software-Only End-to-End)', () => {
  const env = loadEnv({
    NODE_ENV: 'test',
    JWT_ACCESS_SECRET: 'test-jwt-secret-key-at-least-32-chars-long',
  });

  let mockDb: ReturnType<typeof createBiometricMockPrisma>;
  let app: ReturnType<typeof createApp>;
  let ownerAToken: string;
  let ownerBToken: string;
  let readOnlyAdminToken: string;

  beforeEach(async () => {
    mockDb = createBiometricMockPrisma();
    app = createApp(env, mockDb.prisma);
    ownerAToken = await signAccessToken(
      { sub: mockDb.ids.ownerAId, role: 'LIBRARY_OWNER', tenantId: mockDb.ids.tenantA, sid: mockDb.ids.sessionAId },
      env,
    );
    ownerBToken = await signAccessToken(
      { sub: mockDb.ids.ownerBId, role: 'LIBRARY_OWNER', tenantId: mockDb.ids.tenantB, sid: mockDb.ids.sessionBId },
      env,
    );
    readOnlyAdminToken = await signAccessToken(
      {
        sub: mockDb.ids.adminId,
        role: 'SUPREME_ADMIN',
        tenantId: null,
        sid: mockDb.ids.sessionAdminId,
        inspectingTenantId: mockDb.ids.tenantA,
        readOnly: true,
      },
      env,
    );
  });

  it('keeps biometric disabled by default, verifies all POC Student A & Student B timing rules, attendance-after-entry, cooldown, overnight shift, HMAC gateway auth & tenant isolation', async () => {
    // 1. Default workspace state: disabled by default & 15 min grace
    const initialWs = await request(app)
      .get('/api/v1/owner/biometric/workspace')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);
    expect(initialWs.body.settings.biometricAccessEnabled).toBe(false);
    expect(initialWs.body.settings.biometricEarlyEntryMinutes).toBe(15);

    // Read-only Supreme Admin inspection cannot mutate biometric settings
    await request(app)
      .patch('/api/v1/owner/biometric/settings')
      .set('Authorization', `Bearer ${readOnlyAdminToken}`)
      .send({ biometricAccessEnabled: true, biometricEarlyEntryMinutes: 15 })
      .expect(403);

    // 2. Register Virtual POC Device & map Student A (active 12:00-18:00), Student B (expired), Student C (overnight)
    const devRes = await request(app)
      .post('/api/v1/owner/biometric/devices')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ name: 'Main Entrance POC', deviceCode: 'POC-GATE-1', mode: 'VIRTUAL_POC' })
      .expect(201);
    const deviceId = devRes.body.device.id;

    // Scan while disabled -> DENY (BIOMETRIC_DISABLED)
    const disabledScan = await request(app)
      .post('/api/v1/owner/biometric/virtual-test/scan')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ deviceId, deviceUserId: 'FP-A', simulatedDate: mockDb.ids.todayIso, simulatedTime: '12:30' })
      .expect(200);
    expect(disabledScan.body.decision).toBe('DENY');
    expect(disabledScan.body.reasonCode).toBe('BIOMETRIC_DISABLED');

    // Enable biometric access control for tenantA only (tenantB remains disabled!)
    await request(app)
      .patch('/api/v1/owner/biometric/settings')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        biometricAccessEnabled: true,
        biometricEarlyEntryMinutes: 15,
        biometricEntryCutoffMode: 'SHIFT_END',
        biometricDuplicateCooldownSeconds: 60,
      })
      .expect(200);
    expect(mockDb.stores.librarySettings.get('ls-b').biometricAccessEnabled).toBe(false);

    // Map identities (strictly rejects raw biometric template field)
    await request(app)
      .post('/api/v1/owner/biometric/identities')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ studentId: mockDb.ids.studentAId, deviceUserId: 'FP-A', rawTemplate: 'forbidden' })
      .expect(400);

    await request(app)
      .post('/api/v1/owner/biometric/identities')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ studentId: mockDb.ids.studentAId, deviceUserId: 'FP-A', fingerLabel: 'Right Index' })
      .expect(201);

    await request(app)
      .post('/api/v1/owner/biometric/identities')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ studentId: mockDb.ids.studentBId, deviceUserId: 'FP-B', fingerLabel: 'Right Index' })
      .expect(201);

    await request(app)
      .post('/api/v1/owner/biometric/identities')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ studentId: mockDb.ids.studentNightId, deviceUserId: 'FP-NIGHT', fingerLabel: 'Left Thumb' })
      .expect(201);

    // Cross-tenant mapping rejection: Owner A cannot map Owner B's student
    await request(app)
      .post('/api/v1/owner/biometric/identities')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ studentId: mockDb.ids.studentOtherTenantId, deviceUserId: 'FP-X' })
      .expect(404);

    // --- STUDENT A POC TESTS (Shift 12:00 PM - 6:00 PM, 15m early grace) ---
    // 11:30 AM -> DENY
    const scan1130 = await request(app)
      .post('/api/v1/owner/biometric/virtual-test/scan')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ deviceId, deviceUserId: 'FP-A', simulatedDate: mockDb.ids.todayIso, simulatedTime: '11:30' })
      .expect(200);
    expect(scan1130.body.decision).toBe('DENY');
    expect(scan1130.body.reasonCode).toBe('OUTSIDE_SHIFT_WINDOW');
    expect(scan1130.body.doorCommand).toBeNull();
    expect(mockDb.stores.attendances.size).toBe(0);

    // 11:45 AM -> ALLOW + unlock command issued, attendance NOT marked before door confirm!
    const scan1145 = await request(app)
      .post('/api/v1/owner/biometric/virtual-test/scan')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ deviceId, deviceUserId: 'FP-A', simulatedDate: mockDb.ids.todayIso, simulatedTime: '11:45' })
      .expect(200);
    expect(scan1145.body.decision).toBe('ALLOW');
    expect(scan1145.body.doorCommand.status).toBe('ISSUED');
    expect(mockDb.stores.attendances.size).toBe(0);

    // Repeated scan within 60s cooldown (11:45 again) -> suppresses duplicate door unlock
    const scanDup = await request(app)
      .post('/api/v1/owner/biometric/virtual-test/scan')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ deviceId, deviceUserId: 'FP-A', simulatedDate: mockDb.ids.todayIso, simulatedTime: '11:45' })
      .expect(200);
    expect(scanDup.body.decision).toBe('ALLOW');
    expect(scanDup.body.reasonCode).toBe('DUPLICATE_COOLDOWN');
    expect(scanDup.body.doorCommand).toBeNull();

    // Confirm entry on 11:45 unlock command -> NOW attendance is automatically marked!
    const confirm1145 = await request(app)
      .post('/api/v1/owner/biometric/virtual-test/confirm-entry')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ commandId: scan1145.body.doorCommand.id, outcome: 'CONFIRMED' })
      .expect(200);
    expect(confirm1145.body.attendanceCreated).toBe(true);
    expect(confirm1145.body.attendance.status).toBe('PRESENT');
    expect(mockDb.stores.attendances.size).toBe(1);
    const firstCheckIn = confirm1145.body.attendance.checkInAt;

    // 12:30 PM -> ALLOW, and entry confirmation preserves original attendance (no duplicate row)
    const scan1230 = await request(app)
      .post('/api/v1/owner/biometric/virtual-test/scan')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ deviceId, deviceUserId: 'FP-A', simulatedDate: mockDb.ids.todayIso, simulatedTime: '12:30' })
      .expect(200);
    expect(scan1230.body.decision).toBe('ALLOW');
    expect(scan1230.body.reasonCode).toBe('AUTHORIZED');

    const confirm1230 = await request(app)
      .post('/api/v1/owner/biometric/virtual-test/confirm-entry')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ commandId: scan1230.body.doorCommand.id, outcome: 'CONFIRMED' })
      .expect(200);
    expect(confirm1230.body.attendanceCreated).toBe(false);
    expect(confirm1230.body.attendancePreserved).toBe(true);
    expect(confirm1230.body.attendance.checkInAt).toBe(firstCheckIn);
    expect(mockDb.stores.attendances.size).toBe(1);

    // 18:01 (6:01 PM) -> DENY
    const scan1801 = await request(app)
      .post('/api/v1/owner/biometric/virtual-test/scan')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ deviceId, deviceUserId: 'FP-A', simulatedDate: mockDb.ids.todayIso, simulatedTime: '18:01' })
      .expect(200);
    expect(scan1801.body.decision).toBe('DENY');
    expect(scan1801.body.reasonCode).toBe('OUTSIDE_SHIFT_WINDOW');

    // --- STUDENT B POC TEST (Expired membership -> DENY at all times) ---
    const scanStudentB = await request(app)
      .post('/api/v1/owner/biometric/virtual-test/scan')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ deviceId, deviceUserId: 'FP-B', simulatedDate: mockDb.ids.todayIso, simulatedTime: '12:30' })
      .expect(200);
    expect(scanStudentB.body.decision).toBe('DENY');
    expect(scanStudentB.body.reasonCode).toBe('EXPIRED_MEMBERSHIP');
    expect(scanStudentB.body.doorCommand).toBeNull();

    // --- OVERNIGHT SHIFT TEST (22:00 - 05:00 at 01:15 AM) ---
    const scanOvernight = await request(app)
      .post('/api/v1/owner/biometric/virtual-test/scan')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ deviceId, deviceUserId: 'FP-NIGHT', simulatedDate: mockDb.ids.todayIso, simulatedTime: '01:15' })
      .expect(200);
    expect(scanOvernight.body.decision).toBe('ALLOW');
    // Simulated FAILED door entry does NOT mark attendance
    const failedEntry = await request(app)
      .post('/api/v1/owner/biometric/virtual-test/confirm-entry')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ commandId: scanOvernight.body.doorCommand.id, outcome: 'FAILED' })
      .expect(200);
    expect(failedEntry.body.attendance).toBeNull();
    expect(mockDb.stores.attendances.size).toBe(1);

    // --- AUTHENTICATED HARDWARE GATEWAY API (HMAC-SHA256) & CROSS-TENANT ISOLATION ---
    const gwDevRes = await request(app)
      .post('/api/v1/owner/biometric/devices')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ name: 'Hardware Gateway 1', deviceCode: 'HW-GATE-1', mode: 'GATEWAY' })
      .expect(201);
    const gwKey = gwDevRes.body.credentials.apiKey;
    const gwSecret = gwDevRes.body.credentials.hmacSecret;
    const gwPayload = JSON.stringify({ deviceUserId: 'FP-B', direction: 'ENTRY' });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = createHmac('sha256', gwSecret).update(`${ts}.${gwPayload}`).digest('hex');

    // Invalid key -> 401
    await request(app)
      .post('/api/v1/biometric/scan')
      .set('X-Biometric-Key', 'invalid-key')
      .send({ deviceUserId: 'FP-B', direction: 'ENTRY' })
      .expect(401);

    // Missing HMAC on GATEWAY device -> 401
    await request(app)
      .post('/api/v1/biometric/scan')
      .set('X-Biometric-Key', gwKey)
      .send({ deviceUserId: 'FP-B', direction: 'ENTRY' })
      .expect(401);

    // Valid HMAC gateway scan for expired Student B -> 200 DENY
    const gwScan = await request(app)
      .post('/api/v1/biometric/scan')
      .set('X-Biometric-Key', gwKey)
      .set('X-Biometric-Timestamp', ts)
      .set('X-Biometric-Signature', `sha256=${sig}`)
      .send({ deviceUserId: 'FP-B', direction: 'ENTRY' })
      .expect(200);
    expect(gwScan.body.decision).toBe('DENY');
    expect(gwScan.body.reasonCode).toBe('EXPIRED_MEMBERSHIP');

    // Cross-tenant Owner B cannot see Owner A's devices, mappings, or logs
    const ownerBWs = await request(app)
      .get('/api/v1/owner/biometric/workspace')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .expect(200);
    expect(ownerBWs.body.devices).toHaveLength(0);
    expect(ownerBWs.body.identities).toHaveLength(0);
    expect(ownerBWs.body.logs).toHaveLength(0);
  });
});
