import type {
  AdmissionStatusValue,
  AttendanceStatusValue,
  CreateAdmissionInput,
  CreateStudentInput,
  ExecuteRenewalInput,
  ExpiredStartMode,
  RenewalDurationValue,
  RenewalListFilter,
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
  status: AdmissionStatusValue | 'SCHEDULED';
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
  scheduledAdmission?: StudentActiveAdmissionDto | null;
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
    admissionId?: string | null;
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
    admissionId?: string | null;
    invoiceNumber: string;
    totalAmount: number;
    paidAmount: number;
    balanceDue?: number;
    status: string;
    issueDate?: string | null;
    dueDate: string;
    membershipPlan?: string | null;
    billingPeriodStart?: string | null;
    billingPeriodEnd?: string | null;
  }>;
  payments: Array<{
    id: string;
    invoiceId?: string | null;
    invoiceNumber?: string | null;
    amount: number;
    method: string;
    status: string;
    paidAt: string;
    referenceNo: string | null;
    remainingBalance?: number;
    receipt?: { id: string; receiptNumber: string; issuedAt: string } | null;
  }>;
  renewals?: Array<{
    id: string;
    durationOption: string;
    durationDays: number;
    previousStartDate: string | null;
    previousEndDate: string | null;
    newStartDate: string;
    newEndDate: string;
    renewalFee: number;
    discountAmount: number;
    extraCharges: number;
    totalAmount: number;
    seatNumber: number | null;
    shiftName: string | null;
    invoiceNumber: string | null;
    performedByName: string | null;
    createdAt: string;
  }>;
}

export interface UpcomingRenewalItemDto {
  studentId: string;
  studentName: string;
  studentMobile: string;
  admissionId: string;
  admissionNo: string;
  admissionStatus: AdmissionStatusValue;
  bookingId: string | null;
  seatId: string | null;
  seatNumber: number | null;
  seatLabel: string | null;
  shiftId: string | null;
  shiftName: string | null;
  shiftShortLabel: string | null;
  feeStructureId: string | null;
  feePlanName: string | null;
  currentMonthlyFee: number;
  startDate: string | null;
  endDate: string | null;
  daysRemaining: number | null;
  pendingBalance: number;
  membershipBucket: 'EXPIRING_TODAY' | 'EXPIRING_SOON' | 'EXPIRED' | 'RENEWED' | 'ACTIVE';
  latestRenewal: {
    id: string;
    renewedAt: string;
    newEndDate: string | null;
    totalAmount: number;
    invoiceNumber: string | null;
  } | null;
}

export interface UpcomingRenewalsResponseDto {
  todayIso: string;
  timezone: string;
  currency: string;
  counts: {
    expiring7Days: number;
    expiring3Days: number;
    expiringTomorrow: number;
    expiringToday: number;
    expired: number;
    renewed: number;
  };
  shifts: Array<{ id: string; name: string; shortLabel: string }>;
  items: UpcomingRenewalItemDto[];
}

