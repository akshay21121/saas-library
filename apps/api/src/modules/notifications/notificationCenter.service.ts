import type { Prisma, PrismaClient } from '@prisma/client';
import {
  DEFAULT_MEMBERSHIP_EXPIRY_SCHEDULE,
  DEFAULT_WHATSAPP_REMINDER_SCHEDULE,
  ERROR_CODES,
  membershipExpiryScheduleSchema,
  whatsappReminderScheduleSchema,
  type AppRole,
  type ListNotificationsQuery,
  type MarkManualWhatsappOpenedInput,
  type MembershipExpirySchedule,
  type NotificationFilter,
  type UpdateNotificationPreferencesInput,
} from '@librarypilot/shared';
import type { AppEnv } from '../../config/env.js';
import { getPrismaClient } from '../../db/prisma.js';
import { withPlatformContext, withTenantContext } from '../../db/tenantContext.js';
import { AppError } from '../../utils/errors.js';
import { isValidEmailAddress, type EmailService } from '../email/email.service.js';
import { getZonedDateTimeParts } from '../whatsapp/whatsappScheduler.service.js';

export interface NotificationRunSummary {
  tenantsChecked: number;
  studentNotificationsCreated: number;
  combinedAlertsCreated: number;
  emailsSent: number;
  emailsFailed: number;
  emailsSkippedNoEmail: number;
  emailsSkippedDisabled: number;
  subscriptionAlertsCreated: number;
  deduplicatedCount: number;
}

export interface UnifiedHistoryItem {
  id: string;
  source: 'IN_APP' | 'EMAIL' | 'WHATSAPP';
  category: string;
  eventType: string;
  title: string;
  subjectName: string;
  recipient: string | null;
  relatedLabel: string | null;
  amount: number | null;
  dueOrExpiryDate: string | null;
  channel: 'IN_APP' | 'EMAIL' | 'WHATSAPP';
  status: string;
  failureReason: string | null;
  isRead: boolean | null;
  notificationId: string | null;
  actionPath: string | null;
  createdAt: string;
  updatedAt: string;
}

function resolveMembershipSchedule(raw: unknown): MembershipExpirySchedule {
  const parsed = membershipExpiryScheduleSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : { ...DEFAULT_MEMBERSHIP_EXPIRY_SCHEDULE };
}

function resolveWhatsappSchedule(raw: unknown) {
  const parsed = whatsappReminderScheduleSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : { ...DEFAULT_WHATSAPP_REMINDER_SCHEDULE };
}

function diffCalendarDaysUtc(targetDate: Date | string, localNow: { year: number; month: number; day: number }): number | null {
  const d = typeof targetDate === 'string' ? new Date(targetDate) : targetDate;
  if (Number.isNaN(d.getTime())) return null;
  const targetUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const todayUtc = Date.UTC(localNow.year, localNow.month - 1, localNow.day);
  return Math.round((targetUtc - todayUtc) / 86_400_000);
}

function formatDateIso(dateValue: Date | string): string {
  const d = typeof dateValue === 'string' ? new Date(dateValue) : dateValue;
  return d.toISOString().slice(0, 10);
}

function formatLocalDateStr(localNow: { year: number; month: number; day: number }): string {
  return `${localNow.year}-${String(localNow.month).padStart(2, '0')}-${String(localNow.day).padStart(2, '0')}`;
}

function matchesNotificationFilter(
  item: {
    isRead?: boolean | null;
    category?: string | null;
    eventType?: string | null;
    channel?: 'IN_APP' | 'EMAIL' | 'WHATSAPP';
    whatsappStatus?: string | null;
    emailStatus?: string | null;
    status?: string | null;
  },
  filter: NotificationFilter,
): boolean {
  if (filter === 'all') return true;
  if (filter === 'unread') return item.isRead === false;
  if (filter === 'fee') {
    return (
      item.category === 'FEE' ||
      item.category === 'COMBINED_STUDENT' ||
      String(item.eventType ?? '').includes('FEE')
    );
  }
  if (filter === 'membership') {
    return (
      item.category === 'MEMBERSHIP' ||
      item.category === 'COMBINED_STUDENT' ||
      String(item.eventType ?? '').includes('MEMBERSHIP')
    );
  }
  if (filter === 'subscription') {
    return item.category === 'SUBSCRIPTION' || String(item.eventType ?? '').includes('SUBSCRIPTION');
  }
  if (filter === 'email') {
    return (
      item.channel === 'EMAIL' ||
      item.category === 'EMAIL' ||
      Boolean(item.emailStatus && item.emailStatus !== 'NOT_SENT')
    );
  }
  if (filter === 'whatsapp') {
    return (
      item.channel === 'WHATSAPP' ||
      item.category === 'WHATSAPP' ||
      Boolean(item.whatsappStatus && item.whatsappStatus !== 'NOT_SENT')
    );
  }
  if (filter === 'failed') {
    return (
      item.status === 'FAILED' ||
      item.emailStatus === 'FAILED' ||
      item.whatsappStatus === 'FAILED' ||
      String(item.eventType ?? '').includes('FAILED')
    );
  }
  return true;
}

export class NotificationCenterService {
  constructor(
    private readonly prisma: PrismaClient = getPrismaClient(),
  ) {}

