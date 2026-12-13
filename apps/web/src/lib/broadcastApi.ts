import type {
  BroadcastAudienceInput,
  BroadcastAudienceMode,
  BroadcastRecipientStatus,
  BroadcastStatus,
  SaveBroadcastDraftInput,
  SendBroadcastInput,
  WhatsappReminderModeValue,
} from '@librarypilot/shared';
import { apiRequest } from './api';
import type { ShiftDto } from './floorPlanApi';

export interface BroadcastRecipientDto {
  id: string;
  studentId: string | null;
  studentName: string;
  studentMobile: string;
  shiftSummary: string | null;
  renderedMessage: string;
  status: BroadcastRecipientStatus;
  wamid: string | null;
  attempts: number;
  errorMessage: string | null;
  openedAt: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
}

export interface BroadcastDto {
  id: string;
  createdByName: string;
  title: string;
  message: string;
  audienceMode: BroadcastAudienceMode;
  targetShiftIds: string[];
  targetAudienceLabel: string;
  whatsappMode: WhatsappReminderModeValue;
  status: BroadcastStatus;
  totalMatched: number;
  eligibleCount: number;
  excludedCount: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  failedCount: number;
  manualOpenedCount: number;
  publishToWebsite: boolean;
  websiteAnnouncementId: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  recipients?: BroadcastRecipientDto[];
}

export interface BroadcastWorkspaceDto {
  shifts: ShiftDto[];
  whatsappMode: WhatsappReminderModeValue;
  automaticBroadcastAuthorized: boolean;
  broadcastTemplateName: string;
  broadcastTemplateApproved: boolean;
  broadcastAutoEnabled: boolean;
  libraryName: string;
  libraryContact: string;
  websitePublished: boolean;
  activeStudentsSummary: {
    totalMatched: number;
    eligibleCount: number;
    excludedCount: number;
  };
}

export interface BroadcastPreviewDto {
  audienceMode: BroadcastAudienceMode;
  targetShiftIds: string[];
  targetAudienceLabel: string;
  whatsappMode: WhatsappReminderModeValue;
  automaticBroadcastAuthorized: boolean;
  libraryName: string;
  libraryContact: string;
  totalMatched: number;
  eligibleCount: number;
  excludedCount: number;
  exclusionBreakdown: {
    INACTIVE_STUDENT: number;
    INACTIVE_ADMISSION: number;
    EXPIRED_MEMBERSHIP: number;
    INVALID_PHONE: number;
    OPTED_OUT: number;
  };
  eligibleRecipients: Array<{
    studentId: string;
    studentName: string;
    studentMobile: string;
    normalizedMobile: string;
    shiftSummary: string;
  }>;
  excludedRecipients: Array<{
    studentId: string;
    studentName: string;
    studentMobile: string;
    reason: string;
  }>;
}

export async function fetchBroadcastWorkspaceApi(): Promise<BroadcastWorkspaceDto> {
  return apiRequest<BroadcastWorkspaceDto>('/owner/broadcasts/workspace');
}

export async function previewBroadcastAudienceApi(
  input: BroadcastAudienceInput,
): Promise<BroadcastPreviewDto> {
  return apiRequest<BroadcastPreviewDto>('/owner/broadcasts/preview', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchBroadcastsApi(params: {
  status?: BroadcastStatus;
  limit?: number;
} = {}): Promise<{ broadcasts: BroadcastDto[] }> {
  const qs = new URLSearchParams();
  if (params.status) qs.set('status', params.status);
  if (params.limit) qs.set('limit', String(params.limit));
  const query = qs.toString();
  return apiRequest<{ broadcasts: BroadcastDto[] }>(
    `/owner/broadcasts${query ? `?${query}` : ''}`,
  );
}

export async function saveBroadcastDraftApi(
  input: SaveBroadcastDraftInput,
  draftId?: string,
): Promise<{ broadcast: BroadcastDto }> {
  return apiRequest<{ broadcast: BroadcastDto }>(
    draftId ? `/owner/broadcasts/drafts/${draftId}` : '/owner/broadcasts/drafts',
    {
      method: draftId ? 'PATCH' : 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function deleteBroadcastDraftApi(draftId: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(`/owner/broadcasts/drafts/${draftId}`, {
    method: 'DELETE',
  });
}

export async function sendBroadcastApi(
  input: SendBroadcastInput,
): Promise<{ broadcast: BroadcastDto; idempotent: boolean }> {
  return apiRequest<{ broadcast: BroadcastDto; idempotent: boolean }>(
    '/owner/broadcasts/send',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function markBroadcastRecipientOpenedApi(
  broadcastId: string,
  recipientId: string,
): Promise<{ recipient: BroadcastRecipientDto; broadcast: BroadcastDto }> {
  return apiRequest<{ recipient: BroadcastRecipientDto; broadcast: BroadcastDto }>(
    `/owner/broadcasts/${broadcastId}/recipients/${recipientId}/manual-opened`,
    { method: 'POST' },
  );
}

export async function retryBroadcastApi(
  broadcastId: string,
): Promise<{ broadcast: BroadcastDto; retriedCount: number }> {
  return apiRequest<{ broadcast: BroadcastDto; retriedCount: number }>(
    `/owner/broadcasts/${broadcastId}/retry`,
    { method: 'POST' },
  );
}

export async function cancelBroadcastApi(
  broadcastId: string,
): Promise<{ broadcast: BroadcastDto }> {
  return apiRequest<{ broadcast: BroadcastDto }>(
    `/owner/broadcasts/${broadcastId}/cancel`,
    { method: 'POST' },
  );
}
