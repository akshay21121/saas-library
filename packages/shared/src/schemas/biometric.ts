import { z } from 'zod';
import { addDaysIso } from './renewals.js';
import { isOvernightShiftTimes, parseTimeToMinutes } from './shiftsFees.js';

export const BIOMETRIC_ENTRY_CUTOFF_MODES = ['SHIFT_END', 'MINUTES_AFTER_START'] as const;
export type BiometricEntryCutoffMode = (typeof BIOMETRIC_ENTRY_CUTOFF_MODES)[number];

export const BIOMETRIC_DEVICE_MODES = ['VIRTUAL_POC', 'GATEWAY'] as const;
export type BiometricDeviceMode = (typeof BIOMETRIC_DEVICE_MODES)[number];

export const BIOMETRIC_DEVICE_DIRECTIONS = ['ENTRY', 'EXIT', 'BOTH'] as const;
export type BiometricDeviceDirection = (typeof BIOMETRIC_DEVICE_DIRECTIONS)[number];

export const BIOMETRIC_FINGER_LABELS = [
  'Right Thumb',
  'Right Index',
  'Right Middle',
  'Left Thumb',
  'Left Index',
  'Left Middle',
] as const;

export const BIOMETRIC_DECISIONS = ['ALLOW', 'DENY'] as const;
export type BiometricDecision = (typeof BIOMETRIC_DECISIONS)[number];

export const BIOMETRIC_REASON_CODES = [
  'AUTHORIZED',
  'DUPLICATE_COOLDOWN',
  'BIOMETRIC_DISABLED',
  'DEVICE_INACTIVE',
  'UNKNOWN_USER',
  'STUDENT_INACTIVE',
  'NO_ACTIVE_MEMBERSHIP',
  'EXPIRED_MEMBERSHIP',
  'NO_VALID_BOOKING',
  'OUTSIDE_SHIFT_WINDOW',
] as const;
export type BiometricReasonCode = (typeof BIOMETRIC_REASON_CODES)[number];

const DEVICE_USER_ID_REGEX = /^[a-zA-Z0-9_-]{1,60}$/;
const DEVICE_CODE_REGEX = /^[a-zA-Z0-9_-]{2,60}$/;
const TIME_HH_MM_REGEX = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const updateBiometricSettingsSchema = z
  .object({
    biometricAccessEnabled: z.boolean(),
    biometricEarlyEntryMinutes: z.coerce.number().int().min(0).max(120),
    biometricEntryCutoffMode: z.enum(BIOMETRIC_ENTRY_CUTOFF_MODES).default('SHIFT_END'),
    biometricEntryCutoffMinutes: z.coerce.number().int().min(5).max(720).nullable().optional(),
    biometricDuplicateCooldownSeconds: z.coerce.number().int().min(5).max(3600).default(60),
  })
  .refine(
    (v) =>
      v.biometricEntryCutoffMode !== 'MINUTES_AFTER_START' ||
      (v.biometricEntryCutoffMinutes !== null &&
        v.biometricEntryCutoffMinutes !== undefined &&
        v.biometricEntryCutoffMinutes >= 5),
    {
      path: ['biometricEntryCutoffMinutes'],
      message: 'Cutoff minutes after shift start is required when cutoff mode is MINUTES_AFTER_START.',
    },
  );

export const createBiometricDeviceSchema = z.object({
  name: z.string().trim().min(2, 'Device name is required').max(120),
  deviceCode: z
    .string()
    .trim()
    .regex(DEVICE_CODE_REGEX, 'Use 2–60 alphanumeric, hyphen, or underscore characters'),
  mode: z.enum(BIOMETRIC_DEVICE_MODES).default('VIRTUAL_POC'),
  direction: z.enum(BIOMETRIC_DEVICE_DIRECTIONS).default('ENTRY'),
  requireEntryConfirmation: z.boolean().default(true),
});

