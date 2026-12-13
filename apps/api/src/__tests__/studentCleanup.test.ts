import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EXPENSE_CATEGORIES } from '@librarypilot/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  classifyAuditLog,
  createVerifiedCleanupBackup,
  executeTenantStudentAndExpenseCleanup,
  extractSafePhotoFilename,
  inspectTenantCleanupScope,
  maskDatabaseUrl,
  resolveSafeStudentPhotoDir,
  resolveTenantByIdentifier,
  type BackupRunner,
} from '../modules/maintenance/studentCleanup.service.js';

interface MemDbState {
  tenants: Array<Record<string, any>>;
  users: Array<Record<string, any>>;
  subscriptions: Array<Record<string, any>>;
  tenantDomains: Array<Record<string, any>>;
  librarySettings: Array<Record<string, any>>;
  branches: Array<Record<string, any>>;
  floors: Array<Record<string, any>>;
  floorPlans: Array<Record<string, any>>;
  floorPlanObjects: Array<Record<string, any>>;
  seats: Array<Record<string, any>>;
  shifts: Array<Record<string, any>>;
  feeStructures: Array<Record<string, any>>;
  websiteSettings: Array<Record<string, any>>;
  websiteSliders: Array<Record<string, any>>;
  websiteAnnouncements: Array<Record<string, any>>;
  students: Array<Record<string, any>>;
  admissions: Array<Record<string, any>>;
  membershipRenewals: Array<Record<string, any>>;
  bookings: Array<Record<string, any>>;
  attendance: Array<Record<string, any>>;
  invoices: Array<Record<string, any>>;
  invoiceItems: Array<Record<string, any>>;
  payments: Array<Record<string, any>>;
  receipts: Array<Record<string, any>>;
  expenses: Array<Record<string, any>>;
  whatsappLogs: Array<Record<string, any>>;
  whatsappBroadcasts: Array<Record<string, any>>;
  whatsappBroadcastRecipients: Array<Record<string, any>>;
  notifications: Array<Record<string, any>>;
  emailLogs: Array<Record<string, any>>;
  auditLogs: Array<Record<string, any>>;
}

function cloneDbState(state: MemDbState): MemDbState {
  return structuredClone(state);
}

/**
 * Stateful in-memory Prisma double that enforces:
 * - Transaction rollback on thrown errors
 * - PostgreSQL-style RLS (`app.current_tenant_id` / `app.bypass_rls`)
 * - ON DELETE RESTRICT constraints across Student/Admission/Booking/Invoice/Payment/Receipt
 */
