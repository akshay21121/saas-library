import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { withPlatformContext } from '../db/tenantContext.js';
import {
  analyzeAndRepairTenantSeats,
  exportSeatRepairSnapshot,
} from '../modules/seats/seatRepair.service.js';

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const dryRun = !apply;
  const shouldBackup = args.includes('--backup') || apply;
  const skipRestoreMissing = args.includes('--no-restore-missing');
  const tenantArg = args.find((a) => a.startsWith('--tenant='));
  const targetTenantId = tenantArg ? tenantArg.split('=')[1] : undefined;

  const prisma = new PrismaClient();

  try {
    console.log(
      `[repairSeats] Mode: ${dryRun ? 'DRY RUN (no DB writes)' : 'APPLY CHANGES'} | restoreMissing=${!skipRestoreMissing}`,
    );

    if (shouldBackup) {
      const snapshot = await exportSeatRepairSnapshot(prisma, targetTenantId);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupDir = path.resolve(process.cwd(), 'backups');
      await fs.mkdir(backupDir, { recursive: true });
      const backupPath = path.join(backupDir, `seat-repair-backup-${stamp}.json`);
      await fs.writeFile(backupPath, JSON.stringify(snapshot, null, 2), 'utf8');
      console.log(`[repairSeats] Pre-repair snapshot backup saved: ${backupPath}`);
    }

    const tenantIds = targetTenantId
      ? [targetTenantId]
      : await withPlatformContext(async (tx) => {
          const all = await tx.tenant.findMany({ select: { id: true } });
          return all.map((t) => t.id);
        }, prisma);

    for (const tenantId of tenantIds) {
      const report = await analyzeAndRepairTenantSeats(prisma, tenantId, {
        dryRun,
        restoreMissingToFloorPlan: !skipRestoreMissing,
      });
      console.log(JSON.stringify(report, null, 2));
    }

    if (dryRun) {
      console.log('[repairSeats] Dry run completed. Re-run with --apply --backup to apply changes.');
    } else {
      console.log('[repairSeats] Repair completed safely.');
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('[repairSeats] Failed:', err);
  process.exitCode = 1;
});
