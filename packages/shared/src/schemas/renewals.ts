import { z } from 'zod';
import type { FeeDurationTypeValue } from './shiftsFees.js';

export const RENEWAL_LIST_FILTERS = [
  'all',
  'expiring_soon',
  'expiring_today',
  'expired',
  'renewed',
] as const;
export type RenewalListFilter = (typeof RENEWAL_LIST_FILTERS)[number];

export const RENEWAL_DURATIONS = [
  '1_MONTH',
  '2_MONTHS',
  '3_MONTHS',
  'WEEKLY',
  'DAILY',
  'CUSTOM',
] as const;
export type RenewalDurationValue = (typeof RENEWAL_DURATIONS)[number];

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function diffDaysIso(laterIso: string, earlierIso: string): number {
  const [y1, m1, d1] = laterIso.split('-').map(Number);
  const [y2, m2, d2] = earlierIso.split('-').map(Number);
  const t1 = Date.UTC(y1!, (m1 ?? 1) - 1, d1 ?? 1);
  const t2 = Date.UTC(y2!, (m2 ?? 1) - 1, d2 ?? 1);
  return Math.round((t1 - t2) / 86_400_000);
}

/**
 * Adds N calendar months cleanly with accurate month-end & leap-year handling.
 * - Normal start dates (e.g. Jan 1 -> Jan 31, Feb 1 -> Feb 28/29, Jan 15 -> Feb 14) subtract 1 day for inclusive end.
 * - Month-end overflows (e.g. Jan 31 -> Feb) clamp cleanly to the last day of the target month (Feb 28 or Feb 29).
 */
export function addCalendarMonthsInclusiveEnd(startIso: string, months: number): string {
  const [y, m, d] = startIso.split('-').map(Number);
  const day = d ?? 1;
  const targetMonthZero = (m ?? 1) - 1 + months;
  const targetYear = y! + Math.floor(targetMonthZero / 12);
  const normalizedMonthZero = ((targetMonthZero % 12) + 12) % 12;
  const daysInTargetMonth = new Date(
    Date.UTC(targetYear, normalizedMonthZero + 1, 0),
  ).getUTCDate();

  if (day <= daysInTargetMonth) {
    const exclusiveEnd = new Date(Date.UTC(targetYear, normalizedMonthZero, day));
    exclusiveEnd.setUTCDate(exclusiveEnd.getUTCDate() - 1);
    return exclusiveEnd.toISOString().slice(0, 10);
  }

  return new Date(Date.UTC(targetYear, normalizedMonthZero, daysInTargetMonth))
    .toISOString()
    .slice(0, 10);
}

export const EXPIRED_START_MODES = ['TODAY', 'CONTINUOUS_FROM_EXPIRY'] as const;
export type ExpiredStartMode = (typeof EXPIRED_START_MODES)[number];

export function computeRenewalStartDate(
  latestBookedEndDateIso: string | null | undefined,
  todayIso: string,
  expiredStartMode: ExpiredStartMode = 'TODAY',
): {
  newStartDate: string | null;
  isExpiredRenewal: boolean;
  expiredGapDays: number;
  expiryMissing: boolean;
} {
  if (!latestBookedEndDateIso) {
    return {
      newStartDate: null,
      isExpiredRenewal: false,
      expiredGapDays: 0,
      expiryMissing: true,
    };
  }
  const endIso = latestBookedEndDateIso.slice(0, 10);
  if (endIso >= todayIso) {
    return {
      newStartDate: addDaysIso(endIso, 1),
      isExpiredRenewal: false,
      expiredGapDays: 0,
      expiryMissing: false,
    };
  }
  const gapDays = Math.max(0, diffDaysIso(todayIso, endIso));
  return {
    newStartDate:
      expiredStartMode === 'CONTINUOUS_FROM_EXPIRY' ? addDaysIso(endIso, 1) : todayIso,
    isExpiredRenewal: true,
    expiredGapDays: gapDays,
    expiryMissing: false,
  };
}

export function computeAdmissionEndDate(
  startDateIso: string,
  durationType: FeeDurationTypeValue,
  planDurationDays?: number | null,
): {
  endDate: string;
  inclusiveDays: number;
} {
  let endDate: string;
  if (durationType === 'MONTHLY') {
    endDate = addCalendarMonthsInclusiveEnd(startDateIso, 1);
  } else if (durationType === 'WEEKLY') {
    endDate = addDaysIso(startDateIso, 6);
  } else if (durationType === 'DAILY') {
    endDate = startDateIso;
  } else {
    const days = Math.max(1, planDurationDays ?? 30);
    endDate = addDaysIso(startDateIso, days - 1);
  }
  const inclusiveDays = Math.max(1, diffDaysIso(endDate, startDateIso) + 1);
  return { endDate, inclusiveDays };
}

