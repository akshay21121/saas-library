import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { addCalendarMonthsInclusiveEnd, computeRenewalEndDate, computeRenewalStartDate } from '@librarypilot/shared';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { signAccessToken } from '../modules/auth/tokens.js';
import { EmailService } from '../modules/email/email.service.js';
import { NotificationSchedulerService } from '../modules/notifications/notificationCenter.service.js';

const testEnv = loadEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  MAIN_SAAS_DOMAIN: 'library.masterdesk.in',
  TRUST_PROXY_HOPS: '1',
  JWT_ACCESS_SECRET: 'test-jwt-secret-with-at-least-32-characters-12345',
});

function createRenewalTestPrisma() {
  const tenants = new Map<string, any>();
  const users = new Map<string, any>();
  const sessions = new Map<string, any>();
  const librarySettings = new Map<string, any>();
  const floors = new Map<string, any>();
  const floorPlans = new Map<string, any>();
  const floorPlanObjects = new Map<string, any>();
  const seats = new Map<string, any>();
  const shifts = new Map<string, any>();
  const students = new Map<string, any>();
  const feeStructures = new Map<string, any>();
  const admissions = new Map<string, any>();
  const bookings = new Map<string, any>();
  const invoices = new Map<string, any>();
  const invoiceItems = new Map<string, any>();
  const payments = new Map<string, any>();
  const receipts = new Map<string, any>();
  const membershipRenewals = new Map<string, any>();
  const notifications = new Map<string, any>();
  const auditLogs: any[] = [];

  const matchWhere = (row: any, where: any) => {
    if (!where) return true;
    for (const [k, v] of Object.entries(where)) {
      if (v && typeof v === 'object' && 'in' in v) {
        if (!(v as any).in.includes(row[k])) return false;
        continue;
      }
      if (v && typeof v === 'object' && 'notIn' in v) {
        if ((v as any).notIn.includes(row[k])) return false;
        continue;
      }
      if (v && typeof v === 'object' && 'not' in v) {
        if (row[k] === (v as any).not) return false;
        continue;
      }
      if (row[k] !== v) return false;
    }
    return true;
  };

  let failNextRenewalInsert = false;

  const makeTx = () => {
    const tx: any = {
      $executeRaw: async () => 1,
      $executeRawUnsafe: async () => 0,
      tenant: {
        findUnique: async ({ where }: any) => tenants.get(where.id) ?? null,
        findMany: async ({ where }: any = {}) =>
          [...tenants.values()].filter((t) => matchWhere(t, where)),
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
      librarySetting: {
        findFirst: async ({ where }: any) =>
          [...librarySettings.values()].find((s) => s.tenantId === where.tenantId) ?? null,
        findMany: async () => [...librarySettings.values()],
      },
      subscription: {
        findMany: async () => [],
      },
      floor: {
        findMany: async ({ where }: any) =>
          [...floors.values()].filter((f) => matchWhere(f, where)),
      },
      floorPlan: {
        findFirst: async ({ where }: any) =>
          [...floorPlans.values()].find((fp) => matchWhere(fp, where)) ?? null,
        findMany: async ({ where }: any) =>
          [...floorPlans.values()].filter((fp) => matchWhere(fp, where)),
      },
      floorPlanObject: {
        findMany: async ({ where }: any) =>
          [...floorPlanObjects.values()].filter((o) => matchWhere(o, where)),
      },
      seat: {
        findFirst: async ({ where }: any) =>
          [...seats.values()].find((s) => matchWhere(s, where)) ?? null,
        findMany: async ({ where }: any) =>
          [...seats.values()]
            .filter((s) => matchWhere(s, where))
            .map((s) => ({
              ...s,
              floor: s.floorId ? floors.get(s.floorId) ?? null : null,
              floorPlanObject:
                [...floorPlanObjects.values()].find((o) => o.seatId === s.id) ?? null,
            }))
            .sort((a, b) => a.seatNumber - b.seatNumber),
      },
      shift: {
        findFirst: async ({ where }: any) =>
          [...shifts.values()].find((sh) => matchWhere(sh, where)) ?? null,
        findMany: async ({ where }: any) =>
          [...shifts.values()].filter((sh) => matchWhere(sh, where)),
      },
      student: {
        findFirst: async ({ where }: any) =>
          [...students.values()].find((st) => matchWhere(st, where)) ?? null,
        findMany: async ({ where }: any) =>
          [...students.values()].filter((st) => matchWhere(st, where)),
      },
      feeStructure: {
        findFirst: async ({ where }: any) =>
          [...feeStructures.values()].find((f) => matchWhere(f, where)) ?? null,
        findMany: async ({ where }: any) =>
          [...feeStructures.values()].filter((f) => matchWhere(f, where)),
      },
      admission: {
        findFirst: async ({ where }: any) =>
          [...admissions.values()].find((a) => matchWhere(a, where)) ?? null,
        findMany: async ({ where, include }: any) =>
          [...admissions.values()]
            .filter((a) => matchWhere(a, where))
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
            .map((a) => ({
              ...a,
              ...(include?.feeStructure
                ? { feeStructure: a.feeStructureId ? feeStructures.get(a.feeStructureId) ?? null : null }
                : {}),
              ...(include?.student ? { student: students.get(a.studentId) } : {}),
            })),
        create: async ({ data }: any) => {
          const rec = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
          admissions.set(rec.id, rec);
          return {
            ...rec,
            feeStructure: rec.feeStructureId ? feeStructures.get(rec.feeStructureId) ?? null : null,
          };
        },
        update: async ({ where, data }: any) => {
          const updated = { ...admissions.get(where.id), ...data, updatedAt: new Date() };
          admissions.set(where.id, updated);
          return updated;
        },
      },
      booking: {
        findFirst: async ({ where }: any) =>
          [...bookings.values()].find((b) => matchWhere(b, where)) ?? null,
        findMany: async ({ where, include }: any) =>
          [...bookings.values()]
            .filter((b) => matchWhere(b, where))
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
            .map((b) => ({
              ...b,
              ...(include?.seat ? { seat: seats.get(b.seatId) ?? null } : {}),
              ...(include?.shift ? { shift: shifts.get(b.shiftId) ?? null } : {}),
              ...(include?.student ? { student: students.get(b.studentId) ?? null } : {}),
            })),
        create: async ({ data }: any) => {
          // Enforce DB constraint bookings_active_seat_shift_unique
          if (data.status === 'BOOKED' || data.status === 'RESERVED') {
            const dup = [...bookings.values()].find(
              (b) =>
                b.tenantId === data.tenantId &&
                b.seatId === data.seatId &&
                b.shiftId === data.shiftId &&
                (b.status === 'BOOKED' || b.status === 'RESERVED'),
            );
            if (dup) {
              const err: any = new Error('Unique violation bookings_active_seat_shift_unique');
              err.code = 'P2002';
              throw err;
            }
          }
          const rec = {
            id: randomUUID(),
            reservedUntil: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...data,
          };
          bookings.set(rec.id, rec);
          return {
            ...rec,
            seat: seats.get(rec.seatId) ?? null,
            shift: shifts.get(rec.shiftId) ?? null,
          };
        },
        update: async ({ where, data }: any) => {
          const updated = { ...bookings.get(where.id), ...data, updatedAt: new Date() };
          bookings.set(where.id, updated);
          return updated;
        },
        updateMany: async () => ({ count: 0 }),
      },
      invoice: {
        findFirst: async ({ where, include }: any) => {
          const inv = [...invoices.values()].find((i) => matchWhere(i, where)) ?? null;
          if (!inv) return null;
          const adm = inv.admissionId ? admissions.get(inv.admissionId) ?? null : null;
          return {
            ...inv,
            ...(include?.student ? { student: students.get(inv.studentId) ?? null } : {}),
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
              ? { items: [...invoiceItems.values()].filter((it) => it.invoiceId === inv.id) }
              : {}),
          };
        },
        findMany: async ({ where, include }: any) =>
          [...invoices.values()]
            .filter((i) => matchWhere(i, where))
            .map((i) => {
              const adm = i.admissionId ? admissions.get(i.admissionId) ?? null : null;
              return {
                ...i,
                ...(include?.student ? { student: students.get(i.studentId) } : {}),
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
                          receipt:
                            [...receipts.values()].find((r) => r.paymentId === p.id) ?? null,
                        })),
                    }
                  : {}),
              };
            }),
        create: async ({ data }: any) => {
          const rec = {
            id: randomUUID(),
            issueDate: new Date(),
            createdAt: new Date(),
            updatedAt: new Date(),
            ...data,
          };
          invoices.set(rec.id, rec);
          return rec;
        },
        update: async ({ where, data }: any) => {
          const updated = { ...invoices.get(where.id), ...data, updatedAt: new Date() };
          invoices.set(where.id, updated);
          return updated;
        },
      },
      invoiceItem: {
        create: async ({ data }: any) => {
          const rec = { id: randomUUID(), ...data };
          invoiceItems.set(rec.id, rec);
          return rec;
        },
      },
      payment: {
        findMany: async ({ where }: any) =>
          [...payments.values()].filter((p) => matchWhere(p, where)),
        create: async ({ data }: any) => {
          const rec = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
          payments.set(rec.id, rec);
          return rec;
        },
      },
      receipt: {
        findFirst: async ({ where, include }: any) => {
          const rcp = [...receipts.values()].find((r) => matchWhere(r, where)) ?? null;
          if (!rcp) return null;
          if (!include?.payment) return rcp;
          const pay = payments.get(rcp.paymentId);
          const inv = invoices.get(pay.invoiceId);
          const adm = inv?.admissionId ? admissions.get(inv.admissionId) ?? null : null;
          return {
            ...rcp,
            payment: {
              ...pay,
              student: students.get(pay.studentId),
              invoice: {
                ...inv,
                items: [...invoiceItems.values()].filter((it) => it.invoiceId === inv.id),
                admission: adm
                  ? {
                      ...adm,
                      feeStructure: adm.feeStructureId
                        ? feeStructures.get(adm.feeStructureId) ?? null
                        : null,
                    }
                  : null,
              },
            },
          };
        },
        findMany: async ({ where }: any) =>
          [...receipts.values()].filter((r) => matchWhere(r, where)),
        create: async ({ data }: any) => {
          const rec = { id: randomUUID(), pdfUrl: null, ...data };
          receipts.set(rec.id, rec);
          return rec;
        },
      },
      attendance: {
        findMany: async () => [],
      },
      membershipRenewal: {
        findFirst: async ({ where }: any) =>
          [...membershipRenewals.values()].find((r) => matchWhere(r, where)) ?? null,
        findMany: async ({ where }: any) =>
          [...membershipRenewals.values()]
            .filter((r) => matchWhere(r, where))
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
        create: async ({ data }: any) => {
          if (failNextRenewalInsert) {
            failNextRenewalInsert = false;
            throw new Error('Simulated DB failure for rollback verification');
          }
          if (data.idempotencyKey) {
            const dup = [...membershipRenewals.values()].find(
              (r) => r.tenantId === data.tenantId && r.idempotencyKey === data.idempotencyKey,
            );
            if (dup) {
              const err: any = new Error('Unique violation idempotency_key');
              err.code = 'P2002';
              throw err;
            }
          }
          const rec = { id: data.id ?? randomUUID(), createdAt: new Date(), ...data };
          membershipRenewals.set(rec.id, rec);
          return rec;
        },
      },
      notification: {
        findMany: async ({ where }: any) =>
          [...notifications.values()].filter((n) => matchWhere(n, where)),
        create: async ({ data }: any) => {
          const rec = { id: randomUUID(), isRead: false, readAt: null, createdAt: new Date(), ...data };
          notifications.set(rec.id, rec);
          return rec;
        },
        update: async ({ where, data }: any) => {
          const updated = { ...notifications.get(where.id), ...data };
          notifications.set(where.id, updated);
          return updated;
        },
        updateMany: async ({ where, data }: any) => {
          let count = 0;
          for (const [id, n] of notifications.entries()) {
            if (matchWhere(n, where)) {
              notifications.set(id, { ...n, ...data });
              count += 1;
            }
          }
          return { count };
        },
      },
      emailLog: {
        findFirst: async () => null,
        create: async ({ data }: any) => ({ id: randomUUID(), ...data }),
        update: async ({ data }: any) => data,
      },
      whatsappLog: {
        findMany: async () => [],
      },
      auditLog: {
        create: async ({ data }: any) => {
          const rec = { id: randomUUID(), createdAt: new Date(), ...data };
          auditLogs.push(rec);
          return rec;
        },
      },
    };
    return tx;
  };

  // Transaction wrapper with true in-memory snapshot rollback on failure!
  const prisma = {
    $transaction: async <T>(cb: (clientTx: any) => Promise<T>): Promise<T> => {
      const snapAdmissions = new Map([...admissions.entries()].map(([k, v]) => [k, { ...v }]));
      const snapBookings = new Map([...bookings.entries()].map(([k, v]) => [k, { ...v }]));
      const snapInvoices = new Map([...invoices.entries()].map(([k, v]) => [k, { ...v }]));
      const snapRenewals = new Map([...membershipRenewals.entries()].map(([k, v]) => [k, { ...v }]));
      const snapNotifications = new Map([...notifications.entries()].map(([k, v]) => [k, { ...v }]));
      try {
        return await cb(makeTx());
      } catch (err) {
        admissions.clear();
        for (const [k, v] of snapAdmissions) admissions.set(k, v);
        bookings.clear();
        for (const [k, v] of snapBookings) bookings.set(k, v);
        invoices.clear();
        for (const [k, v] of snapInvoices) invoices.set(k, v);
        membershipRenewals.clear();
        for (const [k, v] of snapRenewals) membershipRenewals.set(k, v);
        notifications.clear();
        for (const [k, v] of snapNotifications) notifications.set(k, v);
        throw err;
      }
    },
  } as unknown as PrismaClient;

  return {
    prisma,
    tenants,
    users,
    sessions,
    librarySettings,
    floors,
    seats,
    shifts,
    students,
    feeStructures,
    admissions,
    bookings,
    invoices,
    membershipRenewals,
    notifications,
    auditLogs,
    triggerNextRenewalFailure: () => {
      failNextRenewalInsert = true;
    },
  };
}

