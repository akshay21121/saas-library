import { z } from 'zod';
import { BIOMETRIC_ENTRY_CUTOFF_MODES } from './biometric.js';

export const SFACE_MODEL_VERSION = 'sface_2021dec_onnx_v1';
export const SFACE_PREPROCESS_VERSION = 'aligned_rgb_112x112_u8_nchw_v2';
export const SFACE_EMBEDDING_DIM = 128;
export const DEFAULT_FACE_MATCH_THRESHOLD = 0.42;
export const DEFAULT_FACE_MARGIN_GAP = 0.08;
export const FACE_CONSENT_TEXT_VERSION = 'v1.0-biometric-poc-2026';

export const MINIFASNET_V2_MODEL_VERSION = 'minifasnet_v2_2.7_80x80_onnx_v1';
export const MINIFASNET_V2_PREPROCESS_VERSION = 'bgr_2.7x_80x80_u8_nchw_v1';
export const MINIFASNET_V2_MODEL_URL =
  'https://github.com/yakhyo/face-anti-spoofing/releases/download/weights/MiniFASNetV2.onnx';
export const MINIFASNET_V2_MODEL_SHA256 =
  'b32929adc2d9c34b9486f8c4c7bc97c1b69bc0ea9befefc380e4faae4e463907';

export const YUNET_MODEL_VERSION = 'yunet_2023mar_640x640_onnx_v1';
export const YUNET_MODEL_URL =
  'https://huggingface.co/opencv/face_detection_yunet/resolve/3cc26e7f1014a5ee5d74a42acee58bafc9d0a310/face_detection_yunet_2023mar.onnx';
export const YUNET_MODEL_SHA256 =
  '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4';

export const GATE_FACE_PAD_MODES = ['OFF', 'LOG_ONLY', 'ENFORCE'] as const;
export type GateFacePadMode = (typeof GATE_FACE_PAD_MODES)[number];

export const PAD_DECISIONS = ['PASS', 'SPOOF', 'UNCERTAIN', 'ERROR', 'SKIPPED'] as const;
export type PadDecision = (typeof PAD_DECISIONS)[number];

export const DEFAULT_FACE_PAD_THRESHOLD = 0.7;
export const DEFAULT_FACE_PAD_UNCERTAIN_MARGIN = 0.15;
export const DEFAULT_WIDE_TIGHT_BINDING_MIN = 0.55;
export const PAD_INFERENCE_TIMEOUT_MS = 8000;
export const KIOSK_OWNER_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const KIOSK_PIN_REGEX = /^\d{8}$/;

export const SFACE_INT8_MODEL_URL =
  'https://huggingface.co/opencv/face_recognition_sface/resolve/c140188d35b7d0050f2dcfdfb8fe3e98d516744f/face_recognition_sface_2021dec_int8.onnx';
export const SFACE_INT8_MODEL_SHA256 =
  '2b0e941e6f16cc048c20aee0c8e31f569118f65d702914540f7bfdc14048d78a';
export const SFACE_FP32_MODEL_SHA256 =
  '0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79';
export const MEDIAPIPE_FACE_LANDMARKER_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task?generation=1683136941916318';
export const MEDIAPIPE_FACE_LANDMARKER_SHA256 =
  '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff';

export const LIVENESS_CHALLENGE_TYPES = ['BLINK', 'TURN_LEFT', 'TURN_RIGHT'] as const;
export type LivenessChallengeType = (typeof LIVENESS_CHALLENGE_TYPES)[number];

export const SMART_GATE_DEVICE_ROLES = ['KIOSK_SCANNER', 'GATEWAY', 'VIRTUAL_POC'] as const;
export type SmartGateDeviceRole = (typeof SMART_GATE_DEVICE_ROLES)[number];

