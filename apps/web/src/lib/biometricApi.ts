import type {
  ConfirmBiometricEntryInput,
  CreateBiometricDeviceInput,
  MapStudentBiometricInput,
  UpdateBiometricDeviceInput,
  UpdateBiometricSettingsInput,
  VirtualBiometricScanInput,
} from '@librarypilot/shared';
import { apiRequest } from './api';

export interface BiometricSettingsDto {
  timezone: string;
  biometricAccessEnabled: boolean;
  biometricEarlyEntryMinutes: number;
  biometricEntryCutoffMode: 'SHIFT_END' | 'MINUTES_AFTER_START';
  biometricEntryCutoffMinutes: number | null;
  biometricDuplicateCooldownSeconds: number;
}

export interface BiometricDeviceDto {
  id: string;
  tenantId: string;
  name: string;
  deviceCode: string;
  mode: 'VIRTUAL_POC' | 'GATEWAY';
  direction: 'ENTRY' | 'EXIT' | 'BOTH';
  apiKeyPrefix: string;
  requireEntryConfirmation: boolean;
  isActive: boolean;
  lastHeartbeatAt: string | null;
  createdAt: string;
}

export interface StudentShiftSummaryDto {
  shiftId: string;
  shiftName: string;
  shiftShortLabel: string;
  startTime: string;
  endTime: string;
  seatNumber: number | null;
}

export interface StudentBiometricIdentityDto {
  id: string;
  studentId: string;
  deviceId: string | null;
  deviceUserId: string;
  fingerLabel: string;
  isActive: boolean;
  createdAt: string;
  student: { id: string; fullName: string; mobile: string; isActive: boolean };
  device: { id: string; name: string; deviceCode: string } | null;
  activeShifts: StudentShiftSummaryDto[];
}

export interface BiometricStudentOptionDto {
  id: string;
  fullName: string;
  mobile: string;
  isActive: boolean;
  activeShifts: StudentShiftSummaryDto[];
}

export interface AccessGateEventDto {
  id: string;
  deviceId: string | null;
  studentId: string | null;
  deviceUserId: string;
  shiftId: string | null;
  commandId: string | null;
  attendanceId: string | null;
  direction: string;
  decision: 'ALLOW' | 'DENY';
  reasonCode: string;
  reasonMessage: string;
  localDate: string;
  localTime: string;
  entryConfirmed: boolean;
  entryConfirmedAt: string | null;
  isSimulated: boolean;
  createdAt: string;
  student: { id: string; fullName: string; mobile: string } | null;
  device: { id: string; name: string; deviceCode: string } | null;
}

export interface DoorAccessCommandDto {
  id: string;
  deviceId: string;
  studentId: string;
  shiftId: string;
  commandType: string;
  unlockDurationMs: number;
  status: string;
  isSimulated: boolean;
  confirmedAt: string | null;
  attendanceId: string | null;
}

export interface BiometricWorkspaceDto {
  settings: BiometricSettingsDto;
  devices: BiometricDeviceDto[];
  identities: StudentBiometricIdentityDto[];
  students: BiometricStudentOptionDto[];
  logs: AccessGateEventDto[];
  pendingCommands: DoorAccessCommandDto[];
  emergencyExitNote: string;
}

export interface VirtualScanResponseDto {
  decision: 'ALLOW' | 'DENY';
  reasonCode: string;
  reasonMessage: string;
  idempotentReplay?: boolean;
  duplicateCooldown?: boolean;
  event: AccessGateEventDto;
  doorCommand: DoorAccessCommandDto | null;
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
  student: { id: string; fullName: string } | null;
}

export function fetchBiometricWorkspace() {
  return apiRequest<BiometricWorkspaceDto>('/owner/biometric/workspace');
}

export function updateBiometricSettingsApi(input: UpdateBiometricSettingsInput) {
  return apiRequest<{ settings: BiometricSettingsDto }>('/owner/biometric/settings', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function createBiometricDeviceApi(input: CreateBiometricDeviceInput) {
  return apiRequest<{
    device: BiometricDeviceDto;
    credentials: { apiKey: string; hmacSecret: string };
  }>('/owner/biometric/devices', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateBiometricDeviceApi(deviceId: string, input: UpdateBiometricDeviceInput) {
  return apiRequest<{ device: BiometricDeviceDto }>(`/owner/biometric/devices/${deviceId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function mapStudentBiometricApi(input: MapStudentBiometricInput) {
  return apiRequest<{ identity: StudentBiometricIdentityDto }>('/owner/biometric/identities', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function deleteStudentBiometricApi(identityId: string) {
  return apiRequest<{ ok: boolean }>(`/owner/biometric/identities/${identityId}`, {
    method: 'DELETE',
  });
}

export function virtualBiometricScanApi(input: VirtualBiometricScanInput) {
  return apiRequest<VirtualScanResponseDto>('/owner/biometric/virtual-test/scan', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function confirmBiometricEntryApi(input: ConfirmBiometricEntryInput) {
  return apiRequest<{
    alreadyConfirmed: boolean;
    command: DoorAccessCommandDto;
    attendance: { id: string; status: string; checkInAt: string | null } | null;
    attendanceCreated: boolean;
    attendancePreserved: boolean;
  }>('/owner/biometric/virtual-test/confirm-entry', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
