import type {
  ConvertChairToSeatInput,
  CreateFloorInput,
  CreateSeatObjectInput,
  FloorPlanObjectType,
  RestoreSeatToFloorPlanInput,
  SaveFloorPlanInput,
  SeatShiftStatus,
  UpdateFloorInput,
} from '@librarypilot/shared';
import { apiRequest } from './api';

export interface FloorSummaryDto {
  id: string;
  name: string;
  level: number;
  sortOrder: number;
  seatCount: number;
  objectCount: number;
  publishedAt: string | null;
}

export interface FloorPlanObjectDto {
  id: string;
  seatId: string | null;
  type: FloorPlanObjectType;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  color: string | null;
  borderColor: string | null;
  layerIndex: number;
  isLocked: boolean;
  groupId: string | null;
  metadata: Record<string, unknown>;
}

export interface ShiftDto {
  id: string;
  name: string;
  shortLabel: string;
  startTime: string;
  endTime: string;
  isOvernight: boolean;
  isActive: boolean;
  sortOrder: number;
}

export interface SeatLiveStatusDto {
  seatId: string;
  seatNumber: number;
  seatStatus: 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE';
  shifts: Array<{
    shiftId: string;
    shortLabel: string;
    shiftName: string;
    status: SeatShiftStatus;
    bookingId?: string;
    studentName?: string;
  }>;
}

export interface UnplacedSeatDto {
  id: string;
  seatNumber: number;
  label: string | null;
  status: 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE';
  floorId: string | null;
  isUnassignedFloor: boolean;
  lastPlacement: {
    floorId: string;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
    layerIndex?: number;
  } | null;
  activeBookingsCount: number;
  bookedShifts: Array<{
    bookingId: string;
    shiftId: string;
    shiftName: string;
    shortLabel: string;
    status: 'BOOKED' | 'RESERVED';
    studentName: string | null;
  }>;
}

export interface FloorPlanWorkspaceDto {
  floor: {
    id: string;
    name: string;
    level: number;
  };
  floorPlan: {
    id: string;
    floorId: string;
    canvasWidth: number;
    canvasHeight: number;
    gridSize: number;
    snapToGrid: boolean;
    backgroundImageUrl: string | null;
    backgroundOpacity: number;
    publishedVersionId: string | null;
    publishedAt: string | null;
  };
  objects: FloorPlanObjectDto[];
  shifts: ShiftDto[];
  seatStatuses: Record<string, SeatLiveStatusDto>;
  unplacedSeats?: UnplacedSeatDto[];
  latestVersionNumber: number;
}

export async function fetchFloorsApi(): Promise<FloorSummaryDto[]> {
  const res = await apiRequest<{ floors: FloorSummaryDto[] }>('/owner/floors');
  return res.floors;
}

export async function createFloorApi(input: CreateFloorInput) {
  return apiRequest<{ floor: FloorSummaryDto }>('/owner/floors', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateFloorApi(floorId: string, input: UpdateFloorInput) {
  return apiRequest<{ floor: FloorSummaryDto }>(`/owner/floors/${floorId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteFloorApi(floorId: string) {
  return apiRequest<{ ok: boolean }>(`/owner/floors/${floorId}`, {
    method: 'DELETE',
  });
}

export async function fetchFloorPlanWorkspaceApi(
  floorId: string,
): Promise<FloorPlanWorkspaceDto> {
  return apiRequest<FloorPlanWorkspaceDto>(`/owner/floor-plans/${floorId}`);
}

export async function saveFloorPlanApi(
  floorId: string,
  input: SaveFloorPlanInput,
): Promise<{ floorPlanId: string; objects: FloorPlanObjectDto[] }> {
  return apiRequest(`/owner/floor-plans/${floorId}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function publishFloorPlanApi(floorId: string) {
  return apiRequest<{ version: { id: string; versionNumber: number }; publishedAt: string }>(
    `/owner/floor-plans/${floorId}/publish`,
    { method: 'POST' },
  );
}

export async function createBookableSeatApi(
  floorId: string,
  input: Omit<CreateSeatObjectInput, 'floorId'>,
): Promise<{ seat: { id: string; seatNumber: number }; object: FloorPlanObjectDto; restored?: boolean }> {
  return apiRequest(`/owner/floor-plans/${floorId}/seats`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function restoreSeatToFloorPlanApi(
  floorId: string,
  input: RestoreSeatToFloorPlanInput,
): Promise<{ seat: { id: string; seatNumber: number }; object: FloorPlanObjectDto }> {
  return apiRequest(`/owner/floor-plans/${floorId}/seats/restore`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function restoreMissingSeatsApi(
  floorId: string,
  seatIds?: string[],
): Promise<{
  restoredCount: number;
  items: Array<{ seat: { id: string; seatNumber: number }; object: FloorPlanObjectDto }>;
}> {
  return apiRequest(`/owner/floor-plans/${floorId}/restore-missing`, {
    method: 'POST',
    body: JSON.stringify(seatIds ? { seatIds } : {}),
  });
}

export async function removeSeatFromFloorPlanApi(
  floorId: string,
  seatId: string,
): Promise<{ ok: boolean; seatId: string }> {
  return apiRequest(`/owner/floor-plans/${floorId}/seats/${seatId}`, {
    method: 'DELETE',
  });
}

export async function convertChairToSeatApi(
  floorId: string,
  input: ConvertChairToSeatInput,
): Promise<{ seat: { id: string; seatNumber: number }; object: FloorPlanObjectDto }> {
  return apiRequest(`/owner/floor-plans/${floorId}/convert-chair`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function uploadFloorBackgroundApi(floorId: string, file: File) {
  const formData = new FormData();
  formData.append('file', file);
  return apiRequest<{ floorPlan: { backgroundImageUrl: string }; asset: { publicUrl: string } }>(
    `/owner/floor-plans/${floorId}/background`,
    { method: 'POST', body: formData },
  );
}

export async function uploadFloorCustomImageApi(file: File): Promise<{ asset: { publicUrl: string } }> {
  const formData = new FormData();
  formData.append('file', file);
  return apiRequest('/owner/floor-plans/upload-image', {
    method: 'POST',
    body: formData,
  });
}

export async function initDefaultShiftsApi(): Promise<{ shifts: ShiftDto[] }> {
  return apiRequest('/owner/floor-plans/init-default-shifts', {
    method: 'POST',
  });
}