  async listOwnerNotifications(
    tenantId: string,
    query: Partial<ListNotificationsQuery> = {},
    readOnly = true,
  ) {
    const filter = query.filter ?? 'all';
    const limit = query.limit ?? 50;

    return withTenantContext(
      tenantId,
      async (tx) => {
        const [allNotifs, latestSub, setting] = await Promise.all([
          tx.notification.findMany({
            where: { tenantId },
            orderBy: { createdAt: 'desc' },
            take: 200,
          }),
          typeof tx.subscription?.findFirst === 'function'
            ? tx.subscription.findFirst({
                where: { tenantId },
                orderBy: { createdAt: 'desc' },
                include: { plan: true },
              })
            : Promise.resolve(null),
          typeof tx.librarySetting?.findFirst === 'function'
            ? tx.librarySetting.findFirst({
                where: { tenantId },
                select: {
                  timezone: true,
                  studentEmailNotificationsEnabled: true,
                  membershipExpirySchedule: true,
                  whatsappReminderMode: true,
                  whatsappEnabled: true,
                  whatsappPhoneId: true,
                },
              })
            : Promise.resolve(null),
        ]);

        const unreadCount = allNotifs.filter((n: any) => n.isRead === false).length;
        const filtered = allNotifs
          .filter((n: any) => matchesNotificationFilter(n, filter))
          .slice(0, limit);

        let subscriptionAlert: {
          planName: string;
          status: string;
          expiryDate: string;
          daysRemaining: number;
          isExpired: boolean;
        } | null = null;

        if (latestSub && (latestSub.status === 'ACTIVE' || latestSub.status === 'TRIALING' || latestSub.status === 'EXPIRED' || latestSub.status === 'PAST_DUE')) {
          const expiry =
            latestSub.status === 'TRIALING'
              ? (latestSub.trialEndsAt ?? latestSub.endsAt)
              : (latestSub.endsAt ?? latestSub.trialEndsAt);
          if (expiry) {
            const localNow = getZonedDateTimeParts(new Date(), setting?.timezone);
            const daysRemaining = diffCalendarDaysUtc(expiry, localNow);
            if (daysRemaining !== null && daysRemaining <= 7) {
              subscriptionAlert = {
                planName: (latestSub as any).plan?.name ?? 'SaaS Plan',
                status: latestSub.status,
                expiryDate: formatDateIso(expiry),
                daysRemaining,
                isExpired: daysRemaining < 0 || latestSub.status === 'EXPIRED',
              };
            }
          }
        }

        return {
          notifications: filtered,
          unreadCount,
          subscriptionAlert,
          preferences: setting
            ? {
                studentEmailNotificationsEnabled: setting.studentEmailNotificationsEnabled ?? true,
                membershipExpirySchedule: resolveMembershipSchedule(setting.membershipExpirySchedule),
                whatsappReminderMode: setting.whatsappReminderMode ?? 'MANUAL',
                whatsappConfigured: Boolean(setting.whatsappEnabled && setting.whatsappPhoneId),
              }
            : null,
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async getOwnerNotificationHistory(
    tenantId: string,
    query: Partial<ListNotificationsQuery> = {},
    readOnly = true,
  ) {
    const filter = query.filter ?? 'all';
    const limit = query.limit ?? 100;

    return withTenantContext(
      tenantId,
      async (tx) => {
        const [notifs, emailLogs, whatsappLogs, students] = await Promise.all([
          tx.notification.findMany({
            where: { tenantId },
            orderBy: { createdAt: 'desc' },
            take: 150,
          }),
          typeof tx.emailLog?.findMany === 'function'
            ? tx.emailLog.findMany({
                where: { tenantId },
                orderBy: { createdAt: 'desc' },
                take: 150,
              })
            : Promise.resolve([]),
          typeof tx.whatsappLog?.findMany === 'function'
            ? tx.whatsappLog.findMany({
                where: { tenantId },
                orderBy: { createdAt: 'desc' },
                take: 150,
              })
            : Promise.resolve([]),
          typeof tx.student?.findMany === 'function'
            ? tx.student.findMany({
                where: { tenantId },
                select: { id: true, fullName: true, mobile: true, email: true },
              })
            : Promise.resolve([]),
        ]);

        const studentMap = new Map<string, { fullName: string; mobile: string; email?: string | null }>();
        for (const s of students) {
          studentMap.set(s.id, s);
        }

        const items: UnifiedHistoryItem[] = [];

        for (const n of notifs as any[]) {
          const meta = (n.metadata && typeof n.metadata === 'object' ? n.metadata : {}) as Record<string, any>;
          items.push({
            id: `inapp:${n.id}`,
            source: 'IN_APP',
            category: n.category ?? 'SYSTEM',
            eventType: n.eventType ?? 'SYSTEM_ALERT',
            title: n.title,
            subjectName:
              (n.studentId && studentMap.get(n.studentId)?.fullName) ||
              meta.studentName ||
              meta.libraryName ||
              'Library Notification',
            recipient: null,
            relatedLabel: meta.relatedLabel ?? meta.invoiceNumber ?? meta.admissionNo ?? meta.planName ?? null,
            amount: typeof meta.feeAmount === 'number' ? meta.feeAmount : null,
            dueOrExpiryDate: meta.feeDueDate ?? meta.membershipExpiryDate ?? meta.expiryDate ?? null,
            channel: 'IN_APP',
            status: n.isRead ? 'READ' : 'UNREAD',
            failureReason: null,
            isRead: n.isRead,
            notificationId: n.id,
            actionPath: n.actionPath ?? null,
            createdAt: new Date(n.createdAt).toISOString(),
            updatedAt: new Date(n.updatedAt ?? n.createdAt).toISOString(),
          });
        }

        for (const e of emailLogs as any[]) {
          const derivedCategory =
            e.subscriptionId || String(e.template ?? '').includes('SUBSCRIPTION')
              ? 'SUBSCRIPTION'
              : String(e.template ?? '').includes('COMBINED')
                ? 'COMBINED_STUDENT'
                : String(e.template ?? '').includes('MEMBERSHIP') || e.admissionId
                  ? 'MEMBERSHIP'
                  : 'FEE';
          const status = e.channelStatus ?? (e.status === 'SENT' ? 'PROVIDER_ACCEPTED' : e.status);
          items.push({
            id: `email:${e.id}`,
            source: 'EMAIL',
            category: derivedCategory,
            eventType: e.eventType ?? e.template ?? 'EMAIL_NOTIFICATION',
            title: e.subject,
            subjectName:
              (e.studentId && studentMap.get(e.studentId)?.fullName) ||
              e.recipient ||
              'Recipient',
            recipient: e.recipient,
            relatedLabel: e.template,
            amount: null,
            dueOrExpiryDate: null,
            channel: 'EMAIL',
            status,
            failureReason: e.errorMessage ?? null,
            isRead: null,
            notificationId: e.notificationId ?? null,
            actionPath: e.studentId ? '/owner/students' : e.subscriptionId ? '/owner/reports' : null,
            createdAt: new Date(e.createdAt).toISOString(),
            updatedAt: new Date(e.updatedAt ?? e.sentAt ?? e.createdAt).toISOString(),
          });
        }

        for (const w of whatsappLogs as any[]) {
          const status = w.channelStatus ?? w.status;
          const ev = String(w.eventType ?? 'WHATSAPP_REMINDER');
          const title =
            ev.includes('WELCOME')
              ? 'WhatsApp Welcome Message'
              : ev.includes('RECEIPT')
                ? 'WhatsApp Payment Receipt'
                : `WhatsApp: ${w.templateName}`;
          const actionPath = ev.includes('WELCOME') ? '/owner/students' : '/owner/billing';
          items.push({
            id: `wa:${w.id}`,
            source: 'WHATSAPP',
            category: 'WHATSAPP',
            eventType: ev,
            title,
            subjectName:
              (w.studentId && studentMap.get(w.studentId)?.fullName) ||
              w.recipient ||
              'Student',
            recipient: w.recipient,
            relatedLabel: w.templateName,
            amount: null,
            dueOrExpiryDate: null,
            channel: 'WHATSAPP',
            status,
            failureReason: w.errorMessage ?? null,
            isRead: null,
            notificationId: w.notificationId ?? null,
            actionPath,
            createdAt: new Date(w.createdAt).toISOString(),
            updatedAt: new Date(w.updatedAt ?? w.readAt ?? w.deliveredAt ?? w.sentAt ?? w.createdAt).toISOString(),
          });
        }

        items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

        const filtered = items
          .filter((item) =>
            matchesNotificationFilter(
              {
                isRead: item.isRead,
                category: item.category,
                eventType: item.eventType,
                channel: item.channel,
                status: item.status,
              },
              filter,
            ),
          )
          .slice(0, limit);

        return { items: filtered, total: filtered.length };
      },
      { readOnly, client: this.prisma },
    );
  }

  async markAllNotificationsRead(tenantId: string) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const now = new Date();
        if (typeof tx.notification?.updateMany === 'function') {
          const res = await tx.notification.updateMany({
            where: { tenantId, isRead: false },
            data: { isRead: true, readAt: now },
          });
          return { updated: res.count ?? 0 };
        }
        return { updated: 0 };
      },
      { client: this.prisma },
    );
  }

  async updateOwnerPreferences(
    tenantId: string,
    input: UpdateNotificationPreferencesInput,
    actor: { userId: string; role: AppRole; ipAddress?: string },
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const current = await tx.librarySetting.findFirst({ where: { tenantId } });
        if (!current) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Library settings not found');
        }

        const nextData: Record<string, unknown> = {};
        if (input.studentEmailNotificationsEnabled !== undefined) {
          nextData.studentEmailNotificationsEnabled = input.studentEmailNotificationsEnabled;
        }
        if (input.membershipExpirySchedule !== undefined) {
          nextData.membershipExpirySchedule =
            input.membershipExpirySchedule as unknown as Prisma.InputJsonValue;
        }

        const updated = await tx.librarySetting.update({
          where: { tenantId },
          data: nextData,
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'NOTIFICATION_PREFERENCES_UPDATED',
            entityType: 'LibrarySetting',
            entityId: updated.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: nextData as unknown as Prisma.InputJsonValue,
          },
        });

