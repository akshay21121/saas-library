import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { EXPENSE_CATEGORIES } from '@librarypilot/shared';
import { getPrismaClient } from '../../db/prisma.js';
import { withPlatformContext, withTenantContext } from '../../db/tenantContext.js';

const execFileAsync = promisify(execFile);
const uuidSchema = z.string().uuid();

export const STUDENT_OPERATIONAL_AUDIT_ENTITY_TYPES = [
  'Student',
  'Admission',
  'Booking',
  'Invoice',
  'Payment',
  'Receipt',
  'Attendance',
  'MembershipRenewal',
  'WhatsappLog',
  'WhatsappBroadcast',
  'WhatsappBroadcastRecipient',
] as const;

export const AUTH_SECURITY_AUDIT_ENTITY_TYPES = [
  'AuthSession',
  'LoginOtpChallenge',
  'AccountToken',
  'User',
  'HttpRequest',
] as const;

export const PRESERVED_CONFIG_SAAS_AUDIT_ENTITY_TYPES = [
  'Tenant',
  'Branch',
  'Floor',
  'FloorPlan',
  'FloorPlanVersion',
  'FloorPlanObject',
  'Seat',
  'Shift',
  'FeeStructure',
  'LibrarySetting',
  'Subscription',
  'SubscriptionPlan',
  'TenantDomain',
  'CustomDomain',
  'WebsiteSetting',
  'WebsitePage',
  'WebsiteSection',
  'WebsiteSlider',
  'WebsiteOffer',
  'WebsiteFaq',
  'WebsiteGalleryItem',
  'WebsiteTestimonial',
  'WebsiteAnnouncement',
  'SaasCmsPage',
  'SaasBlogPost',
  'Enquiry',
  'EnquiryNote',
  'Expense',
] as const;

export const CLEANUP_DELETION_ORDER = [
  'receipts',
  'payments',
  'invoice_items',
  'invoices',
  'attendance',
  'bookings',
  'membership_renewals',
  'admissions',
  'whatsapp_logs',
  'whatsapp_broadcast_recipients',
  'whatsapp_broadcasts',
  'notifications',
  'email_logs',
  'expenses',
  'audit_logs',
  'students',
] as const;

export type AuditClassification =
  | 'DELETE_STUDENT_OPERATIONAL'
  | 'PRESERVE_AUTH_SECURITY'
  | 'PRESERVE_CONFIG_SAAS'
  | 'UNCLASSIFIED_PRESERVED';

export interface ResolvedTenantTarget {
  id: string;
  name: string;
  subdomainSlug: string;
  status: string;
  ownerEmail: string;
  primaryDomain: string | null;
}

export interface AuditLogRowLite {
  id: string;
  tenantId: string | null;
  actorId: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  createdAt: Date;
}

export interface NotificationRowLite {
  id: string;
  tenantId: string | null;
  userId: string | null;
  studentId: string | null;
  invoiceId: string | null;
  admissionId: string | null;
  subscriptionId: string | null;
  category: string;
  eventType: string | null;
  title: string;
}

export interface EmailLogRowLite {
  id: string;
  tenantId: string | null;
  studentId: string | null;
  invoiceId: string | null;
  admissionId: string | null;
  subscriptionId: string | null;
  notificationId: string | null;
  recipient: string;
  template: string;
  eventType: string | null;
}

export interface ExpenseRowLite {
  id: string;
  tenantId: string;
  category: string;
  title: string;
  amount: unknown;
  expenseDate: Date;
  method: string;
}

export interface StudentPhotoCandidate {
  studentId: string | null;
  filename: string;
  fullPath: string;
  relativePath: string;
  sizeBytes: number;
  sha256: string;
}

export interface DatabaseEnvironmentInfo {
  nodeEnv: string;
  host: string;
  port: string;
  database: string;
  schema: string;
  maskedUrl: string;
}

export interface RlsAndFkInspection {
  checkedLivePostgres: boolean;
  rlsVerifiedTables: string[];
  rlsMissingTables: string[];
  restrictForeignKeys: Array<{ table: string; column: string; referencedTable: string }>;
}

export interface SchedulerSafetyCheck {
  safeToApply: boolean;
  inProgressBroadcastCount: number;
  recentAutoSendCountLast5Min: number;
  schedulersAcknowledged: boolean;
  reasons: string[];
}

export interface CleanupCounts {
  students: number;
  admissions: number;
  membershipRenewals: number;
  bookings: number;
  attendance: number;
  invoices: number;
  invoiceItems: number;
  payments: number;
  receipts: number;
  expenses: number;
  expenseTotalAmount: number;
  expensesByCategory: Record<string, { count: number; amount: number }>;
  whatsappLogs: number;
  whatsappBroadcasts: number;
  whatsappBroadcastRecipients: number;
  studentNotifications: number;
  preservedNotifications: number;
  studentEmailLogs: number;
  preservedEmailLogs: number;
  studentAuditLogs: number;
  preservedAuthSecurityAuditLogs: number;
  preservedConfigSaasAuditLogs: number;
  unclassifiedPreservedAuditLogs: Array<{ entityType: string; action: string; count: number }>;
  studentPhotoFiles: number;
  studentPhotoBytes: number;
}

export interface PreservedConfigSnapshot {
  tenantsCount: number;
  usersCount: number;
  subscriptionsCount: number;
  branchesCount: number;
  floorsCount: number;
  floorPlansCount: number;
  floorPlanObjectsCount: number;
  seatsCount: number;
  shiftsCount: number;
  feeStructuresCount: number;
  websiteSlidersCount: number;
  websiteAnnouncementsCount: number;
  librarySettingsExists: boolean;
  websiteSettingsExists: boolean;
  otherTenantsStudentsCount: number;
  otherTenantsExpensesCount: number;
}

export interface CleanupPlanReport {
  mode: 'DRY_RUN' | 'BACKUP_ONLY' | 'APPLY';
  tenant: ResolvedTenantTarget;
  environment: DatabaseEnvironmentInfo;
  rlsAndFk: RlsAndFkInspection;
  schedulerCheck: SchedulerSafetyCheck;
  deletionOrder: readonly string[];
  counts: CleanupCounts;
  preservedSnapshot: PreservedConfigSnapshot;
  studentNotificationIds: string[];
  studentEmailLogIds: string[];
  studentAuditLogIds: string[];
  studentPhotoCandidates: StudentPhotoCandidate[];
  preservedAssetDirectories: string[];
}

