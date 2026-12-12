import type {
  AdmissionStatusValue,
  AttendanceStatusValue,
  CreateAdmissionInput,
  CreateStudentInput,
  UpdateAdmissionInput,
  UpdateStudentInput,
} from '@librarypilot/shared';
import { apiRequest } from './api';
import type { ShiftDto } from './floorPlanApi';

export interface StudentActiveBookingDto {
  id: string;
  seatId: string;
  seatNumber: number | null;
  seatLabel: string | null;
  shiftId: string;
  shiftName: string;
  shiftShortLabel: string;
  status: string;
  startDate: string;
}

export interface StudentActiveAdmissionDto {
  id: string;
  admissionNo: string;
  status: AdmissionStatusValue;
  startDate: string;
  endDate: string | null;
  discountAmount: number;
  feeStructureName: string | null;
}

export interface StudentListItemDto {
  id: string;
  tenantId: string;
  fullName: string;
  mobile: string;
  email: string | null;
  guardianName: string | null;
  guardianMobile: string | null;
  address: string | null;
  idProofType: string | null;
  idProofNumber: string | null;
  photoUrl: string | null;
  examPreparing: string | null;
  whatsappOptIn?: boolean;
  isActive: boolean;
  joinedAt: string;
  activeBookings: StudentActiveBookingDto[];
  activeAdmission: StudentActiveAdmissionDto | null;
}

export interface ListStudentsResponseDto {
  students: StudentListItemDto[];
  shifts: ShiftDto[];
  feeStructures: Array<{
    id: string;
    name: string;
    durationType: string;
    durationDays: number | null;
    baseAmount: number;
    shiftId: string | null;
    seatId: string | null;
  }>;
  seats: Array<{ id: string; seatNumber: number; label: string | null }>;
}

export interface StudentProfileDto {
  student: Omit<StudentListItemDto, 'activeBookings' | 'activeAdmission'>;
  admissions: Array<{
    id: string;
    admissionNo: string;
    status: AdmissionStatusValue;
    startDate: string;
    endDate: string | null;
    discountAmount: number;
    notes: string | null;
    feeStructure: {
      id: string;
      name: string;
      durationType: string;
      baseAmount: number;
    } | null;
  }>;
  bookings: Array<{
    id: string;
    status: string;
    startDate: string;
    endDate: string | null;
    seat: { id: string; seatNumber: number; label: string | null } | null;
    shift: { id: string; name: string; shortLabel: string } | null;
  }>;
  attendanceRecords: Array<{
    id: string;
    date: string;
    status: AttendanceStatusValue;
    checkInAt: string | null;
    checkOutAt: string | null;
    notes: string | null;
    shift: { id: string; name: string; shortLabel: string } | null;
  }>;
  attendanceSummary: {
    present: number;
    absent: number;
    late: number;
  };
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    totalAmount: number;
    paidAmount: number;
    status: string;
    dueDate: string;
  }>;
  payments: Array<{
    id: string;
    amount: number;
    method: string;
    status: string;
    paidAt: string;
    referenceNo: string | null;
  }>;
}

export interface DailyAttendanceResponseDto {
  date: string;
  shiftId: string | null;
  shifts: ShiftDto[];
  rows: Array<{
    studentId: string;
    fullName: string;
    mobile: string;
    photoUrl: string | null;
    activeBookings: Array<{
      seatNumber: number | null;
      shiftId: string;
      shiftShortLabel: string;
    }>;
    assignedOnShift: boolean;
    attendance: {
      id: string;
      status: AttendanceStatusValue;
      shiftId: string | null;
      checkInAt: string | null;
      checkOutAt: string | null;
      notes: string | null;
    } | null;
  }>;
  stats: {
    present: number;
    absent: number;
    late: number;
    unmarked: number;
    total: number;
  };
}

export interface MonthlyAttendanceSummaryDto {
  month: string;
  shiftId: string | null;
  students: Array<{
    studentId: string;
    fullName: string;
    mobile: string;
    present: number;
    absent: number;
    late: number;
    totalMarked: number;
    attendancePercent: number;
  }>;
}

export async function fetchStudentsApi(params: {
  search?: string;
  status?: 'ALL' | 'ACTIVE' | 'INACTIVE';
  shiftId?: string;
}): Promise<ListStudentsResponseDto> {
  const qs = new URLSearchParams();
  if (params.search) qs.set('search', params.search);
  if (params.status) qs.set('status', params.status);
  if (params.shiftId) qs.set('shiftId', params.shiftId);
  const query = qs.toString();
  return apiRequest<ListStudentsResponseDto>(
    `/owner/students${query ? `?${query}` : ''}`,
  );
}

export async function fetchStudentProfileApi(
  studentId: string,
): Promise<StudentProfileDto> {
  return apiRequest<StudentProfileDto>(`/owner/students/${studentId}`);
}

export async function createStudentApi(
  input: CreateStudentInput,
): Promise<{ student: StudentListItemDto }> {
  return apiRequest<{ student: StudentListItemDto }>('/owner/students', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateStudentApi(
  studentId: string,
  input: UpdateStudentInput,
): Promise<{ student: StudentListItemDto }> {
  return apiRequest<{ student: StudentListItemDto }>(`/owner/students/${studentId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function uploadStudentPhotoApi(
  studentId: string,
  file: File,
): Promise<{ photoUrl: string }> {
  const formData = new FormData();
  formData.append('file', file);
  return apiRequest<{ photoUrl: string }>(`/owner/students/${studentId}/photo`, {
    method: 'POST',
    body: formData,
  });
}

export async function createAdmissionApi(
  studentId: string,
  input: CreateAdmissionInput,
) {
  return apiRequest(`/owner/students/${studentId}/admissions`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateAdmissionApi(
  admissionId: string,
  input: UpdateAdmissionInput,
) {
  return apiRequest(`/owner/admissions/${admissionId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function fetchDailyAttendanceApi(params: {
  date: string;
  shiftId?: string;
  search?: string;
}): Promise<DailyAttendanceResponseDto> {
  const qs = new URLSearchParams({ date: params.date });
  if (params.shiftId) qs.set('shiftId', params.shiftId);
  if (params.search) qs.set('search', params.search);
  return apiRequest<DailyAttendanceResponseDto>(`/owner/attendance?${qs.toString()}`);
}

export async function markAttendanceApi(input: {
  date: string;
  shiftId?: string | null;
  records: Array<{ studentId: string; status: AttendanceStatusValue; notes?: string }>;
}) {
  return apiRequest('/owner/attendance/mark', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function checkInOutAttendanceApi(input: {
  studentId: string;
  date: string;
  shiftId?: string | null;
  action: 'CHECK_IN' | 'CHECK_OUT';
}) {
  return apiRequest('/owner/attendance/check-in-out', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchMonthlyAttendanceSummaryApi(params: {
  month: string;
  shiftId?: string;
}): Promise<MonthlyAttendanceSummaryDto> {
  const qs = new URLSearchParams({ month: params.month });
  if (params.shiftId) qs.set('shiftId', params.shiftId);
  return apiRequest<MonthlyAttendanceSummaryDto>(
    `/owner/attendance/summary?${qs.toString()}`,
  );
}
