import type {
  AdminUpdateLibraryWhatsappInput,
  AuthUser,
  CreateLibraryInput,
  TenantStatus,
  UpdateLibraryInput,
  WhatsappMetaTemplateStatus,
  WhatsappReminderModeValue,
  WhatsappReminderSchedule,
} from '@librarypilot/shared';
import { apiRequest } from './api';

export interface SubscriptionPlanDto {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  monthlyPrice: string;
  yearlyPrice: string;
  currency: string;
  maxSeats: number;
  maxFloors: number;
}

export interface LibraryListItemDto {
  id: string;
  name: string;
  subdomainSlug: string;
  domainHostname: string;
  ownerName: string;
  ownerEmail: string;
  ownerMobile: string;
  address: string | null;
  country: string;
  state: string | null;
  city: string | null;
  postalCode: string | null;
  status: TenantStatus;
  registrationDate: string;
  ownerActivated: boolean;
  subscription: {
    id: string;
    status: string;
    trialDays: number;
    trialEndsAt: string | null;
    planId: string;
    planName: string;
  } | null;
  latestEmailLog: {
    id: string;
    status: 'QUEUED' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
    errorMessage: string | null;
    sentAt: string | null;
    createdAt: string;
  } | null;
  whatsappConfig?: {
    whatsappReminderMode: WhatsappReminderModeValue;
    whatsappManualNumber: string;
    whatsappEnabled: boolean;
    whatsappPhoneId: string;
    whatsappTemplateName: string;
    whatsappTemplateApproved?: boolean;
    whatsappCustomMessage?: string;
    whatsappPendingMetaTemplateName?: string;
    whatsappMetaTemplateStatus?: WhatsappMetaTemplateStatus;
    whatsappSchedule: WhatsappReminderSchedule;
    whatsappWelcomeEnabled?: boolean;
    whatsappWelcomeAutoEnabled?: boolean;
    whatsappWelcomeTemplateName?: string;
    whatsappWelcomeTemplateApproved?: boolean;
    whatsappReceiptEnabled?: boolean;
    whatsappReceiptAutoEnabled?: boolean;
    whatsappReceiptTemplateName?: string;
    whatsappReceiptTemplateApproved?: boolean;
    whatsappBroadcastAutoEnabled?: boolean;
    whatsappBroadcastTemplateName?: string;
    whatsappBroadcastTemplateApproved?: boolean;
  };
}

export interface AdminOverviewDto {
  totalLibraries: number;
  activeLibraries: number;
  trialLibraries: number;
  suspendedLibraries: number;
  estimatedMrr: number;
  failedEmails: number;
  recentLibraries: Array<{
    id: string;
    name: string;
    subdomainSlug: string;
    status: TenantStatus;
    city: string | null;
    createdAt: string;
  }>;
}

export interface EmailDeliveryDto {
  logId: string;
  status: 'SENT' | 'FAILED';
  errorMessage: string | null;
}

export async function fetchAdminOverview(): Promise<AdminOverviewDto> {
  return apiRequest<AdminOverviewDto>('/admin/overview');
}

export async function fetchSubscriptionPlans(): Promise<SubscriptionPlanDto[]> {
  const res = await apiRequest<{ plans: SubscriptionPlanDto[] }>('/admin/plans');
  return res.plans;
}

export async function checkSlugApi(slug: string): Promise<{
  available: boolean;
  slug: string;
  hostname?: string;
  reason?: string;
}> {
  return apiRequest(`/admin/libraries/check-slug?slug=${encodeURIComponent(slug)}`);
}

export async function fetchLibrariesApi(params: {
  search?: string;
  status?: TenantStatus | '';
}): Promise<{ items: LibraryListItemDto[]; total: number }> {
  const query = new URLSearchParams();
  if (params.search) query.set('search', params.search);
  if (params.status) query.set('status', params.status);
  const qs = query.toString();
  return apiRequest(`/admin/libraries${qs ? `?${qs}` : ''}`);
}

export async function createLibraryApi(input: CreateLibraryInput): Promise<{
  library: {
    id: string;
    name: string;
    subdomainSlug: string;
    domainHostname: string;
    ownerEmail: string;
    status: string;
  };
  emailDelivery: EmailDeliveryDto;
}> {
  return apiRequest('/admin/libraries', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateLibraryApi(id: string, input: UpdateLibraryInput) {
  return apiRequest(`/admin/libraries/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function updateLibraryStatusApi(
  id: string,
  status: TenantStatus,
  suspensionReason?: string,
) {
  return apiRequest(`/admin/libraries/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status, suspensionReason }),
  });
}

export async function updateLibraryWhatsappApi(
  id: string,
  input: AdminUpdateLibraryWhatsappInput,
) {
  return apiRequest<{
    whatsappConfig: NonNullable<LibraryListItemDto['whatsappConfig']>;
  }>(`/admin/libraries/${id}/whatsapp`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function resendLibraryInviteApi(id: string): Promise<{
  emailDelivery: EmailDeliveryDto;
}> {
  return apiRequest(`/admin/libraries/${id}/resend-invite`, {
    method: 'POST',
  });
}

export async function startInspectionApi(tenantId: string): Promise<{
  accessToken: string;
  user: AuthUser;
}> {
  return apiRequest('/auth/inspection/start', {
    method: 'POST',
    body: JSON.stringify({ tenantId }),
  });
}

export interface AdminNotificationDto {
  id: string;
  category?: string;
  eventType?: string | null;
  title: string;
  body: string;
  actionPath?: string | null;
  emailStatus?: string | null;
  metadata?: Record<string, unknown>;
  isRead: boolean;
  createdAt: string;
}

export async function fetchAdminNotifications(filter = 'all'): Promise<{
  notifications: AdminNotificationDto[];
  unreadCount: number;
}> {
  return apiRequest(`/admin/notifications?filter=${encodeURIComponent(filter)}`);
}

export async function markAdminNotificationRead(id: string): Promise<void> {
  await apiRequest(`/admin/notifications/${id}/read`, { method: 'PATCH' });
}

export async function markAllAdminNotificationsRead(): Promise<{ updated: number }> {
  return apiRequest('/admin/notifications/read-all', { method: 'PATCH' });
}

export async function runScheduledNotificationsApi(): Promise<{
  whatsappSummary: unknown;
  notificationSummary: unknown;
}> {
  return apiRequest('/admin/notifications/run-scheduled', { method: 'POST' });
}