        return {
          studentEmailNotificationsEnabled: updated.studentEmailNotificationsEnabled ?? true,
          membershipExpirySchedule: resolveMembershipSchedule(updated.membershipExpirySchedule),
        };
      },
      { client: this.prisma },
    );
  }

  async recordManualWhatsappOpened(
    tenantId: string,
    input: MarkManualWhatsappOpenedInput,
    actor: { userId: string; role: AppRole; ipAddress?: string },
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const [student, setting] = await Promise.all([
          tx.student.findFirst({ where: { id: input.studentId, tenantId } }),
          tx.librarySetting.findFirst({ where: { tenantId } }),
        ]);

        if (!student) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Student not found');
        }

        const msgCategory = input.messageCategory ?? 'FEE_REMINDER';
        const logEventType =
          msgCategory === 'ADMISSION_WELCOME'
            ? 'MANUAL_WELCOME_OPENED'
            : msgCategory === 'PAYMENT_RECEIPT'
              ? 'MANUAL_RECEIPT_OPENED'
              : 'MANUAL_WHATSAPP_OPENED';
        const templateName =
          msgCategory === 'ADMISSION_WELCOME'
            ? setting?.whatsappWelcomeMessage?.trim()
              ? 'owner_custom_welcome'
              : 'manual_welcome_default'
            : msgCategory === 'PAYMENT_RECEIPT'
              ? setting?.whatsappReceiptMessage?.trim()
                ? 'owner_custom_receipt'
                : 'manual_receipt_default'
              : setting?.whatsappCustomMessage?.trim()
                ? 'owner_custom_manual'
                : 'manual_whatsapp_default';

        const entityRef = input.paymentId ?? input.invoiceId ?? input.admissionId ?? 'general';
        // Manual click does NOT mark as SENT/DELIVERED; records QUEUED + MANUALLY_OPENED honestly.
        const idempotencyKey = `manual-open:${tenantId}:${msgCategory}:${input.studentId}:${entityRef}:${Date.now()}`;
        const log = await tx.whatsappLog.create({
          data: {
            tenantId,
            studentId: student.id,
            invoiceId: input.invoiceId ?? null,
            admissionId: input.admissionId ?? null,
            paymentId: input.paymentId ?? null,
            notificationId: input.notificationId ?? null,
            eventType: logEventType,
            recipient: student.mobile,
            templateName,
            idempotencyKey,
            status: 'QUEUED',
            channelStatus: 'MANUALLY_OPENED',
            attempts: 1,
          },
        });

        if (typeof tx.notification?.updateMany === 'function') {
          if (input.notificationId) {
            await tx.notification.updateMany({
              where: {
                tenantId,
                id: input.notificationId,
                whatsappStatus: { notIn: ['SENT', 'DELIVERED', 'READ'] },
              },
              data: { whatsappStatus: 'MANUALLY_OPENED' },
            });
          } else if (msgCategory === 'FEE_REMINDER') {
            await tx.notification.updateMany({
              where: {
                tenantId,
                studentId: student.id,
                ...(input.invoiceId ? { invoiceId: input.invoiceId } : {}),
                whatsappStatus: { notIn: ['SENT', 'DELIVERED', 'READ'] },
              },
              data: { whatsappStatus: 'MANUALLY_OPENED' },
            });
          }
        }

        if (
          (msgCategory === 'ADMISSION_WELCOME' || msgCategory === 'PAYMENT_RECEIPT') &&
          typeof tx.notification?.create === 'function'
        ) {
          const notifDedupe = `wa-manual:${msgCategory}:${tenantId}:${student.id}:${entityRef}`;
          const existingNotif =
            typeof tx.notification.findFirst === 'function'
              ? await tx.notification.findFirst({ where: { dedupeKey: notifDedupe } })
              : null;

          if (!existingNotif) {
            await tx.notification.create({
              data: {
                tenantId,
                studentId: student.id,
                invoiceId: input.invoiceId ?? null,
                admissionId: input.admissionId ?? null,
                category: 'WHATSAPP',
                eventType:
                  msgCategory === 'ADMISSION_WELCOME'
                    ? 'WHATSAPP_WELCOME_OPENED'
                    : 'WHATSAPP_RECEIPT_OPENED',
                dedupeKey: notifDedupe,
                title:
                  msgCategory === 'ADMISSION_WELCOME'
                    ? `Welcome WhatsApp Opened — ${student.fullName}`
                    : `Payment Receipt WhatsApp Opened — ${student.fullName}`,
                body:
                  msgCategory === 'ADMISSION_WELCOME'
                    ? `Admission welcome WhatsApp message prepared and opened manually for ${student.fullName} (${student.mobile}).`
                    : `Payment receipt WhatsApp message prepared and opened manually for ${student.fullName} (${student.mobile}).`,
                actionPath: msgCategory === 'ADMISSION_WELCOME' ? '/owner/students' : '/owner/billing',
                whatsappStatus: 'MANUALLY_OPENED',
                metadata: {
                  studentName: student.fullName,
                  messageCategory: msgCategory,
                  paymentId: input.paymentId ?? null,
                } as Prisma.InputJsonValue,
              },
            });
          }
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'WHATSAPP_MANUAL_LINK_OPENED',
            entityType: 'WhatsappLog',
            entityId: log.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              studentId: student.id,
              messageCategory: msgCategory,
              invoiceId: input.invoiceId ?? null,
              admissionId: input.admissionId ?? null,
              paymentId: input.paymentId ?? null,
              channelStatus: 'MANUALLY_OPENED',
            },
          },
        });

        return { log, channelStatus: 'MANUALLY_OPENED' as const };
      },
      { client: this.prisma },
    );
  }

  async listAdminNotifications(
    adminUserId: string,
    query: Partial<ListNotificationsQuery> = {},
  ) {
    const filter = query.filter ?? 'all';
    const limit = query.limit ?? 50;

    return withPlatformContext(async (tx) => {
      const all = await tx.notification.findMany({
        where: {
          tenantId: null,
          OR: [{ userId: null }, { userId: adminUserId }],
        },
        orderBy: { createdAt: 'desc' },
        take: 150,
      });
      const unreadCount = all.filter((n: any) => !n.isRead).length;
      const notifications = all
        .filter((n: any) => matchesNotificationFilter(n, filter))
        .slice(0, limit);
      return { notifications, unreadCount };
    }, this.prisma);
  }

  async markAdminNotificationRead(adminUserId: string, notificationId: string) {
    return withPlatformContext(async (tx) => {
      const existing = await tx.notification.findFirst({
        where: {
          id: notificationId,
          tenantId: null,
          OR: [{ userId: null }, { userId: adminUserId }],
        },
      });
      if (!existing) {
        throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Notification not found');
      }
      return tx.notification.update({
        where: { id: notificationId },
        data: { isRead: true, readAt: new Date() },
      });
    }, this.prisma);
  }

  async markAllAdminNotificationsRead(adminUserId: string) {
    return withPlatformContext(async (tx) => {
      const res = await tx.notification.updateMany({
        where: {
          tenantId: null,
          isRead: false,
          OR: [{ userId: null }, { userId: adminUserId }],
        },
        data: { isRead: true, readAt: new Date() },
      });
      return { updated: res.count };
    }, this.prisma);
  }
}