export interface VerifiedBackupResult {
  backupDir: string;
  pgDumpFile: string;
  pgDumpFormat: 'custom' | 'plain';
  pgDumpBytes: number;
  pgDumpSha256: string;
  pgDumpVerified: boolean;
  pgDumpVerificationDetails: string;
  jsonSnapshotFile: string;
  jsonSnapshotSha256: string;
  photosBackupDir: string;
  photosBackedUpCount: number;
  photosBackupVerified: boolean;
  manifestFile: string;
  manifestSha256: string;
}

export interface CleanupExecutionResult {
  applied: boolean;
  idempotentNoOp: boolean;
  tenant: ResolvedTenantTarget;
  deleted: Record<string, number>;
  deletedPhotoFiles: number;
  backup: VerifiedBackupResult | null;
  postCleanupCounts: CleanupCounts;
  preservedSnapshotAfter: PreservedConfigSnapshot;
}

export interface BackupRunner {
  checkPgDumpAvailable(): Promise<string>;
  runPgDump(params: {
    databaseUrl: string;
    outputFile: string;
    format: 'custom' | 'plain';
  }): Promise<void>;
  verifyPgDump(params: {
    dumpFile: string;
    format: 'custom' | 'plain';
  }): Promise<{ ok: boolean; details: string }>;
}

export const defaultPgBackupRunner: BackupRunner = {
  async checkPgDumpAvailable(): Promise<string> {
    const { stdout } = await execFileAsync('pg_dump', ['--version']);
    return stdout.trim();
  },

  async runPgDump({ databaseUrl, outputFile, format }): Promise<void> {
    const args = [
      `--dbname=${databaseUrl}`,
      format === 'custom' ? '--format=custom' : '--format=plain',
      '--no-owner',
      '--no-privileges',
      `--file=${outputFile}`,
    ];
    await execFileAsync('pg_dump', args, { maxBuffer: 20 * 1024 * 1024 });
  },

  async verifyPgDump({ dumpFile, format }): Promise<{ ok: boolean; details: string }> {
    const stat = await fs.stat(dumpFile);
    if (!stat.isFile() || stat.size <= 0) {
      return { ok: false, details: 'Backup dump file is missing or empty (0 bytes).' };
    }

    if (format === 'custom') {
      const { stdout } = await execFileAsync('pg_restore', ['--list', dumpFile], {
        maxBuffer: 20 * 1024 * 1024,
      });
      const lines = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith(';'));
      if (lines.length === 0) {
        return { ok: false, details: 'pg_restore --list returned zero archive entries.' };
      }
      return { ok: true, details: `Verified custom archive (${lines.length} TOC entries).` };
    }

    const head = await fs.readFile(dumpFile, 'utf8');
    if (!head.includes('PostgreSQL database dump') && !head.includes('CREATE TABLE')) {
      return { ok: false, details: 'Plain SQL dump did not contain PostgreSQL dump markers.' };
    }
    return { ok: true, details: `Verified plain SQL dump (${stat.size} bytes).` };
  },
};

