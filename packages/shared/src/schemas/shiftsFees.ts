import { z } from 'zod';

export const FEE_DURATION_TYPES = ['MONTHLY', 'WEEKLY', 'DAILY', 'CUSTOM'] as const;
export type FeeDurationTypeValue = (typeof FEE_DURATION_TYPES)[number];

const TIME_HH_MM_REGEX = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function parseTimeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  return Number(hStr) * 60 + Number(mStr);
}

export function isOvernightShiftTimes(startTime: string, endTime: string): boolean {
  return parseTimeToMinutes(endTime) <= parseTimeToMinutes(startTime);
}

interface ShiftIntervalInput {
  startTime: string;
  endTime: string;
  workingDays?: number[];
}

/**
 * Checks whether two shifts overlap on any shared day across a cyclic 7-day week [0, 10080).
 * Adjacent shifts (e.g. 06:00-12:00 and 12:00-18:00) do NOT overlap.
 */
export function doShiftsOverlap(a: ShiftIntervalInput, b: ShiftIntervalInput): boolean {
  const expandIntervals = (s: ShiftIntervalInput): Array<[number, number]> => {
    const startMin = parseTimeToMinutes(s.startTime);
    const endMin = parseTimeToMinutes(s.endTime);
    const overnight = endMin <= startMin;
    const intervals: Array<[number, number]> = [];
    const WEEK = 7 * 1440;
    const days = s.workingDays && s.workingDays.length > 0 ? s.workingDays : [1, 2, 3, 4, 5, 6, 7];

    for (const day of days) {
      const offset = (day - 1) * 1440;
      const absStart = offset + startMin;
      const absEnd = overnight ? offset + 1440 + endMin : offset + endMin;
      if (absEnd <= WEEK) {
        intervals.push([absStart, absEnd]);
      } else {
        intervals.push([absStart, WEEK]);
        intervals.push([0, absEnd - WEEK]);
      }
    }
    return intervals;
  };

  const intervalsA = expandIntervals(a);
  const intervalsB = expandIntervals(b);

  for (const [aStart, aEnd] of intervalsA) {
    for (const [bStart, bEnd] of intervalsB) {
      if (aStart < bEnd && bStart < aEnd) {
        return true;
      }
    }
  }
  return false;
}

export const createShiftSchema = z
  .object({
    name: z.string().trim().min(1, 'Shift name is required').max(80),
    shortLabel: z.string().trim().min(1, 'Short label is required').max(8),
    startTime: z.string().regex(TIME_HH_MM_REGEX, 'Use HH:mm 24-hour format'),
    endTime: z.string().regex(TIME_HH_MM_REGEX, 'Use HH:mm 24-hour format'),
    workingDays: z
      .array(z.coerce.number().int().min(1).max(7))
      .min(1, 'Select at least one working day')
      .default([1, 2, 3, 4, 5, 6, 7]),
    isActive: z.boolean().default(true),
    sortOrder: z.coerce.number().int().min(0).max(100).default(0),
  })
  .refine((v) => v.startTime !== v.endTime, {
    path: ['endTime'],
    message: 'End time must differ from start time',
  });

export const updateShiftSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  shortLabel: z.string().trim().min(1).max(8).optional(),
  startTime: z.string().regex(TIME_HH_MM_REGEX, 'Use HH:mm 24-hour format').optional(),
  endTime: z.string().regex(TIME_HH_MM_REGEX, 'Use HH:mm 24-hour format').optional(),
  workingDays: z.array(z.coerce.number().int().min(1).max(7)).min(1).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.coerce.number().int().min(0).max(100).optional(),
});

export const createFeeStructureSchema = z
  .object({
    name: z.string().trim().min(2, 'Fee plan name is required').max(120),
    shiftId: z.string().uuid().nullable().optional(),
    seatId: z.string().uuid().nullable().optional(),
    durationType: z.enum(FEE_DURATION_TYPES).default('MONTHLY'),
    durationDays: z.coerce.number().int().min(1).max(3650).nullable().optional(),
    baseAmount: z.coerce.number().min(0, 'Amount cannot be negative').max(10000000),
    admissionFee: z.coerce.number().min(0).max(10000000).default(0),
    securityDeposit: z.coerce.number().min(0).max(10000000).default(0),
    lateFeePerDay: z.coerce.number().min(0).max(1000000).default(0),
    isActive: z.boolean().default(true),
  })
  .refine(
    (v) => v.durationType !== 'CUSTOM' || (v.durationDays !== null && v.durationDays !== undefined && v.durationDays >= 1),
    {
      path: ['durationDays'],
      message: 'Custom duration requires number of days',
    },
  );

export const updateFeeStructureSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  shiftId: z.string().uuid().nullable().optional(),
  seatId: z.string().uuid().nullable().optional(),
  durationType: z.enum(FEE_DURATION_TYPES).optional(),
  durationDays: z.coerce.number().int().min(1).max(3650).nullable().optional(),
  baseAmount: z.coerce.number().min(0).max(10000000).optional(),
  admissionFee: z.coerce.number().min(0).max(10000000).optional(),
  securityDeposit: z.coerce.number().min(0).max(10000000).optional(),
  lateFeePerDay: z.coerce.number().min(0).max(1000000).optional(),
  isActive: z.boolean().optional(),
});

export function calculateFeeBreakdown(params: {
  baseAmount: number;
  admissionFee?: number;
  securityDeposit?: number;
  lateFeePerDay?: number;
  lateDays?: number;
  extraCharges?: number;
  discountAmount?: number;
}) {
  const baseAmount = Math.max(0, params.baseAmount);
  const admissionFee = Math.max(0, params.admissionFee ?? 0);
  const securityDeposit = Math.max(0, params.securityDeposit ?? 0);
  const lateFeeTotal = Math.max(0, (params.lateFeePerDay ?? 0) * Math.max(0, params.lateDays ?? 0));
  const extraCharges = Math.max(0, params.extraCharges ?? 0);
  const subtotal = baseAmount + admissionFee + securityDeposit;
  const discountTotal = Math.min(subtotal + lateFeeTotal + extraCharges, Math.max(0, params.discountAmount ?? 0));
  const totalAmount = Math.max(0, subtotal + lateFeeTotal + extraCharges - discountTotal);

  return {
    baseAmount,
    admissionFee,
    securityDeposit,
    subtotal,
    lateFeeTotal,
    extraCharges,
    discountTotal,
    totalAmount,
  };
}

export type CreateShiftInput = z.infer<typeof createShiftSchema>;
export type UpdateShiftInput = z.infer<typeof updateShiftSchema>;
export type CreateFeeStructureInput = z.infer<typeof createFeeStructureSchema>;
export type UpdateFeeStructureInput = z.infer<typeof updateFeeStructureSchema>;