export class NotificationSchedulerService {
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;

  constructor(
    _env: AppEnv,
    private readonly emailService: EmailService,
    private readonly prisma: PrismaClient = getPrismaClient(),
  ) {}

  start(intervalMs = 30 * 60 * 1000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.runOnce().catch((err) => {
        console.error('[NotificationSchedulerService] runOnce error:', err);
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

  async runOnce(now = new Date()): Promise<NotificationRunSummary> {
    if (this.isRunning) {
      return {
        tenantsChecked: 0,
        studentNotificationsCreated: 0,
        combinedAlertsCreated: 0,
        emailsSent: 0,
        emailsFailed: 0,
        emailsSkippedNoEmail: 0,
        emailsSkippedDisabled: 0,
        subscriptionAlertsCreated: 0,
        deduplicatedCount: 0,
      };
    }

    this.isRunning = true;
    const summary: NotificationRunSummary = {
      tenantsChecked: 0,
      studentNotificationsCreated: 0,
      combinedAlertsCreated: 0,
      emailsSent: 0,
      emailsFailed: 0,
      emailsSkippedNoEmail: 0,
      emailsSkippedDisabled: 0,
      subscriptionAlertsCreated: 0,
      deduplicatedCount: 0,
    };

    try {
      const platformData = await withPlatformContext(async (tx) => {
        const [tenants, settings, subscriptions] = await Promise.all([
          tx.tenant.findMany({
            where: { status: { in: ['ACTIVE', 'TRIAL'] } },
          }),
          tx.librarySetting.findMany(),
          typeof tx.subscription?.findMany === 'function'
            ? tx.subscription.findMany({
                orderBy: { createdAt: 'desc' },
                include: { plan: true },
              })
            : Promise.resolve([]),
        ]);
        return { tenants, settings, subscriptions };
      }, this.prisma);

      const settingByTenant = new Map<string, any>();
      for (const s of platformData.settings) {
        settingByTenant.set(s.tenantId, s);
      }

      const latestSubByTenant = new Map<string, any>();
      for (const sub of platformData.subscriptions) {
        if (!latestSubByTenant.has(sub.tenantId)) {
          latestSubByTenant.set(sub.tenantId, sub);
        }
      }

      for (const tenant of platformData.tenants) {
        summary.tenantsChecked += 1;
        const setting = settingByTenant.get(tenant.id);
        const timezone = setting?.timezone || 'Asia/Kolkata';
        const localNow = getZonedDateTimeParts(now, timezone);
        const localDateStr = formatLocalDateStr(localNow);
        const currency = setting?.currency ?? 'INR';
        const libraryName = setting?.libraryDisplayName ?? tenant.name;
        const waSchedule = resolveWhatsappSchedule(setting?.whatsappSchedule);
        const memSchedule = resolveMembershipSchedule(setting?.membershipExpirySchedule);
        const studentEmailsEnabled = setting?.studentEmailNotificationsEnabled !== false;
        const waMode = setting?.whatsappReminderMode === 'AUTOMATIC' ? 'AUTOMATIC' : 'MANUAL';
        const waConfigured = Boolean(
          waMode === 'AUTOMATIC' &&
            setting?.whatsappEnabled &&
            setting?.whatsappPhoneId?.trim() &&
            setting?.whatsappTemplateApproved !== false,
        );

        // ------------------------------------------------------------------
        // PART A: Student Fee + Membership Alerts (combined when overlapping)
        // ------------------------------------------------------------------
        const tenantSnapshot = await withTenantContext(
          tenant.id,
          async (tx) => {
            const [invoices, admissions, whatsappLogs, notifications] = await Promise.all([
              tx.invoice.findMany({
                where: {
                  tenantId: tenant.id,
                  status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] },
                },
                include: {
                  student: {
                    select: {
                      id: true,
                      fullName: true,
                      mobile: true,
                      email: true,
                      whatsappOptIn: true,
                      isActive: true,
                    },
                  },
                },
              }),
              typeof tx.admission?.findMany === 'function'
                ? tx.admission.findMany({
                    where: { tenantId: tenant.id, status: 'ACTIVE' },
                    include: {
                      student: {
                        select: {
                          id: true,
                          fullName: true,
                          mobile: true,
                          email: true,
                          whatsappOptIn: true,
                          isActive: true,
                        },
                      },
                    },
                  })
                : Promise.resolve([]),
              typeof tx.whatsappLog?.findMany === 'function'
                ? tx.whatsappLog.findMany({
                    where: { tenantId: tenant.id },
                    orderBy: { createdAt: 'desc' },
                  })
                : Promise.resolve([]),
              tx.notification.findMany({
                where: { tenantId: tenant.id },
              }),
            ]);
            return { invoices, admissions, whatsappLogs, notifications };
          },
          { readOnly: true, client: this.prisma },
        );

        const existingDedupeKeys = new Set<string>(
          (tenantSnapshot.notifications as any[])
            .map((n) => n.dedupeKey)
            .filter((k): k is string => Boolean(k)),
        );

        // Build map of studentId -> latest active admission endDate (so renewed admissions suppress old ones)
        const latestActiveEndDateByStudent = new Map<string, number>();
        for (const adm of tenantSnapshot.admissions as any[]) {
          if (!adm.endDate) continue;
          const ts = new Date(adm.endDate).getTime();
          const prev = latestActiveEndDateByStudent.get(adm.studentId) ?? 0;
          if (ts > prev) latestActiveEndDateByStudent.set(adm.studentId, ts);
        }

        // Track WhatsApp log status per invoiceId/studentId
        const latestWaByInvoice = new Map<string, string>();
        for (const log of tenantSnapshot.whatsappLogs as any[]) {
          if (!log.invoiceId || latestWaByInvoice.has(log.invoiceId)) continue;
          latestWaByInvoice.set(log.invoiceId, log.channelStatus ?? log.status);
        }

        type StudentAlertBundle = {
          student: { id: string; fullName: string; mobile: string; email?: string | null };
          fee?: {
            invoiceId: string;
            invoiceNumber: string;
            amount: number;
            dueDate: string;
            isOverdue: boolean;
            daysUntilDue: number;
            stage: string;
            dedupeKey: string;
            whatsappStatus: string;
          };
          membership?: {
            admissionId: string;
            admissionNo: string;
            expiryDate: string;
            daysRemaining: number;
            isExpired: boolean;
            stage: string;
            dedupeKey: string;
          };
        };

        const bundlesByStudent = new Map<string, StudentAlertBundle>();

        // 1. Collect eligible Fee Due / Overdue alerts for today
        for (const inv of tenantSnapshot.invoices as any[]) {
          const balanceDue = Math.max(0, Number(inv.totalAmount) - Number(inv.paidAmount));
          if (balanceDue <= 0 || inv.status === 'PAID' || inv.status === 'VOID' || !inv.student) {
            continue;
          }
          const daysUntilDue = diffCalendarDaysUtc(inv.dueDate, localNow);
          if (daysUntilDue === null) continue;

          let feeStage: string | null = null;
          if (daysUntilDue === waSchedule.beforeDueDays || daysUntilDue === 1) {
            feeStage = `FEE_DUE_${daysUntilDue}D`;
          } else if (daysUntilDue === 0) {
            feeStage = 'FEE_ON_DUE';
          } else if (daysUntilDue < 0) {
            const overdueDays = -daysUntilDue;
            if (overdueDays === 1 || overdueDays === waSchedule.afterDueDays || overdueDays === 7) {
              feeStage = `FEE_OVERDUE_${overdueDays}D`;
            }
          }
          if (!feeStage) continue;

          const feeDedupeKey = `notif:${tenant.id}:fee:${inv.id}:${feeStage}`;
          if (existingDedupeKeys.has(feeDedupeKey)) {
            summary.deduplicatedCount += 1;
            continue;
          }

          const loggedWaStatus = latestWaByInvoice.get(inv.id);
          const honestWaStatus = loggedWaStatus
            ? loggedWaStatus
            : waMode === 'AUTOMATIC' && !waConfigured
              ? 'NOT_CONFIGURED'
              : 'NOT_SENT';

          const existingBundle: StudentAlertBundle =
            bundlesByStudent.get(inv.studentId) ?? { student: inv.student };
          if (!existingBundle.fee || balanceDue > existingBundle.fee.amount) {
            existingBundle.fee = {
              invoiceId: inv.id,
              invoiceNumber: inv.invoiceNumber,
              amount: balanceDue,
              dueDate: formatDateIso(inv.dueDate),
              isOverdue: daysUntilDue < 0,
              daysUntilDue,
              stage: feeStage,
              dedupeKey: feeDedupeKey,
              whatsappStatus: honestWaStatus,
            };
          }
          bundlesByStudent.set(inv.studentId, existingBundle);
        }

        // 2. Collect eligible Membership Expiry alerts
        for (const adm of tenantSnapshot.admissions as any[]) {
          if (!adm.endDate || !adm.student || adm.student.isActive === false) continue;
          const endMs = new Date(adm.endDate).getTime();
          const maxEndMs = latestActiveEndDateByStudent.get(adm.studentId) ?? endMs;
          // If student has a newer active admission with a later end date, skip old period!
          if (endMs < maxEndMs) continue;

          const daysRemaining = diffCalendarDaysUtc(adm.endDate, localNow);
          if (daysRemaining === null) continue;

          let memStage: string | null = null;
          if (daysRemaining === 7 && memSchedule.before7Enabled) {
            memStage = 'EXPIRING_7D';
          } else if (daysRemaining === 3 && memSchedule.before3Enabled) {
            memStage = 'EXPIRING_3D';
          } else if (daysRemaining === 1 && memSchedule.before1Enabled) {
            memStage = 'EXPIRING_1D';
          } else if (daysRemaining === 0 && memSchedule.onExpiryEnabled) {
            memStage = 'ON_EXPIRY';
          } else if (daysRemaining < 0 && memSchedule.afterExpiryEnabled) {
            const pastDays = -daysRemaining;
            if (pastDays === 1 || pastDays === memSchedule.afterExpiryDays) {
              memStage = `EXPIRED_${pastDays}D`;
            }
          }
          if (!memStage) continue;

          const expiryIso = formatDateIso(adm.endDate);
          const memDedupeKey = `notif:${tenant.id}:mem:${adm.id}:${expiryIso}:${memStage}`;
          if (existingDedupeKeys.has(memDedupeKey)) {
            summary.deduplicatedCount += 1;
            continue;
          }

          const existingBundle: StudentAlertBundle =
            bundlesByStudent.get(adm.studentId) ?? { student: adm.student };
          existingBundle.membership = {
            admissionId: adm.id,
            admissionNo: adm.admissionNo,
            expiryDate: expiryIso,
            daysRemaining,
            isExpired: daysRemaining < 0,
            stage: memStage,
            dedupeKey: memDedupeKey,
          };
          bundlesByStudent.set(adm.studentId, existingBundle);
        }

        // 3. Emit combined or individual Student Notifications + Tracked Emails
        for (const [studentId, bundle] of bundlesByStudent.entries()) {
          const isCombined = Boolean(bundle.fee && bundle.membership);
          const combinedDedupeKey = `notif:${tenant.id}:combined:${studentId}:${localDateStr}`;
          const targetDedupeKey = isCombined
            ? combinedDedupeKey
            : bundle.fee
              ? bundle.fee.dedupeKey
              : bundle.membership!.dedupeKey;

          if (existingDedupeKeys.has(targetDedupeKey)) {
            summary.deduplicatedCount += 1;
            continue;
          }

          const titleParts: string[] = [];
          const bodyLines: string[] = [];

          if (bundle.fee) {
            titleParts.push(
              bundle.fee.isOverdue
                ? `Fee Overdue (${currency} ${bundle.fee.amount.toLocaleString('en-IN')})`
                : `Fee Due (${currency} ${bundle.fee.amount.toLocaleString('en-IN')})`,
            );
            bodyLines.push(
              `Fee ${bundle.fee.isOverdue ? 'Overdue' : 'Due'}: ${currency} ${bundle.fee.amount.toLocaleString('en-IN')} • Due Date: ${bundle.fee.dueDate} (${bundle.fee.invoiceNumber})`,
            );
          }

          if (bundle.membership) {
            const expText =
              bundle.membership.daysRemaining < 0
                ? `Expired ${Math.abs(bundle.membership.daysRemaining)} day(s) ago`
                : bundle.membership.daysRemaining === 0
                  ? 'Expires Today'
                  : `Expires in ${bundle.membership.daysRemaining} day(s)`;
            titleParts.push(`Membership ${expText}`);
            bodyLines.push(
              `Membership ${expText} • Expiry Date: ${bundle.membership.expiryDate} (${bundle.membership.admissionNo})`,
            );
          }

          const category = isCombined
            ? 'COMBINED_STUDENT'
            : bundle.fee
              ? 'FEE'
              : 'MEMBERSHIP';
          const eventType = isCombined
            ? 'STUDENT_COMBINED_ALERT'
            : bundle.fee
              ? bundle.fee.isOverdue
                ? 'STUDENT_FEE_OVERDUE'
                : 'STUDENT_FEE_DUE'
              : bundle.membership!.isExpired
                ? 'STUDENT_MEMBERSHIP_EXPIRED'
                : 'STUDENT_MEMBERSHIP_EXPIRING_SOON';

          const whatsappStatus = bundle.fee
            ? bundle.fee.whatsappStatus
            : waMode === 'AUTOMATIC' && !waConfigured
              ? 'NOT_CONFIGURED'
              : 'NOT_SENT';

          const notif = await withTenantContext(
            tenant.id,
            async (tx) =>
              tx.notification.create({
                data: {
                  tenantId: tenant.id,
                  studentId,
                  invoiceId: bundle.fee?.invoiceId ?? null,
                  admissionId: bundle.membership?.admissionId ?? null,
                  category,
                  eventType,
                  dedupeKey: targetDedupeKey,
                  title: isCombined
                    ? `Student Alert: ${bundle.student.fullName} — Fee & Membership`
                    : `${bundle.student.fullName} — ${titleParts[0]}`,
                  body: bodyLines.join('\n'),
                  actionPath: bundle.fee ? '/owner/billing' : '/owner/students',
                  whatsappStatus,
                  emailStatus: 'QUEUED',
                  metadata: {
                    studentName: bundle.student.fullName,
                    currency,
                    feeAmount: bundle.fee?.amount ?? null,
                    feeDueDate: bundle.fee?.dueDate ?? null,
                    invoiceNumber: bundle.fee?.invoiceNumber ?? null,
                    feeIsOverdue: bundle.fee?.isOverdue ?? null,
                    membershipExpiryDate: bundle.membership?.expiryDate ?? null,
                    membershipDaysRemaining: bundle.membership?.daysRemaining ?? null,
                    admissionNo: bundle.membership?.admissionNo ?? null,
                    relatedLabel: bundle.fee?.invoiceNumber ?? bundle.membership?.admissionNo ?? null,
                  } as Prisma.InputJsonValue,
                },
              }),
            { client: this.prisma },
          );

          existingDedupeKeys.add(targetDedupeKey);
          summary.studentNotificationsCreated += 1;
          if (isCombined) summary.combinedAlertsCreated += 1;

          // Also dispatch or log skipped email accurately
          const stageFingerprint = [
            bundle.fee ? `${bundle.fee.invoiceId}:${bundle.fee.stage}` : '',
            bundle.membership
              ? `${bundle.membership.admissionId}:${bundle.membership.expiryDate}:${bundle.membership.stage}`
              : '',
          ]
            .filter(Boolean)
            .join('|');
          const emailIdempotencyKey = `email:${tenant.id}:student:${studentId}:${stageFingerprint}`;

          let finalEmailStatus: string = 'NOT_SENT';
          if (!studentEmailsEnabled) {
            const skipRes = await this.emailService.recordSkippedAlertEmail({
              tenantId: tenant.id,
              recipient: bundle.student.email?.trim() || 'notifications-disabled',
              subject: `${libraryName} — Reminder for ${bundle.student.fullName}`,
              template: isCombined ? 'STUDENT_COMBINED_ALERT' : bundle.fee ? 'STUDENT_FEE_ALERT' : 'STUDENT_MEMBERSHIP_ALERT',
              eventType,
              idempotencyKey: emailIdempotencyKey,
              channelStatus: 'SKIPPED_DISABLED',
              reason: 'Student email notifications are disabled for this library',
              studentId,
              invoiceId: bundle.fee?.invoiceId ?? null,
              admissionId: bundle.membership?.admissionId ?? null,
              notificationId: notif.id,
            });
            finalEmailStatus = 'SKIPPED_DISABLED';
            if (!skipRes.deduplicated) summary.emailsSkippedDisabled += 1;
          } else if (!isValidEmailAddress(bundle.student.email)) {
            const skipRes = await this.emailService.recordSkippedAlertEmail({
              tenantId: tenant.id,
              recipient: bundle.student.email?.trim() || 'no-email-on-file',
              subject: `${libraryName} — Reminder for ${bundle.student.fullName}`,
              template: isCombined ? 'STUDENT_COMBINED_ALERT' : bundle.fee ? 'STUDENT_FEE_ALERT' : 'STUDENT_MEMBERSHIP_ALERT',
              eventType,
              idempotencyKey: emailIdempotencyKey,
              channelStatus: 'SKIPPED_NO_EMAIL',
              reason: 'Student does not have a valid email address on file',
              studentId,
              invoiceId: bundle.fee?.invoiceId ?? null,
              admissionId: bundle.membership?.admissionId ?? null,
              notificationId: notif.id,
            });
            finalEmailStatus = 'SKIPPED_NO_EMAIL';
            if (!skipRes.deduplicated) summary.emailsSkippedNoEmail += 1;
          } else {
            const delivery = await this.emailService.sendStudentAlertEmail({
              tenantId: tenant.id,
              studentId,
              studentName: bundle.student.fullName,
              studentEmail: bundle.student.email!.trim(),
              libraryName,
              libraryPhone: setting?.contactNumber ?? tenant.ownerMobile,
              libraryEmail: setting?.email ?? tenant.ownerEmail,
              currency,
              feeAlert: bundle.fee
                ? {
                    invoiceId: bundle.fee.invoiceId,
                    invoiceNumber: bundle.fee.invoiceNumber,
                    amount: bundle.fee.amount,
                    dueDate: bundle.fee.dueDate,
                    isOverdue: bundle.fee.isOverdue,
                  }
                : null,
              membershipAlert: bundle.membership
                ? {
                    admissionId: bundle.membership.admissionId,
                    admissionNo: bundle.membership.admissionNo,
                    expiryDate: bundle.membership.expiryDate,
                    daysRemaining: bundle.membership.daysRemaining,
                  }
                : null,
              notificationId: notif.id,
              idempotencyKey: emailIdempotencyKey,
              eventType,
            });
            finalEmailStatus = delivery.status === 'SENT' ? 'PROVIDER_ACCEPTED' : 'FAILED';
            if (!delivery.deduplicated) {
              if (delivery.status === 'SENT') summary.emailsSent += 1;
              else summary.emailsFailed += 1;
            }
          }

          await withTenantContext(
            tenant.id,
            async (tx) => {
              await tx.notification.update({
                where: { id: notif.id },
                data: { emailStatus: finalEmailStatus },
              });
            },
            { client: this.prisma },
          );
        }

        // ------------------------------------------------------------------
        // PART B: Library Owner SaaS Subscription Expiry Alerts + Admin Alert
        // ------------------------------------------------------------------
        const sub = latestSubByTenant.get(tenant.id);
        if (sub && (sub.status === 'ACTIVE' || sub.status === 'TRIALING')) {
          const expiryDate =
            sub.status === 'TRIALING'
              ? (sub.trialEndsAt ?? sub.endsAt)
              : (sub.endsAt ?? sub.trialEndsAt);
          if (expiryDate) {
            const daysRemaining = diffCalendarDaysUtc(expiryDate, localNow);
            if (daysRemaining !== null) {
              let subStage: string | null = null;
              if (daysRemaining === 7) subStage = 'SUB_7D';
              else if (daysRemaining === 3) subStage = 'SUB_3D';
              else if (daysRemaining === 1) subStage = 'SUB_1D';
              else if (daysRemaining === 0) subStage = 'SUB_0D';
              else if (daysRemaining < 0) subStage = 'SUB_EXPIRED';

              if (subStage) {
                const expiryIso = formatDateIso(expiryDate);
                const ownerSubDedupe = `sub-owner:${sub.id}:${expiryIso}:${subStage}`;
                const planName = sub.plan?.name ?? 'SaaS Plan';
                const isExpired = daysRemaining < 0;
                const eventType = isExpired
                  ? 'OWNER_SUBSCRIPTION_EXPIRED'
                  : 'OWNER_SUBSCRIPTION_EXPIRING_SOON';

                if (!existingDedupeKeys.has(ownerSubDedupe)) {
                  const subNotif = await withTenantContext(
                    tenant.id,
                    async (tx) =>
                      tx.notification.create({
                        data: {
                          tenantId: tenant.id,
                          subscriptionId: sub.id,
                          category: 'SUBSCRIPTION',
                          eventType,
                          dedupeKey: ownerSubDedupe,
                          title: isExpired
                            ? `MasterDesk Subscription Expired (${planName})`
                            : daysRemaining === 0
                              ? `MasterDesk Subscription Expires Today (${planName})`
                              : `MasterDesk Subscription Expires in ${daysRemaining} Day${daysRemaining === 1 ? '' : 's'}`,
                          body: isExpired
                            ? `Your MasterDesk Library SaaS subscription (${planName}) expired on ${expiryIso}. Please review your subscription to avoid interruption.`
                            : `Your MasterDesk Library SaaS subscription (${planName}) will expire on ${expiryIso}. Please review your subscription to avoid interruption.`,
                          actionPath: '/owner/reports',
                          emailStatus: 'QUEUED',
                          metadata: {
                            libraryName,
                            planName,
                            expiryDate: expiryIso,
                            daysRemaining,
                            subscriptionId: sub.id,
                            relatedLabel: planName,
                          } as Prisma.InputJsonValue,
                        },
                      }),
                    { client: this.prisma },
                  );

                  summary.subscriptionAlertsCreated += 1;

                  let subEmailStatus = 'SKIPPED_NO_EMAIL';
                  if (isValidEmailAddress(tenant.ownerEmail)) {
                    const emailRes = await this.emailService.sendOwnerSubscriptionExpiryEmail({
                      tenantId: tenant.id,
                      subscriptionId: sub.id,
                      libraryName,
                      ownerName: tenant.ownerName,
                      ownerEmail: tenant.ownerEmail,
                      planName,
                      expiryDate: expiryIso,
                      daysRemaining,
                      notificationId: subNotif.id,
                      idempotencyKey: `sub-email:${sub.id}:${expiryIso}:${subStage}`,
                      eventType,
                    });
                    subEmailStatus = emailRes.status === 'SENT' ? 'PROVIDER_ACCEPTED' : 'FAILED';
                    if (!emailRes.deduplicated) {
                      if (emailRes.status === 'SENT') summary.emailsSent += 1;
                      else summary.emailsFailed += 1;
                    }
                  }

                  await withTenantContext(
                    tenant.id,
                    async (tx) => {
                      await tx.notification.update({
                        where: { id: subNotif.id },
                        data: { emailStatus: subEmailStatus },
                      });
                    },
                    { client: this.prisma },
                  );

                  // Also notify Supreme Admin Notification Center (platform-level)
                  const adminDedupe = `sub-admin:${sub.id}:${expiryIso}:${subStage}`;
                  await withPlatformContext(async (tx) => {
                    const existingAdmin =
                      typeof tx.notification.findFirst === 'function'
                        ? await tx.notification.findFirst({ where: { dedupeKey: adminDedupe } })
                        : null;
                    if (!existingAdmin) {
                      await tx.notification.create({
                        data: {
                          tenantId: null,
                          userId: null,
                          subscriptionId: sub.id,
                          category: 'SUBSCRIPTION',
                          eventType,
                          dedupeKey: adminDedupe,
                          title: isExpired
                            ? `Subscription Expired: ${libraryName} (${planName})`
                            : `Subscription Expiring: ${libraryName} (${daysRemaining}d left)`,
                          body: `Library "${libraryName}" (${tenant.ownerEmail}) — Plan: ${planName}, Expiry: ${expiryIso}.`,
                          actionPath: '/admin',
                          emailStatus: subEmailStatus,
                          metadata: {
                            targetTenantId: tenant.id,
                            libraryName,
                            ownerEmail: tenant.ownerEmail,
                            planName,
                            expiryDate: expiryIso,
                            daysRemaining,
                          } as Prisma.InputJsonValue,
                        },
                      });
                    }
                  }, this.prisma);
                } else {
                  summary.deduplicatedCount += 1;
                }
              }
            }
          }
        }
      }

      return summary;
    } finally {
      this.isRunning = false;
    }
  }
}
