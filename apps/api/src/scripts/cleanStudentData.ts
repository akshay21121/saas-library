import 'dotenv/config';
import path from 'node:path';
import readline from 'node:readline/promises';
import { PrismaClient } from '@prisma/client';
import { loadEnv } from '../config/env.js';
import {
  createVerifiedCleanupBackup,
  executeTenantStudentAndExpenseCleanup,
  inspectTenantCleanupScope,
  type CleanupPlanReport,
} from '../modules/maintenance/studentCleanup.service.js';

function getArgValue(args: string[], prefix: string): string | undefined {
  const eqMatch = args.find((a) => a.startsWith(`${prefix}=`));
  if (eqMatch) return eqMatch.slice(prefix.length + 1);
  const idx = args.indexOf(prefix);
  if (idx >= 0 && args[idx + 1] && !args[idx + 1]!.startsWith('--')) {
    return args[idx + 1];
  }
  return undefined;
}

export function printCleanupHelp(): void {
  console.log(`
MasterDesk Library SaaS — Safe Tenant Student & Expense Cleanup Utility

USAGE:
  pnpm --filter @librarypilot/api clean:students --tenant=test5 [OPTIONS]

OPTIONS:
  --tenant=<slug|uuid>         Target library subdomain slug (e.g. test5) or tenant UUID
  --dry-run                    Read-only inspection & counts (DEFAULT mode; makes 0 changes)
  --backup                     Run dry-run inspection + create verified pg_dump & photo backup
  --apply                      Execute transactional cleanup (requires backup + confirmation)
  --confirm=<slug>             Must match resolved tenant subdomain slug (required for --apply)
  --confirm-phrase="<phrase>"  Exact phrase "DELETE <slug> DATA" (or entered interactively)
  --schedulers-stopped         Confirms background schedulers (librarypilot-api) are stopped
  --no-backup                  Skip pg_dump and photo backup during --apply
  --format=custom|plain        pg_dump format (default: custom)
  --output-dir=<dir>           Backup directory (default: ./backups/student-cleanup-<slug>-<ts>)
  --json                       Print JSON report alongside human-readable summary
  --help                       Show this help message

SAFETY RULES:
  * Default execution is strictly READ-ONLY (--dry-run).
  * Never uses TRUNCATE CASCADE, DROP TABLE, or DROP DATABASE.
  * Fails closed if confirmation, RLS check, scheduler check, or pg_dump verification fails.
  * Preserves tenants, owners, SaaS subscriptions, floors, floor plans, seats, shifts,
    fee structures, website pages/sliders/announcements, branding, WhatsApp templates,
    auth/security audit logs, and all other tenants.
`.trim());
}