function createStatefulMockPrisma(initialState: MemDbState, options?: { failOnTable?: string }) {
  let committed = cloneDbState(initialState);

  function buildDelegates(db: MemDbState, ctx: { tenantId: string; bypassRls: boolean }) {
    const scopeFilter = <T extends Record<string, any>>(rows: T[]): T[] => {
      if (ctx.bypassRls) return rows;
      return rows.filter((r) => (r.tenantId ?? r.id) === ctx.tenantId);
    };

    const matchesWhere = (row: Record<string, any>, where?: Record<string, any>): boolean => {
      if (!where) return true;
      for (const [k, v] of Object.entries(where)) {
        if (v === undefined) continue;
        if (v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
          const obj = v as Record<string, any>;
          if ('not' in obj && row[k] === obj.not) return false;
          if ('in' in obj && Array.isArray(obj.in) && !obj.in.includes(row[k])) return false;
          if ('gte' in obj && (!(row[k] instanceof Date) || row[k].getTime() < obj.gte.getTime())) {
            return false;
          }
          continue;
        }
        if (row[k] !== v) return false;
      }
      return true;
    };

    const makeTableDelegate = (tableKey: keyof MemDbState, opts?: { onDeleteCheck?: (rowsToDelete: any[]) => void }) => ({
      findMany: async (args?: { where?: any; take?: number }) => {
        const res = scopeFilter(db[tableKey]).filter((r) => matchesWhere(r, args?.where));
        return typeof args?.take === 'number' ? res.slice(0, args.take) : res;
      },
      findFirst: async (args?: { where?: any }) => {
        return scopeFilter(db[tableKey]).find((r) => matchesWhere(r, args?.where)) ?? null;
      },
      findUnique: async (args?: { where?: any }) => {
        return scopeFilter(db[tableKey]).find((r) => matchesWhere(r, args?.where)) ?? null;
      },
      count: async (args?: { where?: any }) => {
        return scopeFilter(db[tableKey]).filter((r) => matchesWhere(r, args?.where)).length;
      },
      deleteMany: async (args?: { where?: any }) => {
        if (options?.failOnTable === String(tableKey)) {
          throw new Error(`Simulated database failure on table ${String(tableKey)}`);
        }
        const rows = db[tableKey];
        const toDelete: any[] = [];
        const kept: any[] = [];
        for (const r of rows) {
          const allowedByRls = ctx.bypassRls || (r.tenantId ?? r.id) === ctx.tenantId;
          if (allowedByRls && matchesWhere(r, args?.where)) {
            toDelete.push(r);
          } else {
            kept.push(r);
          }
        }
        opts?.onDeleteCheck?.(toDelete);
        (db as any)[tableKey] = kept;
        return { count: toDelete.length };
      },
    });

    return {
      $executeRaw: async (strings: TemplateStringsArray, ...values: any[]) => {
        const sql = strings.join('?');
        if (sql.includes("set_config('app.bypass_rls', 'on'")) {
          ctx.bypassRls = true;
          ctx.tenantId = '';
        } else if (sql.includes("app.current_tenant_id")) {
          ctx.bypassRls = false;
          ctx.tenantId = String(values[0] ?? '');
        }
        return 1;
      },
      $executeRawUnsafe: async () => 1,
      tenant: {
        ...makeTableDelegate('tenants'),
        findFirst: async (args?: { where?: any }) => {
          const t = scopeFilter(db.tenants).find((r) => matchesWhere(r, args?.where));
          if (!t) return null;
          return {
            ...t,
            tenantDomains: db.tenantDomains.filter((d) => d.tenantId === t.id && d.isPrimary),
          };
        },
      },
      user: makeTableDelegate('users'),
      subscription: makeTableDelegate('subscriptions'),
      tenantDomain: makeTableDelegate('tenantDomains'),
      librarySetting: makeTableDelegate('librarySettings'),
      branch: makeTableDelegate('branches'),
      floor: makeTableDelegate('floors'),
      floorPlan: makeTableDelegate('floorPlans'),
      floorPlanObject: makeTableDelegate('floorPlanObjects'),
      seat: makeTableDelegate('seats'),
      shift: makeTableDelegate('shifts'),
      feeStructure: makeTableDelegate('feeStructures'),
      websiteSetting: makeTableDelegate('websiteSettings'),
      websiteSlider: makeTableDelegate('websiteSliders'),
      websiteAnnouncement: makeTableDelegate('websiteAnnouncements'),
      receipt: makeTableDelegate('receipts'),
      payment: makeTableDelegate('payments', {
        onDeleteCheck: (deleting) => {
          const ids = new Set(deleting.map((d) => d.id));
          if (db.receipts.some((r) => ids.has(r.paymentId))) {
            // In schema Receipt has ON DELETE CASCADE from Payment, but our explicit order deletes receipts first
          }
        },
      }),
      invoiceItem: makeTableDelegate('invoiceItems'),
      invoice: makeTableDelegate('invoices', {
        onDeleteCheck: (deleting) => {
          const ids = new Set(deleting.map((d) => d.id));
          if (db.payments.some((p) => ids.has(p.invoiceId))) {
            throw new Error('FK RESTRICT: Cannot delete invoice with active payments');
          }
        },
      }),
      attendance: makeTableDelegate('attendance'),
      booking: makeTableDelegate('bookings'),
      membershipRenewal: makeTableDelegate('membershipRenewals'),
      admission: makeTableDelegate('admissions'),
      whatsappLog: makeTableDelegate('whatsappLogs'),
      whatsappBroadcastRecipient: makeTableDelegate('whatsappBroadcastRecipients', {
        onDeleteCheck: (deleting) => {
          const ids = new Set(deleting.map((d) => d.id));
          if (db.whatsappLogs.some((w) => w.broadcastRecipientId && ids.has(w.broadcastRecipientId))) {
            throw new Error('Ordered check: whatsappLogs must be deleted before whatsappBroadcastRecipients');
          }
        },
      }),
      whatsappBroadcast: makeTableDelegate('whatsappBroadcasts', {
        onDeleteCheck: (deleting) => {
          const ids = new Set(deleting.map((d) => d.id));
          if (db.whatsappBroadcastRecipients.some((r) => ids.has(r.broadcastId))) {
            throw new Error('FK check: delete whatsappBroadcastRecipients before whatsappBroadcasts');
          }
        },
      }),
      notification: makeTableDelegate('notifications'),
      emailLog: makeTableDelegate('emailLogs'),
      expense: makeTableDelegate('expenses'),
      auditLog: makeTableDelegate('auditLogs'),
      student: makeTableDelegate('students', {
        onDeleteCheck: (deleting) => {
          const ids = new Set(deleting.map((d) => d.id));
          if (db.admissions.some((a) => ids.has(a.studentId))) {
            throw new Error('FK RESTRICT: Cannot delete student with admissions');
          }
          if (db.bookings.some((b) => ids.has(b.studentId))) {
            throw new Error('FK RESTRICT: Cannot delete student with bookings');
          }
          if (db.invoices.some((i) => ids.has(i.studentId))) {
            throw new Error('FK RESTRICT: Cannot delete student with invoices');
          }
          if (db.payments.some((p) => ids.has(p.studentId))) {
            throw new Error('FK RESTRICT: Cannot delete student with payments');
          }
        },
      }),
    };
  }

  return {
    getState: () => committed,
    $transaction: async <T>(fn: (tx: any) => Promise<T>): Promise<T> => {
      const working = cloneDbState(committed);
      const txCtx = { tenantId: '', bypassRls: false };
      const tx = buildDelegates(working, txCtx);
      const result = await fn(tx);
      committed = working;
      return result;
    },
  } as any;
}