describe('One-Click Student Membership & Seat Renewal System', () => {
  let db: ReturnType<typeof createRenewalTestPrisma>;
  let app: ReturnType<typeof createApp>;
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const ownerAId = randomUUID();
  const ownerBId = randomUUID();
  const adminId = randomUUID();
  let ownerAToken: string;
  let ownerBToken: string;
  let adminToken: string;

  const shiftMorningId = randomUUID();
  const shiftNightId = randomUUID();
  const shiftFullDayId = randomUUID();
  const seat1Id = randomUUID();
  const seat2Id = randomUUID();
  const seat3Id = randomUUID();
  const feeMonthlyId = randomUUID();
  const feeOvernightId = randomUUID();

  function todayIstIso() {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')!.value;
    const m = parts.find((p) => p.type === 'month')!.value;
    const d = parts.find((p) => p.type === 'day')!.value;
    return `${y}-${m}-${d}`;
  }

  function shiftDateIso(baseIso: string, deltaDays: number) {
    const [y, m, d] = baseIso.split('-').map(Number);
    const dt = new Date(Date.UTC(y!, m! - 1, d!));
    dt.setUTCDate(dt.getUTCDate() + deltaDays);
    return dt.toISOString().slice(0, 10);
  }

  beforeEach(async () => {
    db = createRenewalTestPrisma();
    app = createApp(testEnv, db.prisma);

    db.tenants.set(tenantA, { id: tenantA, name: 'Apex Library', status: 'ACTIVE' });
    db.tenants.set(tenantB, { id: tenantB, name: 'Other Library', status: 'ACTIVE' });
    db.librarySettings.set(randomUUID(), {
      id: randomUUID(),
      tenantId: tenantA,
      libraryDisplayName: 'Apex Library',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      studentEmailNotificationsEnabled: false,
    });
    db.librarySettings.set(randomUUID(), {
      id: randomUUID(),
      tenantId: tenantB,
      libraryDisplayName: 'Other Library',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
    });

    const floorId = randomUUID();
    db.floors.set(floorId, { id: floorId, tenantId: tenantA, name: 'Ground Floor' });
    db.seats.set(seat1Id, { id: seat1Id, tenantId: tenantA, floorId, seatNumber: 1, status: 'ACTIVE', label: 'A1' });
    db.seats.set(seat2Id, { id: seat2Id, tenantId: tenantA, floorId, seatNumber: 2, status: 'ACTIVE', label: 'A2' });
    db.seats.set(seat3Id, { id: seat3Id, tenantId: tenantA, floorId, seatNumber: 3, status: 'ACTIVE', label: 'A3' });

    db.shifts.set(shiftMorningId, {
      id: shiftMorningId,
      tenantId: tenantA,
      name: 'Morning',
      shortLabel: 'M',
      startTime: '06:00',
      endTime: '12:00',
      isOvernight: false,
      workingDays: [1, 2, 3, 4, 5, 6, 7],
      isActive: true,
    });
    db.shifts.set(shiftFullDayId, {
      id: shiftFullDayId,
      tenantId: tenantA,
      name: 'Full Day',
      shortLabel: 'F',
      startTime: '06:00',
      endTime: '22:00',
      isOvernight: false,
      workingDays: [1, 2, 3, 4, 5, 6, 7],
      isActive: true,
    });
    db.shifts.set(shiftNightId, {
      id: shiftNightId,
      tenantId: tenantA,
      name: 'Night Owl',
      shortLabel: 'N',
      startTime: '22:00',
      endTime: '06:00',
      isOvernight: true,
      workingDays: [1, 2, 3, 4, 5, 6, 7],
      isActive: true,
    });

    db.feeStructures.set(feeMonthlyId, {
      id: feeMonthlyId,
      tenantId: tenantA,
      name: 'Morning Monthly Plan',
      shiftId: shiftMorningId,
      seatId: null,
      durationType: 'MONTHLY',
      durationDays: null,
      baseAmount: 1200,
      isActive: true,
    });
    db.feeStructures.set(feeOvernightId, {
      id: feeOvernightId,
      tenantId: tenantA,
      name: 'Night Shift Monthly',
      shiftId: shiftNightId,
      seatId: null,
      durationType: 'MONTHLY',
      durationDays: null,
      baseAmount: 900,
      isActive: true,
    });

    const sidA = randomUUID();
    const sidB = randomUUID();
    const sidAdmin = randomUUID();
    db.users.set(ownerAId, { id: ownerAId, tenantId: tenantA, name: 'Akshay Owner', email: 'owner@apex.com', role: 'LIBRARY_OWNER', isActive: true });
    db.users.set(ownerBId, { id: ownerBId, tenantId: tenantB, name: 'Owner B', email: 'owner@other.com', role: 'LIBRARY_OWNER', isActive: true });
    db.users.set(adminId, { id: adminId, tenantId: null, name: 'Admin', email: 'admin@library.masterdesk.in', role: 'SUPREME_ADMIN', isActive: true });

    for (const [sid, uid] of [[sidA, ownerAId], [sidB, ownerBId], [sidAdmin, adminId]] as const) {
      db.sessions.set(sid, {
        id: sid,
        userId: uid,
        tokenFamily: randomUUID(),
        refreshTokenHash: sid,
        expiresAt: new Date(Date.now() + 86_400_000),
        revokedAt: null,
        replacedById: null,
      });
    }
    ownerAToken = await signAccessToken({ sub: ownerAId, role: 'LIBRARY_OWNER', tenantId: tenantA, sid: sidA }, testEnv);
    ownerBToken = await signAccessToken({ sub: ownerBId, role: 'LIBRARY_OWNER', tenantId: tenantB, sid: sidB }, testEnv);
    adminToken = await signAccessToken({ sub: adminId, role: 'SUPREME_ADMIN', tenantId: null, sid: sidAdmin }, testEnv);
  });

  it('lists upcoming renewals across expiring_soon, expiring_today, and expired buckets, and renews active/today memberships using calendar dates & preserving existing invoices', async () => {
    const today = todayIstIso();
    const activeStuId = randomUUID();
    const todayStuId = randomUUID();
    const expiredStuId = randomUUID();

    db.students.set(activeStuId, { id: activeStuId, tenantId: tenantA, fullName: 'Active Expiring Soon', mobile: '9990001111', isActive: true });
    db.students.set(todayStuId, { id: todayStuId, tenantId: tenantA, fullName: 'Expiring Today Student', mobile: '9990002222', isActive: true });
    db.students.set(expiredStuId, { id: expiredStuId, tenantId: tenantA, fullName: 'Expired Student', mobile: '9990003333', isActive: true });

    const adm1Id = randomUUID();
    const adm2Id = randomUUID();
    const adm3Id = randomUUID();
    db.admissions.set(adm1Id, {
      id: adm1Id, tenantId: tenantA, studentId: activeStuId, feeStructureId: feeMonthlyId, admissionNo: 'ADM-2026-0001',
      status: 'ACTIVE', startDate: new Date('2026-01-01T00:00:00.000Z'), endDate: new Date(`${shiftDateIso(today, 3)}T00:00:00.000Z`), discountAmount: 100, createdAt: new Date('2026-01-01'),
    });
    db.admissions.set(adm2Id, {
      id: adm2Id, tenantId: tenantA, studentId: todayStuId, feeStructureId: feeMonthlyId, admissionNo: 'ADM-2026-0002',
      status: 'ACTIVE', startDate: new Date('2026-01-01T00:00:00.000Z'), endDate: new Date(`${today}T00:00:00.000Z`), discountAmount: 0, createdAt: new Date('2026-01-02'),
    });
    db.admissions.set(adm3Id, {
      id: adm3Id, tenantId: tenantA, studentId: expiredStuId, feeStructureId: feeMonthlyId, admissionNo: 'ADM-2026-0003',
      status: 'ACTIVE', startDate: new Date('2025-12-01T00:00:00.000Z'), endDate: new Date(`${shiftDateIso(today, -4)}T00:00:00.000Z`), discountAmount: 0, createdAt: new Date('2026-01-03'),
    });

    const bk1Id = randomUUID();
    db.bookings.set(bk1Id, {
      id: bk1Id, tenantId: tenantA, seatId: seat1Id, shiftId: shiftMorningId, studentId: activeStuId, admissionId: adm1Id,
      status: 'BOOKED', startDate: new Date('2026-01-01T00:00:00.000Z'), endDate: new Date(`${shiftDateIso(today, 3)}T00:00:00.000Z`), createdAt: new Date(),
    });

    // Partially paid existing invoice for activeStuId MUST remain separate and unchanged!
    const oldPartialInvId = randomUUID();
    db.invoices.set(oldPartialInvId, {
      id: oldPartialInvId, tenantId: tenantA, studentId: activeStuId, admissionId: adm1Id,
      invoiceNumber: 'INV-2026-0001', dueDate: new Date(), totalAmount: 1200, paidAmount: 500, status: 'PARTIAL',
    });

    // Pre-existing unread MEMBERSHIP notification for old period
    const oldNotifId = randomUUID();
    db.notifications.set(oldNotifId, {
      id: oldNotifId, tenantId: tenantA, studentId: activeStuId, admissionId: adm1Id,
      category: 'MEMBERSHIP', eventType: 'STUDENT_MEMBERSHIP_EXPIRING_SOON', title: 'Expiring', body: 'Expiring soon', isRead: false,
    });

    const listRes = await request(app)
      .get('/api/v1/owner/renewals?filter=all')
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.items).toHaveLength(3);
    expect(listRes.body.counts.expiringToday).toBe(1);
    expect(listRes.body.counts.expired).toBe(1);
    expect(listRes.body.counts.expiring7Days).toBe(1);

    // Preview for activeStuId: retains seat 1 & shift Morning, shows 700 separate existing pending balance
    const prevRes = await request(app)
      .get(`/api/v1/owner/students/${activeStuId}/renewal-preview?durationOption=1_MONTH`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(prevRes.status).toBe(200);
    expect(prevRes.body.proposedPeriod.newStartDate).toBe(shiftDateIso(today, 4));
    expect(prevRes.body.feeBreakdown).toEqual({
      renewalFee: 1200,
      discountAmount: 100,
      extraCharges: 0,
      newRenewalAmount: 1100,
      existingPendingBalance: 700,
      totalOutstandingAfterRenewal: 1800,
    });
    expect(prevRes.body.seatConflict.hasConflict).toBe(false);

    // Execute 1-click renewal with idempotencyKey + invoice generation
    const idemp = `key-${randomUUID()}`;
    const renewRes = await request(app)
      .post(`/api/v1/owner/students/${activeStuId}/renew`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        durationOption: '1_MONTH',
        seatId: seat1Id,
        shiftId: shiftMorningId,
        feeStructureId: feeMonthlyId,
        discountAmount: 100,
        generateInvoice: true,
        idempotencyKey: idemp,
      });
    expect(renewRes.status).toBe(201);
    expect(renewRes.body.idempotent).toBe(false);
    expect(renewRes.body.invoice.status).toBe('UNPAID'); // never auto-marked paid
    expect(renewRes.body.invoice.totalAmount).toBe(1100);
    // Original partial invoice stayed completely untouched!
    expect(db.invoices.get(oldPartialInvId).totalAmount).toBe(1200);
    expect(db.invoices.get(oldPartialInvId).paidAmount).toBe(500);
    expect(db.invoices.get(oldPartialInvId).status).toBe('PARTIAL');

    // Old booking replaced for same (seat, shift); old active admission STAYS ACTIVE until its expiry date!
    expect(db.bookings.get(bk1Id).status).toBe('COMPLETED');
    expect(db.admissions.get(adm1Id).status).toBe('ACTIVE');
    expect(db.admissions.get(adm1Id).endDate.toISOString().slice(0, 10)).toBe(shiftDateIso(today, 3));
    expect(prevRes.body.currentMembership.validityStatus).toBe('EXPIRING_SOON');
    expect(prevRes.body.currentMembership.paymentStatus).toBe('PARTIAL');
    expect(prevRes.body.currentMembership.paidThroughDate).toBeNull();
    const seatsSync = await request(app)
      .get('/api/v1/owner/seats')
      .set('Authorization', `Bearer ${ownerAToken}`);
    const s1 = seatsSync.body.seats.find((s: any) => s.id === seat1Id);
    expect(s1.shifts.find((sh: any) => sh.shiftId === shiftMorningId).studentId).toBe(activeStuId);

    // Old membership expiry notification marked read + new renewal notification added
    expect(db.notifications.get(oldNotifId).isRead).toBe(true);
    const notifScheduler = new NotificationSchedulerService(
      testEnv,
      new EmailService(testEnv, db.prisma),
      db.prisma,
    );
    const schedAfter = await notifScheduler.runOnce(new Date());
    // Active student was renewed beyond 7d -> scheduler doesn't re-alert on adm1Id
    expect([...db.notifications.values()].some((n) => n.admissionId === adm1Id && !n.isRead)).toBe(false);

    // Retry with exact same idempotencyKey -> deduplicates cleanly (200, zero new invoice)
    const dupRetry = await request(app)
      .post(`/api/v1/owner/students/${activeStuId}/renew`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        durationOption: '1_MONTH',
        seatId: seat1Id,
        shiftId: shiftMorningId,
        feeStructureId: feeMonthlyId,
        discountAmount: 100,
        generateInvoice: true,
        idempotencyKey: idemp,
      });
    expect(dupRetry.status).toBe(200);
    expect(dupRetry.body.idempotent).toBe(true);
    expect(db.invoices.size).toBe(2); // still just old partial + 1 renewal invoice

    // Expired membership defaults start to TODAY (no backdating allowed!) and supports renewal without invoice
    const backdateBlocked = await request(app)
      .post(`/api/v1/owner/students/${expiredStuId}/renew`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        durationOption: '2_MONTHS',
        newStartDate: shiftDateIso(today, -3),
        generateInvoice: false,
      });
    expect(backdateBlocked.status).toBe(400);

    const expiredRenew = await request(app)
      .post(`/api/v1/owner/students/${expiredStuId}/renew`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        durationOption: '2_MONTHS',
        generateInvoice: false,
      });
    expect(expiredRenew.status).toBe(201);
    expect(expiredRenew.body.admission.startDate.slice(0, 10)).toBe(today);
    expect(expiredRenew.body.invoice).toBeNull();

    // Student Profile returns complete Renewal History
    const profRes = await request(app)
      .get(`/api/v1/owner/students/${activeStuId}`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(profRes.status).toBe(200);
    expect(profRes.body.renewals).toHaveLength(1);
    expect(profRes.body.renewals[0].performedByName).toBe('Akshay Owner');
    expect(profRes.body.renewals[0].invoiceNumber).toBe('INV-2026-0002');
    expect(schedAfter.tenantsChecked).toBeGreaterThan(0);
  });

  it('detects seat & overnight/overlapping shift conflicts, switches to available seat, supports rollback on failure, and enforces tenant & inspection isolation', async () => {
    const today = todayIstIso();
    const stuAId = randomUUID();
    const blockerStuId = randomUUID();
    db.students.set(stuAId, { id: stuAId, tenantId: tenantA, fullName: 'Rohan A', mobile: '9991110001', isActive: true });
    db.students.set(blockerStuId, { id: blockerStuId, tenantId: tenantA, fullName: 'Blocker Student', mobile: '9991110002', isActive: true });

    const admAId = randomUUID();
    db.admissions.set(admAId, {
      id: admAId, tenantId: tenantA, studentId: stuAId, feeStructureId: feeOvernightId, admissionNo: 'ADM-N-1',
      status: 'ACTIVE', startDate: new Date('2026-01-01T00:00:00.000Z'), endDate: new Date(`${today}T00:00:00.000Z`), discountAmount: 0, createdAt: new Date(),
    });

    // Blocker occupies Seat #1 for Full Day (06:00-22:00), which overlaps Morning (06:00-12:00)!
    const bk1Id = randomUUID();
    db.bookings.set(bk1Id, {
      id: bk1Id, tenantId: tenantA, seatId: seat1Id, shiftId: shiftFullDayId, studentId: blockerStuId,
      status: 'BOOKED', startDate: new Date('2026-01-01T00:00:00.000Z'), endDate: null, createdAt: new Date(),
    });

    // Attempting to renew stuA into Seat #1 (Morning) conflicts with Full Day blocker
    const conflictPreview = await request(app)
      .get(`/api/v1/owner/students/${stuAId}/renewal-preview?seatId=${seat1Id}&shiftId=${shiftMorningId}`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(conflictPreview.status).toBe(200);
    expect(conflictPreview.body.seatConflict.hasConflict).toBe(true);
    expect(conflictPreview.body.seatConflict.holderStudentName).toBe('Blocker Student');

    const conflictAttempt = await request(app)
      .post(`/api/v1/owner/students/${stuAId}/renew`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        durationOption: '1_MONTH',
        seatId: seat1Id,
        shiftId: shiftMorningId,
      });
    expect(conflictAttempt.status).toBe(409);

    // Verify rollback when an internal DB error hits mid-transaction
    db.triggerNextRenewalFailure();
    const rollbackRes = await request(app)
      .post(`/api/v1/owner/students/${stuAId}/renew`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        durationOption: '1_MONTH',
        seatId: seat2Id,
        shiftId: shiftNightId,
        feeStructureId: feeOvernightId,
        generateInvoice: true,
      });
    expect(rollbackRes.status).toBe(500);
    // Original admission stayed ACTIVE & zero orphaned invoices/bookings remain!
    expect(db.admissions.get(admAId).status).toBe('ACTIVE');
    expect(db.invoices.size).toBe(0);
    expect([...db.bookings.values()].filter((b) => b.studentId === stuAId)).toHaveLength(0);

    // Now renew overnight shift (22:00-06:00) on conflict-free Seat #2 -> succeeds!
    const okNight = await request(app)
      .post(`/api/v1/owner/students/${stuAId}/renew`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        durationOption: '1_MONTH',
        seatId: seat2Id,
        shiftId: shiftNightId,
        feeStructureId: feeOvernightId,
        generateInvoice: true,
      });
    expect(okNight.status).toBe(201);
    expect(okNight.body.booking.seatId).toBe(seat2Id);
    expect(okNight.body.booking.shiftId).toBe(shiftNightId);
    expect(okNight.body.invoice.totalAmount).toBe(900);

    // Tenant isolation: Owner B cannot access Owner A's student renewal endpoints
    const crossPreview = await request(app)
      .get(`/api/v1/owner/students/${stuAId}/renewal-preview`)
      .set('Authorization', `Bearer ${ownerBToken}`);
    expect(crossPreview.status).toBe(404);

    // Read-only Supreme Admin inspection cannot execute mutations
    const inspectStart = await request(app)
      .post('/api/v1/auth/inspection/start')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tenantId: tenantA });
    const inspectRenew = await request(app)
      .post(`/api/v1/owner/students/${stuAId}/renew`)
      .set('Authorization', `Bearer ${inspectStart.body.accessToken}`)
      .send({ durationOption: '1_MONTH' });
    expect(inspectRenew.status).toBe(403);
  });

  it('calculates exact calendar months including February & leap years without 30-day rounding', () => {
    // Active membership 01 Dec 2026 -> 31 Dec 2026, today 13 Dec 2026
    const startDec = computeRenewalStartDate('2026-12-31', '2026-12-13');
    expect(startDec).toEqual({
      newStartDate: '2027-01-01',
      isExpiredRenewal: false,
      expiredGapDays: 0,
      expiryMissing: false,
    });
    expect(computeRenewalEndDate('2027-01-01', '1_MONTH')).toEqual({
      newEndDate: '2027-01-31',
      inclusiveDays: 31,
    });
    expect(computeRenewalEndDate('2027-01-01', '2_MONTHS')).toEqual({
      newEndDate: '2027-02-28',
      inclusiveDays: 59,
    });
    expect(computeRenewalEndDate('2027-01-01', '3_MONTHS')).toEqual({
      newEndDate: '2027-03-31',
      inclusiveDays: 90,
    });
    // Leap year 2028 Feb -> 29 days!
    expect(addCalendarMonthsInclusiveEnd('2028-02-01', 1)).toBe('2028-02-29');
    expect(addCalendarMonthsInclusiveEnd('2028-01-31', 1)).toBe('2028-02-29');
  });

  it('handles missing expiry safely, respects Booking.endDate fallback, supports consecutive advance renewals & expired start choice, prevents overlap, and distinguishes payment coverage', async () => {
    const today = todayIstIso();

    // 1) Student whose Admission.endDate is null BUT Booking.endDate holds authoritative end date
    const fallbackStuId = randomUUID();
    db.students.set(fallbackStuId, { id: fallbackStuId, tenantId: tenantA, fullName: 'Fallback Booking Student', mobile: '9998880001', isActive: true });
    const fallbackAdmId = randomUUID();
    const expectedEndIso = shiftDateIso(today, 15);
    db.admissions.set(fallbackAdmId, {
      id: fallbackAdmId, tenantId: tenantA, studentId: fallbackStuId, feeStructureId: feeMonthlyId, admissionNo: 'ADM-FB-1',
      status: 'ACTIVE', startDate: new Date(`${shiftDateIso(today, -15)}T00:00:00.000Z`), endDate: null, discountAmount: 0, createdAt: new Date(),
    });
    const bk1Id = randomUUID();
    db.bookings.set(bk1Id, {
      id: bk1Id, tenantId: tenantA, seatId: seat2Id, shiftId: shiftMorningId, studentId: fallbackStuId, admissionId: fallbackAdmId,
      status: 'BOOKED', startDate: new Date(`${shiftDateIso(today, -15)}T00:00:00.000Z`), endDate: new Date(`${expectedEndIso}T00:00:00.000Z`), createdAt: new Date(),
    });
    db.invoices.set(randomUUID(), {
      id: randomUUID(), tenantId: tenantA, studentId: fallbackStuId, admissionId: fallbackAdmId,
      invoiceNumber: 'INV-FB-PAID', dueDate: new Date(), totalAmount: 1200, paidAmount: 1200, status: 'PAID',
    });

    const fbPrev = await request(app)
      .get(`/api/v1/owner/students/${fallbackStuId}/renewal-preview`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(fbPrev.status).toBe(200);
    expect(fbPrev.body.currentMembership.expiryMissing).toBe(false);
    expect(fbPrev.body.currentMembership.endDate).toBe(expectedEndIso);
    expect(fbPrev.body.currentMembership.paymentStatus).toBe('PAID');
    expect(fbPrev.body.currentMembership.paidThroughDate).toBe(expectedEndIso);
    expect(fbPrev.body.proposedPeriod.newStartDate).toBe(shiftDateIso(today, 16));

    // 2) Student with NO expiry anywhere -> warns & blocks until resolved, never silently uses today!
    const missingStuId = randomUUID();
    db.students.set(missingStuId, { id: missingStuId, tenantId: tenantA, fullName: 'Missing Expiry Student', mobile: '9998880002', isActive: true });
    const missingAdmId = randomUUID();
    db.admissions.set(missingAdmId, {
      id: missingAdmId, tenantId: tenantA, studentId: missingStuId, feeStructureId: feeMonthlyId, admissionNo: 'ADM-MS-1',
      status: 'ACTIVE', startDate: new Date(`${shiftDateIso(today, -10)}T00:00:00.000Z`), endDate: null, discountAmount: 0, createdAt: new Date(),
    });
    const msPrev = await request(app)
      .get(`/api/v1/owner/students/${missingStuId}/renewal-preview`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(msPrev.status).toBe(200);
    expect(msPrev.body.currentMembership.expiryMissing).toBe(true);
    expect(msPrev.body.currentMembership.validityStatus).toBe('MISSING_EXPIRY');
    expect(msPrev.body.proposedPeriod.newStartDate).toBeNull();

    const blockedMissing = await request(app)
      .post(`/api/v1/owner/students/${missingStuId}/renew`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ durationOption: '1_MONTH' });
    expect(blockedMissing.status).toBe(400);

    const resolvedDate = shiftDateIso(today, 10);
    const resolvedRenew = await request(app)
      .post(`/api/v1/owner/students/${missingStuId}/renew`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        durationOption: '1_MONTH',
        resolvedCurrentEndDate: resolvedDate,
        generateInvoice: true,
      });
    expect(resolvedRenew.status).toBe(201);
    expect(resolvedRenew.body.admission.startDate.slice(0, 10)).toBe(shiftDateIso(today, 11));
    expect(db.admissions.get(missingAdmId).endDate.toISOString().slice(0, 10)).toBe(resolvedDate);

    // 3) Consecutive advance renewal + overlap rejection + reload preview consistency!
    const existingAdvEnd = resolvedRenew.body.admission.endDate.slice(0, 10);
    const secondPreview = await request(app)
      .get(`/api/v1/owner/students/${missingStuId}/renewal-preview`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(secondPreview.status).toBe(200);
    expect(secondPreview.body.currentMembership.admissionId).toBe(missingAdmId);
    expect(secondPreview.body.scheduledRenewals).toHaveLength(1);
    expect(secondPreview.body.proposedPeriod.newStartDate).toBe(shiftDateIso(existingAdvEnd, 1));

    const overlapRes = await request(app)
      .post(`/api/v1/owner/students/${missingStuId}/renew`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        durationOption: '1_MONTH',
        newStartDate: shiftDateIso(today, 12),
      });
    expect(overlapRes.status).toBe(409);

    // 4) Expired membership continuous start mode option works explicitly when requested
    const expStuId = randomUUID();
    db.students.set(expStuId, { id: expStuId, tenantId: tenantA, fullName: 'Expired Choice', mobile: '9998880003', isActive: true });
    db.admissions.set(randomUUID(), {
      id: randomUUID(), tenantId: tenantA, studentId: expStuId, feeStructureId: feeMonthlyId, admissionNo: 'ADM-EX-1',
      status: 'ACTIVE', startDate: new Date(`${shiftDateIso(today, -35)}T00:00:00.000Z`), endDate: new Date(`${shiftDateIso(today, -5)}T00:00:00.000Z`), discountAmount: 0, createdAt: new Date(),
    });
    const expContPrev = await request(app)
      .get(`/api/v1/owner/students/${expStuId}/renewal-preview?expiredStartMode=CONTINUOUS_FROM_EXPIRY`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(expContPrev.status).toBe(200);
    expect(expContPrev.body.proposedPeriod.newStartDate).toBe(shiftDateIso(today, -4));
    expect(expContPrev.body.proposedPeriod.expiredStartMode).toBe('CONTINUOUS_FROM_EXPIRY');
  });

  it('maintains separate monthly billing invoices, per-invoice selective payment tracking, continuous 29 Dec -> 28 Jan -> 29 Jan -> 28 Feb -> 01 Mar dates, partial payments, and PDF receipts without double-counting', async () => {
    const monthlyMId = randomUUID();
    db.feeStructures.set(monthlyMId, {
      id: monthlyMId,
      tenantId: tenantA,
      name: 'Monthly-M',
      shiftId: shiftMorningId,
      seatId: null,
      durationType: 'MONTHLY',
      durationDays: null,
      baseAmount: 500,
      isActive: true,
    });

    const stuId = randomUUID();
    db.students.set(stuId, {
      id: stuId,
      tenantId: tenantA,
      fullName: 'Priya Singh',
      mobile: '9876500111',
      isActive: true,
    });

    const adm1Id = randomUUID();
    db.admissions.set(adm1Id, {
      id: adm1Id,
      tenantId: tenantA,
      studentId: stuId,
      feeStructureId: monthlyMId,
      admissionNo: 'ADM-2026-1001',
      status: 'ACTIVE',
      startDate: new Date('2026-12-29T00:00:00.000Z'),
      endDate: new Date('2027-01-28T00:00:00.000Z'),
      discountAmount: 0,
      createdAt: new Date('2026-12-29T00:00:00.000Z'),
    });
    const bk1Id = randomUUID();
    db.bookings.set(bk1Id, {
      id: bk1Id,
      tenantId: tenantA,
      seatId: seat3Id,
      shiftId: shiftMorningId,
      studentId: stuId,
      admissionId: adm1Id,
      status: 'BOOKED',
      startDate: new Date('2026-12-29T00:00:00.000Z'),
      endDate: new Date('2027-01-28T00:00:00.000Z'),
      createdAt: new Date('2026-12-29T00:00:00.000Z'),
    });

    // Invoice 1 for Current Membership (29 Dec 2026 – 28 Jan 2027), ₹500 UNPAID
    const inv1Id = randomUUID();
    db.invoices.set(inv1Id, {
      id: inv1Id,
      tenantId: tenantA,
      studentId: stuId,
      admissionId: adm1Id,
      invoiceNumber: 'INV-2026-1001',
      issueDate: new Date('2026-12-29T00:00:00.000Z'),
      dueDate: new Date('2026-12-29T00:00:00.000Z'),
      subtotal: 500,
      discountTotal: 0,
      lateFeeTotal: 0,
      extraCharges: 0,
      totalAmount: 500,
      paidAmount: 0,
      status: 'UNPAID',
      notes: 'Monthly-M (2026-12-29 to 2027-01-28)',
    });

    // Advance renewal preview: Current UNPAID, Upcoming starts 2027-01-29 -> 2027-02-28 (₹500)
    const prev1 = await request(app)
      .get(`/api/v1/owner/students/${stuId}/renewal-preview?durationOption=1_MONTH`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(prev1.status).toBe(200);
    expect(prev1.body.currentMembership).toMatchObject({
      planName: 'Monthly-M',
      startDate: '2026-12-29',
      endDate: '2027-01-28',
      feeAmount: 500,
      paidAmount: 0,
      pendingAmount: 500,
      paymentStatus: 'UNPAID',
      paidThroughDate: null,
    });
    expect(prev1.body.proposedPeriod).toMatchObject({
      newStartDate: '2027-01-29',
      newEndDate: '2027-02-28',
      inclusiveDays: 31,
    });
    expect(prev1.body.feeBreakdown).toMatchObject({
      renewalFee: 500,
      newRenewalAmount: 500,
      existingPendingBalance: 500,
      totalOutstandingAfterRenewal: 1000,
    });

    // Renew once -> generates separate Invoice 2 for 2027-01-29 to 2027-02-28
    const ren1 = await request(app)
      .post(`/api/v1/owner/students/${stuId}/renew`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        durationOption: '1_MONTH',
        seatId: seat3Id,
        shiftId: shiftMorningId,
        feeStructureId: monthlyMId,
        generateInvoice: true,
        idempotencyKey: `key-29dec-${randomUUID()}`,
      });
    expect(ren1.status).toBe(201);
    const inv2Id = ren1.body.invoice.id;
    expect(inv2Id).not.toBe(inv1Id);
    expect(ren1.body.invoice.totalAmount).toBe(500);
    expect(ren1.body.invoice.paidAmount).toBe(0);
    expect(ren1.body.invoice.status).toBe('UNPAID');
    expect(db.invoices.get(inv1Id).status).toBe('UNPAID');
    expect(db.invoices.get(inv1Id).totalAmount).toBe(500);

    // Consecutive 3rd renewal preview MUST begin on 2027-03-01, NOT 2027-01-29!
    const prev2 = await request(app)
      .get(`/api/v1/owner/students/${stuId}/renewal-preview?durationOption=1_MONTH`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(prev2.status).toBe(200);
    expect(prev2.body.proposedPeriod.newStartDate).toBe('2027-03-01');
    expect(prev2.body.proposedPeriod.newEndDate).toBe('2027-03-31');

    // Invoices & Receipts API shows BOTH separate monthly periods and exact ₹1,000 totals (no double counting!)
    const listBeforePay = await request(app)
      .get(`/api/v1/owner/invoices?studentId=${stuId}`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(listBeforePay.status).toBe(200);
    expect(listBeforePay.body.invoices).toHaveLength(2);
    expect(listBeforePay.body.summary).toEqual({
      totalBilled: 1000,
      totalCollected: 0,
      totalOutstanding: 1000,
    });
    const apiInv1 = listBeforePay.body.invoices.find((i: any) => i.id === inv1Id);
    const apiInv2 = listBeforePay.body.invoices.find((i: any) => i.id === inv2Id);
    expect(apiInv1).toMatchObject({
      membershipPlan: 'Monthly-M',
      billingPeriodStart: '2026-12-29',
      billingPeriodEnd: '2027-01-28',
      totalAmount: 500,
      paidAmount: 0,
      balanceDue: 500,
    });
    expect(apiInv2).toMatchObject({
      membershipPlan: 'Monthly-M',
      billingPeriodStart: '2027-01-29',
      billingPeriodEnd: '2027-02-28',
      totalAmount: 500,
      paidAmount: 0,
      balanceDue: 500,
    });

    // Collect ₹500 ONLY against Invoice 2 -> Invoice 2 becomes PAID, Invoice 1 stays UNPAID, Total Outstanding = ₹500!
    const payInv2 = await request(app)
      .post('/api/v1/owner/payments')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ invoiceId: inv2Id, amount: 500, method: 'UPI', referenceNo: 'TXN-INV2' });
    expect(payInv2.status).toBe(201);
    expect(payInv2.body.invoice.status).toBe('PAID');
    expect(payInv2.body.invoice.paidAmount).toBe(500);
    expect(db.invoices.get(inv1Id).status).toBe('UNPAID');
    expect(db.invoices.get(inv1Id).paidAmount).toBe(0);

    // Partial payment ₹200 against Invoice 1 -> PARTIAL (₹300 pending), Total Collected ₹700, Total Outstanding ₹300
    const payInv1Partial = await request(app)
      .post('/api/v1/owner/payments')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ invoiceId: inv1Id, amount: 200, method: 'CASH' });
    expect(payInv1Partial.status).toBe(201);
    expect(payInv1Partial.body.invoice.status).toBe('PARTIAL');

    const listAfterPays = await request(app)
      .get(`/api/v1/owner/invoices?studentId=${stuId}`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(listAfterPays.status).toBe(200);
    expect(listAfterPays.body.summary).toEqual({
      totalBilled: 1000,
      totalCollected: 700,
      totalOutstanding: 300,
    });

    // Current membership is STILL active, yet preview MUST report PARTIAL and NEVER claim Paid Through!
    const prevPartial = await request(app)
      .get(`/api/v1/owner/students/${stuId}/renewal-preview`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(prevPartial.status).toBe(200);
    expect(prevPartial.body.currentMembership.paymentStatus).toBe('PARTIAL');
    expect(prevPartial.body.currentMembership.paidAmount).toBe(200);
    expect(prevPartial.body.currentMembership.pendingAmount).toBe(300);
    expect(prevPartial.body.currentMembership.paidThroughDate).toBeNull();

    // Invoice PDF and Receipt PDF still generate cleanly with billing period metadata!
    const invPdf = await request(app)
      .get(`/api/v1/owner/invoices/${inv2Id}/pdf`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(invPdf.status).toBe(200);
    expect(invPdf.headers['content-type']).toContain('application/pdf');

    const rcpId = payInv2.body.receipt.id;
    const rcpPdf = await request(app)
      .get(`/api/v1/owner/receipts/${rcpId}/pdf`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(rcpPdf.status).toBe(200);
    expect(rcpPdf.headers['content-type']).toContain('application/pdf');
  });
});
