import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  ERROR_CODES,
  normalizeBroadcastPhoneNumber,
  renderWhatsappBroadcastMessage,
  type AppRole,
  type BroadcastAudienceInput,
  type BroadcastAudienceMode,
  type ListBroadcastsQuery,
  type SaveBroadcastDraftInput,
  type SendBroadcastInput,
  type WhatsappReminderModeValue,
} from '@librarypilot/shared';
import type { AppEnv } from '../../config/env.js';
import { getPrismaClient } from '../../db/prisma.js';
import { withTenantContext } from '../../db/tenantContext.js';
import { AppError } from '../../utils/errors.js';
import type { TenantFileStorage } from '../../utils/uploads.js';
import { WebsiteDomainsService } from '../website/website.service.js';
import type { WhatsappService } from '../whatsapp/whatsapp.service.js';

export interface BroadcastActor {
  userId: string;
  userName?: string;
  role: AppRole;
  ipAddress?: string;
}

export type BroadcastExclusionReason =
  | 'INACTIVE_STUDENT'
  | 'INACTIVE_ADMISSION'
  | 'EXPIRED_MEMBERSHIP'
  | 'INVALID_PHONE'
  | 'OPTED_OUT';

export interface ResolvedEligibleRecipient {
  studentId: string;
  studentName: string;
  studentMobile: string;
  normalizedMobile: string;
  shiftSummary: string;
}

export interface ResolvedExcludedRecipient {
  studentId: string;
  studentName: string;
  studentMobile: string;
  reason: BroadcastExclusionReason;
}

export interface AudienceResolutionResult {
  audienceMode: BroadcastAudienceMode;
  targetShiftIds: string[];
  targetAudienceLabel: string;
  whatsappMode: WhatsappReminderModeValue;
  automaticBroadcastAuthorized: boolean;
  libraryName: string;
  libraryContact: string;
  totalMatched: number;
  eligibleCount: number;
  excludedCount: number;
  exclusionBreakdown: Record<BroadcastExclusionReason, number>;
  eligibleRecipients: ResolvedEligibleRecipient[];
  excludedRecipients: ResolvedExcludedRecipient[];
}

