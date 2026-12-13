import crypto, { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { signAccessToken } from '../modules/auth/tokens.js';
import { WhatsappBroadcastScheduler } from '../modules/broadcast/broadcastScheduler.service.js';
import type { WhatsappTransport } from '../modules/whatsapp/whatsapp.service.js';

const testEnv = loadEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  MAIN_SAAS_DOMAIN: 'library.masterdesk.in',
  TRUST_PROXY_HOPS: '1',
  JWT_ACCESS_SECRET: 'test-jwt-secret-with-at-least-32-characters-12345',
  WHATSAPP_APP_SECRET: 'wa-test-secret-12345',
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: 'wa-verify-token-999',
});

function createInMemoryBroadcastPrisma() {
  const tenants = new Map<string, any>();
  const users = new Map<string, any>();
  const sessions = new Map<string, any>();
  const librarySettings = new Map<string, any>();
  const websiteSettings = new Map<string, any>();
  const websiteAnnouncements = new Map<string, any>();
  const shifts = new Map<string, any>();
  const students = new Map<string, any>();
  const admissions = new Map<string, any>();
  const bookings = new Map<string, any>();
  const feeStructures = new Map<string, any>();
  const whatsappLogs = new Map<string, any>();
  const notifications = new Map<string, any>();
  const broadcasts = new Map<string, any>();
  const broadcastRecipients = new Map<string, any>();
  const auditLogs: any[] = [];

  const matchesWhere = (row: any, where: any = {}) => {
    for (const [k, v] of Object.entries(where)) {
      if (v === undefined) continue;
      if (v && typeof v === 'object' && 'in' in v) {
        if (!(v as any).in.includes(row[k])) return false;
      } else if (v === null) {
        if (row[k] !== null && row[k] !== undefined) return false;
      } else if (row[k] !== v) {
        return false;
      }
    }
    return true;
  };

  const tx: any = {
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
      update: async ({ where, data }: any) => {
        const current = [...librarySettings.values()].find((s) => s.tenantId === where.tenantId);
        const updated = { ...current, ...data, updatedAt: new Date() };
        librarySettings.set(updated.id, updated);
        return updated;
      },
    },
    websiteSetting: {
      findFirst: async ({ where }: any) =>
        [...websiteSettings.values()].find((s) => s.tenantId === where.tenantId) ?? null,
    },
    websiteAnnouncement: {
      findMany: async ({ where }: any) =>
        [...websiteAnnouncements.values()].filter((a) => matchesWhere(a, where)),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        websiteAnnouncements.set(record.id, record);
        return record;
      },
    },
    shift: {
      findMany: async ({ where }: any) =>
        [...shifts.values()]
          .filter((s) => matchesWhere(s, where))
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    },
    student: {
      findFirst: async ({ where }: any) =>
        [...students.values()].find((s) => matchesWhere(s, where)) ?? null,
      findMany: async ({ where }: any) =>
        [...students.values()].filter((s) => matchesWhere(s, where)),
    },
    booking: {
      findMany: async ({ where }: any) =>
        [...bookings.values()].filter((b) => matchesWhere(b, where)),
    },
    admission: {
      findMany: async ({ where }: any) =>
        [...admissions.values()]
          .filter((a) => matchesWhere(a, where))
          .map((a) => ({
            ...a,
            feeStructure: a.feeStructureId ? feeStructures.get(a.feeStructureId) ?? null : null,
          })),
    },
    whatsappLog: {
      findFirst: async ({ where }: any) =>
        [...whatsappLogs.values()].find((l) => matchesWhere(l, where)) ?? null,
      findMany: async ({ where }: any) =>
        [...whatsappLogs.values()].filter((l) => matchesWhere(l, where)),
      create: async ({ data }: any) => {
        const record = {
          id: randomUUID(),
          wamid: null,
          errorMessage: null,
          sentAt: null,
          deliveredAt: null,
          readAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        whatsappLogs.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...whatsappLogs.get(where.id), ...data, updatedAt: new Date() };
        whatsappLogs.set(where.id, updated);
        return updated;
      },
    },
    whatsappBroadcast: {
      findFirst: async ({ where, include }: any) => {
        const b = [...broadcasts.values()].find((item) => matchesWhere(item, where));
        if (!b) return null;
        return {
          ...b,
          ...(include?.recipients
            ? {
                recipients: [...broadcastRecipients.values()]
                  .filter((r) => r.broadcastId === b.id)
                  .sort((x, y) => x.studentName.localeCompare(y.studentName)),
              }
            : {}),
        };
      },
      findMany: async ({ where, include }: any = {}) =>
        [...broadcasts.values()]
          .filter((item) => matchesWhere(item, where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .map((b) => ({
            ...b,
            ...(include?.recipients
              ? {
                  recipients: [...broadcastRecipients.values()]
                    .filter((r) => r.broadcastId === b.id)
                    .sort((x, y) => x.studentName.localeCompare(y.studentName)),
                }
              : {}),
          })),
      create: async ({ data }: any) => {
        const record = {
          id: data.id ?? randomUUID(),
          sentCount: 0,
          deliveredCount: 0,
          readCount: 0,
          failedCount: 0,
          manualOpenedCount: 0,
          publishToWebsite: false,
          websiteAnnouncementId: null,
          startedAt: null,
          completedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        broadcasts.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const current = broadcasts.get(where.id);
        const updated = { ...current, ...data, updatedAt: new Date() };
        broadcasts.set(where.id, updated);
        return updated;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const [id, b] of broadcasts.entries()) {
          if (!matchesWhere(b, where)) continue;
          broadcasts.set(id, { ...b, ...data, updatedAt: new Date() });
          count += 1;
        }
        return { count };
      },
      delete: async ({ where }: any) => {
        broadcasts.delete(where.id);
      },
    },
    whatsappBroadcastRecipient: {
      findFirst: async ({ where }: any) =>
        [...broadcastRecipients.values()].find((r) => matchesWhere(r, where)) ?? null,
      findMany: async ({ where }: any) =>
        [...broadcastRecipients.values()].filter((r) => matchesWhere(r, where)),
      create: async ({ data }: any) => {
        const record = {
          id: data.id ?? randomUUID(),
          whatsappLogId: null,
          wamid: null,
          errorMessage: null,
          openedAt: null,
          sentAt: null,
          deliveredAt: null,
          readAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        broadcastRecipients.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const current = broadcastRecipients.get(where.id);
        const updated = { ...current, ...data, updatedAt: new Date() };
        broadcastRecipients.set(where.id, updated);
        return updated;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const [id, r] of broadcastRecipients.entries()) {
          if (!matchesWhere(r, where)) continue;
          const next = { ...r };
          for (const [k, v] of Object.entries(data)) {
            if (v && typeof v === 'object' && 'increment' in v) {
              next[k] = (next[k] ?? 0) + (v as any).increment;
            } else {
              next[k] = v;
            }
          }
          next.updatedAt = new Date();
          broadcastRecipients.set(id, next);
          count += 1;
        }
        return { count };
      },
    },
    notification: {
      findFirst: async ({ where }: any) =>
        [...notifications.values()].find((n) => matchesWhere(n, where)) ?? null,
      findMany: async ({ where }: any) =>
        [...notifications.values()].filter((n) => matchesWhere(n, where)),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), isRead: false, createdAt: new Date(), updatedAt: new Date(), ...data };
        notifications.set(record.id, record);
        return record;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const [id, n] of notifications.entries()) {
          if (!matchesWhere(n, where)) continue;
          notifications.set(id, { ...n, ...data, updatedAt: new Date() });
          count += 1;
        }
        return { count };
      },
    },
    auditLog: {
      findMany: async ({ where }: any) => auditLogs.filter((l) => matchesWhere(l, where)),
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
    sessions,
    librarySettings,
    websiteSettings,
    websiteAnnouncements,
    shifts,
    students,
    admissions,
    bookings,
    feeStructures,
    whatsappLogs,
    notifications,
    broadcasts,
    broadcastRecipients,
    auditLogs,
  };
}

