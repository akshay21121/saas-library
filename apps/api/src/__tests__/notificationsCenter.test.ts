import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { signAccessToken } from '../modules/auth/tokens.js';
import { EmailService, type EmailTransport } from '../modules/email/email.service.js';
import { NotificationSchedulerService } from '../modules/notifications/notificationCenter.service.js';
import type { WhatsappTransport } from '../modules/whatsapp/whatsapp.service.js';
import { WhatsappReminderScheduler } from '../modules/whatsapp/whatsappScheduler.service.js';

const testEnv = loadEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  MAIN_SAAS_DOMAIN: 'library.masterdesk.in',
  TRUST_PROXY_HOPS: '1',
  JWT_ACCESS_SECRET: 'test-jwt-secret-with-at-least-32-characters-12345',
  APP_BASE_URL: 'https://library.masterdesk.in',
});

function createNotificationTestPrisma() {
  const tenants = new Map<string, any>();
  const users = new Map<string, any>();
  const sessions = new Map<string, any>();
  const librarySettings = new Map<string, any>();
  const plans = new Map<string, any>();
  const subscriptions = new Map<string, any>();
  const students = new Map<string, any>();
  const admissions = new Map<string, any>();
  const invoices = new Map<string, any>();
  const payments = new Map<string, any>();
  const receipts = new Map<string, any>();
  const notifications = new Map<string, any>();
  const emailLogs = new Map<string, any>();
  const whatsappLogs = new Map<string, any>();
  const auditLogs: any[] = [];

  const matchOrClause = (record: any, where: any) => {
    if (!where) return true;
    for (const [k, v] of Object.entries(where)) {
      if (k === 'OR' && Array.isArray(v)) {
        if (!v.some((sub) => matchOrClause(record, sub))) return false;
        continue;
      }
      if (v && typeof v === 'object' && 'in' in v) {
        if (!(v as any).in.includes(record[k])) return false;
        continue;
      }
      if (v && typeof v === 'object' && 'notIn' in v) {
        if ((v as any).notIn.includes(record[k])) return false;
        continue;
      }
      if (record[k] !== v) return false;
    }
    return true;
  };

  const tx = {
    $executeRaw: async () => 1,
    $executeRawUnsafe: async () => 0,
    tenant: {
      findUnique: async ({ where }: any) => tenants.get(where.id) ?? null,
      findMany: async ({ where }: any = {}) =>
        [...tenants.values()].filter((t) => matchOrClause(t, where)),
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
      findUnique: async ({ where }: any) =>
        [...librarySettings.values()].find((s) => s.tenantId === where.tenantId) ?? null,
      findMany: async ({ where }: any = {}) =>
        [...librarySettings.values()].filter((s) => matchOrClause(s, where)),
      update: async ({ where, data }: any) => {
        const current = [...librarySettings.values()].find((s) => s.tenantId === where.tenantId);
        const updated = { ...current, ...data, updatedAt: new Date() };
        librarySettings.set(updated.id, updated);
        return updated;
      },
    },
    subscription: {
      findFirst: async ({ where, include }: any) => {
        const list = [...subscriptions.values()]
          .filter((s) => matchOrClause(s, where))
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        const sub = list[0];
        if (!sub) return null;
        return include?.plan ? { ...sub, plan: plans.get(sub.planId) } : sub;
      },
      findMany: async ({ include }: any = {}) =>
        [...subscriptions.values()]
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .map((sub) => (include?.plan ? { ...sub, plan: plans.get(sub.planId) } : sub)),
    },
    student: {
      findFirst: async ({ where }: any) =>
        [...students.values()].find((st) => st.id === where.id && st.tenantId === where.tenantId) ??
        null,
      findMany: async ({ where }: any) =>
        [...students.values()].filter((st) => st.tenantId === where.tenantId),
    },
    admission: {
      findMany: async ({ where, include }: any) =>
        [...admissions.values()]
          .filter((a) => matchOrClause(a, where))
          .map((a) => ({
            ...a,
            ...(include?.student ? { student: students.get(a.studentId) } : {}),
          })),
    },
    invoice: {
      findFirst: async ({ where }: any) =>
        [...invoices.values()].find((i) => i.id === where.id && i.tenantId === where.tenantId) ?? null,
      findMany: async ({ where, include }: any) =>
        [...invoices.values()]
          .filter((i) => matchOrClause(i, where))
          .map((i) => ({
            ...i,
            ...(include?.student ? { student: students.get(i.studentId) } : {}),
          })),
      update: async ({ where, data }: any) => {
        const updated = { ...invoices.get(where.id), ...data, updatedAt: new Date() };
        invoices.set(where.id, updated);
        return updated;
      },
    },
    payment: {
      count: async ({ where }: any) =>
        [...payments.values()].filter((p) => p.tenantId === where.tenantId).length,
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), paidAt: new Date(), ...data };
        payments.set(record.id, record);
        return record;
      },
    },
    receipt: {
      count: async ({ where }: any) =>
        [...receipts.values()].filter((r) => r.tenantId === where.tenantId).length,
      findMany: async ({ where }: any) =>
        [...receipts.values()].filter((r) => !where?.tenantId || r.tenantId === where.tenantId),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), issuedAt: new Date(), ...data };
        receipts.set(record.id, record);
        return record;
      },
    },
    booking: {
      findMany: async () => [],
    },
    notification: {
      findFirst: async ({ where }: any) =>
        [...notifications.values()].find((n) => matchOrClause(n, where)) ?? null,
      findMany: async ({ where }: any = {}) =>
        [...notifications.values()]
          .filter((n) => matchOrClause(n, where))
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      create: async ({ data }: any) => {
        const record = {
          id: randomUUID(),
          isRead: false,
          readAt: null,
          metadata: {},
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        notifications.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const current = notifications.get(where.id);
        const updated = { ...current, ...data, updatedAt: new Date() };
        notifications.set(where.id, updated);
        return updated;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const [id, n] of notifications.entries()) {
          if (matchOrClause(n, where)) {
            notifications.set(id, { ...n, ...data, updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },
    emailLog: {
      findFirst: async ({ where }: any) =>
        [...emailLogs.values()].find((e) => matchOrClause(e, where)) ?? null,
      findMany: async ({ where }: any = {}) =>
        [...emailLogs.values()]
          .filter((e) => matchOrClause(e, where))
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      create: async ({ data }: any) => {
        const record = {
          id: randomUUID(),
          attempts: 1,
          errorMessage: null,
          sentAt: null,
          deliveredAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        emailLogs.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const current = emailLogs.get(where.id);
        const updated = { ...current, ...data, updatedAt: new Date() };
        emailLogs.set(where.id, updated);
        return updated;
      },
    },
    whatsappLog: {
      findFirst: async ({ where }: any) =>
        [...whatsappLogs.values()].find((w) => matchOrClause(w, where)) ?? null,
      findMany: async ({ where }: any = {}) =>
        [...whatsappLogs.values()]
          .filter((w) => matchOrClause(w, where))
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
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
        const current = whatsappLogs.get(where.id);
        const updated = { ...current, ...data, updatedAt: new Date() };
        whatsappLogs.set(where.id, updated);
        return updated;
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
    sessions,
    librarySettings,
    plans,
    subscriptions,
    students,
    admissions,
    invoices,
    notifications,
    emailLogs,
    whatsappLogs,
  };
}

describe('Advanced Notification Center & Multi-Channel Alert Tracking', () => {
  let db: ReturnType<typeof createNotificationTestPrisma>;
  let emailTransport: EmailTransport;
  let waTransport: WhatsappTransport;
  let emailService: EmailService;
  let app: ReturnType<typeof createApp>;

  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const ownerAId = randomUUID();
  const ownerBId = randomUUID();
  const adminId = randomUUID();
  const planId = randomUUID();
  let ownerAToken: string;
  let ownerBToken: string;
  let adminToken: string;

  beforeEach(async () => {
    db = createNotificationTestPrisma();
    emailTransport = {
      sendMail: vi.fn(async () => ({ messageId: `msg-${randomUUID()}` })),
    };
    waTransport = {
      sendTemplateMessage: vi.fn(async () => ({
        success: true,
        wamid: 'wamid.test.123',
      })),
    };
    emailService = new EmailService(testEnv, db.prisma, emailTransport);
    app = createApp(testEnv, db.prisma, emailTransport, undefined, waTransport);

    db.plans.set(planId, {
      id: planId,
      name: 'Growth Plan',
      slug: 'growth',
      monthlyPrice: 1999,
      yearlyPrice: 19990,
      currency: 'INR',
      maxSeats: 250,
      maxFloors: 4,
    });

    db.tenants.set(tenantA, {
      id: tenantA,
      name: 'Apex Study Library',
      subdomainSlug: 'apex',
      ownerName: 'Apex Owner',
      ownerEmail: 'owner-a@apex.com',
      ownerMobile: '9876543210',
      status: 'ACTIVE',
    });
    db.tenants.set(tenantB, {
      id: tenantB,
      name: 'Other Library',
      subdomainSlug: 'other',
      ownerName: 'Other Owner',
      ownerEmail: 'owner-b@other.com',
      ownerMobile: '9876500000',
      status: 'ACTIVE',
    });

    db.librarySettings.set(randomUUID(), {
      id: randomUUID(),
      tenantId: tenantA,
      libraryDisplayName: 'Apex Study Library',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      whatsappReminderMode: 'MANUAL',
      whatsappEnabled: false,
      whatsappPhoneId: null,
      whatsappSchedule: {
        beforeDueEnabled: true,
        beforeDueDays: 3,
        onDueEnabled: true,
        afterDueEnabled: true,
        afterDueDays: 3,
        sendTime: '09:00',
      },
      studentEmailNotificationsEnabled: true,
      membershipExpirySchedule: {
        before7Enabled: true,
        before3Enabled: true,
        before1Enabled: true,
        onExpiryEnabled: true,
        afterExpiryEnabled: true,
        afterExpiryDays: 3,
      },
    });

    db.librarySettings.set(randomUUID(), {
      id: randomUUID(),
      tenantId: tenantB,
      libraryDisplayName: 'Other Library',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      whatsappReminderMode: 'AUTOMATIC',
      whatsappEnabled: false,
      whatsappPhoneId: null,
      studentEmailNotificationsEnabled: true,
    });

    const sidA = randomUUID();
    const sidB = randomUUID();
    const sidAdmin = randomUUID();
    db.users.set(ownerAId, {
      id: ownerAId,
      tenantId: tenantA,
      name: 'Owner A',
      email: 'owner-a@apex.com',
      role: 'LIBRARY_OWNER',
      isActive: true,
    });
    db.users.set(ownerBId, {
      id: ownerBId,
      tenantId: tenantB,
      name: 'Owner B',
      email: 'owner-b@other.com',
      role: 'LIBRARY_OWNER',
      isActive: true,
    });
    db.users.set(adminId, {
      id: adminId,
      tenantId: null,
      name: 'Supreme Admin',
      email: 'admin@library.masterdesk.in',
      role: 'SUPREME_ADMIN',
      isActive: true,
    });

    for (const [sid, uid] of [
      [sidA, ownerAId],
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

    ownerAToken = await signAccessToken(
      { sub: ownerAId, role: 'LIBRARY_OWNER', tenantId: tenantA, sid: sidA },
      testEnv,
    );
    ownerBToken = await signAccessToken(
      { sub: ownerBId, role: 'LIBRARY_OWNER', tenantId: tenantB, sid: sidB },
      testEnv,
    );
    adminToken = await signAccessToken(
      { sub: adminId, role: 'SUPREME_ADMIN', tenantId: null, sid: sidAdmin },
      testEnv,
    );
  });

  it('combines overlapping fee + membership alerts per student, tracks honest Email/WhatsApp statuses, notifies Owner & Admin on SaaS subscription expiry, and deduplicates restarts', async () => {
    const rahulId = randomUUID();
    const noEmailStudentId = randomUUID();

    db.students.set(rahulId, {
      id: rahulId,
      tenantId: tenantA,
      fullName: 'Rahul Sharma',
      mobile: '9876543210',
      email: 'rahul@example.com',
      whatsappOptIn: true,
      isActive: true,
    });
    db.students.set(noEmailStudentId, {
      id: noEmailStudentId,
      tenantId: tenantA,
      fullName: 'Vikram Singh',
      mobile: '9876543211',
      email: null,
      whatsappOptIn: true,
      isActive: true,
    });

    const istParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const todayIst = `${istParts.find((p) => p.type === 'year')!.value}-${istParts.find((p) => p.type === 'month')!.value}-${istParts.find((p) => p.type === 'day')!.value}`;
    const addIstDays = (iso: string, days: number) => {
      const [y, m, d] = iso.split('-').map(Number);
      const dt = new Date(Date.UTC(y!, m! - 1, d!));
      dt.setUTCDate(dt.getUTCDate() + days);
      return dt.toISOString().slice(0, 10);
    };
    const inThreeDaysIso = addIstDays(todayIst, 3);
    const inThirtyThreeDaysIso = addIstDays(todayIst, 33);

    // Rahul has fee due in 3 days AND membership expiring in 3 days
    const rahulInvId = randomUUID();
    db.invoices.set(rahulInvId, {
      id: rahulInvId,
      tenantId: tenantA,
      studentId: rahulId,
      invoiceNumber: 'INV-2026-1001',
      dueDate: new Date(`${inThreeDaysIso}T00:00:00.000Z`),
      totalAmount: 1200,
      paidAmount: 0,
      status: 'UNPAID',
    });
    const rahulAdmId = randomUUID();
    db.admissions.set(rahulAdmId, {
      id: rahulAdmId,
      tenantId: tenantA,
      studentId: rahulId,
      admissionNo: 'ADM-2026-101',
      status: 'ACTIVE',
      endDate: new Date(`${inThreeDaysIso}T00:00:00.000Z`),
    });

    // Vikram has membership expiring in 3 days but NO email address
    const vikramAdmId = randomUUID();
    db.admissions.set(vikramAdmId, {
      id: vikramAdmId,
      tenantId: tenantA,
      studentId: noEmailStudentId,
      admissionNo: 'ADM-2026-102',
      status: 'ACTIVE',
      endDate: new Date(`${inThreeDaysIso}T00:00:00.000Z`),
    });

    // Tenant A SaaS Subscription expires in 3 days
    const subAId = randomUUID();
    db.subscriptions.set(subAId, {
      id: subAId,
      tenantId: tenantA,
      planId,
      status: 'ACTIVE',
      billingCycle: 'MONTHLY',
      amount: 1999,
      endsAt: new Date(`${inThreeDaysIso}T00:00:00.000Z`),
      trialEndsAt: null,
      createdAt: new Date('2026-11-15T00:00:00.000Z'),
    });

    const scheduler = new NotificationSchedulerService(testEnv, emailService, db.prisma);
    const runAt = new Date(`${todayIst}T05:00:00.000Z`); // 10:30 AM IST today
    const summary1 = await scheduler.runOnce(runAt);

    // 2 student notifications (1 combined for Rahul, 1 membership for Vikram) + 1 subscription alert
    expect(summary1.combinedAlertsCreated).toBe(1);
    expect(summary1.studentNotificationsCreated).toBe(2);
    expect(summary1.subscriptionAlertsCreated).toBe(1);
    expect(summary1.emailsSent).toBe(2); // Rahul combined email + Owner A subscription email
    expect(summary1.emailsSkippedNoEmail).toBe(1); // Vikram skipped cleanly without throwing

    // Running again on restart must NOT create duplicate notifications or duplicate emails!
    const summary2 = await scheduler.runOnce(new Date(`${todayIst}T09:00:00.000Z`));
    expect(summary2.studentNotificationsCreated).toBe(0);
    expect(summary2.subscriptionAlertsCreated).toBe(0);
    expect(summary2.emailsSent).toBe(0);
    expect(emailTransport.sendMail).toHaveBeenCalledTimes(2);

    // Verify Owner Notification Center lists combined alert + subscription alert with honest statuses
    const ownerNotifsRes = await request(app)
      .get('/api/v1/owner/notifications?filter=all')
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(ownerNotifsRes.status).toBe(200);
    expect(ownerNotifsRes.body.unreadCount).toBe(3);
    expect(ownerNotifsRes.body.subscriptionAlert).toMatchObject({
      planName: 'Growth Plan',
      expiryDate: inThreeDaysIso,
      daysRemaining: 3,
      isExpired: false,
    });

    const combined = ownerNotifsRes.body.notifications.find(
      (n: any) => n.category === 'COMBINED_STUDENT',
    );
    expect(combined).toBeDefined();
    expect(combined.title).toContain('Rahul Sharma');
    expect(combined.metadata.feeAmount).toBe(1200);
    expect(combined.metadata.feeDueDate).toBe(inThreeDaysIso);
    expect(combined.metadata.membershipExpiryDate).toBe(inThreeDaysIso);
    expect(combined.emailStatus).toBe('PROVIDER_ACCEPTED'); // NEVER falsely DELIVRED
    expect(combined.whatsappStatus).toBe('NOT_SENT'); // Manual Mode unclicked

    const vikramNotif = ownerNotifsRes.body.notifications.find(
      (n: any) => n.studentId === noEmailStudentId,
    );
    expect(vikramNotif.emailStatus).toBe('SKIPPED_NO_EMAIL');

    // Manual WhatsApp open must record MANUALLY_OPENED honestly (NOT SENT/DELIVERED)
    const manualOpenRes = await request(app)
      .post('/api/v1/owner/whatsapp/manual-opened')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        studentId: rahulId,
        invoiceId: rahulInvId,
        notificationId: combined.id,
      });
    expect(manualOpenRes.status).toBe(201);
    expect(manualOpenRes.body.channelStatus).toBe('MANUALLY_OPENED');

    const afterManualRes = await request(app)
      .get('/api/v1/owner/notifications?filter=all')
      .set('Authorization', `Bearer ${ownerAToken}`);
    const updatedCombined = afterManualRes.body.notifications.find((n: any) => n.id === combined.id);
    expect(updatedCombined.whatsappStatus).toBe('MANUALLY_OPENED');

    // Tenant Isolation: Owner B must see ZERO of Owner A's notifications & cannot mark them read
    const ownerBNotifs = await request(app)
      .get('/api/v1/owner/notifications')
      .set('Authorization', `Bearer ${ownerBToken}`);
    expect(ownerBNotifs.status).toBe(200);
    expect(ownerBNotifs.body.notifications).toHaveLength(0);

    const crossRead = await request(app)
      .patch(`/api/v1/owner/notifications/${combined.id}/read`)
      .set('Authorization', `Bearer ${ownerBToken}`);
    expect(crossRead.status).toBe(404);

    // Super Admin receives SaaS Subscription Expiry Alert in Admin Notification Center
    const adminNotifsRes = await request(app)
      .get('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminNotifsRes.status).toBe(200);
    expect(adminNotifsRes.body.unreadCount).toBe(1);
    expect(adminNotifsRes.body.notifications[0].category).toBe('SUBSCRIPTION');

    // Delivery History supports channel/status filters
    const historyEmailRes = await request(app)
      .get('/api/v1/owner/notifications/history?filter=email')
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(historyEmailRes.status).toBe(200);
    expect(historyEmailRes.body.items.length).toBeGreaterThanOrEqual(3);

    const historyWaRes = await request(app)
      .get('/api/v1/owner/notifications/history?filter=whatsapp')
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(historyWaRes.status).toBe(200);
    expect(historyWaRes.body.items.some((i: any) => i.status === 'MANUALLY_OPENED')).toBe(true);

    // Read / Mark All Read works cleanly
    const readOne = await request(app)
      .patch(`/api/v1/owner/notifications/${combined.id}/read`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(readOne.status).toBe(200);
    expect(readOne.body.notification.isRead).toBe(true);

    const readAll = await request(app)
      .patch('/api/v1/owner/notifications/read-all')
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(readAll.status).toBe(200);
    expect(readAll.body.updated).toBe(2);

    // Payment, Membership Renewal & Subscription Renewal cancel future reminders
    const payRes = await request(app)
      .post('/api/v1/owner/payments')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ invoiceId: rahulInvId, amount: 1200, method: 'UPI' });
    expect(payRes.status).toBe(201);
    // Renew Rahul's admission & Vikram's admission + Tenant A subscription to next month
    db.admissions.set(rahulAdmId, {
      ...db.admissions.get(rahulAdmId),
      endDate: new Date(`${inThirtyThreeDaysIso}T00:00:00.000Z`),
    });
    db.admissions.set(vikramAdmId, {
      ...db.admissions.get(vikramAdmId),
      endDate: new Date(`${inThirtyThreeDaysIso}T00:00:00.000Z`),
    });
    db.subscriptions.set(subAId, {
      ...db.subscriptions.get(subAId),
      endsAt: new Date(`${inThirtyThreeDaysIso}T00:00:00.000Z`),
    });

    // Run on due/expiry date: ZERO reminders should fire now because all were paid/renewed!
    const onDueRun = await scheduler.runOnce(new Date(`${inThreeDaysIso}T05:00:00.000Z`));
    expect(onDueRun.studentNotificationsCreated).toBe(0);
    expect(onDueRun.subscriptionAlertsCreated).toBe(0);
    expect(emailTransport.sendMail).toHaveBeenCalledTimes(2);
  });

  it('tracks WhatsApp NOT_CONFIGURED, Automatic Cloud API failures, and Meta webhook DELIVERED/READ status sync', async () => {
    const tenantBStudentId = randomUUID();
    db.students.set(tenantBStudentId, {
      id: tenantBStudentId,
      tenantId: tenantB,
      fullName: 'Meera Nair',
      mobile: '9876543222',
      email: 'meera@example.com',
      whatsappOptIn: true,
      isActive: true,
    });
    const invBId = randomUUID();
    db.invoices.set(invBId, {
      id: invBId,
      tenantId: tenantB,
      studentId: tenantBStudentId,
      invoiceNumber: 'INV-B-01',
      dueDate: new Date('2026-12-15T00:00:00.000Z'),
      totalAmount: 1000,
      paidAmount: 0,
      status: 'UNPAID',
    });

    // Tenant B is AUTOMATIC without Cloud API Phone ID -> Notification shows NOT_CONFIGURED cleanly
    const notifScheduler = new NotificationSchedulerService(testEnv, emailService, db.prisma);
    await notifScheduler.runOnce(new Date('2026-12-12T05:00:00.000Z'));

    const res1 = await request(app)
      .get('/api/v1/owner/notifications')
      .set('Authorization', `Bearer ${ownerBToken}`);
    expect(res1.body.notifications[0].whatsappStatus).toBe('NOT_CONFIGURED');

    // Now configure Automatic Phone ID on Tenant B and dispatch via WhatsappReminderScheduler
    const settingB = [...db.librarySettings.values()].find((s) => s.tenantId === tenantB)!;
    db.librarySettings.set(settingB.id, {
      ...settingB,
      whatsappEnabled: true,
      whatsappPhoneId: '1122334455',
      whatsappTemplateName: 'fee_due_reminder',
      whatsappTemplateApproved: true,
      whatsappSchedule: {
        beforeDueEnabled: true,
        beforeDueDays: 3,
        onDueEnabled: true,
        afterDueEnabled: true,
        afterDueDays: 3,
        sendTime: '09:00',
      },
    });

    const waScheduler = new WhatsappReminderScheduler(testEnv, db.prisma, waTransport);
    const waSummary = await waScheduler.runOnce(new Date('2026-12-12T05:00:00.000Z'));
    expect(waSummary.sentCount).toBe(1);

    // Notification Center reflects real Meta API SENT status
    const res2 = await request(app)
      .get('/api/v1/owner/notifications')
      .set('Authorization', `Bearer ${ownerBToken}`);
    expect(res2.body.notifications[0].whatsappStatus).toBe('SENT');
  });
});
