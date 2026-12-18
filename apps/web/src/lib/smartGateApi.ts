import type {
  AuthUser,
  CreateScannerDeviceInput,
  EnrollStudentFaceInput,
  FaceAttendanceAction,
  GateFacePadMode,
  KioskVerifyFaceInput,
  LivenessChallengeType,
  OwnerVirtualTestVerifyFaceInput,
  PadDecision,
  PairKioskDeviceInput,
  UpdateSmartGateSettingsInput,
} from '@librarypilot/shared';
import { apiRequest, type OtpChallengePayload } from './api';

export const KIOSK_TOKEN_STORAGE_KEY = 'lp_smart_gate_kiosk_token';
export const KIOSK_META_STORAGE_KEY = 'lp_smart_gate_kiosk_meta';

export interface SmartGateSettingsDto {
  timezone: string;
  gateFaceEnabled: boolean;
  gateFaceAutoAttendanceEnabled: boolean;
  gateFaceThreshold: number;
  gateFaceMarginGap: number;
  gateFaceLivenessRequired: boolean;
  gateFacePadMode: GateFacePadMode;
  gateFacePadThreshold: number;
  gateFaceRetentionDays: number;
  gateKioskPinConfigured?: boolean;
  gateKioskPinUpdatedAt?: string | null;
  biometricAccessEnabled: boolean;
  biometricEarlyEntryMinutes: number;
  biometricEntryCutoffMode: 'SHIFT_END' | 'MINUTES_AFTER_START';
  biometricEntryCutoffMinutes: number | null;
  biometricDuplicateCooldownSeconds: number;
}

export interface SmartGateDeviceDto {
  id: string;
  tenantId: string;
  name: string;
  deviceCode: string;
  mode: string;
  deviceRole: string;
  direction: string;
  apiKeyPrefix: string;
  pairingExpiresAt: string | null;
  pairedAt: string | null;
  isActive: boolean;
  isOnline: boolean;
  lastHeartbeatAt: string | null;
  createdAt: string;
}

export interface StudentFaceProfileDto {
  id: string;
  studentId: string;
  status: 'ACTIVE' | 'REVOKED';
  modelVersion: string;
  preprocessVersion: string;
  embeddingDim: number;
  sampleCount: number;
  qualityScore: number;
  consentGivenAt: string;
  consentTextVersion: string;
  revokedAt: string | null;
  updatedAt: string;
}

export interface SmartGateStudentDto {
  id: string;
  fullName: string;
  mobile: string;
  isActive: boolean;
  activeAdmission: {
    id: string;
    admissionNo: string;
    startDate: string;
    endDate: string | null;
  } | null;
  activeShifts: Array<{
    shiftId: string;
    shiftName: string;
    shiftShortLabel: string;
    startTime: string;
    endTime: string;
    seatNumber: number | null;
  }>;
  faceProfile: StudentFaceProfileDto | null;
}

export interface SmartGateEventDto {
  id: string;
  deviceId: string | null;
  studentId: string | null;
  deviceUserId: string;
  credentialType: string;
  decision: 'ALLOW' | 'DENY';
  reasonCode: string;
  reasonMessage: string;
  localDate: string;
  localTime: string;
  entryConfirmed: boolean;
  isSimulated: boolean;
  isVirtualGate: boolean;
  matchConfidence: number | null;
  secondBestConfidence: number | null;
  modelVersion: string | null;
  livenessPassed: boolean | null;
  simulatedAttendanceStatus: string | null;
  attendanceAction?: FaceAttendanceAction | null;
  padMode?: GateFacePadMode | null;
  padDecision?: PadDecision | null;
  padScore?: number | null;
  padModelVersion?: string | null;
  padLatencyMs?: number | null;
  padReasonCode?: string | null;
  createdAt: string;
  student: { id: string; fullName: string; mobile: string } | null;
  device: { id: string; name: string; deviceCode: string; deviceRole: string } | null;
}