function formatPlanSummary(plan: CleanupPlanReport): string {
  const lines: string[] = [
    '==============================================================================',
    `Mode         : ${plan.mode}`,
    `Tenant       : ${plan.tenant.name} (slug: ${plan.tenant.subdomainSlug}, id: ${plan.tenant.id})`,
    `Domain       : ${plan.tenant.primaryDomain ?? 'none'} | Status: ${plan.tenant.status}`,
    `Environment  : NODE_ENV=${plan.environment.nodeEnv} | DB=${plan.environment.maskedUrl}`,
    `RLS Check    : ${plan.rlsAndFk.checkedLivePostgres ? `verified ${plan.rlsAndFk.rlsVerifiedTables.length} tables (missing: ${plan.rlsAndFk.rlsMissingTables.length})` : 'skipped (non-PG or mocked client)'}`,
    `Schedulers   : ${plan.schedulerCheck.safeToApply ? 'OK' : `BLOCKED (${plan.schedulerCheck.reasons.join('; ')})`}`,
    '------------------------------------------------------------------------------',
    'RECORDS TO DELETE FOR TENANT:',
    `  students                     : ${plan.counts.students}`,
    `  admissions                   : ${plan.counts.admissions}`,
    `  membership_renewals          : ${plan.counts.membershipRenewals}`,
    `  bookings                     : ${plan.counts.bookings}`,
    `  attendance                   : ${plan.counts.attendance}`,
    `  invoices                     : ${plan.counts.invoices}`,
    `  invoice_items                : ${plan.counts.invoiceItems}`,
    `  payments                     : ${plan.counts.payments}`,
    `  receipts                     : ${plan.counts.receipts}`,
    `  expenses                     : ${plan.counts.expenses} (Total INR ${plan.counts.expenseTotalAmount.toFixed(2)})`,
    `  whatsapp_logs                : ${plan.counts.whatsappLogs}`,
    `  whatsapp_broadcasts          : ${plan.counts.whatsappBroadcasts}`,
    `  whatsapp_broadcast_recipients: ${plan.counts.whatsappBroadcastRecipients}`,
    `  notifications (student/WA)   : ${plan.counts.studentNotifications} (Preserved SaaS/other: ${plan.counts.preservedNotifications})`,
    `  email_logs (student)         : ${plan.counts.studentEmailLogs} (Preserved owner/auth/SaaS: ${plan.counts.preservedEmailLogs})`,
    `  audit_logs (student ops)     : ${plan.counts.studentAuditLogs} (Preserved auth/sec: ${plan.counts.preservedAuthSecurityAuditLogs}, config/SaaS/exp: ${plan.counts.preservedConfigSaasAuditLogs})`,
    `  student-photo files          : ${plan.counts.studentPhotoFiles} (${plan.counts.studentPhotoBytes} bytes)`,
    '------------------------------------------------------------------------------',
    'PRESERVED LIBRARY CONFIGURATION & OTHER TENANTS:',
    `  floors=${plan.preservedSnapshot.floorsCount}, floorPlans=${plan.preservedSnapshot.floorPlansCount}, objects=${plan.preservedSnapshot.floorPlanObjectsCount}, seats=${plan.preservedSnapshot.seatsCount}`,
    `  shifts=${plan.preservedSnapshot.shiftsCount}, feeStructures=${plan.preservedSnapshot.feeStructuresCount}, sliders=${plan.preservedSnapshot.websiteSlidersCount}, announcements=${plan.preservedSnapshot.websiteAnnouncementsCount}`,
    `  librarySettings=${plan.preservedSnapshot.librarySettingsExists}, websiteSettings=${plan.preservedSnapshot.websiteSettingsExists}, subscriptions=${plan.preservedSnapshot.subscriptionsCount}`,
    `  otherTenantsStudents=${plan.preservedSnapshot.otherTenantsStudentsCount}, otherTenantsExpenses=${plan.preservedSnapshot.otherTenantsExpensesCount}`,
  ];

  const categories = Object.entries(plan.counts.expensesByCategory);
  if (categories.length > 0) {
    lines.push('------------------------------------------------------------------------------');
    lines.push('EXPENSE BREAKDOWN BY CATEGORY (category definitions remain preserved):');
    for (const [cat, stats] of categories) {
      lines.push(`  ${cat}: ${stats.count} row(s), amount=${stats.amount.toFixed(2)}`);
    }
  }

  if (plan.counts.unclassifiedPreservedAuditLogs.length > 0) {
    lines.push('------------------------------------------------------------------------------');
    lines.push('UNCLASSIFIED AUDIT LOGS (FAIL-CLOSED — PRESERVED):');
    for (const item of plan.counts.unclassifiedPreservedAuditLogs) {
      lines.push(`  entityType=${item.entityType} | action=${item.action} | count=${item.count}`);
    }
  }

  lines.push('==============================================================================');
  return lines.join('\n');
}

async function promptForPhraseIfInteractive(expectedPhrase: string): Promise<string> {
  if (!process.stdin.isTTY) {
    return '';
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(
      `Confirm irreversible cleanup by typing "${expectedPhrase}": `,
    );
    return answer.trim();
  } finally {
    rl.close();
  }
}

