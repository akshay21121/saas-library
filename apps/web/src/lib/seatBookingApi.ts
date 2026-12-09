import type {
  AssignSeatBookingInput,
  BulkCreateSeatsInput,
  CreateSeatInput,
  SeatShiftStatus,
  SeatStatusValue,
  TransferBookingInput,
  UpdateSeatInput,
  VacateBookingInput,
} from '@librarypilot/shared';
import { apiRequest } from './api';
import type { ShiftDto } from './floorPlanApi';

export interface SeatShiftCellDto {
  shiftId: string;
  shiftName: string;
  shortLabel: string;
  status: SeatShiftStatus;
  bookingId: string | null;
  studentId: string | null;
  studentName: string | null;
  studentMobile: string | null;
  startDate: string | null;
  reservedUntil: string | null;
}

export interface SeatListItemDto {
  id: string;
  seatNumber: number;
  label: string | null;
  status: SeatStatusValue;
  notes: string | null;
  floorId: string | null;
  floorName: string | null;
  onFloorPlan: boolean;
  shifts: SeatShiftCellDto[];
}

export interface StudentSummaryDto {
  id: string;
  fullName: string;
  mobile: string;
}

export interface SeatListResponseDto {
  seats: SeatListItemDto[];
  shifts: ShiftDto[];
  floors: Array<{ id: string; name: string; level: number }>;
  students: StudentSummaryDto[];
}

export async function fetchSeatsApi(params: {
  search?: string;
  floorId?: string;
  shiftId?: string;
  availability?: 'ALL' | 'AVAILABLE' | 'BOOKED' | 'RESERVED';
  seatStatus?: SeatStatusValue | '';
}): Promise<SeatListResponseDto> {
  const qs = new URLSearchParams();
  if (params.search) qs.set('search', params.search);
  if (params.floorId) qs.set('floorId', params.floorId);
  if (params.shiftId) qs.set('shiftId', params.shiftId);
  if (params.availability && params.availability !== 'ALL') qs.set('availability', params.availability);
  if (params.seatStatus) qs.set('seatStatus', params.seatStatus);
  const query = qs.toString();
  return apiRequest<SeatListResponseDto>(`/owner/seats${query ? `?${query}` : ''}`);
}

export async function createSeatApi(
  input: Omit<CreateSeatInput, 'placeOnFloorPlan'> & { placeOnFloorPlan?: boolean },
) {
  return apiRequest<{ seat: { id: string; seatNumber: number } }>('/owner/seats', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function bulkCreateSeatsApi(
  input: Omit<BulkCreateSeatsInput, 'placeOnFloorPlan'> & { placeOnFloorPlan?: boolean },
) {
  return apiRequest<{ count: number }>('/owner/seats/bulk', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateSeatApi(seatId: string, input: UpdateSeatInput) {
  return apiRequest(`/owner/seats/${seatId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export interface SeatDependenciesDto {
  seatId: string;
  seatNumber: number;
  floorId: string | null;
  floorName: string | null;
  onFloorPlan: boolean;
  activeBookings: number;
  historicalBookings: number;
  feeStructureCount: number;
  canDeletePermanently: boolean;
}

export async function fetchSeatDependenciesApi(seatId: string): Promise<SeatDependenciesDto> {
  return apiRequest<SeatDependenciesDto>(`/owner/seats/${seatId}/dependencies`);
}

export async function deleteSeatApi(seatId: string) {
  return apiRequest(`/owner/seats/${seatId}`, { method: 'DELETE' });
}

export async function fetchSeatHistoryApi(seatId: string): Promise<{
  seat: { id: string; seatNumber: number; floor?: { name: string } | null };
  history: Array<{
    id: string;
    status: string;
    startDate: string;
    endDate: string | null;
    notes: string | null;
    student: { id: string; fullName: string; mobile: string };
    shift: { id: string; name: string; shortLabel: string };
  }>;
}> {
  return apiRequest(`/owner/seats/${seatId}/history`);
}

export async function assignBookingApi(input: AssignSeatBookingInput) {
  return apiRequest('/owner/bookings', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function vacateBookingApi(bookingId: string, input: VacateBookingInput = { status: 'COMPLETED' }) {
  return apiRequest(`/owner/bookings/${bookingId}/vacate`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function transferBookingApi(bookingId: string, input: TransferBookingInput) {
  return apiRequest(`/owner/bookings/${bookingId}/transfer`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