export interface SmartGateWorkspaceDto {
  engineStatus: {
    available: boolean;
    modelVersion: string;
    preprocessVersion: string;
    modelPath: string;
    reason?: string;
  };
  padEngineStatus?: {
    available: boolean;
    padModelVersion: string;
    padPreprocessVersion: string;
    yunetModelVersion: string;
    padModelPath: string;
    yunetModelPath: string;
    reason?: string;
  };
  settings: SmartGateSettingsDto;
  metrics: {
    totalEnrolledStudents: number;
    activeScanners: number;
    onlineScanners: number;
    recentFaceAttempts: number;
    faceAllowedCount: number;
    faceDeniedCount: number;
    studentsWithoutFaceEnrollment: number;
  };
  devices: SmartGateDeviceDto[];
  students: SmartGateStudentDto[];
  logs: SmartGateEventDto[];
}

export interface VirtualFaceVerifyResponseDto {
  decision: 'ALLOW' | 'DENY';
  reasonCode: string;
  reasonMessage: string;
  duplicateCooldown?: boolean;
  isVirtualGateOnly: true;
  simulatedDoorState: 'UNLOCKED_VIRTUAL' | 'LOCKED_VIRTUAL' | 'COOLDOWN_SUPPRESSED';
  simulatedAttendanceStatus: string | null;
  attendanceMarked?: boolean;
  isReentry?: boolean;
  attendanceAction?: FaceAttendanceAction;
  attendanceId?: string | null;
  student: { id: string; fullName: string } | null;
  matchedShift: {
    shiftId: string;
    shiftName: string;
    shiftShortLabel: string;
    startTime: string;
    endTime: string;
    sessionDateIso: string;
    allowedFromHhMm: string;
    allowedUntilHhMm: string;
  } | null;
  livenessPassed: boolean;
  matchConfidence: number | null;
  padMode?: GateFacePadMode;
  padDecision?: PadDecision;
  padScore?: number | null;
  padReasonCode?: string | null;
  event: SmartGateEventDto;
}

export interface LivenessChallengeResponseDto {
  challengeId: string;
  challengeNonce: string;
  sequence: LivenessChallengeType[];
  expiresAt: string;
}

export function fetchSmartGateWorkspace() {
  return apiRequest<SmartGateWorkspaceDto>('/owner/gate/workspace');
}