function formatLocalTodayIso(timezone?: string | null): string {
  const tz = timezone?.trim() || 'Asia/Kolkata';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function formatDateOnly(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function shiftDurationMinutes(shift: {
  startTime: string;
  endTime: string;
  isOvernight?: boolean;
}): number {
  const s = parseMinutes(shift.startTime);
  const e = parseMinutes(shift.endTime);
  if (shift.isOvernight || e <= s) {
    return 1440 - s + e;
  }
  return e - s;
}

function isBookingActiveForDate(
  booking: { status: string; reservedUntil: Date | null; endDate?: Date | string | null },
  todayIso: string,
): boolean {
  if (booking.status !== 'BOOKED' && booking.status !== 'RESERVED') return false;
  if (booking.status === 'RESERVED' && booking.reservedUntil && booking.reservedUntil <= new Date()) {
    return false;
  }
  const bEnd = formatDateOnly(booking.endDate);
  if (bEnd && bEnd < todayIso) return false;
  return true;
}

function resolveMode(setting: {
  whatsappReminderMode?: string | null;
  whatsappEnabled?: boolean | null;
  whatsappPhoneId?: string | null;
} | null): WhatsappReminderModeValue {
  if (setting?.whatsappReminderMode === 'AUTOMATIC' || setting?.whatsappReminderMode === 'MANUAL') {
    return setting.whatsappReminderMode;
  }
  return setting?.whatsappEnabled && setting?.whatsappPhoneId ? 'AUTOMATIC' : 'MANUAL';
}

function isAutomaticBroadcastAuthorized(setting: any): boolean {
  return Boolean(
    resolveMode(setting) === 'AUTOMATIC' &&
      setting?.whatsappEnabled &&
      setting?.whatsappPhoneId?.trim() &&
      setting?.whatsappBroadcastAutoEnabled === true &&
      setting?.whatsappBroadcastTemplateApproved === true &&
      setting?.whatsappBroadcastTemplateName?.trim(),
  );
}

function summarizeBroadcastCounts(
  broadcast: { whatsappMode: string; status: string },
  recipients: Array<{ status: string }>,
) {
  const manualOpenedCount = recipients.filter((r) => r.status === 'MANUALLY_OPENED').length;
  const sentCount = recipients.filter(
    (r) => r.status === 'SENT' || r.status === 'DELIVERED' || r.status === 'READ',
  ).length;
  const deliveredCount = recipients.filter(
    (r) => r.status === 'DELIVERED' || r.status === 'READ',
  ).length;
  const readCount = recipients.filter((r) => r.status === 'READ').length;
  const failedCount = recipients.filter((r) => r.status === 'FAILED').length;
  const pendingCount = recipients.filter(
    (r) => r.status === 'PENDING' || r.status === 'PROCESSING',
  ).length;

  let nextStatus = broadcast.status;
  if (broadcast.status !== 'CANCELLED' && broadcast.status !== 'DRAFT') {
    if (broadcast.whatsappMode === 'MANUAL') {
      if (manualOpenedCount === 0 && pendingCount > 0) nextStatus = 'PENDING';
      else if (pendingCount > 0) nextStatus = 'IN_PROGRESS';
      else nextStatus = 'COMPLETED';
    } else {
      if (pendingCount > 0) nextStatus = 'IN_PROGRESS';
      else if (sentCount === 0 && failedCount > 0) nextStatus = 'FAILED';
      else if (failedCount > 0 && sentCount > 0) nextStatus = 'PARTIALLY_FAILED';
      else nextStatus = 'COMPLETED';
    }
  }

  return {
    manualOpenedCount,
    sentCount,
    deliveredCount,
    readCount,
    failedCount,
    status: nextStatus,
    isFinished:
      nextStatus === 'COMPLETED' ||
      nextStatus === 'PARTIALLY_FAILED' ||
      nextStatus === 'FAILED',
  };
}

export class BroadcastService {
  private readonly activeWorkers = new Set<string>();

  constructor(
    private readonly env: AppEnv,
    private readonly fileStorage: TenantFileStorage,
    private readonly prisma: PrismaClient = getPrismaClient(),
    private readonly whatsappService?: WhatsappService,
    private readonly batchDelayMs = 100,
  ) {}

  async getWorkspace(tenantId: string, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const [shifts, setting, websiteSetting] = await Promise.all([
          tx.shift.findMany({
            where: { tenantId, isActive: true },
            orderBy: [{ sortOrder: 'asc' }, { startTime: 'asc' }],
          }),
          tx.librarySetting.findFirst({ where: { tenantId } }),
          typeof tx.websiteSetting?.findFirst === 'function'
            ? tx.websiteSetting.findFirst({
                where: { tenantId },
                select: { isPublished: true },
              })
            : Promise.resolve(null),
        ]);

        const previewAll = await this.resolveAudienceInTx(tx, tenantId, {
          audienceMode: 'ALL_ACTIVE',
          targetShiftIds: [],
        }, setting);

        return {
          shifts,
          whatsappMode: resolveMode(setting),
          automaticBroadcastAuthorized: isAutomaticBroadcastAuthorized(setting),
          broadcastTemplateName:
            (setting as any)?.whatsappBroadcastTemplateName ?? 'library_announcement',
          broadcastTemplateApproved:
            (setting as any)?.whatsappBroadcastTemplateApproved ?? false,
          broadcastAutoEnabled: (setting as any)?.whatsappBroadcastAutoEnabled ?? false,
          libraryName: setting?.libraryDisplayName ?? 'Study Library',
          libraryContact: setting?.whatsappManualNumber || setting?.contactNumber || '',
          websitePublished: Boolean(websiteSetting?.isPublished),
          activeStudentsSummary: {
            totalMatched: previewAll.totalMatched,
            eligibleCount: previewAll.eligibleCount,
            excludedCount: previewAll.excludedCount,
          },
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async resolveAudienceInTx(
    tx: any,
    tenantId: string,
    input: BroadcastAudienceInput,
    preloadedSetting?: any,
  ): Promise<AudienceResolutionResult> {
    const [setting, allShifts, students, bookings, admissions] = await Promise.all([
      preloadedSetting !== undefined
        ? Promise.resolve(preloadedSetting)
        : tx.librarySetting.findFirst({ where: { tenantId } }),
      tx.shift.findMany({
        where: { tenantId },
        orderBy: [{ sortOrder: 'asc' }, { startTime: 'asc' }],
      }),
      tx.student.findMany({
        where: { tenantId },
        orderBy: { fullName: 'asc' },
      }),
      tx.booking.findMany({
        where: { tenantId, status: { in: ['BOOKED', 'RESERVED'] } },
      }),
      tx.admission.findMany({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
        include: {
          feeStructure: { select: { id: true, name: true } },
        },
      }),
    ]);

    const todayIso = formatLocalTodayIso(setting?.timezone);
    const shiftById = new Map<string, any>(allShifts.map((s: any) => [s.id, s]));

    let selectedShifts: any[] = [];
    if (input.audienceMode === 'SELECTED_SHIFTS') {
      const uniqueIds = Array.from(new Set(input.targetShiftIds ?? []));
      selectedShifts = uniqueIds.map((id) => {
        const s = shiftById.get(id);
        if (!s || !s.isActive) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'One or more selected shifts were not found');
        }
        return s;
      });
    }

    const activeBookingsByStudent = new Map<string, any[]>();
    for (const b of bookings as any[]) {
      if (!isBookingActiveForDate(b, todayIso)) continue;
      const list = activeBookingsByStudent.get(b.studentId) ?? [];
      list.push(b);
      activeBookingsByStudent.set(b.studentId, list);
    }

    const admissionsByStudent = new Map<string, any[]>();
    for (const a of admissions as any[]) {
      const list = admissionsByStudent.get(a.studentId) ?? [];
      list.push(a);
      admissionsByStudent.set(a.studentId, list);
    }

    const matchedStudents: Array<{ student: any; shiftNames: string[] }> = [];

    for (const student of students as any[]) {
      const studentBookings = activeBookingsByStudent.get(student.id) ?? [];
      const studentAdmissions = admissionsByStudent.get(student.id) ?? [];

      const activeValidAdmission = studentAdmissions.find((a) => {
        if (a.status !== 'ACTIVE') return false;
        const endIso = formatDateOnly(a.endDate);
        return endIso === null || endIso >= todayIso;
      });

      const bookedShiftNames = Array.from(
        new Set(
          studentBookings
            .map((b) => shiftById.get(b.shiftId)?.name)
            .filter((n): n is string => Boolean(n)),
        ),
      );

      if (input.audienceMode === 'ALL_ACTIVE') {
        matchedStudents.push({ student, shiftNames: bookedShiftNames });
        continue;
      }

      if (input.audienceMode === 'SELECTED_SHIFTS') {
        const selectedIdSet = new Set(selectedShifts.map((s) => s.id));
        const matchingBookings = studentBookings.filter((b) => selectedIdSet.has(b.shiftId));
        if (matchingBookings.length > 0) {
          const matchingNames = Array.from(
            new Set(
              matchingBookings
                .map((b) => shiftById.get(b.shiftId)?.name)
                .filter((n): n is string => Boolean(n)),
            ),
          );
          matchedStudents.push({ student, shiftNames: matchingNames });
        }
        continue;
      }

      // FULL_DAY: matches students on a Full-Day shift, Full-Day fee plan, or >=2 shifts spanning >=10h
      const hasFullDayShift = studentBookings.some((b) => {
        const sh = shiftById.get(b.shiftId);
        return sh && /full[\s_-]*day|all[\s_-]*day/i.test(`${sh.name} ${sh.shortLabel}`);
      });
      const hasFullDayFeePlan =
        activeValidAdmission?.feeStructure?.name &&
        /full[\s_-]*day|all[\s_-]*day/i.test(activeValidAdmission.feeStructure.name);
      const distinctShifts = Array.from(
        new Set(studentBookings.map((b) => b.shiftId)),
      )
        .map((id) => shiftById.get(id))
        .filter(Boolean);
      const combinedShiftMinutes = distinctShifts.reduce(
        (sum, sh) => sum + shiftDurationMinutes(sh),
        0,
      );
      const coversFullDayMultiShift = distinctShifts.length >= 2 && combinedShiftMinutes >= 600;

      if (hasFullDayShift || hasFullDayFeePlan || coversFullDayMultiShift) {
        matchedStudents.push({
          student,
          shiftNames: bookedShiftNames.length > 0 ? bookedShiftNames : ['Full Day'],
        });
      }
    }

    const exclusionBreakdown: Record<BroadcastExclusionReason, number> = {
      INACTIVE_STUDENT: 0,
      INACTIVE_ADMISSION: 0,
      EXPIRED_MEMBERSHIP: 0,
      INVALID_PHONE: 0,
      OPTED_OUT: 0,
    };
    const eligibleRecipients: ResolvedEligibleRecipient[] = [];
    const excludedRecipients: ResolvedExcludedRecipient[] = [];

    for (const { student, shiftNames } of matchedStudents) {
      const studentAdmissions = admissionsByStudent.get(student.id) ?? [];

      let exclusionReason: BroadcastExclusionReason | null = null;
      if (student.isActive === false) {
        exclusionReason = 'INACTIVE_STUDENT';
      } else if (studentAdmissions.length > 0) {
        const activeNonExpired = studentAdmissions.find((a) => {
          if (a.status !== 'ACTIVE') return false;
          const endIso = formatDateOnly(a.endDate);
          return endIso === null || endIso >= todayIso;
        });
        if (!activeNonExpired) {
          const hasAnyActiveStatus = studentAdmissions.some((a) => a.status === 'ACTIVE');
          exclusionReason = hasAnyActiveStatus ? 'EXPIRED_MEMBERSHIP' : 'INACTIVE_ADMISSION';
        }
      }

      const normalizedPhone = normalizeBroadcastPhoneNumber(String(student.mobile ?? ''));
      if (!exclusionReason && !normalizedPhone) {
        exclusionReason = 'INVALID_PHONE';
      }
      if (!exclusionReason && student.whatsappOptIn === false) {
        exclusionReason = 'OPTED_OUT';
      }

      if (exclusionReason) {
        exclusionBreakdown[exclusionReason] += 1;
        excludedRecipients.push({
          studentId: student.id,
          studentName: student.fullName,
          studentMobile: student.mobile,
          reason: exclusionReason,
        });
      } else {
        eligibleRecipients.push({
          studentId: student.id,
          studentName: student.fullName,
          studentMobile: student.mobile,
          normalizedMobile: normalizedPhone!,
          shiftSummary: shiftNames.join(', ') || 'Active Membership',
        });
      }
    }

    const targetAudienceLabel =
      input.audienceMode === 'ALL_ACTIVE'
        ? 'All Active Students'
        : input.audienceMode === 'FULL_DAY'
          ? 'Full-Day Students'
          : selectedShifts.map((s) => `${s.name} (${s.shortLabel})`).join(', ');

    return {
      audienceMode: input.audienceMode,
      targetShiftIds: selectedShifts.map((s) => s.id),
      targetAudienceLabel,
      whatsappMode: resolveMode(setting),
      automaticBroadcastAuthorized: isAutomaticBroadcastAuthorized(setting),
      libraryName: setting?.libraryDisplayName ?? 'Study Library',
      libraryContact: setting?.whatsappManualNumber || setting?.contactNumber || '',
      totalMatched: matchedStudents.length,
      eligibleCount: eligibleRecipients.length,
      excludedCount: excludedRecipients.length,
      exclusionBreakdown,
      eligibleRecipients,
      excludedRecipients,
    };
  }

  async previewRecipients(tenantId: string, input: BroadcastAudienceInput, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => this.resolveAudienceInTx(tx, tenantId, input),
      { readOnly, client: this.prisma },
    );
  }

  async listBroadcasts(tenantId: string, query: ListBroadcastsQuery, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const broadcasts = await (tx as any).whatsappBroadcast.findMany({
          where: {
            tenantId,
            ...(query.status ? { status: query.status } : {}),
          },
          orderBy: { createdAt: 'desc' },
          take: query.limit ?? 50,
          include: {
            recipients: {
              orderBy: { studentName: 'asc' },
            },
          },
        });
        return { broadcasts };
      },
      { readOnly, client: this.prisma },
    );
  }

  async getBroadcastById(tenantId: string, broadcastId: string, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const broadcast = await (tx as any).whatsappBroadcast.findFirst({
          where: { id: broadcastId, tenantId },
          include: {
            recipients: {
              orderBy: { studentName: 'asc' },
            },
          },
        });
        if (!broadcast) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Broadcast not found');
        }
        return { broadcast };
      },
      { readOnly, client: this.prisma },
    );
  }

  async saveDraft(
    tenantId: string,
    input: SaveBroadcastDraftInput,
    actor: BroadcastActor,
    draftId?: string,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const audience = await this.resolveAudienceInTx(tx, tenantId, {
          audienceMode: input.audienceMode,
          targetShiftIds: input.targetShiftIds ?? [],
        });

        if (draftId) {
          const existing = await (tx as any).whatsappBroadcast.findFirst({
            where: { id: draftId, tenantId },
          });
          if (!existing) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Draft broadcast not found');
          }
          if (existing.status !== 'DRAFT') {
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              'Only DRAFT broadcasts can be edited.',
            );
          }

          const updated = await (tx as any).whatsappBroadcast.update({
            where: { id: draftId },
            data: {
              title: input.title.trim(),
              message: input.message.trim(),
              audienceMode: audience.audienceMode,
              targetShiftIds: audience.targetShiftIds,
              targetAudienceLabel: audience.targetAudienceLabel,
              whatsappMode: audience.whatsappMode,
              totalMatched: audience.totalMatched,
              eligibleCount: audience.eligibleCount,
              excludedCount: audience.excludedCount,
              publishToWebsite: Boolean(input.publishToWebsite),
            },
          });
          return { broadcast: updated };
        }

        const created = await (tx as any).whatsappBroadcast.create({
          data: {
            id: randomUUID(),
            tenantId,
            createdById: actor.userId,
            createdByName: actor.userName || actor.role,
            title: input.title.trim(),
            message: input.message.trim(),
            audienceMode: audience.audienceMode,
            targetShiftIds: audience.targetShiftIds,
            targetAudienceLabel: audience.targetAudienceLabel,
            whatsappMode: audience.whatsappMode,
            status: 'DRAFT',
            totalMatched: audience.totalMatched,
            eligibleCount: audience.eligibleCount,
            excludedCount: audience.excludedCount,
            publishToWebsite: Boolean(input.publishToWebsite),
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'WHATSAPP_BROADCAST_DRAFT_SAVED',
            entityType: 'WhatsappBroadcast',
            entityId: created.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { title: created.title, audienceMode: created.audienceMode },
          },
        });

        return { broadcast: created };
      },
      { client: this.prisma },
    );
  }

  async deleteDraft(tenantId: string, draftId: string, actor: BroadcastActor) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await (tx as any).whatsappBroadcast.findFirst({
          where: { id: draftId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Draft broadcast not found');
        }
        if (existing.status !== 'DRAFT') {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            'Sent or active broadcasts cannot be deleted; cancel an active broadcast instead.',
          );
        }

        await (tx as any).whatsappBroadcast.delete({ where: { id: draftId } });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'WHATSAPP_BROADCAST_DRAFT_DELETED',
            entityType: 'WhatsappBroadcast',
            entityId: draftId,
            ipAddress: actor.ipAddress?.slice(0, 64),
          },
        });
      },
      { client: this.prisma },
    );
  }

  async confirmAndStartBroadcast(
    tenantId: string,
    input: SendBroadcastInput,
    actor: BroadcastActor,
  ) {
    const created = await withTenantContext(
      tenantId,
      async (tx) => {
        if (input.draftId) {
          const existingDraft = await (tx as any).whatsappBroadcast.findFirst({
            where: { id: input.draftId, tenantId },
          });
          if (!existingDraft) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Draft broadcast not found');
          }
          if (existingDraft.status !== 'DRAFT') {
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              'This broadcast draft has already been submitted.',
            );
          }
        }

        if (input.idempotencyKey && typeof tx.auditLog?.findMany === 'function') {
          const recent = await tx.auditLog.findMany({
            where: { tenantId, action: 'WHATSAPP_BROADCAST_STARTED' },
            orderBy: { createdAt: 'desc' },
            take: 50,
          });
          const match = recent.find((l: any) => l.metadata?.idempotencyKey === input.idempotencyKey);
          if (match?.entityId) {
            const existingBc = await (tx as any).whatsappBroadcast.findFirst({
              where: { id: match.entityId, tenantId },
              include: { recipients: { orderBy: { studentName: 'asc' } } },
            });
            if (existingBc) {
              return { broadcast: existingBc, idempotent: true, triggerAutoDispatch: false };
            }
          }
        }

        // Revalidate eligibility & consent live before creating recipient rows
        const audience = await this.resolveAudienceInTx(tx, tenantId, {
          audienceMode: input.audienceMode,
          targetShiftIds: input.targetShiftIds ?? [],
        });

        if (audience.whatsappMode === 'AUTOMATIC' && !audience.automaticBroadcastAuthorized) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Automatic WhatsApp Broadcast is disabled. Super Admin must enable and approve an Announcement Meta template first.',
          );
        }

        if (audience.eligibleCount === 0) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'No eligible recipients match the selected audience after checking active memberships, valid numbers, and consent.',
          );
        }

        const broadcastId = input.draftId ?? randomUUID();
        const now = new Date();
        const broadcastData = {
          tenantId,
          createdById: actor.userId,
          createdByName: actor.userName || actor.role,
          title: input.title.trim(),
          message: input.message.trim(),
          audienceMode: audience.audienceMode,
          targetShiftIds: audience.targetShiftIds,
          targetAudienceLabel: audience.targetAudienceLabel,
          whatsappMode: audience.whatsappMode,
          status: 'PENDING',
          totalMatched: audience.totalMatched,
          eligibleCount: audience.eligibleCount,
          excludedCount: audience.excludedCount,
          sentCount: 0,
          deliveredCount: 0,
          readCount: 0,
          failedCount: 0,
          manualOpenedCount: 0,
          publishToWebsite: Boolean(input.publishToWebsite),
          startedAt: now,
        };

        if (input.draftId) {
          await (tx as any).whatsappBroadcast.update({
            where: { id: broadcastId },
            data: broadcastData,
          });
        } else {
          await (tx as any).whatsappBroadcast.create({
            data: { id: broadcastId, ...broadcastData },
          });
        }

        const recipientRows = [];
        for (const r of audience.eligibleRecipients) {
          const renderedMessage = renderWhatsappBroadcastMessage(input.message, {
            studentName: r.studentName,
            libraryName: audience.libraryName,
            libraryContact: audience.libraryContact,
          });
          const row = await (tx as any).whatsappBroadcastRecipient.create({
            data: {
              id: randomUUID(),
              tenantId,
              broadcastId,
              studentId: r.studentId,
              studentName: r.studentName,
              studentMobile: r.studentMobile,
              shiftSummary: r.shiftSummary,
              renderedMessage,
              status: 'PENDING',
              idempotencyKey: `bc:${broadcastId}:${r.studentId}`,
              attempts: 0,
            },
          });
          recipientRows.push(row);
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'WHATSAPP_BROADCAST_STARTED',
            entityType: 'WhatsappBroadcast',
            entityId: broadcastId,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              title: broadcastData.title,
              whatsappMode: audience.whatsappMode,
              eligibleCount: audience.eligibleCount,
              excludedCount: audience.excludedCount,
              publishToWebsite: broadcastData.publishToWebsite,
              idempotencyKey: input.idempotencyKey ?? null,
            },
          },
        });

        const fullBroadcast = await (tx as any).whatsappBroadcast.findFirst({
          where: { id: broadcastId, tenantId },
          include: { recipients: { orderBy: { studentName: 'asc' } } },
        });

        return {
          broadcast: fullBroadcast,
          idempotent: false,
          triggerAutoDispatch: audience.whatsappMode === 'AUTOMATIC',
          libraryName: audience.libraryName,
          libraryContact: audience.libraryContact,
        };
      },
      { client: this.prisma },
    );

    // Optional Website Announcement publication via existing WebsiteDomainsService (decoupled from WhatsApp delivery)
    if (!created.idempotent && input.publishToWebsite) {
      try {
        const websiteSvc = new WebsiteDomainsService(
          this.env,
          this.fileStorage,
          this.prisma,
        );
        const siteBody = renderWhatsappBroadcastMessage(input.message, {
          studentName: 'Students',
          libraryName: created.libraryName ?? 'Study Library',
          libraryContact: created.libraryContact ?? '',
        });
        const announcement = await websiteSvc.addAnnouncement(tenantId, {
          title: input.title.trim(),
          body: siteBody.slice(0, 1500),
          badgeText: 'Announcement',
          isActive: true,
        });
        if (announcement?.id) {
          await withTenantContext(
            tenantId,
            async (tx) => {
              await (tx as any).whatsappBroadcast.update({
                where: { id: created.broadcast.id },
                data: { websiteAnnouncementId: announcement.id },
              });
            },
            { client: this.prisma },
          );
          created.broadcast.websiteAnnouncementId = announcement.id;
        }
      } catch {
        // Website publication status stays independent (websiteAnnouncementId remains null if website write fails)
      }
    }

    if (created.triggerAutoDispatch && this.whatsappService) {
      // Kick off background rate-limited dispatch without blocking the HTTP response unnecessarily,
      // while BroadcastSchedulerService guarantees recovery/completion on subsequent ticks.
      if (this.batchDelayMs === 0) {
        await this.processBroadcastBatch(tenantId, created.broadcast.id, { batchSize: 100 });
        const refreshed = await this.getBroadcastById(tenantId, created.broadcast.id, true);
        return { broadcast: refreshed.broadcast, idempotent: created.idempotent };
      }
      void this.processBroadcastBatch(tenantId, created.broadcast.id, { batchSize: 25 }).catch(
        () => undefined,
      );
    }

    return { broadcast: created.broadcast, idempotent: created.idempotent };
  }

  async markRecipientManuallyOpened(
    tenantId: string,
    broadcastId: string,
    recipientId: string,
    actor: BroadcastActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const broadcast = await (tx as any).whatsappBroadcast.findFirst({
          where: { id: broadcastId, tenantId },
        });
        if (!broadcast) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Broadcast not found');
        }
        if (broadcast.whatsappMode !== 'MANUAL') {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Manual open tracking applies only to Manual Mode broadcasts.',
          );
        }
        if (broadcast.status === 'CANCELLED') {
          throw new AppError(409, ERROR_CODES.CONFLICT, 'Broadcast has been cancelled.');
        }

        const recipient = await (tx as any).whatsappBroadcastRecipient.findFirst({
          where: { id: recipientId, broadcastId, tenantId },
        });
        if (!recipient) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Broadcast recipient not found');
        }

        const now = new Date();
        let waLogId = recipient.whatsappLogId;
        if (!waLogId) {
          const log = await tx.whatsappLog.create({
            data: {
              tenantId,
              studentId: recipient.studentId ?? null,
              broadcastRecipientId: recipient.id,
              eventType: 'MANUAL_BROADCAST_OPENED',
              recipient: recipient.studentMobile,
              templateName: 'manual_broadcast',
              idempotencyKey: `manual-bc:${recipient.id}:${now.getTime()}`,
              status: 'QUEUED',
              channelStatus: 'MANUALLY_OPENED',
              attempts: 1,
            },
          });
          waLogId = log.id;
        }

        const updatedRecipient = await (tx as any).whatsappBroadcastRecipient.update({
          where: { id: recipient.id },
          data: {
            status: 'MANUALLY_OPENED',
            whatsappLogId: waLogId,
            openedAt: recipient.openedAt ?? now,
            attempts: recipient.attempts + 1,
          },
        });

        const allRecipients = await (tx as any).whatsappBroadcastRecipient.findMany({
          where: { broadcastId, tenantId },
          select: { status: true },
        });
        const summary = summarizeBroadcastCounts(broadcast, allRecipients);

        const updatedBroadcast = await (tx as any).whatsappBroadcast.update({
          where: { id: broadcastId },
          data: {
            manualOpenedCount: summary.manualOpenedCount,
            status: summary.status,
            ...(summary.isFinished ? { completedAt: now } : {}),
          },
          include: { recipients: { orderBy: { studentName: 'asc' } } },
        });

        if (typeof tx.notification?.create === 'function') {
          const dedupeKey = `notif:wa-bc-open:${tenantId}:${broadcastId}`;
          const existingNotif =
            typeof tx.notification.findFirst === 'function'
              ? await tx.notification.findFirst({ where: { dedupeKey } })
              : null;
          if (!existingNotif) {
            await tx.notification.create({
              data: {
                tenantId,
                category: 'WHATSAPP',
                eventType: 'WHATSAPP_BROADCAST_OPENED',
                dedupeKey,
                title: `Manual Broadcast Started — ${broadcast.title}`,
                body: `Opened WhatsApp links manually (${summary.manualOpenedCount}/${allRecipients.length}). Manual opens are not marked delivered.`,
                actionPath: '/owner/broadcast',
                whatsappStatus: 'MANUALLY_OPENED',
                metadata: { broadcastId, title: broadcast.title } as Prisma.InputJsonValue,
              },
            });
          } else if (typeof tx.notification.updateMany === 'function') {
            await tx.notification.updateMany({
              where: { id: existingNotif.id, tenantId },
              data: {
                body: `Opened WhatsApp links manually (${summary.manualOpenedCount}/${allRecipients.length}). Manual opens are not marked delivered.`,
              },
            });
          }
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'WHATSAPP_BROADCAST_MANUAL_OPENED',
            entityType: 'WhatsappBroadcastRecipient',
            entityId: recipientId,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { broadcastId, channelStatus: 'MANUALLY_OPENED' },
          },
        });

        return { recipient: updatedRecipient, broadcast: updatedBroadcast };
      },
      { client: this.prisma },
    );
  }

  async processBroadcastBatch(
    tenantId: string,
    broadcastId: string,
    options: { batchSize?: number } = {},
  ): Promise<{ processed: number; sent: number; failed: number; skipped: number }> {
    if (!this.whatsappService) {
      return { processed: 0, sent: 0, failed: 0, skipped: 0 };
    }
    if (this.activeWorkers.has(broadcastId)) {
      return { processed: 0, sent: 0, failed: 0, skipped: 0 };
    }
    this.activeWorkers.add(broadcastId);

    const batchSize = options.batchSize ?? 20;
    let processed = 0;
    let sent = 0;
    let failed = 0;
    let skipped = 0;

    try {
      const claim = await withTenantContext(
        tenantId,
        async (tx) => {
          const [broadcast, setting] = await Promise.all([
            (tx as any).whatsappBroadcast.findFirst({ where: { id: broadcastId, tenantId } }),
            tx.librarySetting.findFirst({ where: { tenantId } }),
          ]);

          if (
            !broadcast ||
            broadcast.whatsappMode !== 'AUTOMATIC' ||
            (broadcast.status !== 'PENDING' && broadcast.status !== 'IN_PROGRESS')
          ) {
            return null;
          }

          if (!isAutomaticBroadcastAuthorized(setting)) {
            await (tx as any).whatsappBroadcast.update({
              where: { id: broadcastId },
              data: { status: 'FAILED' },
            });
            return null;
          }

          await (tx as any).whatsappBroadcast.update({
            where: { id: broadcastId },
            data: { status: 'IN_PROGRESS' },
          });

          const pendingRows = await (tx as any).whatsappBroadcastRecipient.findMany({
            where: { broadcastId, tenantId, status: 'PENDING' },
            take: batchSize,
            orderBy: { createdAt: 'asc' },
          });

          const claimedRows = [];
          for (const row of pendingRows) {
            const res = await (tx as any).whatsappBroadcastRecipient.updateMany({
              where: { id: row.id, tenantId, status: 'PENDING' },
              data: { status: 'PROCESSING', attempts: row.attempts + 1 },
            });
            if (res.count === 1) {
              claimedRows.push(row);
            }
          }

          return {
            broadcast,
            phoneNumberId: setting!.whatsappPhoneId!.trim(),
            templateName: (setting as any).whatsappBroadcastTemplateName!.trim(),
            libraryName: setting!.libraryDisplayName,
            claimedRows,
          };
        },
        { client: this.prisma },
      );

      if (!claim || claim.claimedRows.length === 0) {
        return { processed: 0, sent: 0, failed: 0, skipped: 0 };
      }

      for (let i = 0; i < claim.claimedRows.length; i++) {
        const rec = claim.claimedRows[i];
        processed += 1;

        // Revalidate live student status & consent and parent cancellation immediately before dispatch
        const recheck = await withTenantContext(
          tenantId,
          async (tx) => {
            const [bc, student] = await Promise.all([
              (tx as any).whatsappBroadcast.findFirst({
                where: { id: broadcastId, tenantId },
                select: { status: true },
              }),
              rec.studentId
                ? tx.student.findFirst({
                    where: { id: rec.studentId, tenantId },
                    select: { id: true, isActive: true, whatsappOptIn: true, mobile: true },
                  })
                : Promise.resolve(null),
            ]);
            return { bc, student };
          },
          { readOnly: true, client: this.prisma },
        );

        if (
          !recheck.bc ||
          recheck.bc.status === 'CANCELLED' ||
          !recheck.student ||
          recheck.student.isActive === false ||
          recheck.student.whatsappOptIn === false
        ) {
          skipped += 1;
          await withTenantContext(
            tenantId,
            async (tx) => {
              await (tx as any).whatsappBroadcastRecipient.update({
                where: { id: rec.id },
                data: {
                  status: 'SKIPPED',
                  errorMessage:
                    recheck.bc?.status === 'CANCELLED'
                      ? 'Broadcast cancelled'
                      : 'Student opted out or inactive before dispatch',
                },
              });
            },
            { client: this.prisma },
          );
          continue;
        }

        const dispatch = await this.whatsappService.sendReminderWithIdempotency({
          tenantId,
          studentId: recheck.student.id,
          broadcastRecipientId: rec.id,
          eventType: 'WHATSAPP_BROADCAST',
          recipient: recheck.student.mobile,
          phoneNumberId: claim.phoneNumberId,
          templateName: claim.templateName,
          idempotencyKey: rec.idempotencyKey,
          bodyVariables: [rec.studentName, rec.renderedMessage, claim.libraryName],
        });

        await withTenantContext(
          tenantId,
          async (tx) => {
            if (dispatch.log.status === 'FAILED') {
              failed += 1;
              await (tx as any).whatsappBroadcastRecipient.update({
                where: { id: rec.id },
                data: {
                  status: 'FAILED',
                  whatsappLogId: dispatch.log.id,
                  errorMessage: dispatch.log.errorMessage ?? 'Delivery failed',
                },
              });
            } else {
              sent += 1;
              await (tx as any).whatsappBroadcastRecipient.update({
                where: { id: rec.id },
                data: {
                  status: dispatch.log.status,
                  whatsappLogId: dispatch.log.id,
                  wamid: dispatch.log.wamid ?? null,
                  sentAt: dispatch.log.sentAt ?? new Date(),
                  errorMessage: null,
                },
              });
            }
          },
          { client: this.prisma },
        );

        if (this.batchDelayMs > 0 && i < claim.claimedRows.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, this.batchDelayMs));
        }
      }

      // Finalize broadcast summary counters & status
      await withTenantContext(
        tenantId,
        async (tx) => {
          const [bc, allRecipients] = await Promise.all([
            (tx as any).whatsappBroadcast.findFirst({ where: { id: broadcastId, tenantId } }),
            (tx as any).whatsappBroadcastRecipient.findMany({
              where: { broadcastId, tenantId },
              select: { status: true },
            }),
          ]);
          if (!bc) return;
          const summary = summarizeBroadcastCounts(bc, allRecipients);
          await (tx as any).whatsappBroadcast.update({
            where: { id: broadcastId },
            data: {
              sentCount: summary.sentCount,
              deliveredCount: summary.deliveredCount,
              readCount: summary.readCount,
              failedCount: summary.failedCount,
              status: summary.status,
              ...(summary.isFinished ? { completedAt: new Date() } : {}),
            },
          });

          if (summary.isFinished && typeof tx.notification?.create === 'function') {
            const dedupeKey = `notif:wa-bc-done:${tenantId}:${broadcastId}`;
            const existing =
              typeof tx.notification.findFirst === 'function'
                ? await tx.notification.findFirst({ where: { dedupeKey } })
                : null;
            if (!existing) {
              await tx.notification.create({
                data: {
                  tenantId,
                  category: 'WHATSAPP',
                  eventType:
                    summary.status === 'FAILED'
                      ? 'WHATSAPP_BROADCAST_FAILED'
                      : 'WHATSAPP_BROADCAST_SENT',
                  dedupeKey,
                  title: `Broadcast ${summary.status.replace('_', ' ')} — ${bc.title}`,
                  body: `Sent: ${summary.sentCount}, Failed: ${summary.failedCount} (${bc.targetAudienceLabel}).`,
                  actionPath: '/owner/broadcast',
                  whatsappStatus: summary.status === 'FAILED' ? 'FAILED' : 'SENT',
                  metadata: { broadcastId, title: bc.title } as Prisma.InputJsonValue,
                },
              });
            }
          }
        },
        { client: this.prisma },
      );

      return { processed, sent, failed, skipped };
    } finally {
      this.activeWorkers.delete(broadcastId);
    }
  }

  async retryFailedRecipients(
    tenantId: string,
    broadcastId: string,
    actor: BroadcastActor,
  ) {
    const prep = await withTenantContext(
      tenantId,
      async (tx) => {
        const [broadcast, setting] = await Promise.all([
          (tx as any).whatsappBroadcast.findFirst({ where: { id: broadcastId, tenantId } }),
          tx.librarySetting.findFirst({ where: { tenantId } }),
        ]);

        if (!broadcast) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Broadcast not found');
        }
        if (broadcast.whatsappMode !== 'AUTOMATIC') {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Automatic retries are only available in Automatic Mode.',
          );
        }
        if (!isAutomaticBroadcastAuthorized(setting)) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Automatic WhatsApp Broadcast is not authorized by Super Admin.',
          );
        }
        if (broadcast.status === 'DRAFT' || broadcast.status === 'CANCELLED') {
          throw new AppError(409, ERROR_CODES.CONFLICT, `Cannot retry a ${broadcast.status} broadcast.`);
        }

        // Only FAILED recipients without a sentAt timestamp become PENDING again — SENT/DELIVERED/READ stay untouched
        const resetRes = await (tx as any).whatsappBroadcastRecipient.updateMany({
          where: {
            broadcastId,
            tenantId,
            status: 'FAILED',
            sentAt: null,
          },
          data: { status: 'PENDING', errorMessage: null },
        });

        if (resetRes.count === 0) {
          throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'No failed recipients available to retry.');
        }

        await (tx as any).whatsappBroadcast.update({
          where: { id: broadcastId },
          data: { status: 'IN_PROGRESS', completedAt: null },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'WHATSAPP_BROADCAST_RETRY_QUEUED',
            entityType: 'WhatsappBroadcast',
            entityId: broadcastId,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { retriedCount: resetRes.count },
          },
        });

        return { retriedCount: resetRes.count };
      },
      { client: this.prisma },
    );

    if (this.whatsappService) {
      if (this.batchDelayMs === 0) {
        await this.processBroadcastBatch(tenantId, broadcastId, { batchSize: 100 });
      } else {
        void this.processBroadcastBatch(tenantId, broadcastId, { batchSize: 25 }).catch(
          () => undefined,
        );
      }
    }

    const updated = await this.getBroadcastById(tenantId, broadcastId, true);
    return { ...updated, retriedCount: prep.retriedCount };
  }

  async cancelBroadcast(tenantId: string, broadcastId: string, actor: BroadcastActor) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const broadcast = await (tx as any).whatsappBroadcast.findFirst({
          where: { id: broadcastId, tenantId },
        });
        if (!broadcast) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Broadcast not found');
        }
        if (broadcast.status === 'DRAFT' || broadcast.status === 'COMPLETED' || broadcast.status === 'CANCELLED') {
          throw new AppError(409, ERROR_CODES.CONFLICT, `Cannot cancel a ${broadcast.status} broadcast.`);
        }

        await (tx as any).whatsappBroadcastRecipient.updateMany({
          where: {
            broadcastId,
            tenantId,
            status: { in: ['PENDING', 'PROCESSING'] },
          },
          data: { status: 'SKIPPED', errorMessage: 'Broadcast cancelled by owner' },
        });

        const updated = await (tx as any).whatsappBroadcast.update({
          where: { id: broadcastId },
          data: { status: 'CANCELLED', completedAt: new Date() },
          include: { recipients: { orderBy: { studentName: 'asc' } } },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'WHATSAPP_BROADCAST_CANCELLED',
            entityType: 'WhatsappBroadcast',
            entityId: broadcastId,
            ipAddress: actor.ipAddress?.slice(0, 64),
          },
        });

        return { broadcast: updated };
      },
      { client: this.prisma },
    );
  }
}