export const updateBiometricDeviceSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  isActive: z.boolean().optional(),
  requireEntryConfirmation: z.boolean().optional(),
});

export const mapStudentBiometricSchema = z
  .object({
    studentId: z.string().uuid(),
    deviceId: z.string().uuid().nullable().optional(),
    deviceUserId: z
      .string()
      .trim()
      .regex(DEVICE_USER_ID_REGEX, 'Device user ID must be 1–60 letters, numbers, hyphens, or underscores'),
    fingerLabel: z.string().trim().min(2).max(40).default('Right Index'),
    isActive: z.boolean().default(true),
  })
  .strict();

export const gatewayBiometricScanSchema = z
  .object({
    deviceUserId: z.string().trim().regex(DEVICE_USER_ID_REGEX, 'Invalid deviceUserId'),
    direction: z.literal('ENTRY').default('ENTRY'),
    scanIdempotencyKey: z.string().trim().min(4).max(120).optional(),
  })
  .strict();

export const virtualBiometricScanSchema = z
  .object({
    deviceId: z.string().uuid(),
    deviceUserId: z.string().trim().regex(DEVICE_USER_ID_REGEX, 'Invalid deviceUserId'),
    simulatedDate: z.string().regex(ISO_DATE_REGEX, 'Use YYYY-MM-DD date format').optional(),
    simulatedTime: z.string().regex(TIME_HH_MM_REGEX, 'Use HH:mm 24-hour time format').optional(),
    scanIdempotencyKey: z.string().trim().min(4).max(120).optional(),
  })
  .strict();

export const confirmBiometricEntrySchema = z
  .object({
    commandId: z.string().uuid(),
    outcome: z.enum(['CONFIRMED', 'FAILED', 'TIMED_OUT']).default('CONFIRMED'),
    isSimulated: z.boolean().optional(),
  })
  .strict();

export const listBiometricLogsQuerySchema = z.object({
  decision: z.enum(['ALL', 'ALLOW', 'DENY']).default('ALL'),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export type UpdateBiometricSettingsInput = z.infer<typeof updateBiometricSettingsSchema>;
export type CreateBiometricDeviceInput = z.infer<typeof createBiometricDeviceSchema>;
export type UpdateBiometricDeviceInput = z.infer<typeof updateBiometricDeviceSchema>;
export type MapStudentBiometricInput = z.infer<typeof mapStudentBiometricSchema>;
export type GatewayBiometricScanInput = z.infer<typeof gatewayBiometricScanSchema>;
export type VirtualBiometricScanInput = z.infer<typeof virtualBiometricScanSchema>;
export type ConfirmBiometricEntryInput = z.infer<typeof confirmBiometricEntrySchema>;
export type ListBiometricLogsQuery = z.infer<typeof listBiometricLogsQuerySchema>;

export interface ShiftWindowCandidate {
  bookingId: string;
  shiftId: string;
  shiftName: string;
  shiftShortLabel: string;
  startTime: string;
  endTime: string;
  isOvernight: boolean;
  workingDays: number[];
  bookingStartDateIso: string;
  bookingEndDateIso: string | null;
}

export interface MatchedShiftWindow {
  bookingId: string;
  shiftId: string;
  shiftName: string;
  shiftShortLabel: string;
  startTime: string;
  endTime: string;
  isOvernight: boolean;
  sessionDateIso: string;
  allowedFromHhMm: string;
  allowedUntilHhMm: string;
  statusForAttendance: 'PRESENT' | 'LATE';
}

function getIsoWeekday(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1));
  const jsDay = dt.getUTCDay();
  return jsDay === 0 ? 7 : jsDay;
}

