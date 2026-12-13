import { z } from 'zod';
import { PAYMENT_METHODS } from '../constants.js';

export const ADMISSION_STATUSES = ['ACTIVE', 'COMPLETED', 'CANCELLED', 'SUSPENDED'] as const;
export type AdmissionStatusValue = (typeof ADMISSION_STATUSES)[number];

export const ATTENDANCE_STATUSES = ['PRESENT', 'ABSENT', 'LATE'] as const;
export type AttendanceStatusValue = (typeof ATTENDANCE_STATUSES)[number];

export const ID_PROOF_TYPES = [
  'Aadhaar',
  'PAN',
  'Passport',
  'Driving License',
  'Student ID',
  'Voter ID',
  'Other',
] as const;

export const createStudentSchema = z.object({
  fullName: z.string().trim().min(2, 'Student name is required').max(140),
  mobile: z.string().trim().min(7, 'Valid mobile number is required').max(30),
  email: z.string().trim().email('Enter a valid email').or(z.literal('')).optional(),
  guardianName: z.string().trim().max(140).optional(),
  guardianMobile: z.string().trim().max(30).optional(),
  address: z.string().trim().max(1000).optional(),
  idProofType: z.string().trim().max(60).optional(),
  idProofNumber: z.string().trim().max(80).optional(),
  examPreparing: z.string().trim().max(120).optional(),
  joinedAt: z.string().optional(),
  whatsappOptIn: z.boolean().default(true),
  isActive: z.boolean().default(true),
});

export const updateStudentSchema = z.object({
  fullName: z.string().trim().min(2).max(140).optional(),
  mobile: z.string().trim().min(7).max(30).optional(),
  email: z.string().trim().email('Enter a valid email').or(z.literal('')).nullable().optional(),
  guardianName: z.string().trim().max(140).nullable().optional(),
  guardianMobile: z.string().trim().max(30).nullable().optional(),
  address: z.string().trim().max(1000).nullable().optional(),
  idProofType: z.string().trim().max(60).nullable().optional(),
  idProofNumber: z.string().trim().max(80).nullable().optional(),
  examPreparing: z.string().trim().max(120).nullable().optional(),
  whatsappOptIn: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export const listStudentsQuerySchema = z.object({
  search: z.string().trim().optional(),
  status: z.enum(['ALL', 'ACTIVE', 'INACTIVE']).default('ALL'),
  shiftId: z.string().uuid().optional(),
});

export const createAdmissionSchema = z.object({
  feeStructureId: z.string().uuid().nullable().optional(),
  startDate: z.string().min(1, 'Start date is required'),
  endDate: z.string().optional(),
  discountAmount: z.coerce.number().min(0).max(10000000).default(0),
  extraCharges: z.coerce.number().min(0).max(10000000).default(0),
  generateInvoice: z.boolean().default(true),
  invoiceDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format').optional(),
  initialPaymentAmount: z.coerce.number().min(0).max(10000000).default(0),
  initialPaymentMethod: z.enum(PAYMENT_METHODS).default('CASH'),
  initialPaymentReferenceNo: z.string().trim().max(120).optional(),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
  notes: z.string().trim().max(1000).optional(),
  seatId: z.string().uuid().optional(),
  shiftId: z.string().uuid().optional(),
});

export const updateAdmissionSchema = z.object({
  status: z.enum(ADMISSION_STATUSES).optional(),
  endDate: z.string().nullable().optional(),
  discountAmount: z.coerce.number().min(0).max(10000000).optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

const DATE_YYYY_MM_DD_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_YYYY_MM_REGEX = /^\d{4}-\d{2}$/;

export const getAttendanceQuerySchema = z.object({
  date: z.string().regex(DATE_YYYY_MM_DD_REGEX, 'Use YYYY-MM-DD date format').optional(),
  shiftId: z.string().uuid().optional(),
  search: z.string().trim().optional(),
});

export const markAttendanceItemSchema = z.object({
  studentId: z.string().uuid(),
  status: z.enum(ATTENDANCE_STATUSES),
  notes: z.string().trim().max(500).optional(),
});

export const markAttendanceSchema = z.object({
  date: z.string().regex(DATE_YYYY_MM_DD_REGEX, 'Use YYYY-MM-DD date format'),
  shiftId: z.string().uuid().nullable().optional(),
  records: z.array(markAttendanceItemSchema).min(1, 'Provide at least one attendance entry').max(500),
});

export const checkInOutAttendanceSchema = z.object({
  studentId: z.string().uuid(),
  date: z.string().regex(DATE_YYYY_MM_DD_REGEX, 'Use YYYY-MM-DD date format'),
  shiftId: z.string().uuid().nullable().optional(),
  action: z.enum(['CHECK_IN', 'CHECK_OUT']),
});

export const attendanceSummaryQuerySchema = z.object({
  month: z.string().regex(MONTH_YYYY_MM_REGEX, 'Use YYYY-MM month format').optional(),
  shiftId: z.string().uuid().optional(),
});

export type CreateStudentInput = z.infer<typeof createStudentSchema>;
export type UpdateStudentInput = z.infer<typeof updateStudentSchema>;
export type ListStudentsQuery = z.infer<typeof listStudentsQuerySchema>;
export type CreateAdmissionInput = z.infer<typeof createAdmissionSchema>;
export type UpdateAdmissionInput = z.infer<typeof updateAdmissionSchema>;
export type GetAttendanceQuery = z.infer<typeof getAttendanceQuerySchema>;
export type MarkAttendanceInput = z.infer<typeof markAttendanceSchema>;
export type CheckInOutAttendanceInput = z.infer<typeof checkInOutAttendanceSchema>;
export type AttendanceSummaryQuery = z.infer<typeof attendanceSummaryQuerySchema>;