export async function runCleanupCli(argv: string[] = process.argv.slice(2)): Promise<void> {
  if (argv.includes('--help') || argv.includes('-h')) {
    printCleanupHelp();
    return;
  }

  const tenantIdentifier = getArgValue(argv, '--tenant');
  if (!tenantIdentifier) {
    printCleanupHelp();
    throw new Error('Missing required --tenant=<slug|uuid> argument.');
  }

  const apply = argv.includes('--apply');
  const backupOnly = !apply && argv.includes('--backup');
  const mode: 'DRY_RUN' | 'BACKUP_ONLY' | 'APPLY' = apply
    ? 'APPLY'
    : backupOnly
      ? 'BACKUP_ONLY'
      : 'DRY_RUN';
  const jsonOutput = argv.includes('--json');
  const formatRaw = getArgValue(argv, '--format');
  const pgDumpFormat: 'custom' | 'plain' = formatRaw === 'plain' ? 'plain' : 'custom';
  const schedulersStopped = argv.includes('--schedulers-stopped');
  const skipBackup = argv.includes('--no-backup');

  const env = loadEnv();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const defaultOutDir = path.resolve(
    process.cwd(),
    'backups',
    `student-cleanup-${tenantIdentifier.replace(/[^a-zA-Z0-9_-]/g, '_')}-${stamp}`,
  );
  const backupDir = path.resolve(getArgValue(argv, '--output-dir') ?? defaultOutDir);

  const prisma = new PrismaClient();
  try {
    const plan = await inspectTenantCleanupScope({
      prisma,
      tenantIdentifier,
      uploadDir: env.UPLOAD_DIR,
      databaseUrl: env.DATABASE_URL,
      nodeEnv: env.NODE_ENV,
      mode,
      schedulersAcknowledged: schedulersStopped,
    });

    if (!apply) {
      console.log(formatPlanSummary(plan));
      if (backupOnly) {
        const backup = await createVerifiedCleanupBackup({
          prisma,
          plan,
          backupDir,
          databaseUrl: env.DATABASE_URL,
          pgDumpFormat,
        });
        console.log(`Verified backup written to: ${backup.backupDir}`);
        console.log(`  pg_dump   : ${backup.pgDumpFile} (${backup.pgDumpVerificationDetails})`);
        console.log(`  json      : ${backup.jsonSnapshotFile}`);
        console.log(`  photos    : ${backup.photosBackedUpCount} file(s) in ${backup.photosBackupDir}`);
        console.log(`  manifest  : ${backup.manifestFile}`);
      } else {
        console.log('[DRY RUN] Read-only check completed. No data was modified.');
      }
      if (jsonOutput) {
        console.log(JSON.stringify(plan, null, 2));
      }
      return;
    }

    const confirmSlug = getArgValue(argv, '--confirm') ?? '';
    const expectedPhrase = `DELETE ${plan.tenant.subdomainSlug} DATA`;
    const confirmPhrase =
      getArgValue(argv, '--confirm-phrase') ??
      (await promptForPhraseIfInteractive(expectedPhrase));

    console.log(formatPlanSummary(plan));
    const result = await executeTenantStudentAndExpenseCleanup({
      prisma,
      tenantIdentifier,
      uploadDir: env.UPLOAD_DIR,
      backupDir,
      databaseUrl: env.DATABASE_URL,
      nodeEnv: env.NODE_ENV,
      confirmSlug,
      confirmPhrase,
      schedulersStopped,
      skipBackup,
      pgDumpFormat,
    });

    const backupNote = result.backup
      ? `Backup verified at ${result.backup.backupDir}.`
      : 'No backup created (--no-backup).';
    console.log(
      result.idempotentNoOp
        ? `[CLEANUP COMPLETE] Tenant "${result.tenant.subdomainSlug}" was already clean (0 rows removed). ${backupNote}`
        : `[CLEANUP COMPLETE] Deleted student & expense operational data for "${result.tenant.subdomainSlug}". ${backupNote}`,
    );
    if (jsonOutput) {
      console.log(JSON.stringify(result, null, 2));
    }
  } finally {
    await prisma.$disconnect();
  }
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  Boolean(process.argv[1]) &&
  /\/cleanStudentData\.(ts|js)$/.test(process.argv[1]!.replace(/\\/g, '/'));

if (isDirectExecution) {
  runCleanupCli().catch((err) => {
    console.error('[cleanStudentData] Aborted safely:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
