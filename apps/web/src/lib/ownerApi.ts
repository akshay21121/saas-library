import type {
  ListNotificationsQuery,
  MembershipExpirySchedule,
  OwnerBrandingCategory,
  TenantStatus,
  UpdateLibrarySettingsInput,
  UpdateNotificationPreferencesInput,
} from '@librarypilot/shared';
import { apiRequest } from './api';

export interface OccupancyPointDto {
  label: string;
  occupied: number;
  capacity: number;
  rate: number;
}

export interface OwnerOverviewDto {
  library: {
    id: string;
    name: string;
    subdomainSlug: string;
    domainHostname: string | null;
    status: TenantStatus;
    currency: string;
    logoUrl: string | null;
  };
  theme?: {
    primaryColor: string;
    accentColor: string;
  };
  subscription: {
    planName: string;
    status: string;
    trialEndsAt: string | null;
    maxSeats: number;
    maxFloors: number;
  } | null;
  metrics: {
    totalSeats: number;
    activeSeats: number;
    activeShifts: number;
    activeBookings: number;
    occupancyPercent: number;
    activeStudents: number;
    monthlyCollections: number;
    pendingInvoicesCount: number;
    pendingAmount: number;
    monthlyExpenses: number;
    unreadNotifications: number;
  };
  setupChecklist: {
    brandingConfigured: boolean;
    shiftsConfigured: boolean;
    floorPlanDesigned: boolean;
    seatsCreated: boolean;
    websitePublished: boolean;
  };
  analytics?: {
    occupancyTrend: {
      daily: OccupancyPointDto[];
      weekly: OccupancyPointDto[];
      monthly: OccupancyPointDto[];
    };
    monthlyRevenue: Array<{
      key: string;
      label: string;
      collected: number;
      expenses: number;
    }>;
    shiftOccupancy: Array<{
      shiftId: string;
      shiftName: string;
      shortLabel: string;
      bookedCount: number;
      capacity: number;
      occupancyPercent: number;
    }>;
    paymentStatus: {
      paidCount: number;
      pendingCount: number;
      overdueCount: number;
      paidAmount: number;
      pendingAmount: number;
      overdueAmount: number;
    };
  };
  recentBookings?: Array<{
    id: string;
    studentName: string;
    seatNumber: number;
    shiftName: string;
    shortLabel: string;
    status: string;
    startDate: string;
  }>;
  recentPayments: Array<{
    id: string;
    studentName: string;
    amount: number;
    method: string;
    paidAt: string;
  }>;
  recentAdmissions: Array<{
    id: string;
    admissionNo: string;
    studentName: string;
    status: string;
    startDate: string;
  }>;
}

export interface LibrarySettingDto {
  id: string;
  tenantId: string;
  libraryDisplayName: string;
  logoUrl: string | null;
  signatureUrl: string | null;
  stampUrl: string | null;
  address: string | null;
  contactNumber: string | null;
  email: string | null;
  gstin: string | null;
  receiptHeader: string | null;
  receiptFooter: string | null;
  currency: string;
  timezone: string;
  directoryListed: boolean;
  adminDirectoryAllow: boolean;
}

export interface OwnerNotificationDto {
  id: string;
  tenantId?: string | null;
  studentId?: string | null;
  invoiceId?: string | null;
  admissionId?: string | null;
  subscriptionId?: string | null;
  category?: string;
  eventType?: string | null;
  title: string;
  body: string;
  actionPath?: string | null;
  whatsappStatus?: string | null;
  emailStatus?: string | null;
  metadata?: Record<string, unknown>;
  isRead: boolean;
  readAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface SubscriptionAlertSummaryDto {
  planName: string;
  status: string;
  expiryDate: string;
  daysRemaining: number;
  isExpired: boolean;
}

export interface OwnerNotificationsResponseDto {
  notifications: OwnerNotificationDto[];
  unreadCount: number;
  subscriptionAlert?: SubscriptionAlertSummaryDto | null;
  preferences?: {
    studentEmailNotificationsEnabled: boolean;
    membershipExpirySchedule: MembershipExpirySchedule;
    whatsappReminderMode: 'MANUAL' | 'AUTOMATIC';
    whatsappConfigured: boolean;
  } | null;
}

export interface NotificationHistoryItemDto {
  id: string;
  source: 'IN_APP' | 'EMAIL' | 'WHATSAPP';
  category: string;
  eventType: string;
  title: string;
  subjectName: string;
  recipient: string | null;
  relatedLabel: string | null;
  amount: number | null;
  dueOrExpiryDate: string | null;
  channel: 'IN_APP' | 'EMAIL' | 'WHATSAPP';
  status: string;
  failureReason: string | null;
  isRead: boolean | null;
  notificationId: string | null;
  actionPath: string | null;
  createdAt: string;
  updatedAt: string;
}

export async function fetchOwnerOverview(): Promise<OwnerOverviewDto> {
  return apiRequest<OwnerOverviewDto>('/owner/overview');
}

export async function fetchOwnerSettings(): Promise<{
  setting: LibrarySettingDto;
  domains: Array<{ id: string; hostname: string; isPrimary: boolean; isActive: boolean }>;
  customDomains: Array<{ id: string; hostname: string; verificationStatus: string; sslStatus: string }>;
}> {
  return apiRequest('/owner/settings');
}

export async function updateOwnerSettings(
  input: UpdateLibrarySettingsInput,
): Promise<{ setting: LibrarySettingDto }> {
  return apiRequest('/owner/settings', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function uploadBrandingAssetApi(
  category: OwnerBrandingCategory,
  file: File,
): Promise<{ setting: LibrarySettingDto; asset: { publicUrl: string } }> {
  const formData = new FormData();
  formData.append('file', file);
  return apiRequest(`/owner/uploads/${category}`, {
    method: 'POST',
    body: formData,
  });
}

export async function fetchOwnerNotifications(
  params: Partial<ListNotificationsQuery> = {},
): Promise<OwnerNotificationsResponseDto> {
  const qs = new URLSearchParams();
  if (params.filter) qs.set('filter', params.filter);
  if (params.limit) qs.set('limit', String(params.limit));
  const query = qs.toString();
  return apiRequest<OwnerNotificationsResponseDto>(
    `/owner/notifications${query ? `?${query}` : ''}`,
  );
}

export async function fetchOwnerNotificationHistory(
  params: Partial<ListNotificationsQuery> = {},
): Promise<{ items: NotificationHistoryItemDto[]; total: number }> {
  const qs = new URLSearchParams();
  if (params.filter) qs.set('filter', params.filter);
  if (params.limit) qs.set('limit', String(params.limit));
  const query = qs.toString();
  return apiRequest<{ items: NotificationHistoryItemDto[]; total: number }>(
    `/owner/notifications/history${query ? `?${query}` : ''}`,
  );
}

export async function markOwnerNotificationRead(id: string): Promise<void> {
  await apiRequest(`/owner/notifications/${id}/read`, { method: 'PATCH' });
}

export async function markAllOwnerNotificationsRead(): Promise<{ updated: number }> {
  return apiRequest<{ updated: number }>('/owner/notifications/read-all', { method: 'PATCH' });
}

export async function updateOwnerNotificationPreferencesApi(
  input: UpdateNotificationPreferencesInput,
): Promise<{
  preferences: {
    studentEmailNotificationsEnabled: boolean;
    membershipExpirySchedule: MembershipExpirySchedule;
  };
}> {
  return apiRequest('/owner/notifications/preferences', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}