export function updateSmartGateSettingsApi(input: UpdateSmartGateSettingsInput) {
  return apiRequest<{ settings: SmartGateSettingsDto }>('/owner/gate/settings', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function enrollStudentFaceApi(studentId: string, input: EnrollStudentFaceInput) {
  return apiRequest<{ profile: StudentFaceProfileDto }>(
    `/owner/gate/students/${studentId}/face-enroll`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function revokeStudentFaceApi(studentId: string) {
  return apiRequest<{ ok: boolean }>(`/owner/gate/students/${studentId}/face-revoke`, {
    method: 'POST',
  });
}

export function deleteStudentFaceApi(studentId: string) {
  return apiRequest<{ ok: boolean }>(`/owner/gate/students/${studentId}/face-profile`, {
    method: 'DELETE',
  });
}

export function createScannerDeviceApi(input: CreateScannerDeviceInput) {
  return apiRequest<{
    device: SmartGateDeviceDto;
    pairingCode: string;
    pairingExpiresAt: string;
  }>('/owner/gate/scanners', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function rotateScannerPairingCodeApi(deviceId: string) {
  return apiRequest<{
    deviceCode: string;
    pairingCode: string;
    pairingExpiresAt: string;
  }>(`/owner/gate/scanners/${deviceId}/pairing-code`, {
    method: 'POST',
  });
}

export function updateScannerStatusApi(deviceId: string, isActive: boolean) {
  return apiRequest<{ device: SmartGateDeviceDto }>(`/owner/gate/scanners/${deviceId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
}

export function ownerIssueVirtualChallengeApi(deviceId: string) {
  return apiRequest<LivenessChallengeResponseDto>(
    `/owner/gate/virtual-test/${deviceId}/challenge`,
    { method: 'POST' },
  );
}

export function ownerVerifyFaceVirtualApi(
  deviceId: string,
  input: OwnerVirtualTestVerifyFaceInput,
) {
  return apiRequest<VirtualFaceVerifyResponseDto>(
    `/owner/gate/virtual-test/${deviceId}/verify-face`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

// Kiosk Device-Authenticated Endpoints (NO Owner JWT required)
const API_BASE = '/api/v1';

async function kioskRequest<T>(path: string, kioskToken: string | null, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(kioskToken ? { 'X-Kiosk-Token': kioskToken } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message ?? 'Kiosk request failed') as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = data?.error?.code;
    throw err;
  }
  return data as T;
}

export function pairKioskDeviceApi(input: PairKioskDeviceInput) {
  return kioskRequest<{
    kioskToken: string;
    device: { id: string; name: string; deviceCode: string };
    tenant: { name: string; subdomainSlug: string };
  }>('/kiosk/pair', null, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function kioskHeartbeatApi(kioskToken: string) {
  return kioskRequest<{
    device: { id: string; name: string; deviceCode: string; isActive: boolean };
    tenant: { name: string; subdomainSlug: string };
    config: {
      gateFaceEnabled: boolean;
      gateFaceAutoAttendanceEnabled: boolean;
      livenessRequired: boolean;
      gateFacePadMode?: GateFacePadMode;
      gateFacePadThreshold?: number;
      timezone: string;
      enrolledCount: number;
      engineAvailable: boolean;
      padAvailable?: boolean;
    };
  }>('/kiosk/heartbeat', kioskToken, { method: 'POST', body: '{}' });
}

export function kioskIssueChallengeApi(kioskToken: string) {
  return kioskRequest<LivenessChallengeResponseDto>('/kiosk/challenge', kioskToken, {
    method: 'POST',
    body: '{}',
  });
}

export function kioskVerifyFaceApi(kioskToken: string, input: KioskVerifyFaceInput) {
  return kioskRequest<VirtualFaceVerifyResponseDto>('/kiosk/verify-face', kioskToken, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateOwnerKioskPinApi(pin: string) {
  return apiRequest<{ pinConfigured: boolean; pinUpdatedAt: string | null }>(
    '/owner/gate/kiosk-pin',
    {
      method: 'PATCH',
      body: JSON.stringify({ pin }),
    },
  );
}

// Scoped Kiosk Owner Access (Server-validated 8-digit PIN + 12h Fixed HttpOnly Session)
export interface KioskOwnerSessionDto {
  accessToken: string;
  user: AuthUser;
  sessionExpiresAt: string;
  pinConfigured?: boolean;
}

export interface KioskOwnerPinStatusDto {
  pinConfigured: boolean;
  pinUpdatedAt: string | null;
  lockedUntil: string | null;
}

export type KioskVerifyPinResponseDto =
  | ({ status: 'AUTHENTICATED' } & KioskOwnerSessionDto)
  | { status: 'NEEDS_CREDENTIALS'; pinGrantToken: string };

export interface KioskOwnerStudentItemDto {
  id: string;
  fullName: string;
  mobile: string;
  isActive: boolean;
  admissionNo: string | null;
  activeShifts: Array<{
    shiftId: string;
    shiftName: string;
    shiftShortLabel: string;
    startTime: string;
    endTime: string;
  }>;
  faceProfile: StudentFaceProfileDto | null;
}

export interface KioskOwnerStudentsResponseDto {
  owner: {
    name: string;
    email: string;
  };
  libraryName: string;
  sessionExpiresAt: string;
  students: KioskOwnerStudentItemDto[];
}

// Stored exclusively in volatile JS memory (never localStorage/sessionStorage)
let inMemoryKioskOwnerSession: KioskOwnerSessionDto | null = null;

export const kioskOwnerMemoryAuth = {
  getSession: (): KioskOwnerSessionDto | null => inMemoryKioskOwnerSession,
  setSession: (session: KioskOwnerSessionDto | null) => {
    inMemoryKioskOwnerSession = session;
  },
  clear: () => {
    inMemoryKioskOwnerSession = null;
  },
};

async function kioskOwnerRequest<T>(
  path: string,
  kioskToken: string,
  bearerToken?: string | null,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Kiosk-Token': kioskToken,
      ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message ?? 'Kiosk owner request failed') as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = data?.error?.code;
    throw err;
  }
  return data as T;
}

export function kioskOwnerGetStatusApi(kioskToken: string) {
  return kioskOwnerRequest<KioskOwnerPinStatusDto>('/kiosk/owner-access/status', kioskToken);
}

export function kioskOwnerVerifyPinApi(kioskToken: string, pin: string) {
  return kioskOwnerRequest<KioskVerifyPinResponseDto>(
    '/kiosk/owner-access/verify-pin',
    kioskToken,
    null,
    {
      method: 'POST',
      body: JSON.stringify({ pin }),
    },
  );
}

export function kioskOwnerLoginApi(
  kioskToken: string,
  input: { email: string; password: string; pinGrantToken?: string },
) {
  return kioskOwnerRequest<OtpChallengePayload>(
    '/kiosk/owner-access/login',
    kioskToken,
    null,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function kioskOwnerVerifyOtpApi(
  kioskToken: string,
  input: { challengeToken: string; otp: string; pinGrantToken?: string },
) {
  return kioskOwnerRequest<KioskOwnerSessionDto>(
    '/kiosk/owner-access/verify-otp',
    kioskToken,
    null,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function kioskOwnerResendOtpApi(kioskToken: string, challengeToken: string) {
  return kioskOwnerRequest<OtpChallengePayload>(
    '/kiosk/owner-access/resend-otp',
    kioskToken,
    null,
    {
      method: 'POST',
      body: JSON.stringify({ challengeToken }),
    },
  );
}

export function kioskOwnerResumeApi(kioskToken: string) {
  return kioskOwnerRequest<KioskOwnerSessionDto>(
    '/kiosk/owner-access/resume',
    kioskToken,
    null,
    {
      method: 'POST',
      body: '{}',
    },
  );
}

export function kioskOwnerSetupPinApi(kioskToken: string, bearerToken: string, pin: string) {
  return kioskOwnerRequest<{ pinConfigured: boolean; pinUpdatedAt: string | null }>(
    '/kiosk/owner-access/setup-pin',
    kioskToken,
    bearerToken,
    {
      method: 'POST',
      body: JSON.stringify({ pin }),
    },
  );
}

export function kioskOwnerLockApi(kioskToken: string) {
  return kioskOwnerRequest<{ ok: boolean }>('/kiosk/owner-access/lock', kioskToken, null, {
    method: 'POST',
    body: '{}',
  });
}

export function kioskOwnerLogoutApi(kioskToken: string) {
  return kioskOwnerRequest<{ ok: boolean }>('/kiosk/owner-access/logout', kioskToken, null, {
    method: 'POST',
    body: '{}',
  });
}

export function kioskOwnerListStudentsApi(kioskToken: string, bearerToken: string, q?: string) {
  const qs = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
  return kioskOwnerRequest<KioskOwnerStudentsResponseDto>(
    `/kiosk/owner-access/students${qs}`,
    kioskToken,
    bearerToken,
  );
}

export function kioskOwnerEnrollFaceApi(
  kioskToken: string,
  bearerToken: string,
  studentId: string,
  input: EnrollStudentFaceInput,
) {
  return kioskOwnerRequest<{ profile: StudentFaceProfileDto }>(
    `/kiosk/owner-access/students/${studentId}/face-enroll`,
    kioskToken,
    bearerToken,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}