describe('WhatsApp Broadcast & Shift-Wise Student Announcements', () => {
  let db: ReturnType<typeof createInMemoryBroadcastPrisma>;
  let waTransport: WhatsappTransport;
  let app: ReturnType<typeof createApp>;
  let ownerToken: string;
  let ownerBToken: string;
  let adminToken: string;
  let inspectionToken: string;

  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const shiftMorning = randomUUID();
  const shiftAfternoon = randomUUID();
  const shiftEvening = randomUUID();
  const shiftNightOvernight = randomUUID();
  const shiftFullDay = randomUUID();
  const shiftTenantB = randomUUID();

  beforeEach(async () => {
    db = createInMemoryBroadcastPrisma();
    let msgSeq = 0;
    waTransport = {
      sendTemplateMessage: vi.fn(async () => {
        msgSeq += 1;
        return { success: true, wamid: `wamid.bc.${msgSeq}` };
      }),
    };
    app = createApp(testEnv, db.prisma, undefined, undefined, waTransport);

    db.tenants.set(tenantA, {
      id: tenantA,
      name: 'Apex Study Library',
      subdomainSlug: 'apex',
      status: 'ACTIVE',
    });
    db.tenants.set(tenantB, {
      id: tenantB,
      name: 'Other Library',
      subdomainSlug: 'other',
      status: 'ACTIVE',
    });

    const settingAId = randomUUID();
    db.librarySettings.set(settingAId, {
      id: settingAId,
      tenantId: tenantA,
      libraryDisplayName: 'Apex Study Library',
      contactNumber: '+91 9876500001',
      whatsappManualNumber: '+91 9876500001',
      whatsappReminderMode: 'MANUAL',
      whatsappEnabled: false,
      whatsappPhoneId: null,
      whatsappBroadcastAutoEnabled: false,
      whatsappBroadcastTemplateName: 'library_announcement',
      whatsappBroadcastTemplateApproved: false,
      timezone: 'Asia/Kolkata',
    });
    const settingBId = randomUUID();
    db.librarySettings.set(settingBId, {
      id: settingBId,
      tenantId: tenantB,
      libraryDisplayName: 'Other Library',
      whatsappReminderMode: 'MANUAL',
    });
    db.websiteSettings.set(randomUUID(), {
      id: randomUUID(),
      tenantId: tenantA,
      isPublished: true,
    });

    // Dynamic shifts (Morning, Afternoon, Evening, Overnight Night, Full Day)
    db.shifts.set(shiftMorning, {
      id: shiftMorning,
      tenantId: tenantA,
      name: 'Morning',
      shortLabel: 'M',
      startTime: '06:00',
      endTime: '12:00',
      isOvernight: false,
      isActive: true,
      sortOrder: 1,
    });
    db.shifts.set(shiftAfternoon, {
      id: shiftAfternoon,
      tenantId: tenantA,
      name: 'Afternoon',
      shortLabel: 'A',
      startTime: '12:00',
      endTime: '18:00',
      isOvernight: false,
      isActive: true,
      sortOrder: 2,
    });
    db.shifts.set(shiftEvening, {
      id: shiftEvening,
      tenantId: tenantA,
      name: 'Evening',
      shortLabel: 'E',
      startTime: '18:00',
      endTime: '22:00',
      isOvernight: false,
      isActive: true,
      sortOrder: 3,
    });
    db.shifts.set(shiftNightOvernight, {
      id: shiftNightOvernight,
      tenantId: tenantA,
      name: 'Night Study',
      shortLabel: 'N',
      startTime: '22:00',
      endTime: '05:00',
      isOvernight: true,
      isActive: true,
      sortOrder: 4,
    });
    db.shifts.set(shiftFullDay, {
      id: shiftFullDay,
      tenantId: tenantA,
      name: 'Full Day',
      shortLabel: 'F',
      startTime: '06:00',
      endTime: '22:00',
      isOvernight: false,
      isActive: true,
      sortOrder: 5,
    });
    db.shifts.set(shiftTenantB, {
      id: shiftTenantB,
      tenantId: tenantB,
      name: 'Tenant B Shift',
      shortLabel: 'B',
      startTime: '07:00',
      endTime: '11:00',
      isOvernight: false,
      isActive: true,
      sortOrder: 1,
    });

    // Students & Admissions in Tenant A:
    const stMorning = randomUUID(); // 1. Morning + Afternoon multi-shift active student
    const stNight = randomUUID(); // 2. Overnight Night shift active student
    const stFullDay = randomUUID(); // 3. Dedicated Full-Day shift active student
    const stExpired = randomUUID(); // 4. Expired admission (excluded)
    const stOptOut = randomUUID(); // 5. Opted out student (excluded)
    const stInvalidPhone = randomUUID(); // 6. Invalid mobile (excluded)
    const stInactive = randomUUID(); // 7. Deleted/inactive student (excluded)
    const stTenantB = randomUUID(); // Tenant B student

    db.students.set(stMorning, {
      id: stMorning,
      tenantId: tenantA,
      fullName: 'Aarav MorningMulti',
      mobile: '9876543210',
      whatsappOptIn: true,
      isActive: true,
    });
    db.students.set(stNight, {
      id: stNight,
      tenantId: tenantA,
      fullName: 'Priya NightShift',
      mobile: '9876543211',
      whatsappOptIn: true,
      isActive: true,
    });
    db.students.set(stFullDay, {
      id: stFullDay,
      tenantId: tenantA,
      fullName: 'Karan FullDay',
      mobile: '9876543212',
      whatsappOptIn: true,
      isActive: true,
    });
    db.students.set(stExpired, {
      id: stExpired,
      tenantId: tenantA,
      fullName: 'Expired Student',
      mobile: '9876543213',
      whatsappOptIn: true,
      isActive: true,
    });
    db.students.set(stOptOut, {
      id: stOptOut,
      tenantId: tenantA,
      fullName: 'OptOut Student',
      mobile: '9876543214',
      whatsappOptIn: false,
      isActive: true,
    });
    db.students.set(stInvalidPhone, {
      id: stInvalidPhone,
      tenantId: tenantA,
      fullName: 'Bad Phone Student',
      mobile: '123',
      whatsappOptIn: true,
      isActive: true,
    });
    db.students.set(stInactive, {
      id: stInactive,
      tenantId: tenantA,
      fullName: 'Inactive Student',
      mobile: '9876543215',
      whatsappOptIn: true,
      isActive: false,
    });
    db.students.set(stTenantB, {
      id: stTenantB,
      tenantId: tenantB,
      fullName: 'Tenant B Student',
      mobile: '9111111111',
      whatsappOptIn: true,
      isActive: true,
    });

    const futureDate = new Date(Date.now() + 30 * 86_400_000);
    const pastDate = new Date(Date.now() - 5 * 86_400_000);

    for (const sid of [stMorning, stNight, stFullDay, stOptOut, stInvalidPhone]) {
      db.admissions.set(randomUUID(), {
        id: randomUUID(),
        tenantId: tenantA,
        studentId: sid,
        status: 'ACTIVE',
        endDate: futureDate,
        createdAt: new Date(),
      });
    }
    db.admissions.set(randomUUID(), {
      id: randomUUID(),
      tenantId: tenantA,
      studentId: stExpired,
      status: 'ACTIVE',
      endDate: pastDate,
      createdAt: new Date(),
    });

    // Bookings: stMorning holds BOTH Morning & Afternoon (tests deduplication + Full-Day multi-shift!)
    db.bookings.set(randomUUID(), {
      id: randomUUID(),
      tenantId: tenantA,
      studentId: stMorning,
      shiftId: shiftMorning,
      status: 'BOOKED',
      reservedUntil: null,
      endDate: futureDate,
    });
    db.bookings.set(randomUUID(), {
      id: randomUUID(),
      tenantId: tenantA,
      studentId: stMorning,
      shiftId: shiftAfternoon,
      status: 'BOOKED',
      reservedUntil: null,
      endDate: futureDate,
    });
    db.bookings.set(randomUUID(), {
      id: randomUUID(),
      tenantId: tenantA,
      studentId: stNight,
      shiftId: shiftNightOvernight,
      status: 'BOOKED',
      reservedUntil: null,
      endDate: futureDate,
    });
    db.bookings.set(randomUUID(), {
      id: randomUUID(),
      tenantId: tenantA,
      studentId: stFullDay,
      shiftId: shiftFullDay,
      status: 'BOOKED',
      reservedUntil: null,
      endDate: futureDate,
    });
    db.bookings.set(randomUUID(), {
      id: randomUUID(),
      tenantId: tenantA,
      studentId: stExpired,
      shiftId: shiftMorning,
      status: 'BOOKED',
      reservedUntil: null,
      endDate: futureDate,
    });

    // Users & sessions
    const ownerId = randomUUID();
    const ownerBId = randomUUID();
    const adminId = randomUUID();
    db.users.set(ownerId, { id: ownerId, tenantId: tenantA, role: 'LIBRARY_OWNER', isActive: true });
    db.users.set(ownerBId, { id: ownerBId, tenantId: tenantB, role: 'LIBRARY_OWNER', isActive: true });
    db.users.set(adminId, { id: adminId, tenantId: null, role: 'SUPREME_ADMIN', isActive: true });

    const sidA = randomUUID();
    const sidB = randomUUID();
    const sidAdmin = randomUUID();
    for (const [sid, uid] of [
      [sidA, ownerId],
      [sidB, ownerBId],
      [sidAdmin, adminId],
    ] as const) {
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

    ownerToken = await signAccessToken({ sub: ownerId, role: 'LIBRARY_OWNER', tenantId: tenantA, sid: sidA }, testEnv);
    ownerBToken = await signAccessToken({ sub: ownerBId, role: 'LIBRARY_OWNER', tenantId: tenantB, sid: sidB }, testEnv);
    adminToken = await signAccessToken({ sub: adminId, role: 'SUPREME_ADMIN', tenantId: null, sid: sidAdmin }, testEnv);
    inspectionToken = await signAccessToken(
      {
        sub: adminId,
        role: 'SUPREME_ADMIN',
        tenantId: null,
        sid: sidAdmin,
        inspectingTenantId: tenantA,
        readOnly: true,
      },
      testEnv,
    );
  });

  it('resolves All Active, Multiple Shifts (with deduplication), Full-Day, Overnight shifts, and exclusions accurately', async () => {
    // 1. ALL_ACTIVE: 7 students in Tenant A total (Tenant B isolated out); 3 eligible, 4 excluded
    const allRes = await request(app)
      .post('/api/v1/owner/broadcasts/preview')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ audienceMode: 'ALL_ACTIVE', targetShiftIds: [] });

    expect(allRes.status).toBe(200);
    expect(allRes.body.totalMatched).toBe(7);
    expect(allRes.body.eligibleCount).toBe(3);
    expect(allRes.body.excludedCount).toBe(4);
    expect(allRes.body.exclusionBreakdown).toEqual({
      INACTIVE_STUDENT: 1,
      INACTIVE_ADMISSION: 0,
      EXPIRED_MEMBERSHIP: 1,
      INVALID_PHONE: 1,
      OPTED_OUT: 1,
    });
    expect(allRes.body.eligibleRecipients.map((r: any) => r.studentName)).not.toContain('Tenant B Student');

    // 2. Multiple selected shifts (Morning + Afternoon): stMorning holds both -> deduplicated to 1 eligible! stExpired excluded.
    const multiShiftRes = await request(app)
      .post('/api/v1/owner/broadcasts/preview')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ audienceMode: 'SELECTED_SHIFTS', targetShiftIds: [shiftMorning, shiftAfternoon] });
    expect(multiShiftRes.status).toBe(200);
    expect(multiShiftRes.body.totalMatched).toBe(2);
    expect(multiShiftRes.body.eligibleCount).toBe(1);
    expect(multiShiftRes.body.excludedCount).toBe(1);
    expect(multiShiftRes.body.eligibleRecipients[0].studentName).toBe('Aarav MorningMulti');
    expect(multiShiftRes.body.eligibleRecipients[0].shiftSummary).toContain('Morning');
    expect(multiShiftRes.body.eligibleRecipients[0].shiftSummary).toContain('Afternoon');

    // 3. Overnight Night shift
    const nightRes = await request(app)
      .post('/api/v1/owner/broadcasts/preview')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ audienceMode: 'SELECTED_SHIFTS', targetShiftIds: [shiftNightOvernight] });
    expect(nightRes.status).toBe(200);
    expect(nightRes.body.eligibleRecipients.map((r: any) => r.studentName)).toEqual(['Priya NightShift']);

    // 4. Full-Day: includes dedicated Full Day shift (Karan FullDay) AND >=10h multi-shift (Aarav MorningMulti)
    const fullDayRes = await request(app)
      .post('/api/v1/owner/broadcasts/preview')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ audienceMode: 'FULL_DAY', targetShiftIds: [] });
    expect(fullDayRes.status).toBe(200);
    expect(fullDayRes.body.eligibleCount).toBe(2);
    expect(fullDayRes.body.eligibleRecipients.map((r: any) => r.studentName).sort()).toEqual([
      'Aarav MorningMulti',
      'Karan FullDay',
    ]);

    // 5. Cross-tenant shift rejected cleanly
    const crossShiftRes = await request(app)
      .post('/api/v1/owner/broadcasts/preview')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ audienceMode: 'SELECTED_SHIFTS', targetShiftIds: [shiftTenantB] });
    expect(crossShiftRes.status).toBe(404);
  });

  it('supports Draft CRUD, Manual Mode link tracking without false DELIVERED, and optional Website Announcement publishing', async () => {
    // Save draft with Hindi + English text
    const draftRes = await request(app)
      .post('/api/v1/owner/broadcasts/drafts')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'Holiday Notice / अवकाश सूचना',
        message: 'Hello {{student_name}}, कल {{library_name}} बंद रहेगा। Contact: {{library_contact}}',
        audienceMode: 'SELECTED_SHIFTS',
        targetShiftIds: [shiftNightOvernight],
        publishToWebsite: false,
      });
    expect(draftRes.status).toBe(201);
    const draftId = draftRes.body.broadcast.id as string;
    expect(draftRes.body.broadcast.status).toBe('DRAFT');

    // Update draft & confirm send in Manual Mode with Also Publish on Website = true
    const patchDraft = await request(app)
      .patch(`/api/v1/owner/broadcasts/drafts/${draftId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'Emergency Closure',
        message: 'Hello {{student_name}}, {{library_name}} is closed today. {{library_contact}}',
        audienceMode: 'SELECTED_SHIFTS',
        targetShiftIds: [shiftNightOvernight],
        publishToWebsite: true,
      });
    expect(patchDraft.status).toBe(200);

    // Confirm broadcast -> prepares Manual recipient queue, never calls Cloud API, and publishes on Website
    const sendRes = await request(app)
      .post('/api/v1/owner/broadcasts/send')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        draftId,
        title: 'Emergency Closure',
        message: 'Hello {{student_name}}, {{library_name}} is closed today. {{library_contact}}',
        audienceMode: 'SELECTED_SHIFTS',
        targetShiftIds: [shiftNightOvernight],
        publishToWebsite: true,
        confirmed: true,
        idempotencyKey: 'manual-bc-idemp-1',
      });
    expect(sendRes.status).toBe(201);
    expect(waTransport.sendTemplateMessage).not.toHaveBeenCalled();
    expect(sendRes.body.broadcast.status).toBe('PENDING');
    expect(sendRes.body.broadcast.recipients).toHaveLength(1);
    expect(sendRes.body.broadcast.websiteAnnouncementId).toBeTruthy();
    expect(db.websiteAnnouncements.size).toBe(1);

    const recId = sendRes.body.broadcast.recipients[0].id as string;
    const openRes = await request(app)
      .post(`/api/v1/owner/broadcasts/${draftId}/recipients/${recId}/manual-opened`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(openRes.status).toBe(200);
    expect(openRes.body.recipient.status).toBe('MANUALLY_OPENED');
    expect(openRes.body.broadcast.manualOpenedCount).toBe(1);
    expect(openRes.body.broadcast.status).toBe('COMPLETED');

    const logRow = [...db.whatsappLogs.values()][0];
    expect(logRow.status).toBe('QUEUED');
    expect(logRow.channelStatus).toBe('MANUALLY_OPENED');

    // Separate draft can be deleted; active/completed broadcast cannot
    const tempDraft = await request(app)
      .post('/api/v1/owner/broadcasts/drafts')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'Temp Draft',
        message: 'Hello {{student_name}}, short draft message from {{library_name}}.',
        audienceMode: 'ALL_ACTIVE',
      });
    const delDraft = await request(app)
      .delete(`/api/v1/owner/broadcasts/drafts/${tempDraft.body.broadcast.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(delDraft.status).toBe(200);

    const delCompleted = await request(app)
      .delete(`/api/v1/owner/broadcasts/drafts/${draftId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(delCompleted.status).toBe(409);

    // Read-only Supreme Admin inspection cannot mutate drafts or send
    const roRes = await request(app)
      .post('/api/v1/owner/broadcasts/drafts')
      .set('Authorization', `Bearer ${inspectionToken}`)
      .send({
        title: 'Blocked Draft',
        message: 'Hello {{student_name}}, blocked during inspection {{library_name}}.',
        audienceMode: 'ALL_ACTIVE',
      });
    expect(roRes.status).toBe(403);
  });

  it('enforces Super Admin authorization in Automatic Mode, dispatches with retries/webhook tracking, avoids duplicates, and isolates tenants', async () => {
    // Owner cannot escalate authorization fields
    const escRes = await request(app)
      .post('/api/v1/owner/broadcasts/send')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'Privilege Escalation',
        message: 'Hello {{student_name}}, {{library_name}} emergency notice.',
        audienceMode: 'ALL_ACTIVE',
        whatsappBroadcastAutoEnabled: true,
        confirmed: true,
      });
    expect(escRes.status).toBe(403);

    // Super Admin switches Tenant A to AUTOMATIC without Broadcast authorization -> still blocked (400)!
    const switchAutoRes = await request(app)
      .patch(`/api/v1/admin/libraries/${tenantA}/whatsapp`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        whatsappReminderMode: 'AUTOMATIC',
        whatsappEnabled: true,
        whatsappPhoneId: 'wa-phone-1',
      });
    expect(switchAutoRes.status).toBe(200);

    const unauthAutoSend = await request(app)
      .post('/api/v1/owner/broadcasts/send')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'Unauthorized Auto',
        message: 'Hello {{student_name}}, {{library_name}} notice today.',
        audienceMode: 'ALL_ACTIVE',
        confirmed: true,
      });
    expect(unauthAutoSend.status).toBe(400);

    // Super Admin authorizes & approves Broadcast template
    const authBroadcastRes = await request(app)
      .patch(`/api/v1/admin/libraries/${tenantA}/whatsapp`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        whatsappReminderMode: 'AUTOMATIC',
        whatsappEnabled: true,
        whatsappPhoneId: 'wa-phone-1',
        whatsappBroadcastAutoEnabled: true,
        whatsappBroadcastTemplateName: 'library_announcement_v1',
        whatsappBroadcastTemplateApproved: true,
      });
    expect(authBroadcastRes.status).toBe(200);

    // Fail the 2nd recipient first, then succeed on retry
    let callCount = 0;
    (waTransport.sendTemplateMessage as any).mockImplementation(async () => {
      callCount += 1;
      if (callCount === 2) {
        return { success: false, errorMessage: 'Temporary Meta rate limit' };
      }
      return { success: true, wamid: `wamid.auto.${callCount}` };
    });

    const autoSend = await request(app)
      .post('/api/v1/owner/broadcasts/send')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'Holiday Announcement',
        message: 'Hello {{student_name}}, {{library_name}} will remain closed tomorrow.',
        audienceMode: 'ALL_ACTIVE',
        publishToWebsite: false,
        confirmed: true,
        idempotencyKey: 'auto-bc-idemp-1',
      });

    expect(autoSend.status).toBe(201);
    const broadcastId = autoSend.body.broadcast.id as string;
    expect(autoSend.body.broadcast.status).toBe('PARTIALLY_FAILED');
    expect(autoSend.body.broadcast.sentCount).toBe(2);
    expect(autoSend.body.broadcast.failedCount).toBe(1);
    expect(callCount).toBe(3);

    // Duplicate retry with same idempotencyKey returns existing broadcast without re-sending
    const dupSend = await request(app)
      .post('/api/v1/owner/broadcasts/send')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'Holiday Announcement',
        message: 'Hello {{student_name}}, {{library_name}} will remain closed tomorrow.',
        audienceMode: 'ALL_ACTIVE',
        publishToWebsite: false,
        confirmed: true,
        idempotencyKey: 'auto-bc-idemp-1',
      });
    expect(dupSend.status).toBe(200);
    expect(dupSend.body.idempotent).toBe(true);
    expect(callCount).toBe(3);

    // Retry failed recipient -> sends ONLY to the 1 failed recipient, never re-sending to the 2 SENT ones!
    const retryRes = await request(app)
      .post(`/api/v1/owner/broadcasts/${broadcastId}/retry`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.retriedCount).toBe(1);
    expect(callCount).toBe(4);
    expect(retryRes.body.broadcast.status).toBe('COMPLETED');
    expect(retryRes.body.broadcast.sentCount).toBe(3);
    expect(retryRes.body.broadcast.failedCount).toBe(0);

    // Background scheduler tick on already-COMPLETED broadcast does nothing
    const scheduler = new WhatsappBroadcastScheduler(testEnv, db.prisma, undefined, waTransport, 0);
    const schedRes = await scheduler.runOnce();
    expect(schedRes.messagesProcessed).toBe(0);

    // Meta Webhook marks wamid.auto.1 as DELIVERED and increments broadcast deliveredCount
    const webhookBody = {
      entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.auto.1', status: 'delivered' }] } }] }],
    };
    const sig =
      'sha256=' +
      crypto
        .createHmac('sha256', testEnv.WHATSAPP_APP_SECRET!)
        .update(Buffer.from(JSON.stringify(webhookBody)))
        .digest('hex');

    const whRes = await request(app)
      .post('/api/v1/webhooks/whatsapp')
      .set('x-hub-signature-256', sig)
      .send(webhookBody);
    expect(whRes.status).toBe(200);
    expect(db.broadcasts.get(broadcastId).deliveredCount).toBe(1);

    // Cross-tenant Owner B cannot read, retry, or cancel Tenant A's broadcast
    const crossGet = await request(app)
      .get(`/api/v1/owner/broadcasts/${broadcastId}`)
      .set('Authorization', `Bearer ${ownerBToken}`);
    expect(crossGet.status).toBe(404);
  });
});