export interface RenewalPreviewDto {
  todayIso: string;
  timezone: string;
  currency: string;
  student: {
    id: string;
    fullName: string;
    mobile: string;
    email: string | null;
    isActive: boolean;
  };
  currentMembership: {
    admissionId: string | null;
    admissionNo: string | null;
    status: AdmissionStatusValue | null;
    validityStatus:
      | 'EXPIRED'
      | 'EXPIRING_TODAY'
      | 'EXPIRING_SOON'
      | 'ACTIVE'
      | 'MISSING_EXPIRY';
    planName: string | null;
    startDate: string | null;
    endDate: string | null;
    totalDurationDays: number | null;
    daysRemaining: number | null;
    isExpired: boolean;
    expiredGapDays: number;
    expiryMissing: boolean;
    feeAmount: number;
    paidAmount: number;
    pendingAmount: number;
    paymentStatus: 'PAID' | 'PARTIAL' | 'UNPAID' | 'NO_INVOICE';
    paidThroughDate: string | null;
  };
  scheduledRenewals: Array<{
    admissionId: string;
    admissionNo: string;
    startDate: string | null;
    endDate: string | null;
    planName: string;
  }>;
  currentBooking: {
    bookingId: string;
    seatId: string;
    seatNumber: number | null;
    shiftId: string;
    shiftName: string | null;
    status: string;
  } | null;
  proposedPeriod: {
    durationOption: RenewalDurationValue;
    inclusiveDays: number;
    newStartDate: string | null;
    newEndDate: string | null;
    isExpiredRenewal: boolean;
    expiredGapDays: number;
    expiryMissing: boolean;
    expiredStartMode: ExpiredStartMode;
  };
  selectedSeat: { id: string; seatNumber: number; label: string | null } | null;
  selectedShift: {
    id: string;
    name: string;
    shortLabel: string;
    isOvernight: boolean;
  } | null;
  selectedFeeStructure: {
    id: string;
    name: string;
    durationType: string;
    durationDays: number | null;
    baseAmount: number;
  } | null;
  feeBreakdown: {
    renewalFee: number;
    discountAmount: number;
    extraCharges: number;
    newRenewalAmount: number;
    existingPendingBalance: number;
    totalOutstandingAfterRenewal: number;
  };
  seatConflict: {
    hasConflict: boolean;
    message: string | null;
    holderStudentName: string | null;
    holderShiftName: string | null;
    conflictingRange: string | null;
  };
  availableSeats: Array<{
    id: string;
    seatNumber: number;
    label: string | null;
    status: string;
    isAvailable: boolean;
    conflictReason: string | null;
  }>;
  shifts: Array<{
    id: string;
    name: string;
    shortLabel: string;
    startTime: string;
    endTime: string;
    isOvernight: boolean;
  }>;
  feeStructures: Array<{
    id: string;
    name: string;
    durationType: string;
    durationDays: number | null;
    baseAmount: number;
    shiftId: string | null;
    seatId: string | null;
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

export interface CreateAdmissionResponseDto {
  idempotent?: boolean;
  isFutureScheduled?: boolean;
  admission: {
    id: string;
    admissionNo: string;
    status: string;
    startDate: string;
    endDate: string | null;
    discountAmount: number;
    feeStructure: {
      id: string;
      name: string;
      durationType: string;
      baseAmount: number;
    } | null;
  };
  booking: {
    id: string;
    seatId: string;
    shiftId: string;
    seat?: { id: string; seatNumber: number } | null;
    shift?: { id: string; name: string } | null;
  } | null;
  invoice: {
    id: string;
    invoiceNumber: string;
    dueDate: string;
    subtotal: number;
    discountTotal: number;
    extraCharges: number;
    totalAmount: number;
    paidAmount: number;
    status: string;
  } | null;
  payment: {
    id: string;
    amount: number;
    method: string;
    referenceNo: string | null;
    paidAt: string;
  } | null;
  receipt: {
    id: string;
    receiptNumber: string;
    issuedAt: string;
  } | null;
}

export async function createAdmissionApi(
  studentId: string,
  input: CreateAdmissionInput,
): Promise<CreateAdmissionResponseDto> {
  return apiRequest<CreateAdmissionResponseDto>(`/owner/students/${studentId}/admissions`, {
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

export async function fetchUpcomingRenewalsApi(params: {
  filter?: RenewalListFilter;
  search?: string;
  shiftId?: string;
} = {}): Promise<UpcomingRenewalsResponseDto> {
  const qs = new URLSearchParams();
  if (params.filter) qs.set('filter', params.filter);
  if (params.search) qs.set('search', params.search);
  if (params.shiftId) qs.set('shiftId', params.shiftId);
  const query = qs.toString();
  return apiRequest<UpcomingRenewalsResponseDto>(
    `/owner/renewals${query ? `?${query}` : ''}`,
  );
}

export async function fetchRenewalPreviewApi(
  studentId: string,
  params: {
    admissionId?: string;
    durationOption?: RenewalDurationValue;
    customDays?: number;
    seatId?: string | null;
    shiftId?: string | null;
    feeStructureId?: string | null;
    discountAmount?: number;
    extraCharges?: number;
    expiredStartMode?: ExpiredStartMode;
    resolvedCurrentEndDate?: string;
  } = {},
): Promise<RenewalPreviewDto> {
  const qs = new URLSearchParams();
  if (params.admissionId) qs.set('admissionId', params.admissionId);
  if (params.durationOption) qs.set('durationOption', params.durationOption);
  if (params.customDays) qs.set('customDays', String(params.customDays));
  if (params.seatId) qs.set('seatId', params.seatId);
  if (params.shiftId) qs.set('shiftId', params.shiftId);
  if (params.feeStructureId) qs.set('feeStructureId', params.feeStructureId);
  if (params.discountAmount !== undefined) qs.set('discountAmount', String(params.discountAmount));
  if (params.extraCharges !== undefined) qs.set('extraCharges', String(params.extraCharges));
  if (params.expiredStartMode) qs.set('expiredStartMode', params.expiredStartMode);
  if (params.resolvedCurrentEndDate) {
    qs.set('resolvedCurrentEndDate', params.resolvedCurrentEndDate);
  }
  const query = qs.toString();
  return apiRequest<RenewalPreviewDto>(
    `/owner/students/${studentId}/renewal-preview${query ? `?${query}` : ''}`,
  );
}

export async function executeStudentRenewalApi(
  studentId: string,
  input: ExecuteRenewalInput,
) {
  return apiRequest<{
    idempotent: boolean;
    renewal: { id: string; invoiceNumber: string | null } | null;
    admission: { id: string; admissionNo: string; endDate: string | null };
    booking: { id: string; seatId: string; shiftId: string } | null;
    invoice: { id: string; invoiceNumber: string; totalAmount: number } | null;
  }>(`/owner/students/${studentId}/renew`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