function buildSampleSeed() {
  const test5Id = '55555555-5555-4555-8555-555555555555';
  const otherId = '66666666-6666-4666-8666-666666666666';
  const st1 = 'aaaaaaaa-0000-4000-8000-000000000001';
  const st2 = 'aaaaaaaa-0000-4000-8000-000000000002';
  const stOther = 'bbbbbbbb-0000-4000-8000-000000000001';
  const adm1 = 'cccccccc-0000-4000-8000-000000000001';
  const inv1 = 'dddddddd-0000-4000-8000-000000000001';
  const invOther = 'dddddddd-0000-4000-8000-000000000002';
  const pay1 = 'eeeeeeee-0000-4000-8000-000000000001';
  const payOther = 'eeeeeeee-0000-4000-8000-000000000002';
  const bc1 = 'ffffffff-0000-4000-8000-000000000001';
  const bcr1 = 'ffffffff-0000-4000-8000-000000000002';

  const state: MemDbState = {
    tenants: [
      {
        id: test5Id,
        name: 'Test5 Study Library',
        subdomainSlug: 'test5',
        status: 'ACTIVE',
        ownerEmail: 'owner@test5.in',
      },
      {
        id: otherId,
        name: 'Apex Production Library',
        subdomainSlug: 'apex',
        status: 'ACTIVE',
        ownerEmail: 'owner@apex.in',
      },
    ],
    users: [
      { id: 'u-admin', tenantId: null, role: 'SUPREME_ADMIN', email: 'admin@masterdesk.in' },
      { id: 'u-t5', tenantId: test5Id, role: 'LIBRARY_OWNER', email: 'owner@test5.in' },
      { id: 'u-other', tenantId: otherId, role: 'LIBRARY_OWNER', email: 'owner@apex.in' },
    ],
    subscriptions: [
      { id: 'sub-t5', tenantId: test5Id, planId: 'plan-1', status: 'ACTIVE' },
      { id: 'sub-other', tenantId: otherId, planId: 'plan-1', status: 'ACTIVE' },
    ],
    tenantDomains: [
      { id: 'dom-t5', tenantId: test5Id, hostname: 'test5.library.masterdesk.in', isPrimary: true },
      { id: 'dom-other', tenantId: otherId, hostname: 'apex.library.masterdesk.in', isPrimary: true },
    ],
    librarySettings: [
      { id: 'ls-t5', tenantId: test5Id, libraryDisplayName: 'Test5 Study Library' },
      { id: 'ls-other', tenantId: otherId, libraryDisplayName: 'Apex Production Library' },
    ],
    branches: [{ id: 'br-t5', tenantId: test5Id, name: 'Main Branch', code: 'MAIN' }],
    floors: [{ id: 'fl-t5', tenantId: test5Id, branchId: 'br-t5', name: 'Ground Floor' }],
    floorPlans: [{ id: 'fp-t5', tenantId: test5Id, floorId: 'fl-t5' }],
    floorPlanObjects: [{ id: 'fpo-t5', tenantId: test5Id, floorPlanId: 'fp-t5', seatId: 'seat-1' }],
    seats: [
      { id: 'seat-1', tenantId: test5Id, floorId: 'fl-t5', seatNumber: 1, status: 'ACTIVE' },
      { id: 'seat-2', tenantId: test5Id, floorId: 'fl-t5', seatNumber: 2, status: 'ACTIVE' },
    ],
    shifts: [{ id: 'sh-m', tenantId: test5Id, name: 'Morning', shortLabel: 'M', isActive: true }],
    feeStructures: [{ id: 'fee-1', tenantId: test5Id, name: 'Monthly Morning', baseAmount: 1000 }],
    websiteSettings: [{ id: 'ws-t5', tenantId: test5Id, isPublished: true, primaryColor: '#0B3954' }],
    websiteSliders: [{ id: 'wslider-t5', tenantId: test5Id, title: 'Best Reading Hall' }],
    websiteAnnouncements: [
      { id: 'wann-t5', tenantId: test5Id, title: 'Library Open 24x7', body: 'Website notice stays preserved' },
    ],
    students: [
      {
        id: st1,
        tenantId: test5Id,
        fullName: 'Rahul Test',
        photoUrl: `/api/v1/uploads/tenants/${test5Id}/student-photo/rahul.png`,
      },
      { id: st2, tenantId: test5Id, fullName: 'Priya Test', photoUrl: null },
      {
        id: stOther,
        tenantId: otherId,
        fullName: 'Real Student Other Tenant',
        photoUrl: `/api/v1/uploads/tenants/${otherId}/student-photo/real.png`,
      },
    ],
    admissions: [
      { id: adm1, tenantId: test5Id, studentId: st1, admissionNo: 'ADM-T5-001', status: 'ACTIVE' },
    ],
    membershipRenewals: [
      { id: 'ren-1', tenantId: test5Id, studentId: st1, newAdmissionId: adm1 },
    ],
    bookings: [
      { id: 'bk-1', tenantId: test5Id, studentId: st1, seatId: 'seat-1', shiftId: 'sh-m', status: 'BOOKED' },
      { id: 'bk-other', tenantId: otherId, studentId: stOther, seatId: 'seat-o', shiftId: 'sh-o', status: 'BOOKED' },
    ],
    attendance: [
      { id: 'att-1', tenantId: test5Id, studentId: st1, date: new Date('2026-12-10'), status: 'PRESENT' },
    ],
    invoices: [
      { id: inv1, tenantId: test5Id, studentId: st1, invoiceNumber: 'INV-T5-001', totalAmount: 1000, status: 'PAID' },
      { id: invOther, tenantId: otherId, studentId: stOther, invoiceNumber: 'INV-APEX-001', totalAmount: 1200, status: 'UNPAID' },
    ],
    invoiceItems: [
      { id: 'ii-1', tenantId: test5Id, invoiceId: inv1, description: 'Monthly Fee', totalPrice: 1000 },
      { id: 'ii-other', tenantId: otherId, invoiceId: invOther, description: 'Monthly Fee', totalPrice: 1200 },
    ],
    payments: [
      { id: pay1, tenantId: test5Id, invoiceId: inv1, studentId: st1, amount: 1000, status: 'SUCCESS' },
      { id: payOther, tenantId: otherId, invoiceId: invOther, studentId: stOther, amount: 500, status: 'SUCCESS' },
    ],
    receipts: [
      { id: 'rcp-1', tenantId: test5Id, paymentId: pay1, receiptNumber: 'RCP-T5-001' },
      { id: 'rcp-other', tenantId: otherId, paymentId: payOther, receiptNumber: 'RCP-APEX-001' },
    ],
    expenses: [
      {
        id: 'exp-1',
        tenantId: test5Id,
        category: 'Electricity & Utilities',
        title: 'Test Light Bill',
        amount: 450,
        expenseDate: new Date('2026-12-05'),
        method: 'UPI',
      },
      {
        id: 'exp-2',
        tenantId: test5Id,
        category: 'Maintenance & Repairs',
        title: 'Test Chair Repair',
        amount: 250,
        expenseDate: new Date('2026-12-06'),
        method: 'CASH',
      },
      {
        id: 'exp-other',
        tenantId: otherId,
        category: 'Rent',
        title: 'Apex December Rent',
        amount: 15000,
        expenseDate: new Date('2026-12-01'),
        method: 'BANK_TRANSFER',
      },
    ],
    whatsappLogs: [
      {
        id: 'wal-1',
        tenantId: test5Id,
        studentId: st1,
        invoiceId: inv1,
        broadcastRecipientId: bcr1,
        createdAt: new Date(Date.now() - 60 * 60 * 1000),
        channelStatus: 'SENT',
      },
      {
        id: 'wal-other',
        tenantId: otherId,
        studentId: stOther,
        createdAt: new Date(Date.now() - 60 * 60 * 1000),
        channelStatus: 'DELIVERED',
      },
    ],
    whatsappBroadcasts: [
      { id: bc1, tenantId: test5Id, title: 'Test Closure Notice', status: 'COMPLETED', updatedAt: new Date() },
    ],
    whatsappBroadcastRecipients: [
      { id: bcr1, tenantId: test5Id, broadcastId: bc1, studentId: st1, status: 'SENT' },
    ],
    notifications: [
      {
        id: 'notif-student-1',
        tenantId: test5Id,
        studentId: st1,
        invoiceId: inv1,
        admissionId: adm1,
        subscriptionId: null,
        category: 'COMBINED_STUDENT',
        eventType: 'STUDENT_COMBINED_ALERT',
        title: 'Student fee due',
      },
      {
        id: 'notif-sub-preserve',
        tenantId: test5Id,
        studentId: null,
        invoiceId: null,
        admissionId: null,
        subscriptionId: 'sub-t5',
        category: 'SUBSCRIPTION',
        eventType: 'OWNER_SUBSCRIPTION_EXPIRING_7D',
        title: 'SaaS subscription expiring',
      },
      {
        id: 'notif-other',
        tenantId: otherId,
        studentId: stOther,
        invoiceId: invOther,
        admissionId: null,
        subscriptionId: null,
        category: 'FEE',
        eventType: 'STUDENT_FEE_DUE',
        title: 'Other tenant student fee',
      },
    ],
    emailLogs: [
      {
        id: 'eml-student-1',
        tenantId: test5Id,
        studentId: st1,
        invoiceId: inv1,
        admissionId: null,
        subscriptionId: null,
        notificationId: 'notif-student-1',
        recipient: 'rahul@example.com',
        template: 'STUDENT_FEE_ALERT',
        eventType: 'STUDENT_FEE_DUE',
      },
      {
        id: 'eml-owner-welcome',
        tenantId: test5Id,
        studentId: null,
        invoiceId: null,
        admissionId: null,
        subscriptionId: null,
        notificationId: null,
        recipient: 'owner@test5.in',
        template: 'OWNER_WELCOME',
        eventType: null,
      },
      {
        id: 'eml-sub-preserve',
        tenantId: test5Id,
        studentId: null,
        invoiceId: null,
        admissionId: null,
        subscriptionId: 'sub-t5',
        notificationId: 'notif-sub-preserve',
        recipient: 'owner@test5.in',
        template: 'SUBSCRIPTION_EXPIRY_ALERT',
        eventType: 'OWNER_SUBSCRIPTION_EXPIRING_7D',
      },
      {
        id: 'eml-other',
        tenantId: otherId,
        studentId: stOther,
        invoiceId: invOther,
        admissionId: null,
        subscriptionId: null,
        notificationId: null,
        recipient: 'real@apex.in',
        template: 'STUDENT_FEE_ALERT',
        eventType: 'STUDENT_FEE_DUE',
      },
    ],
    auditLogs: [
      { id: 'aud-st-1', tenantId: test5Id, actorId: 'u-t5', actorRole: 'LIBRARY_OWNER', action: 'STUDENT_CREATED', entityType: 'Student', entityId: st1, createdAt: new Date() },
      { id: 'aud-inv-1', tenantId: test5Id, actorId: 'u-t5', actorRole: 'LIBRARY_OWNER', action: 'PAYMENT_RECORDED', entityType: 'Payment', entityId: pay1, createdAt: new Date() },
      { id: 'aud-auth-1', tenantId: test5Id, actorId: 'u-t5', actorRole: 'LIBRARY_OWNER', action: 'LOGIN_OTP_VERIFIED', entityType: 'LoginOtpChallenge', entityId: 'otp-1', createdAt: new Date() },
      { id: 'aud-cfg-1', tenantId: test5Id, actorId: 'u-t5', actorRole: 'LIBRARY_OWNER', action: 'WEBSITE_UPDATED', entityType: 'WebsiteSetting', entityId: 'ws-t5', createdAt: new Date() },
      { id: 'aud-exp-1', tenantId: test5Id, actorId: 'u-t5', actorRole: 'LIBRARY_OWNER', action: 'EXPENSE_CREATED', entityType: 'Expense', entityId: 'exp-1', createdAt: new Date() },
      { id: 'aud-unknown-1', tenantId: test5Id, actorId: 'u-t5', actorRole: 'LIBRARY_OWNER', action: 'WEIRD_CUSTOM_EVENT', entityType: 'UnknownModule', entityId: 'x-1', createdAt: new Date() },
      { id: 'aud-other-st', tenantId: otherId, actorId: 'u-other', actorRole: 'LIBRARY_OWNER', action: 'STUDENT_CREATED', entityType: 'Student', entityId: stOther, createdAt: new Date() },
    ],
  };

  return { test5Id, otherId, state };
}

