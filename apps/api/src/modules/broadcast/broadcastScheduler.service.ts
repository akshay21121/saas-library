import type { PrismaClient } from '@prisma/client';
import type { AppEnv } from '../../config/env.js';
import { getPrismaClient } from '../../db/prisma.js';
import { withPlatformContext } from '../../db/tenantContext.js';
import type { TenantFileStorage } from '../../utils/uploads.js';
import { LocalTenantFileStorage } from '../../utils/uploads.js';
import { WhatsappService, type WhatsappTransport } from '../whatsapp/whatsapp.service.js';
import { BroadcastService } from './broadcast.service.js';

export interface BroadcastSchedulerSummary {
  broadcastsChecked: number;
  messagesProcessed: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
}

export class WhatsappBroadcastScheduler {
  private readonly broadcastService: BroadcastService;
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;

  constructor(
    env: AppEnv,
    private readonly prisma: PrismaClient = getPrismaClient(),
    fileStorage: TenantFileStorage = new LocalTenantFileStorage(env.UPLOAD_DIR),
    customTransport?: WhatsappTransport,
    batchDelayMs = 100,
  ) {
    const waService = new WhatsappService(env, prisma, customTransport);
    this.broadcastService = new BroadcastService(
      env,
      fileStorage,
      prisma,
      waService,
      batchDelayMs,
    );
  }

  start(intervalMs = 60 * 1000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.runOnce().catch((err) => {
        console.error('[WhatsappBroadcastScheduler] runOnce error:', err);
      });
    }, intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async runOnce(): Promise<BroadcastSchedulerSummary> {
    if (this.isRunning) {
      return {
        broadcastsChecked: 0,
        messagesProcessed: 0,
        sentCount: 0,
        failedCount: 0,
        skippedCount: 0,
      };
    }

    this.isRunning = true;
    const summary: BroadcastSchedulerSummary = {
      broadcastsChecked: 0,
      messagesProcessed: 0,
      sentCount: 0,
      failedCount: 0,
      skippedCount: 0,
    };

    try {
      const pendingBroadcasts = await withPlatformContext(async (tx) => {
        if (typeof (tx as any).whatsappBroadcast?.findMany !== 'function') return [];
        return (tx as any).whatsappBroadcast.findMany({
          where: {
            whatsappMode: 'AUTOMATIC',
            status: { in: ['PENDING', 'IN_PROGRESS'] },
          },
          orderBy: { createdAt: 'asc' },
          take: 25,
          select: { id: true, tenantId: true },
        });
      }, this.prisma);

      for (const bc of pendingBroadcasts as Array<{ id: string; tenantId: string }>) {
        summary.broadcastsChecked += 1;
        const batchRes = await this.broadcastService.processBroadcastBatch(bc.tenantId, bc.id, {
          batchSize: 25,
        });
        summary.messagesProcessed += batchRes.processed;
        summary.sentCount += batchRes.sent;
        summary.failedCount += batchRes.failed;
        summary.skippedCount += batchRes.skipped;
      }

      return summary;
    } finally {
      this.isRunning = false;
    }
  }
}
