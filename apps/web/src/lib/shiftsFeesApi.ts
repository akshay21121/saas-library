import type {
  CreateFeeStructureInput,
  CreateShiftInput,
  FeeDurationTypeValue,
  UpdateFeeStructureInput,
  UpdateShiftInput,
} from '@librarypilot/shared';
import { apiRequest } from './api';

export interface ShiftItemDto {
  id: string;
  tenantId: string;
  name: string;
  shortLabel: string;
  startTime: string;
  endTime: string;
  isOvernight: boolean;
  workingDays: number[];
  isActive: boolean;
  sortOrder: number;
  activeBookingsCount: number;
  totalBookingsCount: number;
  feeStructuresCount: number;
}

export interface FeeStructureItemDto {
  id: string;
  tenantId: string;
  name: string;
  shiftId: string | null;
  seatId: string | null;
  durationType: FeeDurationTypeValue;
  durationDays: number | null;
  baseAmount: number;
  admissionFee: number;
  securityDeposit: number;
  lateFeePerDay: number;
  isActive: boolean;
  shift: { id: string; name: string; shortLabel: string } | null;
  seat: { id: string; seatNumber: number; label: string | null } | null;
  admissionCount: number;
  createdAt: string;
  updatedAt: string;
}

export async function fetchShiftsApi(): Promise<{ shifts: ShiftItemDto[] }> {
  return apiRequest<{ shifts: ShiftItemDto[] }>('/owner/shifts');
}

export async function createShiftApi(
  input: CreateShiftInput,
): Promise<{ shift: ShiftItemDto }> {
  return apiRequest<{ shift: ShiftItemDto }>('/owner/shifts', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateShiftApi(
  shiftId: string,
  input: UpdateShiftInput,
): Promise<{ shift: ShiftItemDto }> {
  return apiRequest<{ shift: ShiftItemDto }>(`/owner/shifts/${shiftId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteShiftApi(shiftId: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(`/owner/shifts/${shiftId}`, {
    method: 'DELETE',
  });
}

export async function fetchFeeStructuresApi(): Promise<{
  feeStructures: FeeStructureItemDto[];
}> {
  return apiRequest<{ feeStructures: FeeStructureItemDto[] }>('/owner/fees');
}

export async function createFeeStructureApi(
  input: CreateFeeStructureInput,
): Promise<{ feeStructure: FeeStructureItemDto }> {
  return apiRequest<{ feeStructure: FeeStructureItemDto }>('/owner/fees', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateFeeStructureApi(
  feeId: string,
  input: UpdateFeeStructureInput,
): Promise<{ feeStructure: FeeStructureItemDto }> {
  return apiRequest<{ feeStructure: FeeStructureItemDto }>(`/owner/fees/${feeId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteFeeStructureApi(feeId: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(`/owner/fees/${feeId}`, {
    method: 'DELETE',
  });
}