export function maskDatabaseUrl(rawUrl?: string | null, nodeEnv = process.env.NODE_ENV ?? 'development'): DatabaseEnvironmentInfo {
  if (!rawUrl) {
    return {
      nodeEnv,
      host: 'unknown',
      port: '5432',
      database: 'unknown',
      schema: 'public',
      maskedUrl: '(DATABASE_URL not set)',
    };
  }
  try {
    const parsed = new URL(rawUrl);
    const database = parsed.pathname.replace(/^\//, '') || 'postgres';
    const schema = parsed.searchParams.get('schema') ?? 'public';
    const port = parsed.port || '5432';
    const userPart = parsed.username ? `${parsed.username}:****@` : '';
    return {
      nodeEnv,
      host: parsed.hostname || 'localhost',
      port,
      database,
      schema,
      maskedUrl: `${parsed.protocol}//${userPart}${parsed.hostname}:${port}/${database}?schema=${schema}`,
    };
  } catch {
    return {
      nodeEnv,
      host: 'invalid',
      port: '5432',
      database: 'invalid',
      schema: 'public',
      maskedUrl: '(invalid DATABASE_URL format)',
    };
  }
}

export function classifyAuditLog(log: Pick<AuditLogRowLite, 'entityType' | 'action'>): AuditClassification {
  const entityType = log.entityType.trim();
  const action = log.action.trim().toUpperCase();

  // Never delete authentication, security, OTP, session, or Supreme Admin access events.
  if (
    AUTH_SECURITY_AUDIT_ENTITY_TYPES.includes(entityType as (typeof AUTH_SECURITY_AUDIT_ENTITY_TYPES)[number]) ||
    action.startsWith('AUTH_') ||
    action.startsWith('LOGIN_') ||
    action.startsWith('OTP_') ||
    action.startsWith('PASSWORD_') ||
    action.startsWith('READ_ONLY_') ||
    action.startsWith('SUPREME_ADMIN_') ||
    action.startsWith('SESSION_')
  ) {
    return 'PRESERVE_AUTH_SECURITY';
  }

  // Explicitly preserve library setup, floor/seat/shift/fee structure, website, SaaS & expense-audit configs.
  if (
    PRESERVED_CONFIG_SAAS_AUDIT_ENTITY_TYPES.includes(
      entityType as (typeof PRESERVED_CONFIG_SAAS_AUDIT_ENTITY_TYPES)[number],
    )
  ) {
    return 'PRESERVE_CONFIG_SAAS';
  }

  if (
    STUDENT_OPERATIONAL_AUDIT_ENTITY_TYPES.includes(
      entityType as (typeof STUDENT_OPERATIONAL_AUDIT_ENTITY_TYPES)[number],
    )
  ) {
    return 'DELETE_STUDENT_OPERATIONAL';
  }

  // Fail closed: unknown event types are preserved and reported.
  return 'UNCLASSIFIED_PRESERVED';
}

export function isStudentOrWhatsappNotification(n: NotificationRowLite): boolean {
  if (n.subscriptionId) return false;
  const category = (n.category ?? '').trim().toUpperCase();
  const eventType = (n.eventType ?? '').trim().toUpperCase();
  if (category === 'SUBSCRIPTION') return false;

  if (n.studentId || n.invoiceId || n.admissionId) {
    return true;
  }
  if (['FEE', 'MEMBERSHIP', 'COMBINED_STUDENT', 'WHATSAPP'].includes(category)) {
    return true;
  }
  if (eventType.startsWith('STUDENT_') || eventType.startsWith('WHATSAPP_')) {
    return true;
  }
  return false;
}

export function isStudentEmailLog(e: EmailLogRowLite): boolean {
  if (e.subscriptionId) return false;
  const template = (e.template ?? '').trim().toUpperCase();
  const eventType = (e.eventType ?? '').trim().toUpperCase();

  if (
    template === 'OWNER_WELCOME' ||
    template.includes('OTP') ||
    template.includes('PASSWORD') ||
    template.includes('SUBSCRIPTION') ||
    template.includes('ENQUIRY') ||
    eventType.includes('SUBSCRIPTION')
  ) {
    return false;
  }

  if (e.studentId || e.invoiceId || e.admissionId) {
    return true;
  }
  if (template.startsWith('STUDENT_') || eventType.startsWith('STUDENT_')) {
    return true;
  }
  return false;
}

export function resolveSafeStudentPhotoDir(uploadDir: string, tenantId: string): string {
  if (!uuidSchema.safeParse(tenantId).success) {
    throw new Error(`Refusing student photo resolution for non-UUID tenantId: ${tenantId}`);
  }
  const root = path.resolve(uploadDir);
  const tenantPhotoDir = path.resolve(root, 'tenants', tenantId, 'student-photo');
  const rel = path.relative(root, tenantPhotoDir);
  const expectedRel = path.join('tenants', tenantId, 'student-photo');
  if (rel !== expectedRel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Unsafe student-photo path detected: ${tenantPhotoDir}`);
  }
  return tenantPhotoDir;
}

export function extractSafePhotoFilename(photoUrl: string, tenantId: string): string | null {
  const prefix = `/api/v1/uploads/tenants/${tenantId}/student-photo/`;
  if (!photoUrl.startsWith(prefix)) return null;
  const candidate = photoUrl.slice(prefix.length).split('?')[0] ?? '';
  if (!/^[a-zA-Z0-9._-]+$/.test(candidate) || candidate.includes('..')) {
    return null;
  }
  return candidate;
}

async function sha256File(filePath: string): Promise<string> {
  const buf = await fs.readFile(filePath);
  return createHash('sha256').update(buf).digest('hex');
}

async function sha256Text(text: string): Promise<string> {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export async function resolveTenantByIdentifier(
  prisma: PrismaClient,
  identifier: string,
): Promise<ResolvedTenantTarget> {
  const cleaned = identifier.trim();
  if (!cleaned) {
    throw new Error('Tenant identifier (--tenant=<slug|uuid>) is required.');
  }

  const isUuid = uuidSchema.safeParse(cleaned).success;

  const tenant = await withPlatformContext(async (tx) => {
    const found = await tx.tenant.findFirst({
      where: isUuid
        ? { id: cleaned }
        : { subdomainSlug: cleaned.toLowerCase() },
      include: {
        tenantDomains: {
          where: { isPrimary: true },
          take: 1,
        },
      },
    });
    return found;
  }, prisma);

  if (!tenant) {
    throw new Error(`Target tenant "${cleaned}" could not be resolved in database.`);
  }

  return {
    id: tenant.id,
    name: tenant.name,
    subdomainSlug: tenant.subdomainSlug,
    status: tenant.status,
    ownerEmail: tenant.ownerEmail,
    primaryDomain: tenant.tenantDomains[0]?.hostname ?? null,
  };
}

async function collectStudentPhotoCandidates(
  uploadDir: string,
  tenantId: string,
  photoUrls: Array<string | null>,
): Promise<StudentPhotoCandidate[]> {
  const safeDir = resolveSafeStudentPhotoDir(uploadDir, tenantId);
  const candidates = new Map<string, StudentPhotoCandidate>();

  try {
    const entries = await fs.readdir(safeDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (entry.name.includes('..') || path.isAbsolute(entry.name)) continue;
      const fullPath = path.resolve(safeDir, entry.name);
      const rel = path.relative(safeDir, fullPath);
      if (rel !== entry.name || rel.startsWith('..') || path.isAbsolute(rel)) {
        throw new Error(`Unsafe file path traversal detected inside student-photo dir: ${fullPath}`);
      }
      const stat = await fs.stat(fullPath);
      const sha256 = await sha256File(fullPath);
      candidates.set(entry.name, {
        studentId: null,
        filename: entry.name,
        fullPath,
        relativePath: path.posix.join('tenants', tenantId, 'student-photo', entry.name),
        sizeBytes: stat.size,
        sha256,
      });
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      throw err;
    }
  }

  // Also cross-reference DB photoUrls so any non-standard URL path still inside tenant/student-photo is verified.
  for (const url of photoUrls) {
    if (!url) continue;
    const filename = extractSafePhotoFilename(url, tenantId);
    if (!filename) continue;
    const existing = candidates.get(filename);
    if (existing) continue;
    const fullPath = path.resolve(safeDir, filename);
    const rel = path.relative(safeDir, fullPath);
    if (rel !== filename || rel.startsWith('..') || path.isAbsolute(rel)) {
      continue;
    }
    try {
      const stat = await fs.stat(fullPath);
      if (!stat.isFile()) continue;
      const sha256 = await sha256File(fullPath);
      candidates.set(filename, {
        studentId: null,
        filename,
        fullPath,
        relativePath: path.posix.join('tenants', tenantId, 'student-photo', filename),
        sizeBytes: stat.size,
        sha256,
      });
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err;
    }
  }

  return Array.from(candidates.values());
}

async function inspectRlsAndForeignKeys(prisma: PrismaClient): Promise<RlsAndFkInspection> {
  if (typeof (prisma as any).$queryRawUnsafe !== 'function') {
    return {
      checkedLivePostgres: false,
      rlsVerifiedTables: [],
      rlsMissingTables: [],
      restrictForeignKeys: [],
    };
  }

  try {
    const rlsRows = (await withPlatformContext(async (tx) => {
      return tx.$queryRawUnsafe<
        Array<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>
      >(
        `SELECT relname, relrowsecurity, relforcerowsecurity
         FROM pg_class
         WHERE relkind = 'r'
           AND relnamespace = 'public'::regnamespace
           AND relname = ANY($1)`,
        [...CLEANUP_DELETION_ORDER],
      );
    }, prisma)) as Array<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>;

    const rlsVerifiedTables: string[] = [];
    const rlsMissingTables: string[] = [];
    const byName = new Map(rlsRows.map((r) => [r.relname, r]));
    for (const tbl of CLEANUP_DELETION_ORDER) {
      const r = byName.get(tbl);
      if (r && r.relrowsecurity && r.relforcerowsecurity) {
        rlsVerifiedTables.push(tbl);
      } else {
        rlsMissingTables.push(tbl);
      }
    }

    const fkRows = (await withPlatformContext(async (tx) => {
      return tx.$queryRawUnsafe<
        Array<{ table_name: string; column_name: string; referenced_table: string }>
      >(
        `SELECT
           tc.table_name AS table_name,
           kcu.column_name AS column_name,
           ccu.table_name AS referenced_table
         FROM information_schema.table_constraints AS tc
         JOIN information_schema.key_column_usage AS kcu
           ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
         JOIN information_schema.constraint_column_usage AS ccu
           ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
         JOIN information_schema.referential_constraints AS rc
           ON rc.constraint_name = tc.constraint_name AND rc.constraint_schema = tc.table_schema
         WHERE tc.constraint_type = 'FOREIGN KEY'
           AND tc.table_schema = 'public'
           AND rc.delete_rule = 'RESTRICT'
           AND tc.table_name = ANY($1)`,
        [...CLEANUP_DELETION_ORDER],
      );
    }, prisma)) as Array<{ table_name: string; column_name: string; referenced_table: string }>;

    return {
      checkedLivePostgres: true,
      rlsVerifiedTables,
      rlsMissingTables,
      restrictForeignKeys: fkRows.map((r) => ({
        table: r.table_name,
        column: r.column_name,
        referencedTable: r.referenced_table,
      })),
    };
  } catch {
    return {
      checkedLivePostgres: false,
      rlsVerifiedTables: [],
      rlsMissingTables: [],
      restrictForeignKeys: [],
    };
  }
}

async function computePreservedSnapshot(
  tx: Prisma.TransactionClient,
  tenantId: string,
  prismaForCrossCheck: PrismaClient,
): Promise<PreservedConfigSnapshot> {
  const [
    branchesCount,
    floorsCount,
    floorPlansCount,
    floorPlanObjectsCount,
    seatsCount,
    shiftsCount,
    feeStructuresCount,
    websiteSlidersCount,
    websiteAnnouncementsCount,
    librarySetting,
    websiteSetting,
  ] = await Promise.all([
    tx.branch.count({ where: { tenantId } }),
    tx.floor.count({ where: { tenantId } }),
    tx.floorPlan.count({ where: { tenantId } }),
    tx.floorPlanObject.count({ where: { tenantId } }),
    tx.seat.count({ where: { tenantId } }),
    tx.shift.count({ where: { tenantId } }),
    tx.feeStructure.count({ where: { tenantId } }),
    tx.websiteSlider.count({ where: { tenantId } }),
    tx.websiteAnnouncement.count({ where: { tenantId } }),
    tx.librarySetting.findUnique({ where: { tenantId }, select: { id: true } }),
    tx.websiteSetting.findUnique({ where: { tenantId }, select: { id: true } }),
  ]);

  const platformCounts = await withPlatformContext(async (ptx) => {
    const [
      tenantsCount,
      usersCount,
      subscriptionsCount,
      otherTenantsStudentsCount,
      otherTenantsExpensesCount,
    ] = await Promise.all([
      ptx.tenant.count(),
      ptx.user.count(),
      ptx.subscription.count(),
      ptx.student.count({ where: { tenantId: { not: tenantId } } }),
      ptx.expense.count({ where: { tenantId: { not: tenantId } } }),
    ]);
    return {
      tenantsCount,
      usersCount,
      subscriptionsCount,
      otherTenantsStudentsCount,
      otherTenantsExpensesCount,
    };
  }, prismaForCrossCheck);

  return {
    ...platformCounts,
    branchesCount,
    floorsCount,
    floorPlansCount,
    floorPlanObjectsCount,
    seatsCount,
    shiftsCount,
    feeStructuresCount,
    websiteSlidersCount,
    websiteAnnouncementsCount,
    librarySettingsExists: Boolean(librarySetting),
    websiteSettingsExists: Boolean(websiteSetting),
  };
}

export async function inspectTenantCleanupScope(params: {
  prisma?: PrismaClient;
  tenantIdentifier: string;
  uploadDir: string;
  databaseUrl?: string;
  nodeEnv?: string;
  mode: 'DRY_RUN' | 'BACKUP_ONLY' | 'APPLY';
  schedulersAcknowledged?: boolean;
}): Promise<CleanupPlanReport> {
  const prisma = params.prisma ?? getPrismaClient();
  const tenant = await resolveTenantByIdentifier(prisma, params.tenantIdentifier);
  const environment = maskDatabaseUrl(params.databaseUrl ?? process.env.DATABASE_URL, params.nodeEnv);
  const rlsAndFk = await inspectRlsAndForeignKeys(prisma);

  const inspection = await withTenantContext(
    tenant.id,
    async (tx) => {
      const [
        studentsList,
        admissionsCount,
        membershipRenewalsCount,
        bookingsCount,
        attendanceCount,
        invoicesCount,
        invoiceItemsCount,
        paymentsCount,
        receiptsCount,
        expensesList,
        whatsappLogsCount,
        whatsappBroadcastsList,
        whatsappBroadcastRecipientsCount,
        notificationsList,
        emailLogsList,
        auditLogsList,
      ] = await Promise.all([
        tx.student.findMany({ where: { tenantId: tenant.id }, select: { id: true, photoUrl: true } }),
        tx.admission.count({ where: { tenantId: tenant.id } }),
        typeof (tx as any).membershipRenewal?.count === 'function'
          ? (tx as any).membershipRenewal.count({ where: { tenantId: tenant.id } })
          : Promise.resolve(0),
        tx.booking.count({ where: { tenantId: tenant.id } }),
        tx.attendance.count({ where: { tenantId: tenant.id } }),
        tx.invoice.count({ where: { tenantId: tenant.id } }),
        tx.invoiceItem.count({ where: { tenantId: tenant.id } }),
        tx.payment.count({ where: { tenantId: tenant.id } }),
        tx.receipt.count({ where: { tenantId: tenant.id } }),
        tx.expense.findMany({
          where: { tenantId: tenant.id },
          select: {
            id: true,
            tenantId: true,
            category: true,
            title: true,
            amount: true,
            expenseDate: true,
            method: true,
          },
        }),
        tx.whatsappLog.count({ where: { tenantId: tenant.id } }),
        typeof (tx as any).whatsappBroadcast?.findMany === 'function'
          ? (tx as any).whatsappBroadcast.findMany({
              where: { tenantId: tenant.id },
              select: { id: true, status: true, updatedAt: true },
            })
          : Promise.resolve([]),
        typeof (tx as any).whatsappBroadcastRecipient?.count === 'function'
          ? (tx as any).whatsappBroadcastRecipient.count({ where: { tenantId: tenant.id } })
          : Promise.resolve(0),
        tx.notification.findMany({
          where: { tenantId: tenant.id },
          select: {
            id: true,
            tenantId: true,
            userId: true,
            studentId: true,
            invoiceId: true,
            admissionId: true,
            subscriptionId: true,
            category: true,
            eventType: true,
            title: true,
          },
        }),
        tx.emailLog.findMany({
          where: { tenantId: tenant.id },
          select: {
            id: true,
            tenantId: true,
            studentId: true,
            invoiceId: true,
            admissionId: true,
            subscriptionId: true,
            notificationId: true,
            recipient: true,
            template: true,
            eventType: true,
          },
        }),
        tx.auditLog.findMany({
          where: { tenantId: tenant.id },
          select: {
            id: true,
            tenantId: true,
            actorId: true,
            actorRole: true,
            action: true,
            entityType: true,
            entityId: true,
            createdAt: true,
          },
        }),
      ]);

      const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000);
      const recentAutoSendCountLast5Min = await tx.whatsappLog.count({
        where: {
          tenantId: tenant.id,
          createdAt: { gte: fiveMinAgo },
          channelStatus: { in: ['QUEUED', 'SENT'] },
        },
      });

      const preservedSnapshot = await computePreservedSnapshot(tx, tenant.id, prisma);

      return {
        studentsList,
        admissionsCount,
        membershipRenewalsCount,
        bookingsCount,
        attendanceCount,
        invoicesCount,
        invoiceItemsCount,
        paymentsCount,
        receiptsCount,
        expensesList,
        whatsappLogsCount,
        whatsappBroadcastsList,
        whatsappBroadcastRecipientsCount,
        notificationsList,
        emailLogsList,
        auditLogsList,
        recentAutoSendCountLast5Min,
        preservedSnapshot,
      };
    },
    { readOnly: true, client: prisma },
  );

  // Expense analysis (strictly tenant expenses only; categories config untouched)
  let expenseTotalAmount = 0;
  const expensesByCategory: Record<string, { count: number; amount: number }> = {};
  for (const exp of inspection.expensesList as ExpenseRowLite[]) {
    const amt = Number(exp.amount ?? 0);
    expenseTotalAmount += amt;
    const cat = exp.category || 'Uncategorized';
    const cur = expensesByCategory[cat] ?? { count: 0, amount: 0 };
    cur.count += 1;
    cur.amount = Math.round((cur.amount + amt) * 100) / 100;
    expensesByCategory[cat] = cur;
  }
  expenseTotalAmount = Math.round(expenseTotalAmount * 100) / 100;

  // Notification filtering
  const studentNotificationIds: string[] = [];
  let preservedNotifications = 0;
  for (const n of inspection.notificationsList as NotificationRowLite[]) {
    if (isStudentOrWhatsappNotification(n)) {
      studentNotificationIds.push(n.id);
    } else {
      preservedNotifications += 1;
    }
  }

  // Email log filtering
  const studentEmailLogIds: string[] = [];
  let preservedEmailLogs = 0;
  for (const e of inspection.emailLogsList as EmailLogRowLite[]) {
    if (isStudentEmailLog(e)) {
      studentEmailLogIds.push(e.id);
    } else {
      preservedEmailLogs += 1;
    }
  }

  // Audit log filtering (fail-closed for unknown events)
  const studentAuditLogIds: string[] = [];
  let preservedAuthSecurityAuditLogs = 0;
  let preservedConfigSaasAuditLogs = 0;
  const unclassifiedBuckets = new Map<string, { entityType: string; action: string; count: number }>();

  for (const a of inspection.auditLogsList as AuditLogRowLite[]) {
    const cls = classifyAuditLog(a);
    if (cls === 'DELETE_STUDENT_OPERATIONAL') {
      studentAuditLogIds.push(a.id);
    } else if (cls === 'PRESERVE_AUTH_SECURITY') {
      preservedAuthSecurityAuditLogs += 1;
    } else if (cls === 'PRESERVE_CONFIG_SAAS') {
      preservedConfigSaasAuditLogs += 1;
    } else {
      const key = `${a.entityType}::${a.action}`;
      const existing = unclassifiedBuckets.get(key) ?? {
        entityType: a.entityType,
        action: a.action,
        count: 0,
      };
      existing.count += 1;
      unclassifiedBuckets.set(key, existing);
    }
  }

  const studentPhotoCandidates = await collectStudentPhotoCandidates(
    params.uploadDir,
    tenant.id,
    inspection.studentsList.map((s) => s.photoUrl),
  );
  const studentPhotoBytes = studentPhotoCandidates.reduce((sum, p) => sum + p.sizeBytes, 0);

  const inProgressBroadcastCount = (
    inspection.whatsappBroadcastsList as Array<{ status: string }>
  ).filter((b) => b.status === 'PENDING' || b.status === 'IN_PROGRESS').length;

  const reasons: string[] = [];
  const schedulersAcknowledged = Boolean(params.schedulersAcknowledged);
  if (inProgressBroadcastCount > 0) {
    reasons.push(
      `${inProgressBroadcastCount} WhatsApp broadcast(s) are currently PENDING/IN_PROGRESS for ${tenant.subdomainSlug}. Stop or finish them before cleanup.`,
    );
  }
  if (inspection.recentAutoSendCountLast5Min > 0) {
    reasons.push(
      `${inspection.recentAutoSendCountLast5Min} WhatsApp message(s) queued/sent in the last 5 minutes; ensure background schedulers are stopped before applying.`,
    );
  }
  if (!schedulersAcknowledged && params.mode === 'APPLY') {
    reasons.push(
      'Background schedulers (WhatsappReminderScheduler, WhatsappBroadcastScheduler, NotificationSchedulerService) must be paused/stopped first — pass --schedulers-stopped after stopping librarypilot-api.',
    );
  }

  const schedulerCheck: SchedulerSafetyCheck = {
    safeToApply:
      inProgressBroadcastCount === 0 &&
      inspection.recentAutoSendCountLast5Min === 0 &&
      (params.mode !== 'APPLY' || schedulersAcknowledged),
    inProgressBroadcastCount,
    recentAutoSendCountLast5Min: inspection.recentAutoSendCountLast5Min,
    schedulersAcknowledged,
    reasons,
  };

  return {
    mode: params.mode,
    tenant,
    environment,
    rlsAndFk,
    schedulerCheck,
    deletionOrder: CLEANUP_DELETION_ORDER,
    counts: {
      students: inspection.studentsList.length,
      admissions: inspection.admissionsCount,
      membershipRenewals: inspection.membershipRenewalsCount,
      bookings: inspection.bookingsCount,
      attendance: inspection.attendanceCount,
      invoices: inspection.invoicesCount,
      invoiceItems: inspection.invoiceItemsCount,
      payments: inspection.paymentsCount,
      receipts: inspection.receiptsCount,
      expenses: inspection.expensesList.length,
      expenseTotalAmount,
      expensesByCategory,
      whatsappLogs: inspection.whatsappLogsCount,
      whatsappBroadcasts: inspection.whatsappBroadcastsList.length,
      whatsappBroadcastRecipients: inspection.whatsappBroadcastRecipientsCount,
      studentNotifications: studentNotificationIds.length,
      preservedNotifications,
      studentEmailLogs: studentEmailLogIds.length,
      preservedEmailLogs,
      studentAuditLogs: studentAuditLogIds.length,
      preservedAuthSecurityAuditLogs,
      preservedConfigSaasAuditLogs,
      unclassifiedPreservedAuditLogs: Array.from(unclassifiedBuckets.values()),
      studentPhotoFiles: studentPhotoCandidates.length,
      studentPhotoBytes,
    },
    preservedSnapshot: inspection.preservedSnapshot,
    studentNotificationIds,
    studentEmailLogIds,
    studentAuditLogIds,
    studentPhotoCandidates,
    preservedAssetDirectories: ['logo', 'signature', 'stamp', 'favicon', 'hero-slider', 'gallery', 'floor-plan'],
  };
}

export async function createVerifiedCleanupBackup(params: {
  prisma?: PrismaClient;
  plan: CleanupPlanReport;
  backupDir: string;
  databaseUrl?: string;
  pgDumpFormat?: 'custom' | 'plain';
  backupRunner?: BackupRunner;
}): Promise<VerifiedBackupResult> {
  const prisma = params.prisma ?? getPrismaClient();
  const backupRunner = params.backupRunner ?? defaultPgBackupRunner;
  const format = params.pgDumpFormat ?? 'custom';
  const databaseUrl = params.databaseUrl ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required to run pg_dump backup and verification.');
  }

  await fs.mkdir(params.backupDir, { recursive: true });
  const pgDumpFile = path.join(
    params.backupDir,
    `librarypilot-pre-cleanup-${params.plan.tenant.subdomainSlug}.${format === 'custom' ? 'dump' : 'sql'}`,
  );

  await backupRunner.checkPgDumpAvailable();
  await backupRunner.runPgDump({
    databaseUrl,
    outputFile: pgDumpFile,
    format,
  });

  const pgVerify = await backupRunner.verifyPgDump({ dumpFile: pgDumpFile, format });
  if (!pgVerify.ok) {
    throw new Error(`PostgreSQL backup verification failed: ${pgVerify.details}`);
  }
  const pgDumpStat = await fs.stat(pgDumpFile);
  const pgDumpSha256 = await sha256File(pgDumpFile);

  // Also export a tenant-scoped JSON backup of all deleted rows for instant record-level auditability.
  const tenantSnapshot = await withTenantContext(
    params.plan.tenant.id,
    async (tx) => {
      const tid = params.plan.tenant.id;
      const [
        students,
        admissions,
        membershipRenewals,
        bookings,
        attendance,
        invoices,
        invoiceItems,
        payments,
        receipts,
        expenses,
        whatsappLogs,
        whatsappBroadcasts,
        whatsappBroadcastRecipients,
        notifications,
        emailLogs,
        auditLogs,
      ] = await Promise.all([
        tx.student.findMany({ where: { tenantId: tid } }),
        tx.admission.findMany({ where: { tenantId: tid } }),
        typeof (tx as any).membershipRenewal?.findMany === 'function'
          ? (tx as any).membershipRenewal.findMany({ where: { tenantId: tid } })
          : Promise.resolve([]),
        tx.booking.findMany({ where: { tenantId: tid } }),
        tx.attendance.findMany({ where: { tenantId: tid } }),
        tx.invoice.findMany({ where: { tenantId: tid } }),
        tx.invoiceItem.findMany({ where: { tenantId: tid } }),
        tx.payment.findMany({ where: { tenantId: tid } }),
        tx.receipt.findMany({ where: { tenantId: tid } }),
        tx.expense.findMany({ where: { tenantId: tid } }),
        tx.whatsappLog.findMany({ where: { tenantId: tid } }),
        typeof (tx as any).whatsappBroadcast?.findMany === 'function'
          ? (tx as any).whatsappBroadcast.findMany({ where: { tenantId: tid } })
          : Promise.resolve([]),
        typeof (tx as any).whatsappBroadcastRecipient?.findMany === 'function'
          ? (tx as any).whatsappBroadcastRecipient.findMany({ where: { tenantId: tid } })
          : Promise.resolve([]),
        params.plan.studentNotificationIds.length > 0
          ? tx.notification.findMany({
              where: { tenantId: tid, id: { in: params.plan.studentNotificationIds } },
            })
          : Promise.resolve([]),
        params.plan.studentEmailLogIds.length > 0
          ? tx.emailLog.findMany({
              where: { tenantId: tid, id: { in: params.plan.studentEmailLogIds } },
            })
          : Promise.resolve([]),
        params.plan.studentAuditLogIds.length > 0
          ? tx.auditLog.findMany({
              where: { tenantId: tid, id: { in: params.plan.studentAuditLogIds } },
            })
          : Promise.resolve([]),
      ]);

      return {
        exportedAt: new Date().toISOString(),
        tenant: params.plan.tenant,
        expenseCategoriesReference: [...EXPENSE_CATEGORIES],
        records: {
          students,
          admissions,
          membershipRenewals,
          bookings,
          attendance,
          invoices,
          invoiceItems,
          payments,
          receipts,
          expenses,
          whatsappLogs,
          whatsappBroadcasts,
          whatsappBroadcastRecipients,
          notifications,
          emailLogs,
          auditLogs,
        },
      };
    },
    { readOnly: true, client: prisma },
  );

  const jsonSnapshotFile = path.join(
    params.backupDir,
    `tenant-${params.plan.tenant.subdomainSlug}-cleanup-records.json`,
  );
  const snapshotJson = JSON.stringify(tenantSnapshot, null, 2);
  await fs.writeFile(jsonSnapshotFile, snapshotJson, 'utf8');
  const jsonSnapshotSha256 = await sha256Text(snapshotJson);

  // Back up student photos with SHA-256 verification.
  const photosBackupDir = path.join(params.backupDir, 'student-photos');
  await fs.mkdir(photosBackupDir, { recursive: true });
  let photosBackedUpCount = 0;

  for (const photo of params.plan.studentPhotoCandidates) {
    const destPath = path.resolve(photosBackupDir, photo.filename);
    const rel = path.relative(photosBackupDir, destPath);
    if (rel !== photo.filename || rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`Unsafe backup destination for photo ${photo.filename}`);
    }
    await fs.copyFile(photo.fullPath, destPath);
    const destHash = await sha256File(destPath);
    if (destHash !== photo.sha256) {
      throw new Error(`Student photo backup checksum mismatch for ${photo.filename}`);
    }
    photosBackedUpCount += 1;
  }

  const manifestObj = {
    createdAt: new Date().toISOString(),
    tenant: params.plan.tenant,
    counts: params.plan.counts,
    pgDumpFile,
    pgDumpFormat: format,
    pgDumpBytes: pgDumpStat.size,
    pgDumpSha256,
    pgDumpVerified: pgVerify.ok,
    pgDumpVerificationDetails: pgVerify.details,
    jsonSnapshotFile,
    jsonSnapshotSha256,
    photosBackupDir,
    photosBackedUpCount,
    photosBackupVerified: photosBackedUpCount === params.plan.studentPhotoCandidates.length,
    restoreInstructions: {
      postgresql:
        format === 'custom'
          ? `pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" "${pgDumpFile}"`
          : `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "${pgDumpFile}"`,
      photos: `Copy files from "${photosBackupDir}" back into "<UPLOAD_DIR>/tenants/${params.plan.tenant.id}/student-photo/"`,
    },
  };

  const manifestFile = path.join(params.backupDir, 'backup-manifest.json');
  const manifestJson = JSON.stringify(manifestObj, null, 2);
  await fs.writeFile(manifestFile, manifestJson, 'utf8');
  const manifestSha256 = await sha256Text(manifestJson);

  return {
    backupDir: params.backupDir,
    pgDumpFile,
    pgDumpFormat: format,
    pgDumpBytes: pgDumpStat.size,
    pgDumpSha256,
    pgDumpVerified: pgVerify.ok,
    pgDumpVerificationDetails: pgVerify.details,
    jsonSnapshotFile,
    jsonSnapshotSha256,
    photosBackupDir,
    photosBackedUpCount,
    photosBackupVerified: true,
    manifestFile,
    manifestSha256,
  };
}

