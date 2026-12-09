import type {
  OwnerBrandingCategory,
  TenantStatus,
  UpdateLibrarySettingsInput,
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
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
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

export async function fetchOwnerNotifications(): Promise<OwnerNotificationDto[]> {
  const res = await apiRequest<{ notifications: OwnerNotificationDto[] }>('/owner/notifications');
  return res.notifications;
}

export async function markOwnerNotificationRead(id: string): Promise<void> {
  await apiRequest(`/owner/notifications/${id}/read`, { method: 'PATCH' });
}