export const FACE_GATE_REASON_CODES = [
  'VIRTUAL_ACCESS_ALLOWED',
  'ACCESS_ALLOWED',
  'REENTRY_ALLOWED',
  'GATE_DISABLED',
  'SCANNER_UNAUTHORIZED',
  'DEVICE_INACTIVE',
  'LIVENESS_FAILED',
  'CHALLENGE_EXPIRED',
  'CHALLENGE_REPLAYED',
  'IMAGE_QUALITY_REJECTED',
  'MULTIPLE_FACES',
  'NO_FACE_DETECTED',
  'UNKNOWN_FACE',
  'AMBIGUOUS_MATCH',
  'STUDENT_INACTIVE',
  'NO_ACTIVE_MEMBERSHIP',
  'EXPIRED_MEMBERSHIP',
  'NO_VALID_BOOKING',
  'OUTSIDE_SHIFT_WINDOW',
  'DUPLICATE_COOLDOWN',
  'RATE_LIMITED',
  'PAD_SPOOF_DETECTED',
  'PAD_UNCERTAIN',
  'PAD_CROP_MISMATCH',
  'PAD_UNAVAILABLE',
  'PAD_TIMEOUT',
] as const;
export type FaceGateReasonCode = (typeof FACE_GATE_REASON_CODES)[number];

export const FACE_ATTENDANCE_ACTIONS = [
  'MARKED_PRESENT',
  'MARKED_LATE',
  'REENTRY_PRESERVED',
  'COOLDOWN_PRESERVED',
  'SIMULATED',
] as const;
export type FaceAttendanceAction = (typeof FACE_ATTENDANCE_ACTIONS)[number];

const DEVICE_CODE_REGEX = /^[a-zA-Z0-9_-]{2,60}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HH_MM_REGEX = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export const updateSmartGateSettingsSchema = z
  .object({
    gateFaceEnabled: z.boolean(),
    gateFaceAutoAttendanceEnabled: z.boolean().default(false),
    gateFaceThreshold: z.coerce.number().min(0.25).max(0.95).default(DEFAULT_FACE_MATCH_THRESHOLD),
    gateFaceMarginGap: z.coerce.number().min(0.02).max(0.4).default(DEFAULT_FACE_MARGIN_GAP),
    gateFaceLivenessRequired: z.boolean().default(true),
    gateFacePadMode: z.enum(GATE_FACE_PAD_MODES).default('OFF'),
    gateFacePadThreshold: z.coerce.number().min(0.4).max(0.98).default(DEFAULT_FACE_PAD_THRESHOLD),
    gateFaceRetentionDays: z.coerce.number().int().min(1).max(365).default(30),
    biometricEarlyEntryMinutes: z.coerce.number().int().min(0).max(120).default(15),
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
      message: 'Cutoff minutes after shift start is required for MINUTES_AFTER_START mode.',
    },
  );

export const createScannerDeviceSchema = z
  .object({
    name: z.string().trim().min(2, 'Scanner name is required').max(120),
    deviceCode: z
      .string()
      .trim()
      .regex(DEVICE_CODE_REGEX, 'Use 2–60 letters, numbers, hyphens, or underscores'),
  })
  .strict();

export const updateScannerStatusSchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();

export const pairKioskDeviceSchema = z
  .object({
    tenantSlug: z.string().trim().min(2).max(63).optional(),
    deviceCode: z.string().trim().regex(DEVICE_CODE_REGEX, 'Invalid device code'),
    pairingCode: z
      .string()
      .trim()
      .regex(/^[A-Z0-9]{6,10}$/i, 'Pairing code must be 6–10 alphanumeric characters'),
  })
  .strict();

export const faceCaptureSampleSchema = z
  .object({
    imageBase64: z
      .string()
      .trim()
      .min(64, 'Captured image payload is too small')
      .max(250_000, 'Aligned face image must be under 180 KB'),
    wideContextBase64: z
      .string()
      .trim()
      .min(64, 'Wide context image payload is too small')
      .max(350_000, 'Wide context face image must be under 250 KB')
      .optional(),
    poseLabel: z.enum(['CENTER', 'LEFT', 'RIGHT', 'BLINK', 'LIVE']).default('CENTER'),
    faceCount: z.coerce.number().int().min(1).max(1, 'Exactly one centered face is required per sample'),
    centeredScore: z.coerce.number().min(0.4).max(1).default(0.85),
    yawDeg: z.coerce.number().min(-45).max(45).default(0),
    eyeOpenScore: z.coerce.number().min(0).max(1).default(0.8),
  })
  .strict();

