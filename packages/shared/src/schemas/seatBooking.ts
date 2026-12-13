import { z } from 'zod';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HH_MM_REGEX = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export const SEAT_STATUS_VALUES = ['ACTIVE', 'INACTIVE', 'MAINTENANCE'] as const;
export type SeatStatusValue = (typeof SEAT_STATUS_VALUES)[number];

export const FINDER_SEAT_STATUS_FILTERS = ['ALL', 'ACTIVE', 'INACTIVE', 'MAINTENANCE'] as const;
export type FinderSeatStatusFilter = (typeof FINDER_SEAT_STATUS_FILTERS)[number];

export const FINDER_AVAILABILITY_VALUES = [
  'AVAILABLE',
  'PARTIAL',
  'BOOKED',
  'INACTIVE',
] as const;
export type FinderAvailabilityStatus = (typeof FINDER_AVAILABILITY_VALUES)[number];

export const createSeatSchema = z.object({
  seatNumber: z.coerce.number().int().min(1, 'Seat number must be at least 1').max(999999).optional(),
  floorId: z.string().uuid().nullable().optional(),
  label: z.string().trim().max(40).optional(),
  status: z.enum(SEAT_STATUS_VALUES).default('ACTIVE'),
  notes: z.string().trim().max(500).optional(),
  placeOnFloorPlan: z.boolean().optional().default(true),
});

export const bulkCreateSeatsSchema = z.object({
  count: z.coerce.number().int().min(1).max(500),
  startNumber: z.coerce.number().int().min(1).max(999999).optional(),
  floorId: z.string().uuid().nullable().optional(),
  placeOnFloorPlan: z.boolean().optional().default(true),
});

export const updateSeatSchema = z.object({
  seatNumber: z.coerce.number().int().min(1).max(999999).optional(),
  floorId: z.string().uuid().nullable().optional(),
  label: z.string().trim().max(40).nullable().optional(),
  status: z.enum(SEAT_STATUS_VALUES).optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export const listSeatsQuerySchema = z.object({
  search: z.string().trim().optional(),
  floorId: z.string().uuid().optional(),
  shiftId: z.string().uuid().optional(),
  availability: z.enum(['ALL', 'AVAILABLE', 'BOOKED', 'RESERVED']).default('ALL'),
  seatStatus: z.enum(SEAT_STATUS_VALUES).optional(),
});

export const smartSeatFinderQuerySchema = z
  .object({
    floorId: z.string().uuid().optional(),
    shiftIds: z
      .preprocess((val) => {
        if (val === undefined || val === null || val === '') return undefined;
        if (Array.isArray(val)) return val.flatMap((v) => String(v).split(',')).filter(Boolean);
        return String(val)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      }, z.array(z.string().uuid()).max(30).optional()),
    startDate: z.string().regex(ISO_DATE_REGEX, 'Use YYYY-MM-DD date format').optional(),
    endDate: z.string().regex(ISO_DATE_REGEX, 'Use YYYY-MM-DD date format').optional(),
    customStartTime: z.string().regex(TIME_HH_MM_REGEX, 'Use HH:mm 24-hour format').optional(),
    customEndTime: z.string().regex(TIME_HH_MM_REGEX, 'Use HH:mm 24-hour format').optional(),
    seatStatus: z.enum(FINDER_SEAT_STATUS_FILTERS).default('ALL'),
    onlyAvailable: z
      .preprocess((val) => val === true || val === 'true' || val === '1', z.boolean())
      .default(false),
    search: z.string().trim().max(80).optional(),
  })
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, {
    path: ['endDate'],
    message: 'End date cannot be before start date',
  })
  .refine(
    (v) =>
      (!v.customStartTime && !v.customEndTime) ||
      (Boolean(v.customStartTime) && Boolean(v.customEndTime) && v.customStartTime !== v.customEndTime),
    {
      path: ['customEndTime'],
      message: 'Provide both distinct custom start and end times (HH:mm)',
    },
  );

export const assignSeatBookingSchema = z
  .object({
    seatId: z.string().uuid(),
    shiftId: z.string().uuid(),
    shiftIds: z.array(z.string().uuid()).min(1).max(20).optional(),
    feeStructureId: z.string().uuid().nullable().optional(),
    studentId: z.string().uuid().optional(),
    quickStudent: z
      .object({
        fullName: z.string().trim().min(2, 'Student name is required').max(140),
        mobile: z.string().trim().min(7, 'Student mobile is required').max(30),
        email: z.string().trim().email().or(z.literal('')).optional(),
      })
      .optional(),
    bookingStatus: z.enum(['BOOKED', 'RESERVED']).default('BOOKED'),
    startDate: z.string().min(1),
    endDate: z.string().optional(),
    reservedMinutes: z.coerce.number().int().min(5).max(10080).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .refine((v) => Boolean(v.studentId || v.quickStudent), {
    message: 'Select an existing student or enter student details',
  });

export const vacateBookingSchema = z.object({
  reason: z.string().trim().max(500).optional(),
  status: z.enum(['COMPLETED', 'CANCELLED']).default('COMPLETED'),
});

export const transferBookingSchema = z.object({
  targetSeatId: z.string().uuid('Select a target seat'),
  targetShiftId: z.string().uuid('Select a target shift'),
  notes: z.string().trim().max(500).optional(),
});

export type CreateSeatInput = z.infer<typeof createSeatSchema>;
export type BulkCreateSeatsInput = z.infer<typeof bulkCreateSeatsSchema>;
export type UpdateSeatInput = z.infer<typeof updateSeatSchema>;
export type ListSeatsQuery = z.infer<typeof listSeatsQuerySchema>;
export type SmartSeatFinderQuery = z.infer<typeof smartSeatFinderQuerySchema>;
export type AssignSeatBookingInput = z.infer<typeof assignSeatBookingSchema>;
export type VacateBookingInput = z.infer<typeof vacateBookingSchema>;
export type TransferBookingInput = z.infer<typeof transferBookingSchema>;