function minutesToHhMm(mins: number): string {
  const normalized = ((mins % 1440) + 1440) % 1440;
  const hh = Math.floor(normalized / 60);
  const mm = normalized % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function bookingCoversDate(candidate: ShiftWindowCandidate, sessionDateIso: string): boolean {
  if (candidate.bookingStartDateIso > sessionDateIso) return false;
  if (candidate.bookingEndDateIso && candidate.bookingEndDateIso < sessionDateIso) return false;
  return true;
}

/**
 * Evaluates whether a scan at `(localDateIso, localTimeHhMm)` falls within any booked
 * shift's entry window `[shiftStart - earlyEntryMinutes, entryCutoff]`, supporting
 * normal, full-day, custom, multiple, and overnight shifts.
 */
export function evaluateBiometricShiftWindow(params: {
  candidates: ShiftWindowCandidate[];
  localDateIso: string;
  localTimeHhMm: string;
  earlyEntryMinutes: number;
  entryCutoffMode: BiometricEntryCutoffMode;
  entryCutoffMinutes?: number | null;
}): MatchedShiftWindow | null {
  const {
    candidates,
    localDateIso,
    localTimeHhMm,
    earlyEntryMinutes,
    entryCutoffMode,
    entryCutoffMinutes,
  } = params;

  const nowMin = parseTimeToMinutes(localTimeHhMm);
  const yesterdayIso = addDaysIso(localDateIso, -1);
  const tomorrowIso = addDaysIso(localDateIso, 1);

  const matches: Array<{ matched: MatchedShiftWindow; startAbs: number }> = [];

  for (const cand of candidates) {
    const startMin = parseTimeToMinutes(cand.startTime);
    const endMin = parseTimeToMinutes(cand.endTime);
    const overnight = cand.isOvernight || isOvernightShiftTimes(cand.startTime, cand.endTime);
    const workingDays =
      cand.workingDays && cand.workingDays.length > 0 ? cand.workingDays : [1, 2, 3, 4, 5, 6, 7];

    const durationMin = overnight ? 1440 - startMin + endMin : endMin - startMin;
    const cutoffRelEnd =
      entryCutoffMode === 'MINUTES_AFTER_START' && entryCutoffMinutes
        ? Math.min(durationMin, entryCutoffMinutes)
        : durationMin;

    // Candidate session start dates around localDateIso: yesterday (for overnight carry-over),
    // today (standard + overnight evening start), tomorrow (pre-midnight early entry for 00:xx shifts).
    const sessionOffsets: Array<{ sessionDateIso: string; dayOffsetMin: number }> = [
      { sessionDateIso: yesterdayIso, dayOffsetMin: -1440 },
      { sessionDateIso: localDateIso, dayOffsetMin: 0 },
      { sessionDateIso: tomorrowIso, dayOffsetMin: 1440 },
    ];

    for (const { sessionDateIso, dayOffsetMin } of sessionOffsets) {
      if (!workingDays.includes(getIsoWeekday(sessionDateIso))) continue;
      if (!bookingCoversDate(cand, sessionDateIso)) continue;

      const sessionStartMin = dayOffsetMin + startMin;
      const windowStartMin = sessionStartMin - earlyEntryMinutes;
      const windowEndMin = sessionStartMin + cutoffRelEnd;

      if (nowMin >= windowStartMin && nowMin <= windowEndMin) {
        const isLate = nowMin > sessionStartMin + 30;
        matches.push({
          startAbs: sessionStartMin,
          matched: {
            bookingId: cand.bookingId,
            shiftId: cand.shiftId,
            shiftName: cand.shiftName,
            shiftShortLabel: cand.shiftShortLabel,
            startTime: cand.startTime,
            endTime: cand.endTime,
            isOvernight: overnight,
            sessionDateIso,
            allowedFromHhMm: minutesToHhMm(windowStartMin),
            allowedUntilHhMm: minutesToHhMm(windowEndMin),
            statusForAttendance: isLate ? 'LATE' : 'PRESENT',
          },
        });
      }
    }
  }

  if (matches.length === 0) return null;

  // Prefer the shift already active or closest to starting
  matches.sort((a, b) => Math.abs(nowMin - a.startAbs) - Math.abs(nowMin - b.startAbs));
  return matches[0]!.matched;
}
