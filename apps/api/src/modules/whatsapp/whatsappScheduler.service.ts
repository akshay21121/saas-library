import type { PrismaClient } from '@prisma/client';
import {
  DEFAULT_WHATSAPP_REMINDER_SCHEDULE,
  whatsappReminderScheduleSchema,
  type WhatsappReminderSchedule,
} from '@librarypilot/shared';
import type { AppEnv } from '../../config/env.js';
import { getPrismaClient } from '../../db/prisma.js';
import { withPlatformContext, withTenantContext } from '../../db/tenantContext.js';
import { WhatsappService, type WhatsappTransport } from './whatsapp.service.js';

export interface SchedulerRunSummary {
  tenantsChecked: number;
  sentCount: number;
  deduplicatedCount: number;
  skippedOptOutCount: number;
  failedCount: number;
}

export const DEFAULT_LIBRARY_TIMEZONE = 'Asia/Kolkata';

type ReminderStage = 'BEFORE_DUE' | 'ON_DUE' | 'AFTER_DUE';

export function resolveScheduleFromJson(raw: unknown): WhatsappReminderSchedule {
  const parsed = whatsappReminderScheduleSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : { ...DEFAULT_WHATSAPP_REMINDER_SCHEDULE };
}

export function getZonedDateTimeParts(
  now: Date,
  rawTimezone?: string | null,
): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  timeZone: string;
} {
  const preferred = rawTimezone?.trim() || DEFAULT_LIBRARY_TIMEZONE;
  let timeZone = preferred;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: preferred,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  } catch {
    timeZone = DEFAULT_LIBRARY_TIMEZONE;
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: DEFAULT_LIBRARY_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  }

  const parts = formatter.formatToParts(now);
  const getNum = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);

  return {
    year: getNum('year'),
    month: getNum('month'),
    day: getNum('day'),
    hour: getNum('hour') % 24,
    minute: getNum('minute'),
    timeZone,
  };
}

function parseSendTimeMinutes(sendTime?: string): number {
  if (!sendTime || !/^([01]\d|2[0-3]):[0-5]\d$/.test(sendTime)) {
    return 9 * 60;
  }
  const [hh, mm] = sendTime.split(':').map(Number);
  return (hh ?? 9) * 60 + (mm ?? 0);
}

function resolveScheduledEventForInvoice(
  dueDate: Date | string,
  schedule: WhatsappReminderSchedule,
  localNow: { year: number; month: number; day: number },
): { stage: ReminderStage; eventType: string } | null {
  const due = typeof dueDate === 'string' ? new Date(dueDate) : dueDate;
  if (Number.isNaN(due.getTime())) return null;

  const todayUtc = Date.UTC(localNow.year, localNow.month - 1, localNow.day);
  const dueUtc = Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
  const daysUntilDue = Math.round((dueUtc - todayUtc) / 86_400_000);

  if (schedule.beforeDueEnabled && daysUntilDue === schedule.beforeDueDays) {
    return { stage: 'BEFORE_DUE', eventType: `BEFORE_DUE_${schedule.beforeDueDays}D` };
  }
  if (schedule.onDueEnabled && daysUntilDue === 0) {
    return { stage: 'ON_DUE', eventType: 'ON_DUE' };
  }
  if (schedule.afterDueEnabled && -daysUntilDue === schedule.afterDueDays) {
    return { stage: 'AFTER_DUE', eventType: `AFTER_DUE_${schedule.afterDueDays}D` };
  }
  return null;
}

export class WhatsappReminderScheduler {
  private readonly whatsappService: WhatsappService;
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;

  constructor(
    env: AppEnv,
    private readonly prisma: PrismaClient = getPrismaClient(),
    customTransport?: WhatsappTransport,
  ) {
    this.whatsappService = new WhatsappService(env, prisma, customTransport);
  }