export function computeRenewalEndDate(
  newStartDateIso: string,
  durationOption: RenewalDurationValue,
  customDays?: number | null,
  planDurationDays?: number | null,
): {
  newEndDate: string;
  inclusiveDays: number;
} {
  let newEndDate: string;
  if (durationOption === '1_MONTH') {
    newEndDate = addCalendarMonthsInclusiveEnd(newStartDateIso, 1);
  } else if (durationOption === '2_MONTHS') {
    newEndDate = addCalendarMonthsInclusiveEnd(newStartDateIso, 2);
  } else if (durationOption === '3_MONTHS') {
    newEndDate = addCalendarMonthsInclusiveEnd(newStartDateIso, 3);
  } else if (durationOption === 'WEEKLY') {
    newEndDate = addDaysIso(newStartDateIso, 6);
  } else if (durationOption === 'DAILY') {
    newEndDate = newStartDateIso;
  } else {
    const days = Math.max(1, customDays ?? planDurationDays ?? 30);
    newEndDate = addDaysIso(newStartDateIso, days - 1);
  }
  const inclusiveDays = Math.max(1, diffDaysIso(newEndDate, newStartDateIso) + 1);
  return { newEndDate, inclusiveDays };
}

export function calculateRenewalFeeAmount(params: {
  baseAmount: number;
  durationType: FeeDurationTypeValue;
  planDurationDays?: number | null;
  renewalDurationOption: RenewalDurationValue;
  inclusiveDays: number;
}): number {
  const base = Math.max(0, params.baseAmount);
  const { durationType, renewalDurationOption, inclusiveDays } = params;

  if (durationType === 'MONTHLY') {
    if (renewalDurationOption === '1_MONTH') return Math.round(base * 100) / 100;
    if (renewalDurationOption === '2_MONTHS') return Math.round(base * 2 * 100) / 100;
    if (renewalDurationOption === '3_MONTHS') return Math.round(base * 3 * 100) / 100;
    if (renewalDurationOption === 'WEEKLY') return Math.round(((base * 7) / 30) * 100) / 100;
    if (renewalDurationOption === 'DAILY') return Math.round((base / 30) * 100) / 100;
    return Math.round(((base * inclusiveDays) / 30) * 100) / 100;
  }

  if (durationType === 'WEEKLY') {
    if (renewalDurationOption === 'WEEKLY') return Math.round(base * 100) / 100;
    if (renewalDurationOption === '1_MONTH') return Math.round(base * 4 * 100) / 100;
    if (renewalDurationOption === '2_MONTHS') return Math.round(base * 8 * 100) / 100;
    if (renewalDurationOption === '3_MONTHS') return Math.round(base * 12 * 100) / 100;
    return Math.round(((base * inclusiveDays) / 7) * 100) / 100;
  }

  if (durationType === 'DAILY') {
    return Math.round(base * inclusiveDays * 100) / 100;
  }

  const cycleDays = Math.max(1, params.planDurationDays ?? 30);
  if (inclusiveDays === cycleDays) return Math.round(base * 100) / 100;
  return Math.round(((base * inclusiveDays) / cycleDays) * 100) / 100;
}

export const renewalsListQuerySchema = z.object({
  filter: z.enum(RENEWAL_LIST_FILTERS).optional().default('all'),
  search: z.string().trim().optional(),
  shiftId: z.string().uuid().optional(),
});

export const renewalPreviewQuerySchema = z.object({
  admissionId: z.string().uuid().optional(),
  durationOption: z.enum(RENEWAL_DURATIONS).optional().default('1_MONTH'),
  customDays: z.coerce.number().int().min(1).max(730).optional(),
  expiredStartMode: z.enum(EXPIRED_START_MODES).optional().default('TODAY'),
  resolvedCurrentEndDate: z.string().regex(ISO_DATE_REGEX, 'Use YYYY-MM-DD date format').optional(),
  seatId: z.string().uuid().nullable().optional(),
  shiftId: z.string().uuid().nullable().optional(),
  feeStructureId: z.string().uuid().nullable().optional(),
  discountAmount: z.coerce.number().min(0).max(10000000).optional(),
  extraCharges: z.coerce.number().min(0).max(10000000).optional(),
});

export const executeRenewalSchema = z.object({
  admissionId: z.string().uuid().nullable().optional(),
  bookingId: z.string().uuid().nullable().optional(),
  durationOption: z.enum(RENEWAL_DURATIONS).default('1_MONTH'),
  customDays: z.coerce.number().int().min(1).max(730).nullable().optional(),
  expiredStartMode: z.enum(EXPIRED_START_MODES).optional().default('TODAY'),
  resolvedCurrentEndDate: z.string().regex(ISO_DATE_REGEX, 'Use YYYY-MM-DD date format').optional(),
  newStartDate: z.string().regex(ISO_DATE_REGEX, 'Use YYYY-MM-DD date format').optional(),
  seatId: z.string().uuid().nullable().optional(),
  shiftId: z.string().uuid().nullable().optional(),
  feeStructureId: z.string().uuid().nullable().optional(),
  discountAmount: z.coerce.number().min(0).max(10000000).default(0),
  extraCharges: z.coerce.number().min(0).max(10000000).default(0),
  generateInvoice: z.boolean().default(true),
  invoiceDueDate: z.string().regex(ISO_DATE_REGEX, 'Use YYYY-MM-DD date format').optional(),
  notes: z.string().trim().max(1000).optional(),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
});

export type RenewalsListQuery = z.infer<typeof renewalsListQuerySchema>;
export type RenewalPreviewQuery = z.infer<typeof renewalPreviewQuerySchema>;
export type ExecuteRenewalInput = z.infer<typeof executeRenewalSchema>;
