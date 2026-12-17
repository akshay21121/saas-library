import type { Prisma } from '@prisma/client';
import {
  evaluateBiometricShiftWindow,
  type MatchedShiftWindow,
  type ShiftWindowCandidate,
} from '@librarypilot/shared';

export function isBookingCurrentlyActive(booking: {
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

function formatDateOnly(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

export type GateAuthorizationResult =
  | {
      decision: 'DENY';
      reasonCode:
        | 'STUDENT_INACTIVE'
        | 'NO_ACTIVE_MEMBERSHIP'
        | 'EXPIRED_MEMBERSHIP'
        | 'NO_VALID_BOOKING'
        | 'OUTSIDE_SHIFT_WINDOW';
      reasonMessage: string;
      student: { id: string; fullName: string };
      admissionId: string | null;
    }
  | {
      decision: 'ALLOW';
      duplicateCooldown: boolean;
      reasonCode: 'AUTHORIZED' | 'DUPLICATE_COOLDOWN';
      reasonMessage: string;
      student: { id: string; fullName: string };
      admissionId: string;
      matchedShift: MatchedShiftWindow;
      recentAllowEvent: {
        id: string;
        commandId: string | null;
        attendanceId: string | null;
        entryConfirmed: boolean;
        entryConfirmedAt: Date | null;
      } | null;
      wouldMarkAttendanceStatus: 'WOULD_MARK_PRESENT' | 'WOULD_MARK_LATE' | 'WOULD_PRESERVE_EXISTING';
    };

/**
 * Shared authoritative gate authorization logic reused by both Fingerprint POC and
 * Face-First Virtual Smart Gate POC. Validates active student, covering admission
 * (using RenewalService precedence), active booking, shift window (including
 * full-day, multiple, custom & overnight shifts), and duplicate-scan cooldown.
 */
export async function authorizeStudentMembershipAndShiftInTx(
  tx: Prisma.TransactionClient,
  params: {
    tenantId: string;
    studentId: string;
    localDateIso: string;
    localTimeHhMm: string;
    evaluatedAt: Date;
    earlyEntryMinutes: number;
    entryCutoffMode: 'SHIFT_END' | 'MINUTES_AFTER_START';
    entryCutoffMinutes: number | null;
    duplicateCooldownSeconds: number;
  },
): Promise<GateAuthorizationResult | null> {
  const {
    tenantId,
    studentId,
    localDateIso,
    localTimeHhMm,
    evaluatedAt,
    earlyEntryMinutes,
    entryCutoffMode,
    entryCutoffMinutes,
    duplicateCooldownSeconds,
  } = params;

  const student = await tx.student.findFirst({
    where: { id: studentId, tenantId },
    select: { id: true, fullName: true, isActive: true },
  });
  if (!student) {
    return null;
  }

  if (!student.isActive) {
    return {
      decision: 'DENY',
      reasonCode: 'STUDENT_INACTIVE',
      reasonMessage: `Student "${student.fullName}" is marked inactive.`,
      student: { id: student.id, fullName: student.fullName },
      admissionId: null,
    };
  }

  const [admissions, bookings, shifts, renewals] = await Promise.all([
    tx.admission.findMany({
      where: { tenantId, studentId: student.id },
      orderBy: { createdAt: 'desc' },
    }),
    tx.booking.findMany({
      where: {
        tenantId,
        studentId: student.id,
        status: { in: ['BOOKED', 'RESERVED'] },
      },
    }),
    tx.shift.findMany({
      where: { tenantId, isActive: true },
    }),
    typeof (tx as any).membershipRenewal?.findMany === 'function'
      ? (tx as any).membershipRenewal.findMany({
          where: { tenantId, studentId: student.id },
        })
      : Promise.resolve([]),
  ]);

  const nonCancelledAdmissions = admissions.filter(
    (a) => a.status !== 'CANCELLED' && a.status !== 'SUSPENDED',
  );

  const resolveAdmEnd = (adm: (typeof admissions)[number]): string | null => {
    const fromAdm = formatDateOnly(adm.endDate);
    if (fromAdm) return fromAdm;
    const bMatch =
      bookings.find((b) => b.admissionId === adm.id && b.endDate) ??
      bookings.find((b) => isBookingCurrentlyActive(b) && b.endDate);
    if (bMatch?.endDate) return formatDateOnly(bMatch.endDate);
    const ren = (renewals as Array<{ newAdmissionId: string; newEndDate: Date }>).find(
      (r) => r.newAdmissionId === adm.id,
    );
    return ren ? formatDateOnly(ren.newEndDate) : null;
  };

  const coveringAdmission = nonCancelledAdmissions.find((adm) => {
    if (adm.status !== 'ACTIVE') return false;
    const startIso = formatDateOnly(adm.startDate);
    const endIso = resolveAdmEnd(adm);
    return Boolean(startIso && startIso <= localDateIso && (endIso === null || endIso >= localDateIso));
  });

  if (!coveringAdmission) {
    const hasExpired = nonCancelledAdmissions.some((adm) => {
      const endIso = resolveAdmEnd(adm);
      return Boolean(endIso && endIso < localDateIso);
    });
    return {
      decision: 'DENY',
      reasonCode: hasExpired ? 'EXPIRED_MEMBERSHIP' : 'NO_ACTIVE_MEMBERSHIP',
      reasonMessage: hasExpired
        ? `Membership for ${student.fullName} has expired as of ${localDateIso}. Gate remains locked.`
        : `No active membership covers ${localDateIso} for ${student.fullName}.`,
      student: { id: student.id, fullName: student.fullName },
      admissionId: null,
    };
  }

  const shiftMap = new Map(shifts.map((s) => [s.id, s]));
  const candidates: ShiftWindowCandidate[] = [];
  for (const b of bookings) {
    if (!isBookingCurrentlyActive(b)) continue;
    const shift = shiftMap.get(b.shiftId);
    if (!shift) continue;
    candidates.push({
      bookingId: b.id,
      shiftId: shift.id,
      shiftName: shift.name,
      shiftShortLabel: shift.shortLabel,
      startTime: shift.startTime,
      endTime: shift.endTime,
      isOvernight: shift.isOvernight,
      workingDays: shift.workingDays,
      bookingStartDateIso: formatDateOnly(b.startDate) ?? localDateIso,
      bookingEndDateIso: formatDateOnly(b.endDate),
    });
  }

  if (candidates.length === 0) {
    return {
      decision: 'DENY',
      reasonCode: 'NO_VALID_BOOKING',
      reasonMessage: `${student.fullName} has an active membership but no valid active seat booking.`,
      student: { id: student.id, fullName: student.fullName },
      admissionId: coveringAdmission.id,
    };
  }

  const matched = evaluateBiometricShiftWindow({
    candidates,
    localDateIso,
    localTimeHhMm,
    earlyEntryMinutes,
    entryCutoffMode,
    entryCutoffMinutes,
  });

  if (!matched) {
    const summaryList = candidates
      .map((c) => `${c.shiftName} (${c.startTime}–${c.endTime})`)
      .join(', ');
    return {
      decision: 'DENY',
      reasonCode: 'OUTSIDE_SHIFT_WINDOW',
      reasonMessage: `Entry at ${localTimeHhMm} is outside allowed window (early grace: ${earlyEntryMinutes} min) for ${summaryList}.`,
      student: { id: student.id, fullName: student.fullName },
      admissionId: coveringAdmission.id,
    };
  }

  const recentAllow = await tx.accessGateEvent.findFirst({
    where: {
      tenantId,
      studentId: student.id,
      shiftId: matched.shiftId,
      decision: 'ALLOW',
      localDate: localDateIso,
    },
    orderBy: { evaluatedAt: 'desc' },
  });

  const inCooldown = Boolean(
    recentAllow &&
      Math.abs(evaluatedAt.getTime() - recentAllow.evaluatedAt.getTime()) <
        duplicateCooldownSeconds * 1000,
  );

  // Read-only attendance existence check so virtual POC accurately reports
  // whether a real gate would mark Present/Late or preserve existing attendance.
  const existingAtt = await tx.attendance.findFirst({
    where: {
      tenantId,
      studentId: student.id,
      shiftId: matched.shiftId,
      date: new Date(`${matched.sessionDateIso}T00:00:00.000Z`),
    },
    select: { id: true },
  });

  const wouldMarkAttendanceStatus = existingAtt
    ? 'WOULD_PRESERVE_EXISTING'
    : matched.statusForAttendance === 'LATE'
      ? 'WOULD_MARK_LATE'
      : 'WOULD_MARK_PRESENT';

  if (inCooldown) {
    return {
      decision: 'ALLOW',
      duplicateCooldown: true,
      reasonCode: 'DUPLICATE_COOLDOWN',
      reasonMessage: `Repeated scan within ${duplicateCooldownSeconds}s cooldown for ${matched.shiftName}; repeated unlock suppressed and existing state preserved.`,
      student: { id: student.id, fullName: student.fullName },
      admissionId: coveringAdmission.id,
      matchedShift: matched,
      recentAllowEvent: recentAllow
        ? {
            id: recentAllow.id,
            commandId: recentAllow.commandId,
            attendanceId: recentAllow.attendanceId,
            entryConfirmed: recentAllow.entryConfirmed,
            entryConfirmedAt: recentAllow.entryConfirmedAt,
          }
        : null,
      wouldMarkAttendanceStatus,
    };
  }

  return {
    decision: 'ALLOW',
    duplicateCooldown: false,
    reasonCode: 'AUTHORIZED',
    reasonMessage: `Authorized for ${student.fullName} (${matched.shiftName}: allowed ${matched.allowedFromHhMm}–${matched.allowedUntilHhMm}).`,
    student: { id: student.id, fullName: student.fullName },
    admissionId: coveringAdmission.id,
    matchedShift: matched,
    recentAllowEvent: null,
    wouldMarkAttendanceStatus,
  };
}