  start(intervalMs = 15 * 60 * 1000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.runOnce().catch((err) => {
        console.error('[WhatsappReminderScheduler] runOnce error:', err);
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

  async runOnce(now = new Date()): Promise<SchedulerRunSummary> {
    if (this.isRunning) {
      return {
        tenantsChecked: 0,
        sentCount: 0,
        deduplicatedCount: 0,
        skippedOptOutCount: 0,
        failedCount: 0,
      };
    }

    this.isRunning = true;
    const summary: SchedulerRunSummary = {
      tenantsChecked: 0,
      sentCount: 0,
      deduplicatedCount: 0,
      skippedOptOutCount: 0,
      failedCount: 0,
    };

    try {
      const candidateSettings = await withPlatformContext(async (tx) => {
        const activeTenants = await tx.tenant.findMany({
          where: { status: { in: ['ACTIVE', 'TRIAL'] } },
          select: { id: true, name: true },
        });
        const tenantIds = activeTenants.map((t) => t.id);
        if (tenantIds.length === 0) return [];

        const settings = await tx.librarySetting.findMany({
          where: { tenantId: { in: tenantIds } },
        });

        return settings.filter(
          (s) =>
            s.whatsappReminderMode === 'AUTOMATIC' &&
            s.whatsappEnabled === true &&
            s.whatsappTemplateApproved !== false &&
            Boolean(s.whatsappTemplateName?.trim()) &&
            Boolean(s.whatsappPhoneId?.trim()),
        );
      }, this.prisma);

      for (const setting of candidateSettings) {
        summary.tenantsChecked += 1;
        const schedule = resolveScheduleFromJson(setting.whatsappSchedule);
        const localNow = getZonedDateTimeParts(now, setting.timezone);
        const localMinutes = localNow.hour * 60 + localNow.minute;
        const sendTimeMinutes = parseSendTimeMinutes(schedule.sendTime);
        if (localMinutes < sendTimeMinutes) {
          continue;
        }

        const phoneNumberId = setting.whatsappPhoneId!.trim();
        const templateName = setting.whatsappTemplateName?.trim() || 'fee_due_reminder';

        const { invoices, existingLogs } = await withTenantContext(
          setting.tenantId,
          async (tx) => {
            const [invRows, logRows] = await Promise.all([
              tx.invoice.findMany({
                where: {
                  tenantId: setting.tenantId,
                  status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] },
                },
                include: {
                  student: {
                    select: {
                      id: true,
                      fullName: true,
                      mobile: true,
                      whatsappOptIn: true,
                      isActive: true,
                    },
                  },
                },
              }),
              tx.whatsappLog?.findMany
                ? tx.whatsappLog.findMany({
                    where: { tenantId: setting.tenantId },
                  })
                : Promise.resolve([]),
            ]);
            return { invoices: invRows, existingLogs: logRows };
          },
          { readOnly: true, client: this.prisma },
        );

        const dispatchedStageKeys = new Set<string>();
        for (const log of existingLogs) {
          if (!log.invoiceId) continue;
          if (log.status !== 'SENT' && log.status !== 'DELIVERED' && log.status !== 'READ') {
            continue;
          }
          const ev = String(log.eventType ?? '');
          if (ev.startsWith('BEFORE_DUE') || String(log.idempotencyKey).endsWith(':BEFORE_DUE')) {
            dispatchedStageKeys.add(`${log.invoiceId}:BEFORE_DUE`);
          } else if (ev === 'ON_DUE' || String(log.idempotencyKey).endsWith(':ON_DUE')) {
            dispatchedStageKeys.add(`${log.invoiceId}:ON_DUE`);
          } else if (
            ev.startsWith('AFTER_DUE') ||
            String(log.idempotencyKey).endsWith(':AFTER_DUE')
          ) {
            dispatchedStageKeys.add(`${log.invoiceId}:AFTER_DUE`);
          }
        }

        for (const inv of invoices) {
          const balanceDue = Math.max(0, Number(inv.totalAmount) - Number(inv.paidAmount));
          if (balanceDue <= 0 || inv.status === 'PAID' || inv.status === 'VOID') {
            continue;
          }
          if (!inv.student || !inv.student.mobile?.trim()) {
            continue;
          }
          if (inv.student.whatsappOptIn === false) {
            summary.skippedOptOutCount += 1;
            continue;
          }

          const scheduled = resolveScheduledEventForInvoice(inv.dueDate, schedule, localNow);
          if (!scheduled) continue;

          const stageKey = `${inv.id}:${scheduled.stage}`;
          if (dispatchedStageKeys.has(stageKey)) {
            summary.deduplicatedCount += 1;
            continue;
          }

          const idempotencyKey = `auto:${setting.tenantId}:${inv.id}:${scheduled.stage}`;
          const dispatch = await this.whatsappService.sendReminderWithIdempotency({
            tenantId: setting.tenantId,
            studentId: inv.studentId,
            invoiceId: inv.id,
            eventType: scheduled.eventType,
            recipient: inv.student.mobile,
            phoneNumberId,
            templateName,
            idempotencyKey,
            bodyVariables: [
              inv.student.fullName,
              `${setting.currency ?? 'INR'} ${balanceDue.toFixed(2)}`,
              inv.invoiceNumber,
              setting.libraryDisplayName ?? 'Library',
            ],
          });

          if (dispatch.deduplicated) {
            dispatchedStageKeys.add(stageKey);
            summary.deduplicatedCount += 1;
          } else if (dispatch.log.status === 'FAILED') {
            summary.failedCount += 1;
            await withTenantContext(
              setting.tenantId,
              async (tx) => {
                if (typeof tx.notification?.updateMany === 'function') {
                  await tx.notification.updateMany({
                    where: { tenantId: setting.tenantId, invoiceId: inv.id },
                    data: { whatsappStatus: 'FAILED' },
                  });
                }
                if (typeof tx.notification?.create === 'function') {
                  const failDedupe = `wa-fail:${setting.tenantId}:${inv.id}:${scheduled.stage}`;
                  const exists =
                    typeof tx.notification.findFirst === 'function'
                      ? await tx.notification.findFirst({ where: { dedupeKey: failDedupe } })
                      : null;
                  if (!exists) {
                    await tx.notification.create({
                      data: {
                        tenantId: setting.tenantId,
                        studentId: inv.studentId,
                        invoiceId: inv.id,
                        category: 'WHATSAPP',
                        eventType: 'WHATSAPP_REMINDER_FAILED',
                        dedupeKey: failDedupe,
                        title: `WhatsApp Reminder Failed — ${inv.student.fullName}`,
                        body: `Automatic reminder for ${inv.invoiceNumber} failed: ${dispatch.log.errorMessage ?? 'Delivery failed'}.`,
                        actionPath: '/owner/billing',
                        whatsappStatus: 'FAILED',
                        metadata: {
                          studentName: inv.student.fullName,
                          invoiceNumber: inv.invoiceNumber,
                          feeAmount: balanceDue,
                          feeDueDate: new Date(inv.dueDate).toISOString().slice(0, 10),
                          errorMessage: dispatch.log.errorMessage ?? 'Delivery failed',
                        },
                      },
                    });
                  }
                }
              },
              { client: this.prisma },
            );
          } else {
            dispatchedStageKeys.add(stageKey);
            summary.sentCount += 1;
            await withTenantContext(
              setting.tenantId,
              async (tx) => {
                if (typeof tx.notification?.updateMany === 'function') {
                  await tx.notification.updateMany({
                    where: { tenantId: setting.tenantId, invoiceId: inv.id },
                    data: { whatsappStatus: dispatch.log.status },
                  });
                }
                await tx.auditLog.create({
                  data: {
                    tenantId: setting.tenantId,
                    actorRole: 'SUPREME_ADMIN',
                    action: 'WHATSAPP_AUTO_REMINDER_DISPATCHED',
                    entityType: 'WhatsappLog',
                    entityId: dispatch.log.id,
                    metadata: {
                      invoiceId: inv.id,
                      invoiceNumber: inv.invoiceNumber,
                      eventType: scheduled.eventType,
                      status: dispatch.log.status,
                    },
                  },
                });
              },
              { client: this.prisma },
            );
          }
        }
      }

      return summary;
    } finally {
      this.isRunning = false;
    }
  }
}