export const enrollStudentFaceSchema = z
  .object({
    consentAccepted: z.literal(true, {
      errorMap: () => ({ message: 'Explicit student biometric consent is required before enrollment.' }),
    }),
    consentTextVersion: z.string().trim().min(2).max(40).default(FACE_CONSENT_TEXT_VERSION),
    replaceExisting: z.boolean().default(true),
    samples: z
      .array(faceCaptureSampleSchema)
      .min(3, 'Capture at least 3 face samples from different angles for reliable recognition')
      .max(5),
  })
  .strict();

export const livenessChallengeStepSchema = z
  .object({
    action: z.enum(LIVENESS_CHALLENGE_TYPES),
    imageBase64: z
      .string()
      .trim()
      .min(64, 'Challenge frame image payload is required')
      .max(250_000, 'Challenge frame image must be under 180 KB'),
    wideContextBase64: z
      .string()
      .trim()
      .min(64, 'Challenge wide context image payload is too small')
      .max(350_000, 'Challenge wide context image must be under 250 KB')
      .optional(),
    observedDelta: z.coerce.number().min(0).max(180).optional(),
    capturedAtMs: z.coerce.number().int().positive(),
  })
  .strict();

export const livenessChallengeEvidenceSchema = z
  .object({
    challengeId: z.string().uuid(),
    challengeNonce: z.string().trim().min(8).max(128),
    completedSteps: z.array(livenessChallengeStepSchema).min(2).max(3),
  })
  .strict();

// Live kiosk verification strictly FORBIDS client-supplied date/time overrides
export const kioskVerifyFaceSchema = z
  .object({
    liveness: livenessChallengeEvidenceSchema.optional(),
    samples: z
      .array(faceCaptureSampleSchema)
      .min(1, 'Provide at least one live captured face image')
      .max(3),
  })
  .strict();

// Owner-only virtual shift testing permits simulatedDate & simulatedTime
export const ownerVirtualTestVerifyFaceSchema = kioskVerifyFaceSchema
  .extend({
    simulatedDate: z.string().regex(ISO_DATE_REGEX).optional(),
    simulatedTime: z.string().regex(TIME_HH_MM_REGEX).optional(),
  })
  .strict();

export const listSmartGateLogsQuerySchema = z.object({
  decision: z.enum(['ALL', 'ALLOW', 'DENY']).default('ALL'),
  credentialType: z.enum(['ALL', 'FACE_1TON', 'FINGERPRINT_ID']).default('ALL'),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const kioskOwnerPinSchema = z
  .string()
  .trim()
  .regex(KIOSK_PIN_REGEX, 'Kiosk Owner PIN must be exactly 8 digits')
  .refine((pin) => new Set(pin).size > 1, 'PIN cannot consist of 8 identical digits');

export const updateOwnerKioskPinSchema = z
  .object({
    pin: kioskOwnerPinSchema,
  })
  .strict();

export const kioskVerifyPinSchema = z
  .object({
    pin: z.string().trim().regex(KIOSK_PIN_REGEX, 'Enter the 8-digit Kiosk Owner PIN'),
  })
  .strict();

export const kioskOwnerLoginSchema = z
  .object({
    email: z.string().trim().email('Valid email address required').max(255),
    password: z.string().min(1, 'Password is required').max(128),
    pinGrantToken: z.string().trim().min(16).max(2048).optional(),
  })
  .strict();

export const kioskOwnerVerifyOtpSchema = z
  .object({
    challengeToken: z.string().trim().min(16).max(512),
    otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit verification code'),
    pinGrantToken: z.string().trim().min(16).max(2048).optional(),
  })
  .strict();

export const kioskOwnerResendOtpSchema = z
  .object({
    challengeToken: z.string().trim().min(16).max(512),
  })
  .strict();

export type UpdateOwnerKioskPinInput = z.infer<typeof updateOwnerKioskPinSchema>;
export type KioskVerifyPinInput = z.infer<typeof kioskVerifyPinSchema>;
export type KioskOwnerLoginInput = z.infer<typeof kioskOwnerLoginSchema>;
export type KioskOwnerVerifyOtpInput = z.infer<typeof kioskOwnerVerifyOtpSchema>;

export type UpdateSmartGateSettingsInput = z.infer<typeof updateSmartGateSettingsSchema>;
export type CreateScannerDeviceInput = z.infer<typeof createScannerDeviceSchema>;
export type UpdateScannerStatusInput = z.infer<typeof updateScannerStatusSchema>;
export type PairKioskDeviceInput = z.infer<typeof pairKioskDeviceSchema>;
export type FaceCaptureSampleInput = z.infer<typeof faceCaptureSampleSchema>;
export type EnrollStudentFaceInput = z.infer<typeof enrollStudentFaceSchema>;
export type KioskVerifyFaceInput = z.infer<typeof kioskVerifyFaceSchema>;
export type OwnerVirtualTestVerifyFaceInput = z.infer<typeof ownerVirtualTestVerifyFaceSchema>;
export type ListSmartGateLogsQuery = z.infer<typeof listSmartGateLogsQuerySchema>;

export function l2NormalizeEmbedding(vector: number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < vector.length; i += 1) {
    const v = vector[i] ?? 0;
    normSq += v * v;
  }
  const norm = Math.sqrt(normSq);
  if (!Number.isFinite(norm) || norm <= 1e-12) {
    throw new Error('Zero-norm face embedding vector cannot be normalized');
  }
  return vector.map((v) => v / norm);
}

export function computeAverageCentroid(vectors: number[][]): number[] {
  if (vectors.length === 0) {
    throw new Error('At least one embedding vector is required');
  }
  const dim = vectors[0]!.length;
  const sum = new Array<number>(dim).fill(0);
  for (const vec of vectors) {
    if (vec.length !== dim) {
      throw new Error(`Embedding dimension mismatch (${vec.length} vs ${dim})`);
    }
    const unit = l2NormalizeEmbedding(vec);
    for (let i = 0; i < dim; i += 1) {
      sum[i] = (sum[i] ?? 0) + (unit[i] ?? 0);
    }
  }
  return l2NormalizeEmbedding(sum);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) {
    throw new Error('Cannot compute cosine similarity on mismatched vector dimensions');
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom <= 1e-12) return 0;
  return Math.max(-1, Math.min(1, dot / denom));
}

