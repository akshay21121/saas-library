import crypto, { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { hashPassword } from '../modules/auth/password.js';
import { signAccessToken } from '../modules/auth/tokens.js';
import type { WhatsappTransport } from '../modules/whatsapp/whatsapp.service.js';
import { WhatsappReminderScheduler } from '../modules/whatsapp/whatsappScheduler.service.js';

const testEnv = loadEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  MAIN_SAAS_DOMAIN: 'library.masterdesk.in',
  TRUST_PROXY_HOPS: '1',
  JWT_ACCESS_SECRET: 'test-jwt-secret-with-at-least-32-characters-12345',
  WHATSAPP_APP_SECRET: 'wa-test-secret-12345',
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: 'wa-verify-token-999',
});

function createInMemoryBillingPrisma() {
  const tenants = new Map<string, any>();
  const users = new Map<string, any>();
  const sessions = new Map<string, any>();
  const librarySettings = new Map<string, any>();
  const students = new Map<string, any>();
  const admissions = new Map<string, any>();
  const bookings = new Map<string, any>();
  const seats = new Map<string, any>();
  const shifts = new Map<string, any>();
  const invoices = new Map<string, any>();
  const invoiceItems = new Map<string, any>();
  const payments = new Map<string, any>();
  const receipts = new Map<string, any>();
  const expenses = new Map<string, any>();
  const whatsappLogs = new Map<string, any>();
  const notifications = new Map<string, any>();
  const auditLogs: any[] = [];

  const tx = {
    $executeRaw: async () => 1,
    $executeRawUnsafe: async () => 0,
    tenant: {
      findUnique: async ({ where }: any) => tenants.get(where.id) ?? null,
      findMany: async ({ where }: any = {}) =>
        [...tenants.values()].filter((t) =>
          where?.status?.in ? where.status.in.includes(t.status) : true,
        ),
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
    librarySetting: {
      findFirst: async ({ where }: any) =>
        [...librarySettings.values()].find((s) => s.tenantId === where.tenantId) ?? null,
      findMany: async ({ where }: any = {}) =>
        [...librarySettings.values()].filter((s) =>
          where?.tenantId?.in ? where.tenantId.in.includes(s.tenantId) : true,
        ),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        librarySettings.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const current = [...librarySettings.values()].find((s) => s.tenantId === where.tenantId);
        const updated = { ...current, ...data, updatedAt: new Date() };
        librarySettings.set(updated.id, updated);
        return updated;
      },
    },
    student: {
      findFirst: async ({ where }: any) =>
        [...students.values()].find(
          (st) => st.tenantId === where.tenantId && st.id === where.id,
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...students.values()].filter((st) => st.tenantId === where.tenantId),
    },
    admission: {
      findFirst: async ({ where }: any) =>
        [...admissions.values()].find(
          (a) =>
            a.tenantId === where.tenantId &&
            (where.id ? a.id === where.id : true) &&
            (where.studentId ? a.studentId === where.studentId : true),
        ) ?? null,
    },
    booking: {
      findFirst: async ({ where }: any) => {
        const bk = [...bookings.values()].find(
          (b) =>
            b.tenantId === where.tenantId &&
            (where.admissionId ? b.admissionId === where.admissionId : true),
        );
        if (!bk) return null;
        return {
          ...bk,
          seat: seats.get(bk.seatId) ?? null,
          shift: shifts.get(bk.shiftId) ?? null,
        };
      },
      findMany: async ({ where }: any) =>
        [...bookings.values()]
          .filter((b) => b.tenantId === where.tenantId)
          .map((b) => ({
            ...b,
            seat: seats.get(b.seatId) ?? null,
            shift: shifts.get(b.shiftId) ?? null,
          })),
    },
    invoice: {
      findFirst: async ({ where }: any) => {
        const inv = [...invoices.values()].find(
          (i) => i.tenantId === where.tenantId && i.id === where.id,
        );
        if (!inv) return null;
        return {
          ...inv,
          student: students.get(inv.studentId),
          items: [...invoiceItems.values()].filter((item) => item.invoiceId === inv.id),
        };
      },
      findMany: async ({ where }: any) =>
        [...invoices.values()]
          .filter((i) => {
            if (i.tenantId !== where.tenantId) return false;
            if (where.status?.in && !where.status.in.includes(i.status)) return false;
            return true;
          })
          .map((i) => ({
            ...i,
            student: students.get(i.studentId),
            items: [...invoiceItems.values()].filter((item) => item.invoiceId === i.id),
            payments: [...payments.values()]
              .filter((p) => p.invoiceId === i.id)
              .map((p) => ({
                ...p,
                receipt: [...receipts.values()].find((r) => r.paymentId === p.id) ?? null,
              })),
          })),
      create: async ({ data }: any) => {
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
      findFirst: async ({ where }: any) => {
        const pay = [...payments.values()].find(
          (p) => p.tenantId === where.tenantId && p.id === where.id,
        );
        if (!pay) return null;
        return {
          ...pay,
          student: students.get(pay.studentId) ?? null,
          receipt: [...receipts.values()].find((r) => r.paymentId === pay.id) ?? null,
          invoice: invoices.get(pay.invoiceId) ?? null,
        };
      },
      findMany: async ({ where }: any) =>
        [...payments.values()].filter((p) => {
          if (p.tenantId !== where.tenantId) return false;
          if (where.status && p.status !== where.status) return false;
          if (where.paidAt?.gte && p.paidAt < where.paidAt.gte) return false;
          if (where.paidAt?.lt && p.paidAt >= where.paidAt.lt) return false;
          return true;
        }),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        payments.set(record.id, record);
        return record;
      },
    },
    receipt: {
      findFirst: async ({ where }: any) => {
        const r = [...receipts.values()].find(
          (item) => item.tenantId === where.tenantId && item.id === where.id,
        );
        if (!r) return null;
        const pay = payments.get(r.paymentId);
        const inv = invoices.get(pay.invoiceId);
        return {
          ...r,
          payment: {
            ...pay,
            student: students.get(pay.studentId),
            invoice: {
              ...inv,
              items: [...invoiceItems.values()].filter((it) => it.invoiceId === inv.id),
            },
          },
        };
      },
      findMany: async ({ where }: any) =>
        [...receipts.values()].filter((r) => r.tenantId === where.tenantId),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), pdfUrl: null, ...data };
        receipts.set(record.id, record);
        return record;
      },
    },
    expense: {
      findFirst: async ({ where }: any) =>
        [...expenses.values()].find(
          (e) => e.tenantId === where.tenantId && e.id === where.id,
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...expenses.values()].filter((e) => e.tenantId === where.tenantId),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        expenses.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...expenses.get(where.id), ...data, updatedAt: new Date() };
        expenses.set(where.id, updated);
        return updated;
      },
      delete: async ({ where }: any) => {
        expenses.delete(where.id);
      },
    },
    whatsappLog: {
      findFirst: async ({ where }: any) =>
        [...whatsappLogs.values()].find(
          (l) => l.tenantId === where.tenantId && l.idempotencyKey === where.idempotencyKey,
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...whatsappLogs.values()]
          .filter((l) => {
            if (where.tenantId && l.tenantId !== where.tenantId) return false;
            if (where.wamid && l.wamid !== where.wamid) return false;
            return true;
          })
          .map((l) => ({
            ...l,
            student: l.studentId ? students.get(l.studentId) ?? null : null,
          })),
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
    notification: {
      findFirst: async ({ where }: any) =>
        [...notifications.values()].find((n) =>
          where.dedupeKey ? n.dedupeKey === where.dedupeKey : n.id === where.id,
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...notifications.values()].filter((n) => n.tenantId === where.tenantId),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), isRead: false, createdAt: new Date(), updatedAt: new Date(), ...data };
        notifications.set(record.id, record);
        return record;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const [id, n] of notifications.entries()) {
          if (where.tenantId && n.tenantId !== where.tenantId) continue;
          if (where.id && n.id !== where.id) continue;
          notifications.set(id, { ...n, ...data });
          count += 1;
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
    sessions,
    librarySettings,
    students,
    admissions,
    bookings,
    seats,
    shifts,
    invoices,
    payments,
    receipts,
    expenses,
    whatsappLogs,
    notifications,
  };
}