function assertPreservedSnapshotIntact(
  before: PreservedConfigSnapshot,
  after: PreservedConfigSnapshot,
): void {
  const keysToCompare: Array<keyof PreservedConfigSnapshot> = [
    'tenantsCount',
    'usersCount',
    'subscriptionsCount',
    'branchesCount',
    'floorsCount',
    'floorPlansCount',
    'floorPlanObjectsCount',
    'seatsCount',
    'shiftsCount',
    'feeStructuresCount',
    'websiteSlidersCount',
    'websiteAnnouncementsCount',
    'librarySettingsExists',
    'websiteSettingsExists',
    'otherTenantsStudentsCount',
    'otherTenantsExpensesCount',
  ];

  for (const key of keysToCompare) {
    if (before[key] !== after[key]) {
      throw new Error(
        `Safety rollback: preserved configuration metric "${key}" changed (${before[key]} -> ${after[key]}).`,
      );
    }
  }
}

export async function executeTenantStudentAndExpenseCleanup(params: {
  prisma?: PrismaClient;
  tenantIdentifier: string;
  uploadDir: string;
  backupDir: string;
  databaseUrl?: string;
  nodeEnv?: string;
  confirmSlug: string;
  confirmPhrase: string;
  schedulersStopped: boolean;
  skipBackup?: boolean;
  pgDumpFormat?: 'custom' | 'plain';
  backupRunner?: BackupRunner;
}): Promise<CleanupExecutionResult> {
  const prisma = params.prisma ?? getPrismaClient();

  const plan = await inspectTenantCleanupScope({
    prisma,
    tenantIdentifier: params.tenantIdentifier,
    uploadDir: params.uploadDir,
    databaseUrl: params.databaseUrl,
    nodeEnv: params.nodeEnv,
    mode: 'APPLY',
    schedulersAcknowledged: params.schedulersStopped,
  });

  // Fail-closed confirmation & safety gates
  const expectedPhrase = `DELETE ${plan.tenant.subdomainSlug} DATA`;
  if (params.confirmSlug.trim().toLowerCase() !== plan.tenant.subdomainSlug.toLowerCase()) {
    throw new Error(
      `Confirmation mismatch: --confirm must equal "${plan.tenant.subdomainSlug}" (got "${params.confirmSlug}").`,
    );
  }
  if (params.confirmPhrase.trim() !== expectedPhrase) {
    throw new Error(
      `Confirmation phrase mismatch: expected exact phrase "${expectedPhrase}".`,
    );
  }
  if (plan.rlsAndFk.checkedLivePostgres && plan.rlsAndFk.rlsMissingTables.length > 0) {
    throw new Error(
      `Safety check failed: PostgreSQL RLS missing on tables: ${plan.rlsAndFk.rlsMissingTables.join(', ')}`,
    );
  }
  if (!plan.schedulerCheck.safeToApply) {
    throw new Error(
      `Scheduler safety check failed: ${plan.schedulerCheck.reasons.join(' | ')}`,
    );
  }

  let backup: VerifiedBackupResult | null = null;
  if (!params.skipBackup) {
    // Always create & verify backup before opening the destructive transaction unless explicitly skipped (--no-backup)
    backup = await createVerifiedCleanupBackup({
      prisma,
      plan,
      backupDir: params.backupDir,
      databaseUrl: params.databaseUrl,
      pgDumpFormat: params.pgDumpFormat,
      backupRunner: params.backupRunner,
    });

    if (!backup.pgDumpVerified || !backup.photosBackupVerified) {
      throw new Error('Aborting cleanup: backup verification did not pass.');
    }
  }

  const totalToDelete =
    plan.counts.students +
    plan.counts.admissions +
    plan.counts.membershipRenewals +
    plan.counts.bookings +
    plan.counts.attendance +
    plan.counts.invoices +
    plan.counts.invoiceItems +
    plan.counts.payments +
    plan.counts.receipts +
    plan.counts.expenses +
    plan.counts.whatsappLogs +
    plan.counts.whatsappBroadcasts +
    plan.counts.whatsappBroadcastRecipients +
    plan.counts.studentNotifications +
    plan.counts.studentEmailLogs +
    plan.counts.studentAuditLogs;

  const deleted: Record<string, number> = {
    receipts: 0,
    payments: 0,
    invoice_items: 0,
    invoices: 0,
    attendance: 0,
    bookings: 0,
    membership_renewals: 0,
    admissions: 0,
    whatsapp_logs: 0,
    whatsapp_broadcast_recipients: 0,
    whatsapp_broadcasts: 0,
    notifications: 0,
    email_logs: 0,
    expenses: 0,
    audit_logs: 0,
    students: 0,
  };

  let preservedSnapshotAfter = plan.preservedSnapshot;

  if (totalToDelete > 0) {
    preservedSnapshotAfter = await withTenantContext(
      plan.tenant.id,
      async (tx) => {
        const tid = plan.tenant.id;

        // Ordered strictly from leaf dependencies -> parent tables (respecting ON DELETE RESTRICT)
        deleted.receipts = (await tx.receipt.deleteMany({ where: { tenantId: tid } })).count;
        deleted.payments = (await tx.payment.deleteMany({ where: { tenantId: tid } })).count;
        deleted.invoice_items = (await tx.invoiceItem.deleteMany({ where: { tenantId: tid } })).count;
        deleted.invoices = (await tx.invoice.deleteMany({ where: { tenantId: tid } })).count;
        deleted.attendance = (await tx.attendance.deleteMany({ where: { tenantId: tid } })).count;
        deleted.bookings = (await tx.booking.deleteMany({ where: { tenantId: tid } })).count;
        deleted.membership_renewals =
          typeof (tx as any).membershipRenewal?.deleteMany === 'function'
            ? (await (tx as any).membershipRenewal.deleteMany({ where: { tenantId: tid } })).count
            : 0;
        deleted.admissions = (await tx.admission.deleteMany({ where: { tenantId: tid } })).count;
        deleted.whatsapp_logs = (await tx.whatsappLog.deleteMany({ where: { tenantId: tid } })).count;
        deleted.whatsapp_broadcast_recipients =
          typeof (tx as any).whatsappBroadcastRecipient?.deleteMany === 'function'
            ? (
                await (tx as any).whatsappBroadcastRecipient.deleteMany({
                  where: { tenantId: tid },
                })
              ).count
            : 0;
        deleted.whatsapp_broadcasts =
          typeof (tx as any).whatsappBroadcast?.deleteMany === 'function'
            ? (await (tx as any).whatsappBroadcast.deleteMany({ where: { tenantId: tid } })).count
            : 0;

        if (plan.studentNotificationIds.length > 0) {
          deleted.notifications = (
            await tx.notification.deleteMany({
              where: { tenantId: tid, id: { in: plan.studentNotificationIds } },
            })
          ).count;
        }
        if (plan.studentEmailLogIds.length > 0) {
          deleted.email_logs = (
            await tx.emailLog.deleteMany({
              where: { tenantId: tid, id: { in: plan.studentEmailLogIds } },
            })
          ).count;
        }

        deleted.expenses = (await tx.expense.deleteMany({ where: { tenantId: tid } })).count;

        if (plan.studentAuditLogIds.length > 0) {
          deleted.audit_logs = (
            await tx.auditLog.deleteMany({
              where: { tenantId: tid, id: { in: plan.studentAuditLogIds } },
            })
          ).count;
        }

        deleted.students = (await tx.student.deleteMany({ where: { tenantId: tid } })).count;

        const afterSnap = await computePreservedSnapshot(tx, tid, prisma);
        assertPreservedSnapshotIntact(plan.preservedSnapshot, afterSnap);
        return afterSnap;
      },
      { client: prisma },
    );
  }

  // Delete student photo files ONLY after DB transaction commits safely (backed up already with SHA-256)
  let deletedPhotoFiles = 0;
  const safePhotoDir = resolveSafeStudentPhotoDir(params.uploadDir, plan.tenant.id);
  for (const photo of plan.studentPhotoCandidates) {
    const targetPath = path.resolve(safePhotoDir, photo.filename);
    const rel = path.relative(safePhotoDir, targetPath);
    if (rel !== photo.filename || rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`Refusing unsafe student photo deletion outside tenant photo folder: ${targetPath}`);
    }
    try {
      await fs.unlink(targetPath);
      deletedPhotoFiles += 1;
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        throw err;
      }
    }
  }

  const postPlan = await inspectTenantCleanupScope({
    prisma,
    tenantIdentifier: plan.tenant.id,
    uploadDir: params.uploadDir,
    databaseUrl: params.databaseUrl,
    nodeEnv: params.nodeEnv,
    mode: 'DRY_RUN',
    schedulersAcknowledged: params.schedulersStopped,
  });

  return {
    applied: true,
    idempotentNoOp: totalToDelete === 0 && deletedPhotoFiles === 0,
    tenant: plan.tenant,
    deleted,
    deletedPhotoFiles,
    backup,
    postCleanupCounts: postPlan.counts,
    preservedSnapshotAfter,
  };
}