export interface EnrolledProfileCandidate {
  studentId: string;
  embedding: number[];
}

export type FaceMatchOutcome =
  | {
      status: 'MATCHED';
      studentId: string;
      bestScore: number;
      secondBestScore: number | null;
      margin: number | null;
    }
  | {
      status: 'UNKNOWN_FACE' | 'AMBIGUOUS_MATCH';
      bestCandidateStudentId: string | null;
      bestScore: number;
      secondBestScore: number | null;
      margin: number | null;
    };

/**
 * Performs tenant-scoped 1:N cosine similarity identification.
 * Rejects unknown faces below `threshold` AND uncertain/lookalike matches where
 * `bestScore - secondBestScore < marginGap`.
 */
export function matchFaceEmbedding1ToN(params: {
  probeEmbedding: number[];
  enrolledProfiles: EnrolledProfileCandidate[];
  threshold: number;
  marginGap: number;
}): FaceMatchOutcome {
  const { probeEmbedding, enrolledProfiles, threshold, marginGap } = params;
  if (enrolledProfiles.length === 0) {
    return {
      status: 'UNKNOWN_FACE',
      bestCandidateStudentId: null,
      bestScore: 0,
      secondBestScore: null,
      margin: null,
    };
  }

  const probe = l2NormalizeEmbedding(probeEmbedding);
  const scored = enrolledProfiles
    .map((p) => ({
      studentId: p.studentId,
      score: cosineSimilarity(probe, p.embedding),
    }))
    .sort((a, b) => b.score - a.score);

  const top = scored[0]!;
  const second = scored[1] ?? null;
  const margin = second ? top.score - second.score : null;

  if (top.score < threshold) {
    return {
      status: 'UNKNOWN_FACE',
      bestCandidateStudentId: top.studentId,
      bestScore: top.score,
      secondBestScore: second?.score ?? null,
      margin,
    };
  }

  if (second && second.score >= threshold * 0.85 && margin !== null && margin < marginGap) {
    return {
      status: 'AMBIGUOUS_MATCH',
      bestCandidateStudentId: top.studentId,
      bestScore: top.score,
      secondBestScore: second.score,
      margin,
    };
  }

  return {
    status: 'MATCHED',
    studentId: top.studentId,
    bestScore: top.score,
    secondBestScore: second?.score ?? null,
    margin,
  };
}