describe('Safe Tenant Student & Expense Data Cleanup Utility', () => {
  let tmpRoot: string;
  let uploadDir: string;
  let backupDir: string;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'lp-cleanup-test-'));
    uploadDir = path.join(tmpRoot, 'uploads');
    backupDir = path.join(tmpRoot, 'backup');
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  function createMockBackupRunner(opts?: { failVerify?: boolean; failPgDump?: boolean }): BackupRunner {
    return {
      checkPgDumpAvailable: async () => 'pg_dump (PostgreSQL) 16.4',
      runPgDump: async ({ outputFile }) => {
        if (opts?.failPgDump) {
          throw new Error('pg_dump connection refused');
        }
        await fs.writeFile(outputFile, 'PGDMP-MOCK-BINARY-CONTENT', 'utf8');
      },
      verifyPgDump: async ({ dumpFile }) => {
        if (opts?.failVerify) {
          return { ok: false, details: 'Corrupted archive header' };
        }
        const st = await fs.stat(dumpFile);
        return { ok: st.size > 0, details: 'Verified mock archive (42 TOC entries).' };
      },
    };
  }

  it('resolves tenant by slug or UUID, masks DB URL, and performs strict read-only dry-run without modifying DB or files', async () => {
    const { test5Id, state } = buildSampleSeed();
    const prisma = createStatefulMockPrisma(state);

    const t5PhotoDir = path.join(uploadDir, 'tenants', test5Id, 'student-photo');
    await fs.mkdir(t5PhotoDir, { recursive: true });
    await fs.writeFile(path.join(t5PhotoDir, 'rahul.png'), 'png-bytes');

    const resolvedBySlug = await resolveTenantByIdentifier(prisma, 'TEST5');
    expect(resolvedBySlug.id).toBe(test5Id);
    const resolvedById = await resolveTenantByIdentifier(prisma, test5Id);
    expect(resolvedById.subdomainSlug).toBe('test5');
    await expect(resolveTenantByIdentifier(prisma, 'nonexistent')).rejects.toThrow(/could not be resolved/i);

    const masked = maskDatabaseUrl('postgresql://librarypilot:SuperSecret123@127.0.0.1:5432/librarypilot?schema=public');
    expect(masked.maskedUrl).not.toContain('SuperSecret123');
    expect(masked.database).toBe('librarypilot');

    const plan = await inspectTenantCleanupScope({
      prisma,
      tenantIdentifier: 'test5',
      uploadDir,
      mode: 'DRY_RUN',
    });

    expect(plan.counts.students).toBe(2);
    expect(plan.counts.expenses).toBe(2);
    expect(plan.counts.expenseTotalAmount).toBe(700);
    expect(plan.counts.expensesByCategory['Electricity & Utilities']?.amount).toBe(450);
    expect(plan.counts.expensesByCategory['Maintenance & Repairs']?.amount).toBe(250);
    expect(plan.counts.studentNotifications).toBe(1);
    expect(plan.counts.preservedNotifications).toBe(1);
    expect(plan.counts.studentEmailLogs).toBe(1);
    expect(plan.counts.preservedEmailLogs).toBe(2);
    expect(plan.counts.studentAuditLogs).toBe(2);
    expect(plan.counts.preservedAuthSecurityAuditLogs).toBe(1);
    expect(plan.counts.preservedConfigSaasAuditLogs).toBe(2); // WebsiteSetting + Expense
    expect(plan.counts.unclassifiedPreservedAuditLogs).toEqual([
      { entityType: 'UnknownModule', action: 'WEIRD_CUSTOM_EVENT', count: 1 },
    ]);
    expect(plan.counts.studentPhotoFiles).toBe(1);

    // Dry-run is completely read-only
    expect(prisma.getState().students).toHaveLength(3);
    expect(prisma.getState().expenses).toHaveLength(3);
    await expect(fs.access(path.join(t5PhotoDir, 'rahul.png'))).resolves.toBeUndefined();
  });

  it('rejects apply when confirmations, schedulers, or backup verification fail, and validates photo path safety', async () => {
    const { test5Id, state } = buildSampleSeed();
    const prisma = createStatefulMockPrisma(state);

    // Photo traversal protection
    expect(() => resolveSafeStudentPhotoDir(uploadDir, 'not-a-uuid')).toThrow(/non-UUID/i);
    expect(extractSafePhotoFilename(`/api/v1/uploads/tenants/${test5Id}/student-photo/../logo.png`, test5Id)).toBeNull();
    expect(extractSafePhotoFilename(`/api/v1/uploads/tenants/${test5Id}/student-photo/rahul.png`, test5Id)).toBe('rahul.png');

    // Wrong confirm slug
    await expect(
      executeTenantStudentAndExpenseCleanup({
        prisma,
        tenantIdentifier: 'test5',
        uploadDir,
        backupDir,
        databaseUrl: 'postgresql://user:pass@localhost:5432/librarypilot',
        confirmSlug: 'apex',
        confirmPhrase: 'DELETE test5 DATA',
        schedulersStopped: true,
        backupRunner: createMockBackupRunner(),
      }),
    ).rejects.toThrow(/--confirm must equal "test5"/i);

    // Wrong confirm phrase
    await expect(
      executeTenantStudentAndExpenseCleanup({
        prisma,
        tenantIdentifier: 'test5',
        uploadDir,
        backupDir,
        databaseUrl: 'postgresql://user:pass@localhost:5432/librarypilot',
        confirmSlug: 'test5',
        confirmPhrase: 'wrong',
        schedulersStopped: true,
        backupRunner: createMockBackupRunner(),
      }),
    ).rejects.toThrow(/Confirmation phrase mismatch/i);

    // Scheduler safety check blocks apply when not stopped or broadcast IN_PROGRESS
    state.whatsappBroadcasts[0]!.status = 'IN_PROGRESS';
    const prismaActiveBroadcast = createStatefulMockPrisma(state);
    await expect(
      executeTenantStudentAndExpenseCleanup({
        prisma: prismaActiveBroadcast,
        tenantIdentifier: 'test5',
        uploadDir,
        backupDir,
        databaseUrl: 'postgresql://user:pass@localhost:5432/librarypilot',
        confirmSlug: 'test5',
        confirmPhrase: 'DELETE test5 DATA',
        schedulersStopped: false,
        backupRunner: createMockBackupRunner(),
      }),
    ).rejects.toThrow(/Scheduler safety check failed/i);

    // Backup verification failure aborts before deleting anything
    const prismaGood = createStatefulMockPrisma(buildSampleSeed().state);
    await expect(
      executeTenantStudentAndExpenseCleanup({
        prisma: prismaGood,
        tenantIdentifier: 'test5',
        uploadDir,
        backupDir,
        databaseUrl: 'postgresql://user:pass@localhost:5432/librarypilot',
        confirmSlug: 'test5',
        confirmPhrase: 'DELETE test5 DATA',
        schedulersStopped: true,
        backupRunner: createMockBackupRunner({ failVerify: true }),
      }),
    ).rejects.toThrow(/backup verification failed/i);
    expect(prismaGood.getState().students).toHaveLength(3);
  });

  it('backs up pg_dump + student photos with SHA-256, deletes only test5 student & expense data in FK order, preserves all config & other tenants, and is idempotent', async () => {
    const { test5Id, otherId, state } = buildSampleSeed();
    const prisma = createStatefulMockPrisma(state);

    const t5PhotoDir = path.join(uploadDir, 'tenants', test5Id, 'student-photo');
    const t5LogoDir = path.join(uploadDir, 'tenants', test5Id, 'logo');
    const otherPhotoDir = path.join(uploadDir, 'tenants', otherId, 'student-photo');
    await fs.mkdir(t5PhotoDir, { recursive: true });
    await fs.mkdir(t5LogoDir, { recursive: true });
    await fs.mkdir(otherPhotoDir, { recursive: true });

    const photoContent = Buffer.from('test5-student-photo-binary');
    await fs.writeFile(path.join(t5PhotoDir, 'rahul.png'), photoContent);
    await fs.writeFile(path.join(t5LogoDir, 'library-logo.png'), 'logo-preserved');
    await fs.writeFile(path.join(otherPhotoDir, 'real.png'), 'other-tenant-photo');

    const result = await executeTenantStudentAndExpenseCleanup({
      prisma,
      tenantIdentifier: 'test5',
      uploadDir,
      backupDir,
      databaseUrl: 'postgresql://librarypilot:secret@localhost:5432/librarypilot',
      confirmSlug: 'test5',
      confirmPhrase: 'DELETE test5 DATA',
      schedulersStopped: true,
      backupRunner: createMockBackupRunner(),
    });

    expect(result.applied).toBe(true);
    expect(result.idempotentNoOp).toBe(false);
    expect(result.deleted).toEqual({
      receipts: 1,
      payments: 1,
      invoice_items: 1,
      invoices: 1,
      attendance: 1,
      bookings: 1,
      membership_renewals: 1,
      admissions: 1,
      whatsapp_logs: 1,
      whatsapp_broadcast_recipients: 1,
      whatsapp_broadcasts: 1,
      notifications: 1,
      email_logs: 1,
      expenses: 2,
      audit_logs: 2,
      students: 2,
    });
    expect(result.deletedPhotoFiles).toBe(1);

    // Backup integrity verified (pg_dump + JSON + photo SHA-256 + manifest)
    expect(result.backup).not.toBeNull();
    expect(result.backup!.pgDumpVerified).toBe(true);
    expect(result.backup!.photosBackupVerified).toBe(true);
    expect(result.backup!.photosBackedUpCount).toBe(1);
    const backedUpPhoto = await fs.readFile(path.join(result.backup!.photosBackupDir, 'rahul.png'));
    expect(createHash('sha256').update(backedUpPhoto).digest('hex')).toBe(
      createHash('sha256').update(photoContent).digest('hex'),
    );
    const snapshotJson = JSON.parse(await fs.readFile(result.backup!.jsonSnapshotFile, 'utf8'));
    expect(snapshotJson.records.expenses).toHaveLength(2);
    expect(snapshotJson.expenseCategoriesReference).toEqual([...EXPENSE_CATEGORIES]);

    // Post-cleanup DB assertions: test5 student & expense operational tables are 0
    const db: MemDbState = prisma.getState();
    expect(db.students.filter((r) => r.tenantId === test5Id)).toHaveLength(0);
    expect(db.admissions.filter((r) => r.tenantId === test5Id)).toHaveLength(0);
    expect(db.bookings.filter((r) => r.tenantId === test5Id)).toHaveLength(0);
    expect(db.invoices.filter((r) => r.tenantId === test5Id)).toHaveLength(0);
    expect(db.payments.filter((r) => r.tenantId === test5Id)).toHaveLength(0);
    expect(db.receipts.filter((r) => r.tenantId === test5Id)).toHaveLength(0);
    expect(db.expenses.filter((r) => r.tenantId === test5Id)).toHaveLength(0);
    expect(db.whatsappLogs.filter((r) => r.tenantId === test5Id)).toHaveLength(0);
    expect(db.whatsappBroadcasts.filter((r) => r.tenantId === test5Id)).toHaveLength(0);

    // Preserved test5 configuration, branding, website, SaaS billing, auth/unclassified audit logs
    expect(db.floors.filter((r) => r.tenantId === test5Id)).toHaveLength(1);
    expect(db.seats.filter((r) => r.tenantId === test5Id)).toHaveLength(2);
    expect(db.shifts.filter((r) => r.tenantId === test5Id)).toHaveLength(1);
    expect(db.feeStructures.filter((r) => r.tenantId === test5Id)).toHaveLength(1);
    expect(db.websiteAnnouncements.filter((r) => r.tenantId === test5Id)).toHaveLength(1);
    expect(db.websiteSliders.filter((r) => r.tenantId === test5Id)).toHaveLength(1);
    expect(db.subscriptions.filter((r) => r.tenantId === test5Id)).toHaveLength(1);
    expect(db.librarySettings.filter((r) => r.tenantId === test5Id)).toHaveLength(1);
    expect(db.notifications.filter((r) => r.tenantId === test5Id)).toHaveLength(1); // SUBSCRIPTION alert kept
    expect(db.emailLogs.filter((r) => r.tenantId === test5Id)).toHaveLength(2); // OWNER_WELCOME & SUBSCRIPTION kept
    expect(db.auditLogs.filter((r) => r.tenantId === test5Id).map((a) => a.id)).toEqual([
      'aud-auth-1',
      'aud-cfg-1',
      'aud-exp-1',
      'aud-unknown-1',
    ]);
    expect(EXPENSE_CATEGORIES.length).toBeGreaterThan(0);

    // Other tenant (apex) 100% untouched
    expect(db.students.filter((r) => r.tenantId === otherId)).toHaveLength(1);
    expect(db.expenses.filter((r) => r.tenantId === otherId)).toHaveLength(1);
    expect(db.invoices.filter((r) => r.tenantId === otherId)).toHaveLength(1);
    expect(db.payments.filter((r) => r.tenantId === otherId)).toHaveLength(1);
    expect(db.notifications.filter((r) => r.tenantId === otherId)).toHaveLength(1);
    expect(db.auditLogs.filter((r) => r.tenantId === otherId)).toHaveLength(1);

    // Disk asset assertions: test5 student photo removed, test5 logo + other tenant photo preserved
    await expect(fs.access(path.join(t5PhotoDir, 'rahul.png'))).rejects.toThrow();
    await expect(fs.access(path.join(t5LogoDir, 'library-logo.png'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(otherPhotoDir, 'real.png'))).resolves.toBeUndefined();

    // Idempotent second run succeeds with zero deletions
    const backupDir2 = path.join(tmpRoot, 'backup-2');
    const secondRun = await executeTenantStudentAndExpenseCleanup({
      prisma,
      tenantIdentifier: 'test5',
      uploadDir,
      backupDir: backupDir2,
      databaseUrl: 'postgresql://librarypilot:secret@localhost:5432/librarypilot',
      confirmSlug: 'test5',
      confirmPhrase: 'DELETE test5 DATA',
      schedulersStopped: true,
      backupRunner: createMockBackupRunner(),
    });
    expect(secondRun.idempotentNoOp).toBe(true);
    expect(secondRun.deleted.students).toBe(0);
    expect(secondRun.deleted.expenses).toBe(0);
  });

  it('rolls back entire DB transaction atomically if an error occurs mid-cleanup and preserves student photos on disk', async () => {
    const { test5Id, state } = buildSampleSeed();
    const prismaFailing = createStatefulMockPrisma(state, { failOnTable: 'expenses' });

    const t5PhotoDir = path.join(uploadDir, 'tenants', test5Id, 'student-photo');
    await fs.mkdir(t5PhotoDir, { recursive: true });
    await fs.writeFile(path.join(t5PhotoDir, 'rahul.png'), 'keep-me-on-rollback');

    await expect(
      executeTenantStudentAndExpenseCleanup({
        prisma: prismaFailing,
        tenantIdentifier: 'test5',
        uploadDir,
        backupDir,
        databaseUrl: 'postgresql://librarypilot:secret@localhost:5432/librarypilot',
        confirmSlug: 'test5',
        confirmPhrase: 'DELETE test5 DATA',
        schedulersStopped: true,
        backupRunner: createMockBackupRunner(),
      }),
    ).rejects.toThrow(/Simulated database failure on table expenses/i);

    // Receipts, payments, invoices, admissions, bookings, students ALL rolled back!
    const dbAfterRollback = prismaFailing.getState();
    expect(dbAfterRollback.receipts).toHaveLength(2);
    expect(dbAfterRollback.payments).toHaveLength(2);
    expect(dbAfterRollback.invoices).toHaveLength(2);
    expect(dbAfterRollback.bookings).toHaveLength(2);
    expect(dbAfterRollback.students).toHaveLength(3);
    expect(dbAfterRollback.expenses).toHaveLength(3);

    // Photo on disk also preserved because unlink runs only after DB commit
    await expect(fs.access(path.join(t5PhotoDir, 'rahul.png'))).resolves.toBeUndefined();
  });

  it('classifies audit log actions fail-closed and tests plain SQL backup helper', async () => {
    expect(classifyAuditLog({ entityType: 'Student', action: 'STUDENT_CREATED' })).toBe('DELETE_STUDENT_OPERATIONAL');
    expect(classifyAuditLog({ entityType: 'Booking', action: 'SEAT_BOOKED' })).toBe('DELETE_STUDENT_OPERATIONAL');
    expect(classifyAuditLog({ entityType: 'LoginOtpChallenge', action: 'LOGIN_SUCCESS' })).toBe('PRESERVE_AUTH_SECURITY');
    expect(classifyAuditLog({ entityType: 'LibrarySetting', action: 'SETTINGS_SAVED' })).toBe('PRESERVE_CONFIG_SAAS');
    expect(classifyAuditLog({ entityType: 'Expense', action: 'EXPENSE_CREATED' })).toBe('PRESERVE_CONFIG_SAAS');
    expect(classifyAuditLog({ entityType: 'UnseenModel', action: 'MYSTERY_ACTION' })).toBe('UNCLASSIFIED_PRESERVED');

    const { test5Id, state } = buildSampleSeed();
    const prisma = createStatefulMockPrisma(state);
    const plan = await inspectTenantCleanupScope({
      prisma,
      tenantIdentifier: test5Id,
      uploadDir,
      mode: 'BACKUP_ONLY',
    });

    const plainRunner: BackupRunner = {
      checkPgDumpAvailable: async () => 'pg_dump 16.4',
      runPgDump: async ({ outputFile }) => {
        await fs.writeFile(outputFile, '-- PostgreSQL database dump\nCREATE TABLE test ();\n', 'utf8');
      },
      verifyPgDump: async ({ dumpFile }) => {
        const content = await fs.readFile(dumpFile, 'utf8');
        return { ok: content.includes('PostgreSQL database dump'), details: 'Verified plain SQL dump' };
      },
    };

    const backup = await createVerifiedCleanupBackup({
      prisma,
      plan,
      backupDir,
      databaseUrl: 'postgresql://u:p@localhost:5432/db',
      pgDumpFormat: 'plain',
      backupRunner: plainRunner,
    });
    expect(backup.pgDumpFormat).toBe('plain');
    expect(backup.pgDumpVerified).toBe(true);
    expect(await fs.readFile(backup.manifestFile, 'utf8')).toContain('psql');
  });

  it('supports explicit --no-backup (skipBackup) while still enforcing confirmations, preserving config, and cleaning tenant data', async () => {
    const { test5Id, otherId, state } = buildSampleSeed();
    const prisma = createStatefulMockPrisma(state);

    const res = await executeTenantStudentAndExpenseCleanup({
      prisma,
      tenantIdentifier: 'test5',
      uploadDir,
      backupDir,
      confirmSlug: 'test5',
      confirmPhrase: 'DELETE test5 DATA',
      schedulersStopped: true,
      skipBackup: true,
    });

    expect(res.applied).toBe(true);
    expect(res.backup).toBeNull();
    expect(res.deleted.students).toBe(2);
    expect(res.deleted.expenses).toBe(2);
    const db: MemDbState = prisma.getState();
    expect(db.students.filter((r) => r.tenantId === test5Id)).toHaveLength(0);
    expect(db.expenses.filter((r) => r.tenantId === test5Id)).toHaveLength(0);
    expect(db.students.filter((r) => r.tenantId === otherId)).toHaveLength(1);
    expect(db.expenses.filter((r) => r.tenantId === otherId)).toHaveLength(1);
  });
});