describe('Phase 10 Billing, Receipts PDF, Expenses & Meta WhatsApp Cloud API', () => {
  let db: ReturnType<typeof createInMemoryBillingPrisma>;
  let waTransport: WhatsappTransport;
  let app: ReturnType<typeof createApp>;
  let ownerToken: string;
  let adminToken: string;
  const tenantId = randomUUID();
  const studentId = randomUUID();

  beforeEach(async () => {
    db = createInMemoryBillingPrisma();
    waTransport = {
      sendTemplateMessage: vi.fn(async () => ({
        success: true,
        wamid: 'wamid.HBgMOTE5ODc2NTQzMjEwFQIAERgSM0I1Qg==',
      })),
    };
    app = createApp(testEnv, db.prisma, undefined, undefined, waTransport);

    db.tenants.set(tenantId, {
      id: tenantId,
      name: 'Apex Study Library',
      subdomainSlug: 'apex',
      status: 'ACTIVE',
      address: 'MG Road, Jaipur',
      ownerMobile: '9999999999',
      ownerEmail: 'owner@apex.com',
    });

    const settingId = randomUUID();
    db.librarySettings.set(settingId, {
      id: settingId,
      tenantId,
      libraryDisplayName: 'Apex Study Library',
      gstin: '08ABCDE1234F1Z5',
      address: 'MG Road, Jaipur',
      receiptHeader: 'Thank you for studying with us',
      receiptFooter: 'Subject to Jaipur jurisdiction',
      currency: 'INR',
      whatsappEnabled: false,
      whatsappPhoneId: null,
    });

    db.students.set(studentId, {
      id: studentId,
      tenantId,
      fullName: 'Rohan Kulkarni',
      mobile: '9876543210',
      isActive: true,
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

  it('creates invoice, records partial & full payments, issues receipt, and generates PDF documents', async () => {
    const invRes = await request(app)
      .post('/api/v1/owner/invoices')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        studentId,
        dueDate: '2026-12-10',
        discountTotal: 100,
        items: [{ description: 'Morning Shift Fee', quantity: 1, unitPrice: 1600 }],
      });
    expect(invRes.status).toBe(201);
    expect(invRes.body.invoice.totalAmount).toBe(1500);
    const invoiceId = invRes.body.invoice.id as string;

    // Partial payment (1000 via UPI) -> status PARTIAL
    const pay1 = await request(app)
      .post('/api/v1/owner/payments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ invoiceId, amount: 1000, method: 'UPI', referenceNo: 'UPI-REF-1' });
    expect(pay1.status).toBe(201);
    expect(pay1.body.invoice.status).toBe('PARTIAL');
    expect(pay1.body.receipt.receiptNumber).toMatch(/^RCP-\d{4}-0001$/);
    const receiptId = pay1.body.receipt.id as string;

    // Overpayment check -> rejected 400
    const overpay = await request(app)
      .post('/api/v1/owner/payments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ invoiceId, amount: 700, method: 'CASH' });
    expect(overpay.status).toBe(400);

    // Download valid %PDF-1.4 receipt & invoice PDFs
    const pdfRes = await request(app)
      .get(`/api/v1/owner/receipts/${receiptId}/pdf`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(pdfRes.body).toString('utf8')).toContain('%PDF-1.4');

    // Expenses & monthly P&L calculation
    const expRes = await request(app)
      .post('/api/v1/owner/expenses')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        category: 'Electricity',
        title: 'December BESCOM Bill',
        amount: 350,
        expenseDate: new Date().toISOString().slice(0, 10),
        method: 'BANK_TRANSFER',
      });
    expect(expRes.status).toBe(201);

    const expList = await request(app)
      .get(`/api/v1/owner/expenses?month=${new Date().toISOString().slice(0, 7)}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(expList.status).toBe(200);
    expect(expList.body.summary.monthlyCollections).toBe(1000);
    expect(expList.body.summary.totalExpenses).toBe(350);
    expect(expList.body.summary.netSurplus).toBe(650);
  });

    it('enforces Manual Mode rules, blocks owner privilege escalation, and never sends Cloud API messages automatically in Manual Mode', async () => {
    // Owner can save their own manual WhatsApp number
    const saveManual = await request(app)
      .patch('/api/v1/owner/whatsapp/config')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ whatsappManualNumber: '+91 9876500001' });
    expect(saveManual.status).toBe(200);
    expect(saveManual.body.config.whatsappReminderMode).toBe('MANUAL');
    expect(saveManual.body.config.whatsappManualNumber).toBe('+91 9876500001');

    // Server-side RBAC: Owner cannot switch mode, change schedule, or enable Cloud API directly
    const escalateRes = await request(app)
      .patch('/api/v1/owner/whatsapp/config')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ whatsappReminderMode: 'AUTOMATIC', whatsappManualNumber: '9876500001' });
    expect(escalateRes.status).toBe(403);

    const adminEndpointBlocked = await request(app)
      .patch(`/api/v1/admin/libraries/${tenantId}/whatsapp`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ whatsappReminderMode: 'AUTOMATIC', whatsappEnabled: true });
    expect(adminEndpointBlocked.status).toBe(403);

    // Automated Cloud API send must fail cleanly in Manual Mode
    const manualAutoSend = await request(app)
      .post('/api/v1/owner/whatsapp/send-reminder')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ studentId });
    expect(manualAutoSend.status).toBe(400);
    expect(waTransport.sendTemplateMessage).not.toHaveBeenCalled();

    // Invoices API exposes manual mode without Cloud secrets
    const invOverview = await request(app)
      .get('/api/v1/owner/invoices')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(invOverview.status).toBe(200);
    expect(invOverview.body.whatsapp.whatsappReminderMode).toBe('MANUAL');
    expect(invOverview.body.whatsapp.whatsappManualNumber).toBe('+91 9876500001');
  });

  it('runs Automatic Reminder Scheduler for unpaid opted-in dues, avoids duplicates, and stops after payment', async () => {
    const optedOutStudentId = randomUUID();
    db.students.set(optedOutStudentId, {
      id: optedOutStudentId,
      tenantId,
      fullName: 'Opted Out Student',
      mobile: '9876543299',
      whatsappOptIn: false,
      isActive: true,
    });

    // Super Admin configures Automatic Mode & timings (3 days before, on due date enabled, 5 days after disabled)
    const cfgRes = await request(app)
      .patch(`/api/v1/admin/libraries/${tenantId}/whatsapp`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        whatsappReminderMode: 'AUTOMATIC',
        whatsappEnabled: true,
        whatsappPhoneId: '9988776655',
        whatsappTemplateName: 'fee_due_reminder',
        whatsappSchedule: {
          beforeDueEnabled: true,
          beforeDueDays: 3,
          onDueEnabled: true,
          afterDueEnabled: false,
          afterDueDays: 5,
        },
      });
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.whatsappConfig.whatsappReminderMode).toBe('AUTOMATIC');

    // Create invoices due on 2026-12-15 for both opted-in and opted-out students
    const dueInv1 = await request(app)
      .post('/api/v1/owner/invoices')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        studentId,
        dueDate: '2026-12-15',
        items: [{ description: 'Desk Fee', quantity: 1, unitPrice: 1200 }],
      });
    expect(dueInv1.status).toBe(201);
    const invoice1Id = dueInv1.body.invoice.id as string;

    const dueInv2 = await request(app)
      .post('/api/v1/owner/invoices')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        studentId: optedOutStudentId,
        dueDate: '2026-12-15',
        items: [{ description: 'Desk Fee', quantity: 1, unitPrice: 1200 }],
      });
    expect(dueInv2.status).toBe(201);

    const scheduler = new WhatsappReminderScheduler(testEnv, db.prisma, waTransport);

    // Day = 2026-12-12 (exactly 3 days before 2026-12-15)
    const run1 = await scheduler.runOnce(new Date('2026-12-12T09:00:00.000Z'));
    expect(run1.sentCount).toBe(1);
    expect(run1.skippedOptOutCount).toBe(1);

    // Running again for the same date/event deduplicates and does not call transport twice
    const run1Dup = await scheduler.runOnce(new Date('2026-12-12T15:00:00.000Z'));
    expect(run1Dup.sentCount).toBe(0);
    expect(run1Dup.deduplicatedCount).toBe(1);
    expect(waTransport.sendTemplateMessage).toHaveBeenCalledTimes(1);

    // Confirm full payment on invoice 1 -> future scheduled reminders on due date must stop!
    const payFull = await request(app)
      .post('/api/v1/owner/payments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ invoiceId: invoice1Id, amount: 1200, method: 'UPI' });
    expect(payFull.status).toBe(201);
    expect(payFull.body.invoice.status).toBe('PAID');

    const runOnDue = await scheduler.runOnce(new Date('2026-12-15T09:00:00.000Z'));
    expect(runOnDue.sentCount).toBe(0);
    expect(waTransport.sendTemplateMessage).toHaveBeenCalledTimes(1);
  });

  it('dispatches WhatsApp reminders idempotently and verifies Meta webhook HMAC signature', async () => {
    // Super Admin enables Automatic Mode + Cloud API for the library
    await request(app)
      .patch(`/api/v1/admin/libraries/${tenantId}/whatsapp`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        whatsappReminderMode: 'AUTOMATIC',
        whatsappEnabled: true,
        whatsappPhoneId: '1122334455',
      });

    // Owner cannot overwrite Automatic config in Automatic Mode
    const ownerEditBlocked = await request(app)
      .patch('/api/v1/owner/whatsapp/config')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ whatsappManualNumber: '+91 9000000000' });
    expect(ownerEditBlocked.status).toBe(403);

    const r1 = await request(app)
      .post('/api/v1/owner/whatsapp/send-reminder')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ studentId, idempotencyKey: 'rem-2026-12-rohan' });
    expect(r1.status).toBe(200);
    expect(r1.body.deduplicated).toBe(false);
    expect(r1.body.log.status).toBe('SENT');

    // Duplicate send with same idempotencyKey deduplicates without calling transport twice
    const r2 = await request(app)
      .post('/api/v1/owner/whatsapp/send-reminder')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ studentId, idempotencyKey: 'rem-2026-12-rohan' });
    expect(r2.status).toBe(200);
    expect(r2.body.deduplicated).toBe(true);
    expect(waTransport.sendTemplateMessage).toHaveBeenCalledTimes(1);

    // Webhook GET challenge verification
    const verifyRes = await request(app).get(
      '/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wa-verify-token-999&hub.challenge=CHALLENGE123',
    );
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.text).toBe('CHALLENGE123');

    // Unsigned webhook POST -> rejected 401
    const badSig = await request(app)
      .post('/api/v1/webhooks/whatsapp')
      .send({ entry: [] });
    expect(badSig.status).toBe(401);

    // Signed webhook POST -> updates wamid status to DELIVERED
    const webhookBody = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                statuses: [
                  {
                    id: 'wamid.HBgMOTE5ODc2NTQzMjEwFQIAERgSM0I1Qg==',
                    status: 'delivered',
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    const hmac = crypto
      .createHmac('sha256', 'wa-test-secret-12345')
      .update(webhookBody)
      .digest('hex');

    const okWebhook = await request(app)
      .post('/api/v1/webhooks/whatsapp')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', `sha256=${hmac}`)
      .send(webhookBody);
    expect(okWebhook.status).toBe(200);
    expect(okWebhook.body.updated).toBe(1);

    const logsRes = await request(app)
      .get('/api/v1/owner/whatsapp')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(logsRes.body.logs[0].status).toBe('DELIVERED');
  });

  it('rejects billing mutations during Supreme Admin read-only inspection', async () => {
    const inspectStart = await request(app)
      .post('/api/v1/auth/inspection/start')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tenantId });
    const inspectToken = inspectStart.body.accessToken as string;

    const getRes = await request(app)
      .get('/api/v1/owner/invoices')
      .set('Authorization', `Bearer ${inspectToken}`);
    expect(getRes.status).toBe(200);

    const postBlocked = await request(app)
      .post('/api/v1/owner/expenses')
      .set('Authorization', `Bearer ${inspectToken}`)
      .send({
        category: 'Rent',
        title: 'Blocked',
        amount: 1000,
        expenseDate: '2026-12-01',
      });
    expect(postBlocked.status).toBe(403);
    expect(postBlocked.body.error.code).toBe('READ_ONLY_ACCESS_DENIED');
  });

  it('manages custom WhatsApp fee reminder templates per tenant, validates safety, and enforces Meta approval in Automatic Mode', async () => {
    const tenantB = randomUUID();
    const ownerBId = randomUUID();
    db.tenants.set(tenantB, {
      id: tenantB,
      name: 'Bright Hall',
      subdomainSlug: 'bright',
      status: 'ACTIVE',
    });
    db.librarySettings.set(randomUUID(), {
      id: randomUUID(),
      tenantId: tenantB,
      libraryDisplayName: 'Bright Hall',
      currency: 'INR',
      whatsappReminderMode: 'MANUAL',
    });
    db.users.set(ownerBId, {
      id: ownerBId,
      tenantId: tenantB,
      name: 'Owner B',
      email: 'ownerb@bright.com',
      role: 'LIBRARY_OWNER',
      isActive: true,
    });
    const sidB = randomUUID();
    db.sessions.set(sidB, {
      id: sidB,
      userId: ownerBId,
      tokenFamily: randomUUID(),
      refreshTokenHash: sidB,
      expiresAt: new Date(Date.now() + 86_400_000),
      revokedAt: null,
      replacedById: null,
    });
    const ownerBToken = await signAccessToken(
      { sub: ownerBId, role: 'LIBRARY_OWNER', tenantId: tenantB, sid: sidB },
      testEnv,
    );

    // Reject unsafe HTML/JS and unknown placeholder expressions
    const badHtml = await request(app)
      .patch('/api/v1/owner/whatsapp/template')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ whatsappCustomMessage: '<b>Pay {{student_name}}</b> <script>x()</script>' });
    expect(badHtml.status).toBe(400);

    const badVar = await request(app)
      .patch('/api/v1/owner/whatsapp/template')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ whatsappCustomMessage: 'Hi {{student_name}} pay {{unsupported_field}} now.' });
    expect(badVar.status).toBe(400);

    // Owner cannot alter reminder mode or approval flags via template endpoint
    const blockedModeOverride = await request(app)
      .patch('/api/v1/owner/whatsapp/template')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        whatsappCustomMessage: 'Hi {{student_name}}, fee {{pending_amount}} at {{library_name}}.',
        whatsappReminderMode: 'AUTOMATIC',
      });
    expect(blockedModeOverride.status).toBe(403);

    // Owner saves valid custom template with all 6 placeholders
    const savedTpl = await request(app)
      .patch('/api/v1/owner/whatsapp/template')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        whatsappCustomMessage:
          'Dear {{student_name}}, Seat {{seat_number}} fee {{pending_amount}} due {{due_date}} at {{library_name}}. Contact {{owner_phone}}.',
      });
    expect(savedTpl.status).toBe(200);
    expect(savedTpl.body.config.whatsappCustomMessage).toContain('{{seat_number}}');

    // Tenant B remains completely isolated
    const tenantBOverview = await request(app)
      .get('/api/v1/owner/whatsapp')
      .set('Authorization', `Bearer ${ownerBToken}`);
    expect(tenantBOverview.status).toBe(200);
    expect(tenantBOverview.body.config.whatsappCustomMessage).toBe('');

    // In Automatic Mode, submitting a replacement preserves active approved template until Super Admin approves
    await request(app)
      .patch(`/api/v1/admin/libraries/${tenantId}/whatsapp`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        whatsappReminderMode: 'AUTOMATIC',
        whatsappEnabled: true,
        whatsappPhoneId: '1122334455',
        whatsappTemplateName: 'fee_due_reminder',
        whatsappTemplateApproved: true,
      });

    const submitReplacement = await request(app)
      .patch('/api/v1/owner/whatsapp/template')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        whatsappCustomMessage:
          'Updated draft {{student_name}} fee {{pending_amount}} due {{due_date}} at {{library_name}}.',
        pendingMetaTemplateName: 'apex_fee_v2',
      });
    expect(submitReplacement.status).toBe(200);
    expect(submitReplacement.body.config.whatsappTemplateName).toBe('fee_due_reminder');
    expect(submitReplacement.body.config.whatsappPendingMetaTemplateName).toBe('apex_fee_v2');
    expect(submitReplacement.body.config.whatsappMetaTemplateStatus).toBe('PENDING_APPROVAL');

    // Automated dispatch still uses currently approved template until replacement is approved
    const sendWithExisting = await request(app)
      .post('/api/v1/owner/whatsapp/send-reminder')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ studentId, idempotencyKey: 'keep-approved-tpl-key' });
    expect(sendWithExisting.status).toBe(200);
    expect(sendWithExisting.body.log.templateName).toBe('fee_due_reminder');

    // Unapproved template must not dispatch automatically
    await request(app)
      .patch(`/api/v1/admin/libraries/${tenantId}/whatsapp`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        whatsappReminderMode: 'AUTOMATIC',
        whatsappEnabled: true,
        whatsappPhoneId: '1122334455',
        whatsappTemplateApproved: false,
      });
    const blockedUnapproved = await request(app)
      .post('/api/v1/owner/whatsapp/send-reminder')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ studentId, idempotencyKey: 'unapproved-blocked-key' });
    expect(blockedUnapproved.status).toBe(400);

    // Super Admin approves replacement template -> new template becomes active and dispatches
    const approveReplacement = await request(app)
      .patch(`/api/v1/admin/libraries/${tenantId}/whatsapp`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        whatsappReminderMode: 'AUTOMATIC',
        whatsappEnabled: true,
        whatsappPhoneId: '1122334455',
        approvePendingTemplate: true,
      });
    expect(approveReplacement.status).toBe(200);
    expect(approveReplacement.body.whatsappConfig.whatsappTemplateName).toBe('apex_fee_v2');
    expect(approveReplacement.body.whatsappConfig.whatsappMetaTemplateStatus).toBe('APPROVED');

    const sendWithNew = await request(app)
      .post('/api/v1/owner/whatsapp/send-reminder')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ studentId, idempotencyKey: 'approved-replacement-key' });
    expect(sendWithNew.status).toBe(200);
    expect(sendWithNew.body.log.templateName).toBe('apex_fee_v2');
  });

  it('allows Automatic Mode owners to manage their own schedule safely with timezone & sendTime while isolating tenants and blocking mode changes', async () => {
    const tenantB = randomUUID();
    const ownerBId = randomUUID();
    db.tenants.set(tenantB, {
      id: tenantB,
      name: 'Quiet Desk Library',
      subdomainSlug: 'quietdesk',
      status: 'ACTIVE',
    });
    db.librarySettings.set(randomUUID(), {
      id: randomUUID(),
      tenantId: tenantB,
      libraryDisplayName: 'Quiet Desk Library',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      whatsappReminderMode: 'MANUAL',
      whatsappSchedule: {
        beforeDueEnabled: true,
        beforeDueDays: 3,
        onDueEnabled: true,
        afterDueEnabled: true,
        afterDueDays: 3,
        sendTime: '09:00',
      },
    });
    db.users.set(ownerBId, {
      id: ownerBId,
      tenantId: tenantB,
      name: 'Owner B',
      email: 'ownerb@quietdesk.com',
      role: 'LIBRARY_OWNER',
      isActive: true,
    });
    const sidB = randomUUID();
    db.sessions.set(sidB, {
      id: sidB,
      userId: ownerBId,
      tokenFamily: randomUUID(),
      refreshTokenHash: sidB,
      expiresAt: new Date(Date.now() + 86_400_000),
      revokedAt: null,
      replacedById: null,
    });
    const ownerBToken = await signAccessToken(
      { sub: ownerBId, role: 'LIBRARY_OWNER', tenantId: tenantB, sid: sidB },
      testEnv,
    );

    // Manual Mode owner cannot edit automatic schedule
    const manualBlocked = await request(app)
      .patch('/api/v1/owner/whatsapp/schedule')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        beforeDueEnabled: true,
        beforeDueDays: 5,
        onDueEnabled: true,
        afterDueEnabled: true,
        afterDueDays: 2,
        sendTime: '10:30',
      });
    expect(manualBlocked.status).toBe(403);

    // Super Admin assigns AUTOMATIC mode + Cloud API credentials to Tenant A
    const adminAssign = await request(app)
      .patch(`/api/v1/admin/libraries/${tenantId}/whatsapp`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        whatsappReminderMode: 'AUTOMATIC',
        whatsappEnabled: true,
        whatsappPhoneId: '5544332211',
        whatsappTemplateName: 'fee_due_reminder',
      });
    expect(adminAssign.status).toBe(200);

    // Owner cannot escalate or alter mode / Meta credentials via schedule endpoint
    const blockedModeEscalation = await request(app)
      .patch('/api/v1/owner/whatsapp/schedule')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        whatsappReminderMode: 'MANUAL',
        beforeDueEnabled: true,
        beforeDueDays: 4,
        onDueEnabled: true,
        afterDueEnabled: true,
        afterDueDays: 2,
        sendTime: '11:00',
      });
    expect(blockedModeEscalation.status).toBe(403);

    // Invalid days or time must return 400 validation error
    const badSchedule = await request(app)
      .patch('/api/v1/owner/whatsapp/schedule')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        beforeDueEnabled: true,
        beforeDueDays: 0,
        onDueEnabled: true,
        afterDueEnabled: true,
        afterDueDays: 2,
        sendTime: '25:99',
      });
    expect(badSchedule.status).toBe(400);

    // Owner updates their own automatic schedule
    const updateRes = await request(app)
      .patch('/api/v1/owner/whatsapp/schedule')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        beforeDueEnabled: true,
        beforeDueDays: 5,
        onDueEnabled: false,
        afterDueEnabled: true,
        afterDueDays: 2,
        sendTime: '11:30',
      });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.config.whatsappReminderMode).toBe('AUTOMATIC');
    expect(updateRes.body.config.timezone).toBe('Asia/Kolkata');
    expect(updateRes.body.config.whatsappSchedule).toEqual({
      beforeDueEnabled: true,
      beforeDueDays: 5,
      onDueEnabled: false,
      afterDueEnabled: true,
      afterDueDays: 2,
      sendTime: '11:30',
    });

    // Tenant B stays unaffected and in Manual Mode
    const tenantBOverview = await request(app)
      .get('/api/v1/owner/whatsapp')
      .set('Authorization', `Bearer ${ownerBToken}`);
    expect(tenantBOverview.status).toBe(200);
    expect(tenantBOverview.body.config.whatsappReminderMode).toBe('MANUAL');
    expect(tenantBOverview.body.config.whatsappSchedule.beforeDueDays).toBe(3);

    // Create unpaid invoice due on 2026-12-20
    const invRes = await request(app)
      .post('/api/v1/owner/invoices')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        studentId,
        dueDate: '2026-12-20',
        items: [{ description: 'Desk Fee', quantity: 1, unitPrice: 1500 }],
      });
    expect(invRes.status).toBe(201);
    const invoiceId = invRes.body.invoice.id as string;

    const scheduler = new WhatsappReminderScheduler(testEnv, db.prisma, waTransport);

    // 2026-12-15 at 05:45Z = 11:15 IST (< 11:30 preferred sending time) -> waits
    const beforeSendTime = await scheduler.runOnce(new Date('2026-12-15T05:45:00.000Z'));
    expect(beforeSendTime.sentCount).toBe(0);
    expect(waTransport.sendTemplateMessage).not.toHaveBeenCalled();

    // 2026-12-15 at 06:15Z = 11:45 IST (>= 11:30 preferred sending time, 5 days before 2026-12-20) -> sends
    const atSendTime = await scheduler.runOnce(new Date('2026-12-15T06:15:00.000Z'));
    expect(atSendTime.sentCount).toBe(1);
    expect(waTransport.sendTemplateMessage).toHaveBeenCalledTimes(1);

    // Owner changes beforeDueDays from 5 -> 4 later: same stage must NOT send a duplicate before-due reminder
    await request(app)
      .patch('/api/v1/owner/whatsapp/schedule')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        beforeDueEnabled: true,
        beforeDueDays: 4,
        onDueEnabled: false,
        afterDueEnabled: true,
        afterDueDays: 2,
        sendTime: '11:30',
      });

    const day4Run = await scheduler.runOnce(new Date('2026-12-16T06:15:00.000Z'));
    expect(day4Run.sentCount).toBe(0);
    expect(day4Run.deduplicatedCount).toBe(1);
    expect(waTransport.sendTemplateMessage).toHaveBeenCalledTimes(1);

    // On due date (2026-12-20), onDueEnabled is false -> skipped
    const onDueRun = await scheduler.runOnce(new Date('2026-12-20T06:15:00.000Z'));
    expect(onDueRun.sentCount).toBe(0);

    // Full payment -> afterDue reminder on 2026-12-22 must NOT fire
    await request(app)
      .post('/api/v1/owner/payments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ invoiceId, amount: 1500, method: 'CASH' });

    const afterDuePaidRun = await scheduler.runOnce(new Date('2026-12-22T06:15:00.000Z'));
    expect(afterDuePaidRun.sentCount).toBe(0);
    expect(waTransport.sendTemplateMessage).toHaveBeenCalledTimes(1);
  });

  it('supports Admission Welcome and Payment Receipt WhatsApp (Manual vs Automatic, Super Admin gating, partial payment balance, opt-in, idempotency, tenant isolation)', async () => {
    const tenantBId = randomUUID();
    const ownerBId = randomUUID();
    const ownerBSid = randomUUID();
    db.tenants.set(tenantBId, {
      id: tenantBId,
      name: 'Bright Study Hall',
      subdomainSlug: 'bright',
      status: 'ACTIVE',
    });
    db.librarySettings.set(randomUUID(), {
      id: randomUUID(),
      tenantId: tenantBId,
      libraryDisplayName: 'Bright Study Hall',
      currency: 'INR',
      whatsappReminderMode: 'MANUAL',
    });
    db.users.set(ownerBId, {
      id: ownerBId,
      tenantId: tenantBId,
      name: 'Owner B',
      email: 'owner@bright.com',
      role: 'LIBRARY_OWNER',
      isActive: true,
    });
    db.sessions.set(ownerBSid, {
      id: ownerBSid,
      userId: ownerBId,
      tokenFamily: randomUUID(),
      refreshTokenHash: ownerBSid,
      expiresAt: new Date(Date.now() + 86_400_000),
      revokedAt: null,
      replacedById: null,
    });
    const ownerBToken = await signAccessToken(
      { sub: ownerBId, role: 'LIBRARY_OWNER', tenantId: tenantBId, sid: ownerBSid },
      testEnv,
    );

    // Seed seat, shift, admission, booking & invoice for Tenant A
    const seatId = randomUUID();
    const shiftId = randomUUID();
    const admissionId = randomUUID();
    db.seats.set(seatId, { id: seatId, tenantId, seatNumber: 14, label: null });
    db.shifts.set(shiftId, { id: shiftId, tenantId, name: 'Morning', shortLabel: 'M' });
    db.admissions.set(admissionId, {
      id: admissionId,
      tenantId,
      studentId,
      admissionNo: 'ADM-2026-0042',
      status: 'ACTIVE',
      startDate: new Date('2026-12-29T00:00:00.000Z'),
      endDate: new Date('2027-01-28T00:00:00.000Z'),
      createdAt: new Date(),
    });
    db.bookings.set(randomUUID(), {
      id: randomUUID(),
      tenantId,
      seatId,
      shiftId,
      studentId,
      admissionId,
      status: 'BOOKED',
    });

    // Owner cannot escalate Super Admin auto-approval flags via template endpoint
    const blockedAdminEsc = await request(app)
      .patch('/api/v1/owner/whatsapp/template')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        category: 'ADMISSION_WELCOME',
        whatsappWelcomeAutoEnabled: true,
        whatsappCustomMessage: 'Welcome {{student_name}} to {{library_name}}!',
      });
    expect(blockedAdminEsc.status).toBe(403);

    // Owner saves custom Welcome & Receipt templates in Manual Mode
    const saveWelcomeTpl = await request(app)
      .patch('/api/v1/owner/whatsapp/template')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        category: 'ADMISSION_WELCOME',
        enabled: true,
        templateText: 'Welcome {{student_name}}! Seat {{seat_number}} ({{shift_name}}) at {{library_name}}.',
      });
    expect(saveWelcomeTpl.status).toBe(200);
    expect(saveWelcomeTpl.body.config.whatsappWelcomeMessage).toContain('{{shift_name}}');

    const saveReceiptTpl = await request(app)
      .patch('/api/v1/owner/whatsapp/template')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        category: 'PAYMENT_RECEIPT',
        enabled: true,
        templateText: 'Receipt {{receipt_number}}: Paid ₹{{amount_paid}}, Balance ₹{{remaining_balance}}.',
      });
    expect(saveReceiptTpl.status).toBe(200);
    expect(saveReceiptTpl.body.config.whatsappReceiptMessage).toContain('{{remaining_balance}}');

    // Create invoice & record PARTIAL payment (₹200 of ₹500) in Manual Mode -> MUST NOT auto-send
    const invRes = await request(app)
      .post('/api/v1/owner/invoices')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        studentId,
        admissionId,
        dueDate: '2026-12-29',
        items: [{ description: 'Monthly-M', quantity: 1, unitPrice: 500 }],
      });
    expect(invRes.status).toBe(201);
    const invoiceId = invRes.body.invoice.id as string;

    const partialPayRes = await request(app)
      .post('/api/v1/owner/payments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ invoiceId, amount: 200, method: 'UPI' });
    expect(partialPayRes.status).toBe(201);
    const partialPaymentId = partialPayRes.body.payment.id as string;
    const partialReceiptNumber = partialPayRes.body.receipt.receiptNumber as string;
    expect(waTransport.sendTemplateMessage).not.toHaveBeenCalled();

    // Manual Mode rejects Cloud API welcome/receipt endpoints cleanly (400)
    const manualWelcomeBlocked = await request(app)
      .post('/api/v1/owner/whatsapp/send-welcome')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ studentId, admissionId });
    expect(manualWelcomeBlocked.status).toBe(400);

    const manualReceiptBlocked = await request(app)
      .post('/api/v1/owner/whatsapp/send-receipt')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ paymentId: partialPaymentId });
    expect(manualReceiptBlocked.status).toBe(400);

    // Manual open tracks MANUALLY_OPENED (not DELIVERED) for Welcome and Payment Receipt
    const manualOpenWelcome = await request(app)
      .post('/api/v1/owner/whatsapp/manual-opened')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ studentId, admissionId, messageCategory: 'ADMISSION_WELCOME' });
    expect(manualOpenWelcome.status).toBe(201);
    expect(manualOpenWelcome.body.channelStatus).toBe('MANUALLY_OPENED');

    const manualOpenReceipt = await request(app)
      .post('/api/v1/owner/whatsapp/manual-opened')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ studentId, invoiceId, paymentId: partialPaymentId, messageCategory: 'PAYMENT_RECEIPT' });
    expect(manualOpenReceipt.status).toBe(201);
    expect(manualOpenReceipt.body.channelStatus).toBe('MANUALLY_OPENED');

    const welcomeNotif = [...db.notifications.values()].find(
      (n) => n.tenantId === tenantId && n.eventType === 'WHATSAPP_WELCOME_OPENED',
    );
    expect(welcomeNotif?.whatsappStatus).toBe('MANUALLY_OPENED');

    // Switch library to AUTOMATIC mode WITHOUT enabling Welcome/Receipt -> still disabled by default!
    await request(app)
      .patch(`/api/v1/admin/libraries/${tenantId}/whatsapp`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        whatsappReminderMode: 'AUTOMATIC',
        whatsappEnabled: true,
        whatsappPhoneId: 'phone-id-123',
        whatsappTemplateName: 'fee_due_reminder',
      });

    const unauthWelcome = await request(app)
      .post('/api/v1/owner/whatsapp/send-welcome')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ studentId, admissionId });
    expect(unauthWelcome.status).toBe(400);

    // Super Admin explicitly authorizes & approves Welcome and Receipt Meta templates
    await request(app)
      .patch(`/api/v1/admin/libraries/${tenantId}/whatsapp`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        whatsappReminderMode: 'AUTOMATIC',
        whatsappEnabled: true,
        whatsappPhoneId: 'phone-id-123',
        whatsappWelcomeAutoEnabled: true,
        whatsappWelcomeTemplateName: 'admission_welcome_v1',
        whatsappWelcomeTemplateApproved: true,
        whatsappReceiptAutoEnabled: true,
        whatsappReceiptTemplateName: 'payment_receipt_v1',
        whatsappReceiptTemplateApproved: true,
      });

    // Automatic Welcome sends once and deduplicates retries
    const sendWelcomeRes = await request(app)
      .post('/api/v1/owner/whatsapp/send-welcome')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ studentId, admissionId });
    expect(sendWelcomeRes.status).toBe(200);
    expect(sendWelcomeRes.body.deduplicated).toBe(false);
    expect(sendWelcomeRes.body.log.status).toBe('SENT');
    expect(waTransport.sendTemplateMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        templateName: 'admission_welcome_v1',
        bodyVariables: expect.arrayContaining(['Rohan Kulkarni', 'Apex Study Library', 'Seat #14', 'Morning']),
      }),
    );

    const retryWelcome = await request(app)
      .post('/api/v1/owner/whatsapp/send-welcome')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ studentId, admissionId });
    expect(retryWelcome.status).toBe(200);
    expect(retryWelcome.body.deduplicated).toBe(true);

    // Automatic Partial Receipt sends exact ₹200 paid and ₹300 remaining balance
    const sendPartialReceipt = await request(app)
      .post('/api/v1/owner/whatsapp/send-receipt')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ paymentId: partialPaymentId });
    expect(sendPartialReceipt.status).toBe(200);
    expect(sendPartialReceipt.body.deduplicated).toBe(false);
    expect(waTransport.sendTemplateMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        templateName: 'payment_receipt_v1',
        bodyVariables: expect.arrayContaining([
          'Rohan Kulkarni',
          partialReceiptNumber,
          'INR 200.00',
          'UPI',
          'INR 300.00',
        ]),
      }),
    );

    // Remaining ₹300 full payment auto-dispatches once & cross-tenant owner B cannot access Tenant A's payment
    const fullPayRes = await request(app)
      .post('/api/v1/owner/payments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ invoiceId, amount: 300, method: 'CASH' });
    expect(fullPayRes.status).toBe(201);
    const fullPaymentId = fullPayRes.body.payment.id as string;

    const retryFullAutoReceipt = await request(app)
      .post('/api/v1/owner/whatsapp/send-receipt')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ paymentId: fullPaymentId, idempotencyKey: `receipt-auto:${tenantId}:${fullPaymentId}` });
    expect(retryFullAutoReceipt.status).toBe(200);
    expect(retryFullAutoReceipt.body.deduplicated).toBe(true);

    const crossTenantReceipt = await request(app)
      .post('/api/v1/owner/whatsapp/send-receipt')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .send({ paymentId: partialPaymentId });
    expect(crossTenantReceipt.status).toBe(404);

    // Student opt-out blocks automatic welcome
    db.students.set(studentId, { ...db.students.get(studentId), whatsappOptIn: false });
    const optOutWelcome = await request(app)
      .post('/api/v1/owner/whatsapp/send-welcome')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ studentId, admissionId, idempotencyKey: `welcome-optout:${admissionId}` });
    expect(optOutWelcome.status).toBe(400);
  });
});
