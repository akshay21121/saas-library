import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  calculateRenewalFeeAmount,
  computeRenewalEndDate,
  computeRenewalStartDate,
  diffDaysIso,
  doShiftsOverlap,
  ERROR_CODES,
  type AppRole,
  type ExecuteRenewalInput,
  type RenewalPreviewQuery,
  type RenewalsListQuery,
} from '@librarypilot/shared';
import { getPrismaClient } from '../../db/prisma.js';
import { withTenantContext } from '../../db/tenantContext.js';
import { AppError } from '../../utils/errors.js';
import { getZonedDateTimeParts } from '../whatsapp/whatsappScheduler.service.js';

export interface RenewalActor {
  userId: string;
  role: AppRole;
  ipAddress?: string;
}

function isBookingCurrentlyActive(booking: {
  status: string;
  reservedUntil: Date | null;
}): boolean {
  if (booking.status === 'BOOKED') return true;
  if (booking.status === 'RESERVED') {
    if (!booking.reservedUntil) return true;
    return booking.reservedUntil > new Date();
  }
  return false;
}

function formatDateOnly(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  const dt = typeof d === 'string' ? new Date(d) : d;
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString().slice(0, 10);
}

function formatLocalTodayIso(timeZone?: string | null): string {
  const parts = getZonedDateTimeParts(new Date(), timeZone ?? 'Asia/Kolkata');
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === 'P2002'
  );
}

function selectApplicableFeeStructure<
  T extends {
    id: string;
    shiftId: string | null;
    seatId: string | null;
    isActive: boolean;
  },
>(feeStructures: T[], seatId?: string | null, shiftId?: string | null): T | null {
  const active = feeStructures.filter((f) => f.isActive);
  if (seatId && shiftId) {
    const exact = active.find((f) => f.seatId === seatId && f.shiftId === shiftId);
    if (exact) return exact;
  }
  if (seatId) {
    const bySeat = active.find((f) => f.seatId === seatId && !f.shiftId);
    if (bySeat) return bySeat;
  }
  if (shiftId) {
    const byShift = active.find((f) => f.shiftId === shiftId && !f.seatId);
    if (byShift) return byShift;
  }
  return active.find((f) => !f.seatId && !f.shiftId) ?? active[0] ?? null;
}

export interface SeatConflictDetail {
  hasConflict: boolean;
  message: string | null;
  holderStudentName: string | null;
  holderShiftName: string | null;
  conflictingRange: string | null;
}

export class RenewalService {
  constructor(private readonly prisma: PrismaClient = getPrismaClient()) {}

  private checkSeatShiftConflict(params: {
    seatId: string;
    seatNumber: number;
    seatStatus: string;
    targetShift: {
      id: string;
      name: string;
      startTime: string;
      endTime: string;
      workingDays: number[];
      isActive: boolean;
    };
    activeBookings: Array<{
      id: string;
      seatId: string;
      shiftId: string;
      studentId: string;
      status: string;
      startDate: Date;
      endDate: Date | null;
      reservedUntil: Date | null;
      student?: { fullName?: string } | null;
    }>;
    shiftById: Map<
      string,
      {
        id: string;
        name: string;
        startTime: string;
        endTime: string;
        workingDays: number[];
      }
    >;
    excludeBookingId?: string | null;
  }): SeatConflictDetail {
    const {
      seatId,
      seatNumber,
      seatStatus,
      targetShift,
      activeBookings,
      shiftById,
      excludeBookingId,
    } = params;

    if (seatStatus !== 'ACTIVE') {
      return {
        hasConflict: true,
        message: `Seat #${seatNumber} is currently ${seatStatus.toLowerCase()} and unavailable.`,
        holderStudentName: null,
        holderShiftName: null,
        conflictingRange: null,
      };
    }

    for (const existing of activeBookings) {
      if (existing.seatId !== seatId) continue;
      if (excludeBookingId && existing.id === excludeBookingId) continue;
      if (!isBookingCurrentlyActive(existing)) continue;

      const existingShift = shiftById.get(existing.shiftId);
      const exactOrOverlap =
        existing.shiftId === targetShift.id ||
        (existingShift ? doShiftsOverlap(targetShift, existingShift) : false);

      if (exactOrOverlap) {
        const startStr = formatDateOnly(existing.startDate) ?? 'N/A';
        const endStr = formatDateOnly(existing.endDate) ?? 'Ongoing';
        const conflictingRange = `${startStr} to ${endStr}`;
        const holderStudentName = existing.student?.fullName ?? 'Another student';
        const holderShiftName = existingShift?.name ?? targetShift.name;
        const timingNote = existingShift
          ? ` (${existingShift.startTime}–${existingShift.endTime})`
          : '';
        return {
          hasConflict: true,
          message: `Seat #${seatNumber} has an active booking for ${holderStudentName} on "${holderShiftName}"${timingNote} (${conflictingRange}). Please choose another available seat.`,
          holderStudentName,
          holderShiftName,
          conflictingRange,
        };
      }
    }

    return {
      hasConflict: false,
      message: null,
      holderStudentName: null,
      holderShiftName: null,
      conflictingRange: null,
    };
  }

  async listUpcomingRenewals(tenantId: string, query: RenewalsListQuery, readOnly = true) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const [setting, students, admissions, bookings, unpaidInvoices, renewals, shifts] =
          await Promise.all([
            typeof tx.librarySetting?.findFirst === 'function'
              ? tx.librarySetting.findFirst({
                  where: { tenantId },
                  select: { timezone: true, currency: true },
                })
              : Promise.resolve(null),
            tx.student.findMany({
              where: { tenantId },
              orderBy: { fullName: 'asc' },
            }),
            tx.admission.findMany({
              where: { tenantId },
              orderBy: { createdAt: 'desc' },
              include: { feeStructure: true },
            }),
            tx.booking.findMany({
              where: { tenantId },
              orderBy: { createdAt: 'desc' },
              include: {
                seat: { select: { id: true, seatNumber: true, label: true } },
                shift: { select: { id: true, name: true, shortLabel: true } },
              },
            }),
            tx.invoice.findMany({
              where: { tenantId, status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] } },
              select: { id: true, studentId: true, totalAmount: true, paidAmount: true },
            }),
            typeof (tx as any).membershipRenewal?.findMany === 'function'
              ? (tx as any).membershipRenewal.findMany({
                  where: { tenantId },
                  orderBy: { createdAt: 'desc' },
                  take: 200,
                })
              : Promise.resolve([]),
            tx.shift.findMany({
              where: { tenantId, isActive: true },
              orderBy: [{ sortOrder: 'asc' }, { startTime: 'asc' }],
            }),
          ]);

        const timezone = setting?.timezone ?? 'Asia/Kolkata';
        const currency = setting?.currency ?? 'INR';
        const todayIso = formatLocalTodayIso(timezone);

        const pendingByStudent = new Map<string, number>();
        for (const inv of unpaidInvoices) {
          const bal = Math.max(0, Number(inv.totalAmount) - Number(inv.paidAmount));
          if (bal > 0) {
            pendingByStudent.set(inv.studentId, (pendingByStudent.get(inv.studentId) ?? 0) + bal);
          }
        }

        const admissionsByStudent = new Map<string, (typeof admissions)[number]>();
        for (const adm of admissions) {
          const prev = admissionsByStudent.get(adm.studentId);
          if (!prev) {
            admissionsByStudent.set(adm.studentId, adm);
          } else if (adm.status === 'ACTIVE' && prev.status !== 'ACTIVE') {
            admissionsByStudent.set(adm.studentId, adm);
          }
        }

        const activeBookingByStudent = new Map<string, (typeof bookings)[number]>();
        const latestBookingByStudent = new Map<string, (typeof bookings)[number]>();
        for (const b of bookings) {
          if (!latestBookingByStudent.has(b.studentId)) {
            latestBookingByStudent.set(b.studentId, b);
          }
          if (isBookingCurrentlyActive(b) && !activeBookingByStudent.has(b.studentId)) {
            activeBookingByStudent.set(b.studentId, b);
          }
        }

        const latestRenewalByStudent = new Map<string, any>();
        for (const r of renewals) {
          if (!latestRenewalByStudent.has(r.studentId)) {
            latestRenewalByStudent.set(r.studentId, r);
          }
        }

        type Bucket = 'EXPIRING_TODAY' | 'EXPIRING_SOON' | 'EXPIRED' | 'RENEWED' | 'ACTIVE';
        const counts = {
          expiring7Days: 0,
          expiring3Days: 0,
          expiringTomorrow: 0,
          expiringToday: 0,
          expired: 0,
          renewed: 0,
        };

        const rows = [];
        for (const student of students) {
          if (!student.isActive) continue;
          const admission = admissionsByStudent.get(student.id) ?? null;
          if (!admission) continue;

          const startDateIso = formatDateOnly(admission.startDate);
          const endDateIso = formatDateOnly(admission.endDate);
          const daysRemaining = endDateIso ? diffDaysIso(endDateIso, todayIso) : null;
          const booking =
            activeBookingByStudent.get(student.id) ?? latestBookingByStudent.get(student.id) ?? null;
          const latestRenewal = latestRenewalByStudent.get(student.id) ?? null;
          const pendingBalance = pendingByStudent.get(student.id) ?? 0;

          let bucket: Bucket = 'ACTIVE';
          if (daysRemaining !== null) {
            if (daysRemaining < 0) {
              bucket = 'EXPIRED';
              counts.expired += 1;
            } else if (daysRemaining === 0) {
              bucket = 'EXPIRING_TODAY';
              counts.expiringToday += 1;
            } else if (daysRemaining <= 7) {
              bucket = 'EXPIRING_SOON';
              counts.expiring7Days += 1;
              if (daysRemaining <= 3) counts.expiring3Days += 1;
              if (daysRemaining === 1) counts.expiringTomorrow += 1;
            } else if (latestRenewal) {
              bucket = 'RENEWED';
            }
          } else if (latestRenewal) {
            bucket = 'RENEWED';
          }

          if (latestRenewal) {
            counts.renewed += 1;
          }

          if (query.shiftId && booking?.shiftId !== query.shiftId) {
            continue;
          }
          if (query.search) {
            const q = query.search.toLowerCase();
            const hit =
              student.fullName.toLowerCase().includes(q) ||
              student.mobile.toLowerCase().includes(q) ||
              admission.admissionNo.toLowerCase().includes(q) ||
              (booking?.seat?.seatNumber ? String(booking.seat.seatNumber).includes(q) : false);
            if (!hit) continue;
          }

          const matchesFilter = (() => {
            if (query.filter === 'all') {
              return (
                bucket === 'EXPIRED' || bucket === 'EXPIRING_TODAY' || bucket === 'EXPIRING_SOON'
              );
            }
            if (query.filter === 'expiring_soon') return bucket === 'EXPIRING_SOON';
            if (query.filter === 'expiring_today') return bucket === 'EXPIRING_TODAY';
            if (query.filter === 'expired') return bucket === 'EXPIRED';
            if (query.filter === 'renewed') return Boolean(latestRenewal);
            return true;
          })();

          if (!matchesFilter) continue;

          rows.push({
            studentId: student.id,
            studentName: student.fullName,
            studentMobile: student.mobile,
            admissionId: admission.id,
            admissionNo: admission.admissionNo,
            admissionStatus: admission.status,
            bookingId: booking?.id ?? null,
            seatId: booking?.seatId ?? null,
            seatNumber: booking?.seat?.seatNumber ?? null,
            seatLabel: booking?.seat?.label ?? null,
            shiftId: booking?.shiftId ?? null,
            shiftName: booking?.shift?.name ?? null,
            shiftShortLabel: booking?.shift?.shortLabel ?? null,
            feeStructureId: admission.feeStructureId ?? null,
            feePlanName: admission.feeStructure?.name ?? null,
            currentMonthlyFee: admission.feeStructure
              ? Number(admission.feeStructure.baseAmount)
              : 0,
            startDate: startDateIso,
            endDate: endDateIso,
            daysRemaining,
            pendingBalance,
            membershipBucket: bucket,
            latestRenewal: latestRenewal
              ? {
                  id: latestRenewal.id,
                  renewedAt: latestRenewal.createdAt,
                  newEndDate: formatDateOnly(latestRenewal.newEndDate),
                  totalAmount: Number(latestRenewal.totalAmount),
                  invoiceNumber: latestRenewal.invoiceNumber ?? null,
                }
              : null,
          });
        }

        // Sort urgency: expired first, then today, then soonest daysRemaining
        rows.sort((a, b) => {
          const da = a.daysRemaining ?? 9999;
          const db = b.daysRemaining ?? 9999;
          return da - db;
        });

        return {
          todayIso,
          timezone,
          currency,
          counts,
          shifts: shifts.map((s) => ({
            id: s.id,
            name: s.name,
            shortLabel: s.shortLabel,
          })),
          items: rows,
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async getRenewalPreview(
    tenantId: string,
    studentId: string,
    query: RenewalPreviewQuery,
    readOnly = true,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const [student, setting, admissions, bookings, shifts, seats, feeStructures, unpaidInvoices] =
          await Promise.all([
            tx.student.findFirst({ where: { id: studentId, tenantId } }),
            typeof tx.librarySetting?.findFirst === 'function'
              ? tx.librarySetting.findFirst({
                  where: { tenantId },
                  select: { timezone: true, currency: true },
                })
              : Promise.resolve(null),
            tx.admission.findMany({
              where: { tenantId, studentId },
              orderBy: { createdAt: 'desc' },
              include: { feeStructure: true },
            }),
            tx.booking.findMany({
              where: { tenantId },
              orderBy: { createdAt: 'desc' },
              include: {
                student: { select: { id: true, fullName: true } },
                seat: { select: { id: true, seatNumber: true, label: true, status: true } },
                shift: true,
              },
            }),
            tx.shift.findMany({
              where: { tenantId, isActive: true },
              orderBy: [{ sortOrder: 'asc' }, { startTime: 'asc' }],
            }),
            tx.seat.findMany({
              where: { tenantId },
              orderBy: { seatNumber: 'asc' },
              select: { id: true, seatNumber: true, label: true, status: true },
            }),
            tx.feeStructure.findMany({
              where: { tenantId, isActive: true },
              orderBy: { createdAt: 'desc' },
            }),
            tx.invoice.findMany({
              where: {
                tenantId,
                studentId,
                status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] },
              },
              select: { totalAmount: true, paidAmount: true },
            }),
          ]);

        if (!student) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Student not found');
        }

        const todayIso = formatLocalTodayIso(setting?.timezone);
        const currency = setting?.currency ?? 'INR';

        const currentAdmission =
          (query.admissionId
            ? admissions.find((a) => a.id === query.admissionId)
            : admissions.find((a) => a.status === 'ACTIVE') ?? admissions[0]) ?? null;

        const studentActiveBooking = bookings.find(
          (b) => b.studentId === studentId && isBookingCurrentlyActive(b),
        );
        const studentLatestBooking = bookings.find((b) => b.studentId === studentId) ?? null;
        const currentBooking = studentActiveBooking ?? studentLatestBooking ?? null;

        const selectedSeatId =
          query.seatId === undefined ? (currentBooking?.seatId ?? null) : query.seatId;
        const selectedShiftId =
          query.shiftId === undefined ? (currentBooking?.shiftId ?? null) : query.shiftId;

        const selectedSeat = selectedSeatId
          ? seats.find((s) => s.id === selectedSeatId) ?? null
          : null;
        const allShifts = await tx.shift.findMany({ where: { tenantId } });
        const shiftById = new Map(allShifts.map((s) => [s.id, s]));
        const selectedShift = selectedShiftId ? shiftById.get(selectedShiftId) ?? null : null;

        const feePlan =
          (query.feeStructureId
            ? feeStructures.find((f) => f.id === query.feeStructureId) ?? null
            : null) ??
          (currentAdmission?.feeStructureId
            ? feeStructures.find((f) => f.id === currentAdmission.feeStructureId) ??
              currentAdmission.feeStructure ??
              null
            : null) ??
          selectApplicableFeeStructure(feeStructures, selectedSeatId, selectedShiftId);

        const currentExpiryIso = formatDateOnly(currentAdmission?.endDate);
        const { newStartDate, isExpiredRenewal, expiredGapDays } = computeRenewalStartDate(
          currentExpiryIso,
          todayIso,
        );
        const { newEndDate, inclusiveDays } = computeRenewalEndDate(
          newStartDate,
          query.durationOption,
          query.customDays,
          feePlan?.durationDays,
        );

        const renewalFee = feePlan
          ? calculateRenewalFeeAmount({
              baseAmount: Number(feePlan.baseAmount),
              durationType: feePlan.durationType,
              planDurationDays: feePlan.durationDays,
              renewalDurationOption: query.durationOption,
              inclusiveDays,
            })
          : 0;
        const discountAmount = Math.max(
          0,
          query.discountAmount ?? Number(currentAdmission?.discountAmount ?? 0),
        );
        const extraCharges = Math.max(0, query.extraCharges ?? 0);
        const appliedDiscount = Math.min(renewalFee + extraCharges, discountAmount);
        const newRenewalAmount = Math.max(0, renewalFee + extraCharges - appliedDiscount);
        const existingPendingBalance = unpaidInvoices.reduce(
          (sum, inv) => sum + Math.max(0, Number(inv.totalAmount) - Number(inv.paidAmount)),
          0,
        );

        const activeBookings = bookings.filter((b) => isBookingCurrentlyActive(b));
        let seatConflict: SeatConflictDetail = {
          hasConflict: false,
          message: null,
          holderStudentName: null,
          holderShiftName: null,
          conflictingRange: null,
        };

        if (selectedSeat && selectedShift) {
          seatConflict = this.checkSeatShiftConflict({
            seatId: selectedSeat.id,
            seatNumber: selectedSeat.seatNumber,
            seatStatus: selectedSeat.status,
            targetShift: { ...selectedShift, isActive: selectedShift.isActive },
            activeBookings,
            shiftById,
            excludeBookingId: studentActiveBooking?.id ?? null,
          });
        }

        const availableSeats = seats.map((seat) => {
          if (!selectedShift) {
            return {
              id: seat.id,
              seatNumber: seat.seatNumber,
              label: seat.label,
              status: seat.status,
              isAvailable: seat.status === 'ACTIVE',
              conflictReason: seat.status === 'ACTIVE' ? null : `Seat is ${seat.status}`,
            };
          }
          const check = this.checkSeatShiftConflict({
            seatId: seat.id,
            seatNumber: seat.seatNumber,
            seatStatus: seat.status,
            targetShift: { ...selectedShift, isActive: selectedShift.isActive },
            activeBookings,
            shiftById,
            excludeBookingId: studentActiveBooking?.id ?? null,
          });
          return {
            id: seat.id,
            seatNumber: seat.seatNumber,
            label: seat.label,
            status: seat.status,
            isAvailable: !check.hasConflict,
            conflictReason: check.message,
          };
        });

        return {
          todayIso,
          timezone: setting?.timezone ?? 'Asia/Kolkata',
          currency,
          student: {
            id: student.id,
            fullName: student.fullName,
            mobile: student.mobile,
            email: student.email,
            isActive: student.isActive,
          },
          currentMembership: {
            admissionId: currentAdmission?.id ?? null,
            admissionNo: currentAdmission?.admissionNo ?? null,
            status: currentAdmission?.status ?? null,
            startDate: formatDateOnly(currentAdmission?.startDate),
            endDate: currentExpiryIso,
            isExpired: isExpiredRenewal,
            expiredGapDays,
          },
          currentBooking: currentBooking
            ? {
                bookingId: currentBooking.id,
                seatId: currentBooking.seatId,
                seatNumber: currentBooking.seat?.seatNumber ?? null,
                shiftId: currentBooking.shiftId,
                shiftName: currentBooking.shift?.name ?? null,
                status: currentBooking.status,
              }
            : null,
          proposedPeriod: {
            durationOption: query.durationOption,
            inclusiveDays,
            newStartDate,
            newEndDate,
            isExpiredRenewal,
            expiredGapDays,
          },
          selectedSeat: selectedSeat
            ? {
                id: selectedSeat.id,
                seatNumber: selectedSeat.seatNumber,
                label: selectedSeat.label,
              }
            : null,
          selectedShift: selectedShift
            ? {
                id: selectedShift.id,
                name: selectedShift.name,
                shortLabel: selectedShift.shortLabel,
                isOvernight: selectedShift.isOvernight,
              }
            : null,
          selectedFeeStructure: feePlan
            ? {
                id: feePlan.id,
                name: feePlan.name,
                durationType: feePlan.durationType,
                durationDays: feePlan.durationDays,
                baseAmount: Number(feePlan.baseAmount),
              }
            : null,
          feeBreakdown: {
            renewalFee,
            discountAmount: appliedDiscount,
            extraCharges,
            newRenewalAmount,
            existingPendingBalance,
            totalOutstandingAfterRenewal: existingPendingBalance + newRenewalAmount,
          },
          seatConflict,
          availableSeats,
          shifts: shifts.map((s) => ({
            id: s.id,
            name: s.name,
            shortLabel: s.shortLabel,
            startTime: s.startTime,
            endTime: s.endTime,
            isOvernight: s.isOvernight,
          })),
          feeStructures: feeStructures.map((f) => ({
            id: f.id,
            name: f.name,
            durationType: f.durationType,
            durationDays: f.durationDays,
            baseAmount: Number(f.baseAmount),
            shiftId: f.shiftId,
            seatId: f.seatId,
          })),
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async executeRenewal(
    tenantId: string,
    studentId: string,
    input: ExecuteRenewalInput,
    actor: RenewalActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        // 1. Prevent duplicate renewals on retries / double-clicks via idempotencyKey
        if (
          input.idempotencyKey &&
          typeof (tx as any).membershipRenewal?.findFirst === 'function'
        ) {
          const existingRenewal = await (tx as any).membershipRenewal.findFirst({
            where: { tenantId, idempotencyKey: input.idempotencyKey },
          });
          if (existingRenewal) {
            return {
              idempotent: true,
              renewal: {
                ...existingRenewal,
                renewalFee: Number(existingRenewal.renewalFee),
                discountAmount: Number(existingRenewal.discountAmount),
                extraCharges: Number(existingRenewal.extraCharges),
                totalAmount: Number(existingRenewal.totalAmount),
              },
              admission: null,
              booking: null,
              invoice: null,
            };
          }
        }

        const [student, setting, actorUser, admissions, bookings, feeStructures] =
          await Promise.all([
            tx.student.findFirst({ where: { id: studentId, tenantId } }),
            typeof tx.librarySetting?.findFirst === 'function'
              ? tx.librarySetting.findFirst({
                  where: { tenantId },
                  select: { timezone: true, currency: true },
                })
              : Promise.resolve(null),
            typeof tx.user?.findUnique === 'function'
              ? tx.user.findUnique({
                  where: { id: actor.userId },
                  select: { name: true },
                })
              : Promise.resolve(null),
            tx.admission.findMany({
              where: { tenantId, studentId },
              orderBy: { createdAt: 'desc' },
              include: { feeStructure: true },
            }),
            tx.booking.findMany({
              where: { tenantId },
              orderBy: { createdAt: 'desc' },
              include: { student: { select: { id: true, fullName: true } } },
            }),
            tx.feeStructure.findMany({ where: { tenantId } }),
          ]);

        if (!student) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Student not found');
        }
        if (!student.isActive) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            'Cannot renew membership for an inactive student.',
          );
        }

        if ((input.seatId && !input.shiftId) || (!input.seatId && input.shiftId)) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Select both seat and shift when renewing a seat booking.',
          );
        }

        const todayIso = formatLocalTodayIso(setting?.timezone);
        const previousAdmission =
          (input.admissionId
            ? admissions.find((a) => a.id === input.admissionId)
            : admissions.find((a) => a.status === 'ACTIVE') ?? admissions[0]) ?? null;

        const prevExpiryIso = formatDateOnly(previousAdmission?.endDate);
        const autoStart = computeRenewalStartDate(prevExpiryIso, todayIso);
        const newStartDateIso = input.newStartDate ?? autoStart.newStartDate;

        if (autoStart.isExpiredRenewal && newStartDateIso < todayIso) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            `Expired memberships cannot be backdated before today (${todayIso}).`,
          );
        }

        // Resolve Fee Structure & calculate authoritative fee server-side
        const resolvedFeeStructure =
          (input.feeStructureId
            ? feeStructures.find((f) => f.id === input.feeStructureId) ?? null
            : null) ??
          (previousAdmission?.feeStructureId
            ? feeStructures.find((f) => f.id === previousAdmission.feeStructureId) ?? null
            : null) ??
          selectApplicableFeeStructure(feeStructures, input.seatId, input.shiftId);

        if (input.feeStructureId && !resolvedFeeStructure) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Selected fee structure not found');
        }

        const { newEndDate: newEndDateIso, inclusiveDays } = computeRenewalEndDate(
          newStartDateIso,
          input.durationOption,
          input.customDays,
          resolvedFeeStructure?.durationDays,
        );

        const newStartDate = new Date(`${newStartDateIso}T00:00:00.000Z`);
        const newEndDate = new Date(`${newEndDateIso}T00:00:00.000Z`);

        const renewalFee = resolvedFeeStructure
          ? calculateRenewalFeeAmount({
              baseAmount: Number(resolvedFeeStructure.baseAmount),
              durationType: resolvedFeeStructure.durationType,
              planDurationDays: resolvedFeeStructure.durationDays,
              renewalDurationOption: input.durationOption,
              inclusiveDays,
            })
          : 0;

        const extraCharges = Math.max(0, input.extraCharges ?? 0);
        const discountAmount = Math.min(renewalFee + extraCharges, Math.max(0, input.discountAmount));
        const totalAmount = Math.max(0, renewalFee + extraCharges - discountAmount);

        // Identify student's active booking being replaced (if any) & check seat/shift availability
        const previousBooking =
          (input.bookingId
            ? bookings.find((b) => b.id === input.bookingId && b.studentId === studentId)
            : bookings.find(
                (b) =>
                  b.studentId === studentId &&
                  isBookingCurrentlyActive(b) &&
                  (!previousAdmission || b.admissionId === previousAdmission.id),
              ) ??
              bookings.find((b) => b.studentId === studentId && isBookingCurrentlyActive(b))) ??
          null;

        let targetSeat: { id: string; seatNumber: number; status: string } | null = null;
        let targetShift: {
          id: string;
          name: string;
          startTime: string;
          endTime: string;
          workingDays: number[];
          isActive: boolean;
        } | null = null;

        if (input.seatId && input.shiftId) {
          const allShifts = await tx.shift.findMany({ where: { tenantId } });
          const shiftById = new Map(allShifts.map((s) => [s.id, s]));

          targetSeat = await tx.seat.findFirst({
            where: { id: input.seatId, tenantId },
            select: { id: true, seatNumber: true, status: true },
          });
          if (!targetSeat) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Selected seat not found');
          }

          const shiftRow = shiftById.get(input.shiftId);
          if (!shiftRow || !shiftRow.isActive) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Selected active shift not found');
          }
          targetShift = shiftRow;

          const activeBookings = bookings.filter((b) => isBookingCurrentlyActive(b));
          const conflict = this.checkSeatShiftConflict({
            seatId: targetSeat.id,
            seatNumber: targetSeat.seatNumber,
            seatStatus: targetSeat.status,
            targetShift,
            activeBookings,
            shiftById,
            excludeBookingId: previousBooking?.id ?? null,
          });
          if (conflict.hasConflict) {
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              conflict.message ?? 'Selected seat is unavailable for this shift.',
            );
          }
        }

        // Complete previous active admission (preserving dates & audit history)
        if (previousAdmission && previousAdmission.status === 'ACTIVE') {
          await tx.admission.update({
            where: { id: previousAdmission.id },
            data: { status: 'COMPLETED' },
          });
        }

        // Generate next sequential admission number
        const allAdmissionNos = await tx.admission.findMany({
          where: { tenantId },
          select: { admissionNo: true },
        });
        const usedAdm = new Set(allAdmissionNos.map((a) => a.admissionNo));
        const year = new Date().getUTCFullYear();
        let admSeq = allAdmissionNos.length + 1;
        let admissionNo = `ADM-${year}-${String(admSeq).padStart(4, '0')}`;
        while (usedAdm.has(admissionNo)) {
          admSeq += 1;
          admissionNo = `ADM-${year}-${String(admSeq).padStart(4, '0')}`;
        }

        const newAdmission = await tx.admission.create({
          data: {
            tenantId,
            studentId,
            feeStructureId: resolvedFeeStructure?.id ?? null,
            admissionNo,
            status: 'ACTIVE',
            startDate: newStartDate,
            endDate: newEndDate,
            discountAmount,
            notes: input.notes?.trim() || null,
          },
          include: {
            feeStructure: {
              select: { id: true, name: true, durationType: true, baseAmount: true },
            },
          },
        });

        // Complete previous active booking (if it existed & was active) BEFORE inserting new booking
        if (previousBooking && isBookingCurrentlyActive(previousBooking)) {
          await tx.booking.update({
            where: { id: previousBooking.id },
            data: { status: 'COMPLETED' },
          });
        }

        let newBooking = null;
        if (targetSeat && targetShift) {
          try {
            newBooking = await tx.booking.create({
              data: {
                tenantId,
                seatId: targetSeat.id,
                shiftId: targetShift.id,
                studentId,
                admissionId: newAdmission.id,
                status: 'BOOKED',
                startDate: newStartDate,
                endDate: newEndDate,
                notes: input.notes?.trim() || null,
              },
              include: {
                seat: { select: { id: true, seatNumber: true, label: true } },
                shift: { select: { id: true, name: true, shortLabel: true } },
              },
            });
          } catch (err) {
            if (isUniqueViolation(err)) {
              throw new AppError(
                409,
                ERROR_CODES.CONFLICT,
                `Seat #${targetSeat.seatNumber} was just booked for ${targetShift.name}. Please select another seat.`,
              );
            }
            throw err;
          }
        }

        // Optional Invoice generation (never auto-marks >0 balance as paid)
        let generatedInvoice: any = null;
        if (input.generateInvoice) {
          const allInvoices = await tx.invoice.findMany({
            where: { tenantId },
            select: { invoiceNumber: true },
          });
          const usedInv = new Set(allInvoices.map((i) => i.invoiceNumber));
          let invSeq = allInvoices.length + 1;
          let invoiceNumber = `INV-${year}-${String(invSeq).padStart(4, '0')}`;
          while (usedInv.has(invoiceNumber)) {
            invSeq += 1;
            invoiceNumber = `INV-${year}-${String(invSeq).padStart(4, '0')}`;
          }

          const dueDateIso = input.invoiceDueDate ?? newStartDateIso;
          const dueDate = new Date(`${dueDateIso}T00:00:00.000Z`);

          generatedInvoice = await tx.invoice.create({
            data: {
              tenantId,
              studentId,
              admissionId: newAdmission.id,
              invoiceNumber,
              dueDate,
              subtotal: renewalFee,
              discountTotal: discountAmount,
              lateFeeTotal: 0,
              extraCharges,
              totalAmount,
              paidAmount: 0,
              status: totalAmount === 0 ? 'PAID' : 'UNPAID',
              notes: input.notes?.trim() || `Membership Renewal (${newStartDateIso} to ${newEndDateIso})`,
            },
          });

          const planLabel = resolvedFeeStructure?.name ?? 'Library Membership';
          const itemDesc = `Membership Renewal — ${planLabel} (${newStartDateIso} to ${newEndDateIso})`;
          await tx.invoiceItem.create({
            data: {
              tenantId,
              invoiceId: generatedInvoice.id,
              description: itemDesc,
              quantity: 1,
              unitPrice: renewalFee,
              totalPrice: renewalFee,
            },
          });
        }

        // Persist immutable renewal history record
        let renewalRecord: any = null;
        if (typeof (tx as any).membershipRenewal?.create === 'function') {
          try {
            renewalRecord = await (tx as any).membershipRenewal.create({
              data: {
                id: randomUUID(),
                tenantId,
                studentId,
                previousAdmissionId: previousAdmission?.id ?? null,
                newAdmissionId: newAdmission.id,
                previousBookingId: previousBooking?.id ?? null,
                newBookingId: newBooking?.id ?? null,
                invoiceId: generatedInvoice?.id ?? null,
                seatId: targetSeat?.id ?? null,
                shiftId: targetShift?.id ?? null,
                feeStructureId: resolvedFeeStructure?.id ?? null,
                durationOption: input.durationOption,
                durationDays: inclusiveDays,
                previousStartDate: previousAdmission?.startDate ?? null,
                previousEndDate: previousAdmission?.endDate ?? null,
                newStartDate,
                newEndDate,
                renewalFee,
                discountAmount,
                extraCharges,
                totalAmount,
                seatNumber: targetSeat?.seatNumber ?? null,
                shiftName: targetShift?.name ?? null,
                invoiceNumber: generatedInvoice?.invoiceNumber ?? null,
                idempotencyKey: input.idempotencyKey ?? null,
                performedById: actor.userId,
                performedByName: actorUser?.name ?? actor.role,
                notes: input.notes?.trim() || null,
              },
            });
          } catch (err) {
            if (isUniqueViolation(err)) {
              throw new AppError(
                409,
                ERROR_CODES.CONFLICT,
                'This renewal request was already processed.',
              );
            }
            throw err;
          }
        }

        // Notification Center integration: mark old expiry reminders addressed & create 1 renewal confirmation notice
        if (typeof tx.notification?.updateMany === 'function') {
          await tx.notification.updateMany({
            where: {
              tenantId,
              studentId,
              isRead: false,
              category: 'MEMBERSHIP',
            },
            data: {
              isRead: true,
              readAt: new Date(),
            },
          });
        }

        if (typeof tx.notification?.create === 'function') {
          const seatTxt = targetSeat ? ` • Seat #${targetSeat.seatNumber}` : '';
          const shiftTxt = targetShift ? ` (${targetShift.name})` : '';
          await tx.notification.create({
            data: {
              tenantId,
              studentId,
              admissionId: newAdmission.id,
              invoiceId: generatedInvoice?.id ?? null,
              category: 'MEMBERSHIP',
              eventType: 'STUDENT_MEMBERSHIP_RENEWED',
              dedupeKey: `notif:renewed:${tenantId}:${newAdmission.id}`,
              title: `Membership Renewed: ${student.fullName}`,
              body: `New period: ${newStartDateIso} to ${newEndDateIso}${seatTxt}${shiftTxt}.${generatedInvoice ? ` Invoice ${generatedInvoice.invoiceNumber} generated.` : ''}`,
              actionPath: '/owner/students',
              metadata: {
                studentName: student.fullName,
                membershipExpiryDate: newEndDateIso,
                previousExpiryDate: prevExpiryIso,
                invoiceNumber: generatedInvoice?.invoiceNumber ?? null,
                feeAmount: totalAmount,
              } as Prisma.InputJsonValue,
            },
          });
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'MEMBERSHIP_RENEWED',
            entityType: 'MembershipRenewal',
            entityId: renewalRecord?.id ?? newAdmission.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              studentId,
              previousAdmissionId: previousAdmission?.id ?? null,
              newAdmissionId: newAdmission.id,
              newStartDate: newStartDateIso,
              newEndDate: newEndDateIso,
              seatNumber: targetSeat?.seatNumber ?? null,
              shiftName: targetShift?.name ?? null,
              invoiceNumber: generatedInvoice?.invoiceNumber ?? null,
              totalAmount,
            },
          },
        });

        return {
          idempotent: false,
          renewal: renewalRecord
            ? {
                ...renewalRecord,
                renewalFee: Number(renewalRecord.renewalFee),
                discountAmount: Number(renewalRecord.discountAmount),
                extraCharges: Number(renewalRecord.extraCharges),
                totalAmount: Number(renewalRecord.totalAmount),
              }
            : null,
          admission: {
            ...newAdmission,
            discountAmount: Number(newAdmission.discountAmount),
            feeStructure: newAdmission.feeStructure
              ? {
                  ...newAdmission.feeStructure,
                  baseAmount: Number(newAdmission.feeStructure.baseAmount),
                }
              : null,
          },
          booking: newBooking,
          invoice: generatedInvoice
            ? {
                ...generatedInvoice,
                subtotal: Number(generatedInvoice.subtotal),
                discountTotal: Number(generatedInvoice.discountTotal),
                lateFeeTotal: Number(generatedInvoice.lateFeeTotal),
                extraCharges: Number(generatedInvoice.extraCharges),
                totalAmount: Number(generatedInvoice.totalAmount),
                paidAmount: Number(generatedInvoice.paidAmount),
              }
            : null,
        };
      },
      { client: this.prisma },
    );
  }
}
