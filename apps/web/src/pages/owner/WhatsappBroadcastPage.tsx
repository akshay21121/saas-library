import {
  DEFAULT_WHATSAPP_BROADCAST_MESSAGE,
  DEFAULT_WHATSAPP_BROADCAST_TITLE,
  MAX_BROADCAST_MESSAGE_LENGTH,
  MAX_BROADCAST_TITLE_LENGTH,
  WHATSAPP_BROADCAST_PLACEHOLDERS,
  renderWhatsappBroadcastMessage,
  validateWhatsappBroadcastMessage,
  type BroadcastAudienceMode,
  type BroadcastStatus,
} from '@librarypilot/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  Eye,
  FileEdit,
  Globe,
  History,
  Megaphone,
  MessageCircle,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { OwnerPageHeader } from '@/components/owner/OwnerPageHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError } from '@/lib/api';
import {
  cancelBroadcastApi,
  deleteBroadcastDraftApi,
  fetchBroadcastWorkspaceApi,
  fetchBroadcastsApi,
  markBroadcastRecipientOpenedApi,
  previewBroadcastAudienceApi,
  retryBroadcastApi,
  saveBroadcastDraftApi,
  sendBroadcastApi,
  type BroadcastDto,
  type BroadcastRecipientDto,
} from '@/lib/broadcastApi';
import { formatPhoneForWhatsApp } from '@/lib/whatsappReminder';
import { useAuthStore } from '@/store/authStore';

function getErrorMsg(err: unknown, fallback: string): string {
  if (err instanceof ApiClientError) return err.message;
  if (err instanceof Error) return err.message;
  return fallback;
}

function buildBroadcastWaUrl(mobile: string, message: string): string {
  const phone = formatPhoneForWhatsApp(mobile, 'INR');
  const encoded = encodeURIComponent(message);
  return phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

function formatStatusBadge(status: string): {
  label: string;
  variant: 'default' | 'secondary' | 'outline' | 'success' | 'warning';
} {
  switch (status) {
    case 'COMPLETED':
    case 'DELIVERED':
    case 'READ':
    case 'SENT':
      return { label: status.replace('_', ' '), variant: 'success' };
    case 'PARTIALLY_FAILED':
    case 'FAILED':
      return { label: status.replace('_', ' '), variant: 'warning' };
    case 'MANUALLY_OPENED':
    case 'IN_PROGRESS':
      return { label: status === 'MANUALLY_OPENED' ? 'Manually Opened' : 'In Progress', variant: 'default' };
    case 'CANCELLED':
    case 'SKIPPED':
      return { label: status.replace('_', ' '), variant: 'secondary' };
    default:
      return { label: status.replace('_', ' '), variant: 'outline' };
  }
}

export function WhatsappBroadcastPage() {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const isReadOnly = user?.inspection?.readOnly === true;
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [activeTab, setActiveTab] = useState<'create' | 'history' | 'drafts'>('create');
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);

  // Composer state
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [audienceMode, setAudienceMode] = useState<BroadcastAudienceMode>('ALL_ACTIVE');
  const [selectedShiftIds, setSelectedShiftIds] = useState<string[]>([]);
  const [title, setTitle] = useState<string>(DEFAULT_WHATSAPP_BROADCAST_TITLE);
  const [message, setMessage] = useState<string>(DEFAULT_WHATSAPP_BROADCAST_MESSAGE);
  const [publishToWebsite, setPublishToWebsite] = useState<boolean>(false);
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [activeManualBroadcastId, setActiveManualBroadcastId] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState<BroadcastStatus | ''>('');
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);

  const [sendIdempotencyKey, setSendIdempotencyKey] = useState<string>(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `bc-${crypto.randomUUID()}`
      : `bc-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );

  const workspaceQuery = useQuery({
    queryKey: ['owner-broadcast-workspace'],
    queryFn: fetchBroadcastWorkspaceApi,
  });

  const canPreviewAudience =
    audienceMode !== 'SELECTED_SHIFTS' || selectedShiftIds.length > 0;

  const previewQuery = useQuery({
    queryKey: ['owner-broadcast-preview', audienceMode, selectedShiftIds.join(',')],
    queryFn: () =>
      previewBroadcastAudienceApi({
        audienceMode,
        targetShiftIds: audienceMode === 'SELECTED_SHIFTS' ? selectedShiftIds : [],
      }),
    enabled: canPreviewAudience,
  });

  const broadcastsQuery = useQuery({
    queryKey: ['owner-broadcasts'],
    queryFn: () => fetchBroadcastsApi({ limit: 100 }),
  });

  const shifts = workspaceQuery.data?.shifts ?? [];
  const whatsappMode = workspaceQuery.data?.whatsappMode ?? 'MANUAL';
  const automaticAuthorized = Boolean(workspaceQuery.data?.automaticBroadcastAuthorized);
  const libraryName = workspaceQuery.data?.libraryName ?? user?.tenantName ?? 'Study Library';
  const libraryContact = workspaceQuery.data?.libraryContact ?? '';
  const preview = previewQuery.data;

  const allBroadcasts = broadcastsQuery.data?.broadcasts ?? [];
  const draftBroadcasts = useMemo(
    () => allBroadcasts.filter((b) => b.status === 'DRAFT'),
    [allBroadcasts],
  );
  const historyBroadcasts = useMemo(
    () =>
      allBroadcasts.filter((b) => {
        if (b.status === 'DRAFT') return false;
        if (historyFilter && b.status !== historyFilter) return false;
        return true;
      }),
    [allBroadcasts, historyFilter],
  );

  const activeManualBroadcast: BroadcastDto | null = useMemo(
    () =>
      activeManualBroadcastId
        ? allBroadcasts.find((b) => b.id === activeManualBroadcastId) ?? null
        : null,
    [allBroadcasts, activeManualBroadcastId],
  );

  useEffect(() => {
    setSendIdempotencyKey(
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `bc-${crypto.randomUUID()}`
        : `bc-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
  }, [audienceMode, selectedShiftIds, title, message, editingDraftId]);

  function invalidateBroadcastQueries() {
    void queryClient.invalidateQueries({ queryKey: ['owner-broadcasts'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-broadcast-preview'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-broadcast-workspace'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-notifications'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-notifications-drawer'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-website'] });
  }

  const saveDraftMutation = useMutation({
    mutationFn: () =>
      saveBroadcastDraftApi(
        {
          title: title.trim(),
          message: message.trim(),
          audienceMode,
          targetShiftIds: audienceMode === 'SELECTED_SHIFTS' ? selectedShiftIds : [],
          publishToWebsite,
        },
        editingDraftId ?? undefined,
      ),
    onSuccess: (res) => {
      setEditingDraftId(res.broadcast.id);
      setFeedbackError(null);
      setFeedbackSuccess(`Draft "${res.broadcast.title}" saved.`);
      invalidateBroadcastQueries();
    },
    onError: (err) => setFeedbackError(getErrorMsg(err, 'Failed to save draft')),
  });

  const deleteDraftMutation = useMutation({
    mutationFn: (draftId: string) => deleteBroadcastDraftApi(draftId),
    onSuccess: (_, draftId) => {
      if (editingDraftId === draftId) setEditingDraftId(null);
      setFeedbackError(null);
      setFeedbackSuccess('Draft deleted.');
      invalidateBroadcastQueries();
    },
    onError: (err) => setFeedbackError(getErrorMsg(err, 'Failed to delete draft')),
  });

  const sendBroadcastMutation = useMutation({
    mutationFn: () =>
      sendBroadcastApi({
        draftId: editingDraftId ?? undefined,
        title: title.trim(),
        message: message.trim(),
        audienceMode,
        targetShiftIds: audienceMode === 'SELECTED_SHIFTS' ? selectedShiftIds : [],
        publishToWebsite,
        confirmed: true,
        idempotencyKey: sendIdempotencyKey,
      }),
    onSuccess: (res) => {
      setConfirmOpen(false);
      setEditingDraftId(null);
      setFeedbackError(null);
      invalidateBroadcastQueries();
      if (res.broadcast.whatsappMode === 'MANUAL') {
        setActiveManualBroadcastId(res.broadcast.id);
        setFeedbackSuccess(
          `Broadcast "${res.broadcast.title}" ready for Manual WhatsApp sending (${res.broadcast.eligibleCount} recipients).`,
        );
      } else {
        setFeedbackSuccess(
          `Broadcast "${res.broadcast.title}" queued via Meta Cloud API (${res.broadcast.eligibleCount} recipients).`,
        );
        setActiveTab('history');
        setExpandedHistoryId(res.broadcast.id);
      }
    },
    onError: (err) => {
      setConfirmOpen(false);
      setFeedbackError(getErrorMsg(err, 'Failed to launch broadcast'));
    },
  });

  const manualOpenMutation = useMutation({
    mutationFn: ({ broadcastId, recipientId }: { broadcastId: string; recipientId: string }) =>
      markBroadcastRecipientOpenedApi(broadcastId, recipientId),
    onSuccess: () => {
      invalidateBroadcastQueries();
    },
  });

  const retryMutation = useMutation({
    mutationFn: (broadcastId: string) => retryBroadcastApi(broadcastId),
    onSuccess: (res) => {
      setFeedbackError(null);
      setFeedbackSuccess(`Re-queued ${res.retriedCount} failed recipient(s).`);
      invalidateBroadcastQueries();
    },
    onError: (err) => setFeedbackError(getErrorMsg(err, 'Failed to retry recipients')),
  });

  const cancelMutation = useMutation({
    mutationFn: (broadcastId: string) => cancelBroadcastApi(broadcastId),
    onSuccess: () => {
      setFeedbackError(null);
      setFeedbackSuccess('Broadcast cancelled.');
      invalidateBroadcastQueries();
    },
    onError: (err) => setFeedbackError(getErrorMsg(err, 'Failed to cancel broadcast')),
  });

  const messageValidation = validateWhatsappBroadcastMessage(message);
  const titleValid =
    title.trim().length >= 2 && title.trim().length <= MAX_BROADCAST_TITLE_LENGTH;
  const canLaunch =
    !isReadOnly &&
    titleValid &&
    messageValidation.valid &&
    canPreviewAudience &&
    (preview?.eligibleCount ?? 0) > 0 &&
    (whatsappMode === 'MANUAL' || automaticAuthorized);

  const samplePreview = renderWhatsappBroadcastMessage(message, {
    studentName: 'Rahul Sharma',
    libraryName,
    libraryContact: libraryContact || '+91 9876543210',
  });

  function insertPlaceholder(token: string) {
    const el = textareaRef.current;
    if (!el) {
      setMessage((prev) => `${prev}${prev.endsWith(' ') || prev === '' ? '' : ' '}${token}`);
      return;
    }
    const start = el.selectionStart ?? message.length;
    const end = el.selectionEnd ?? message.length;
    const next = `${message.slice(0, start)}${token}${message.slice(end)}`;
    setMessage(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const cursor = start + token.length;
      el.setSelectionRange(cursor, cursor);
    });
  }

  function toggleShiftSelection(shiftId: string) {
    setSelectedShiftIds((prev) =>
      prev.includes(shiftId) ? prev.filter((id) => id !== shiftId) : [...prev, shiftId],
    );
  }

  function loadDraftIntoComposer(draft: BroadcastDto, openConfirmImmediately = false) {
    setEditingDraftId(draft.id);
    setTitle(draft.title);
    setMessage(draft.message);
    setAudienceMode(draft.audienceMode);
    setSelectedShiftIds(draft.targetShiftIds ?? []);
    setPublishToWebsite(Boolean(draft.publishToWebsite));
    setActiveTab('create');
    setFeedbackError(null);
    if (openConfirmImmediately) {
      setConfirmOpen(true);
    }
  }

  function renderRecipientList(broadcast: BroadcastDto) {
    const recipients: BroadcastRecipientDto[] = broadcast.recipients ?? [];
    if (recipients.length === 0) {
      return (
        <p className="px-4 py-4 text-xs text-muted-foreground">
          No recipient records stored for this broadcast.
        </p>
      );
    }

    const total = recipients.length;
    const openedOrSent =
      broadcast.whatsappMode === 'MANUAL'
        ? recipients.filter((r) => r.status === 'MANUALLY_OPENED').length
        : recipients.filter((r) => ['SENT', 'DELIVERED', 'READ'].includes(r.status)).length;
    const pct = total > 0 ? Math.round((openedOrSent / total) * 100) : 0;

    return (
      <div className="space-y-3 border-t bg-slate-50/70 p-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-800">
              {broadcast.whatsappMode === 'MANUAL'
                ? `Manual Dispatch Progress: ${openedOrSent} / ${total} opened (${pct}%)`
                : `Cloud API Progress: ${openedOrSent} / ${total} sent (${pct}%) • Delivered: ${broadcast.deliveredCount} • Read: ${broadcast.readCount} • Failed: ${broadcast.failedCount}`}
            </span>
            {broadcast.whatsappMode === 'MANUAL' && (
              <span className="text-[11px] text-muted-foreground">
                Opened links are logged as Manually Opened, not Delivered.
              </span>
            )}
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-gradient-to-r from-blue-600 to-orange-500 transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        <div className="max-h-80 overflow-x-auto overflow-y-auto rounded-lg border bg-white">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 border-b bg-slate-50 text-[11px] uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Student</th>
                <th className="px-3 py-2">Shift(s)</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {recipients.map((rec) => {
                const badge = formatStatusBadge(rec.status);
                const waUrl = buildBroadcastWaUrl(rec.studentMobile, rec.renderedMessage);
                return (
                  <tr key={rec.id} className="hover:bg-slate-50/60">
                    <td className="px-3 py-2">
                      <p className="font-medium text-slate-900">{rec.studentName}</p>
                      <p className="text-[11px] text-muted-foreground">{rec.studentMobile}</p>
                    </td>
                    <td className="px-3 py-2 text-slate-700">{rec.shiftSummary || 'Active'}</td>
                    <td className="px-3 py-2">
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                      {rec.errorMessage && (
                        <p className="mt-0.5 text-[11px] text-rose-600">{rec.errorMessage}</p>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {broadcast.whatsappMode === 'MANUAL' &&
                      broadcast.status !== 'CANCELLED' &&
                      !isReadOnly ? (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() =>
                            manualOpenMutation.mutate({
                              broadcastId: broadcast.id,
                              recipientId: rec.id,
                            })
                          }
                        >
                          <Button
                            type="button"
                            size="sm"
                            variant={rec.status === 'MANUALLY_OPENED' ? 'outline' : 'default'}
                            className={
                              rec.status === 'MANUALLY_OPENED'
                                ? 'h-7 gap-1 px-2.5 text-[11px]'
                                : 'h-7 gap-1 bg-emerald-600 px-2.5 text-[11px] text-white hover:bg-emerald-700'
                            }
                          >
                            <MessageCircle className="h-3 w-3" />
                            {rec.status === 'MANUALLY_OPENED' ? 'Re-open WhatsApp' : 'Open WhatsApp'}
                            <ExternalLink className="h-3 w-3 opacity-80" />
                          </Button>
                        </a>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">
                          {rec.wamid ? `ID: ${rec.wamid.slice(0, 14)}…` : '—'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Tabs */}
      <OwnerPageHeader
        title="WhatsApp Broadcast & Announcements"
        description="Send important library notices to all active students or selected shift groups cleanly."
        icon={<Megaphone className="h-5 w-5" />}
        actions={
          <div
            role="tablist"
            aria-label="Broadcast sections"
            className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200/90 bg-slate-100/80 p-1"
          >
            <Button
              type="button"
              size="sm"
              role="tab"
              aria-selected={activeTab === 'create'}
              variant={activeTab === 'create' ? 'default' : 'ghost'}
              onClick={() => setActiveTab('create')}
              className={activeTab === 'create' ? 'rounded-lg font-semibold shadow-sm' : 'rounded-lg text-slate-600 hover:bg-white'}
            >
              <Megaphone className="mr-1.5 h-4 w-4" />
              Create Broadcast
            </Button>
            <Button
              type="button"
              size="sm"
              role="tab"
              aria-selected={activeTab === 'history'}
              variant={activeTab === 'history' ? 'default' : 'ghost'}
              onClick={() => setActiveTab('history')}
              className={activeTab === 'history' ? 'rounded-lg font-semibold shadow-sm' : 'rounded-lg text-slate-600 hover:bg-white'}
            >
              <History className="mr-1.5 h-4 w-4" />
              Broadcast History ({historyBroadcasts.length})
            </Button>
            <Button
              type="button"
              size="sm"
              role="tab"
              aria-selected={activeTab === 'drafts'}
              variant={activeTab === 'drafts' ? 'default' : 'ghost'}
              onClick={() => setActiveTab('drafts')}
              className={activeTab === 'drafts' ? 'rounded-lg font-semibold shadow-sm' : 'rounded-lg text-slate-600 hover:bg-white'}
            >
            <FileEdit className="mr-1.5 h-4 w-4" />
            Saved Drafts ({draftBroadcasts.length})
          </Button>
        </div>
        }
      />

      {/* Mode Indicator Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-gradient-to-r from-blue-50/80 via-white to-orange-50/80 px-4 py-3 text-xs shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-blue-700" />
          <span className="font-semibold text-slate-900">Super Admin Delivery Mode:</span>
          <Badge variant={whatsappMode === 'AUTOMATIC' ? 'success' : 'outline'}>
            {whatsappMode === 'AUTOMATIC' ? 'Automatic Cloud API Mode' : 'Manual WhatsApp Mode'}
          </Badge>
          {whatsappMode === 'AUTOMATIC' && !automaticAuthorized && (
            <Badge variant="warning">Automatic Broadcast Not Authorized by Super Admin</Badge>
          )}
        </div>
        <span className="text-muted-foreground">
          Delivery mode, Cloud API credentials &amp; template approvals are controlled by Super
          Admin.
        </span>
      </div>

      {feedbackError && (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {feedbackError}
        </div>
      )}
      {feedbackSuccess && (
        <div
          role="status"
          className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700"
        >
          {feedbackSuccess}
        </div>
      )}

      {/* TAB 1: CREATE BROADCAST */}
      {activeTab === 'create' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
            {/* Step 1: Audience Selection */}
            <Card className="border-blue-200/80">
              <CardHeader className="border-b border-blue-100 bg-blue-50/40 pb-3">
                <CardTitle className="flex items-center gap-2 text-base text-blue-950">
                  <Users className="h-4 w-4 text-blue-700" />
                  1. Choose Audience
                </CardTitle>
                <CardDescription>
                  Target all active students, Full-Day members, or single/multiple shifts. Multi-shift
                  students are deduplicated automatically.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 pt-4">
                <div className="grid gap-2">
                  <button
                    type="button"
                    onClick={() => setAudienceMode('ALL_ACTIVE')}
                    className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-xs transition ${
                      audienceMode === 'ALL_ACTIVE'
                        ? 'border-blue-600 bg-blue-50/80 font-semibold text-blue-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>All Active Students</span>
                    <Badge variant={audienceMode === 'ALL_ACTIVE' ? 'default' : 'outline'}>
                      All Eligible
                    </Badge>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAudienceMode('FULL_DAY')}
                    className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-xs transition ${
                      audienceMode === 'FULL_DAY'
                        ? 'border-blue-600 bg-blue-50/80 font-semibold text-blue-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>Full-Day Students</span>
                    <Badge variant={audienceMode === 'FULL_DAY' ? 'default' : 'outline'}>
                      Full Day
                    </Badge>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAudienceMode('SELECTED_SHIFTS')}
                    className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-xs transition ${
                      audienceMode === 'SELECTED_SHIFTS'
                        ? 'border-blue-600 bg-blue-50/80 font-semibold text-blue-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>Select Specific Shifts (Single or Multiple)</span>
                    <Badge variant={audienceMode === 'SELECTED_SHIFTS' ? 'default' : 'outline'}>
                      {selectedShiftIds.length} Selected
                    </Badge>
                  </button>
                </div>

                {audienceMode === 'SELECTED_SHIFTS' && (
                  <div className="space-y-2 rounded-lg border bg-slate-50/80 p-3">
                    <p className="text-xs font-semibold text-slate-800">
                      Available Library Shifts ({shifts.length})
                    </p>
                    {shifts.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No active shifts configured yet.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {shifts.map((shift) => {
                          const checked = selectedShiftIds.includes(shift.id);
                          return (
                            <label
                              key={shift.id}
                              className={`flex cursor-pointer items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs ${
                                checked
                                  ? 'border-orange-300 bg-orange-50/70 font-medium text-orange-950'
                                  : 'border-slate-200 bg-white text-slate-700'
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleShiftSelection(shift.id)}
                                />
                                <span>
                                  {shift.name} ({shift.shortLabel})
                                </span>
                                {shift.isOvernight && <Badge variant="outline">Overnight</Badge>}
                              </div>
                              <span className="text-[11px] text-muted-foreground">
                                {shift.startTime} – {shift.endTime}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Recipient Count Summary */}
                <div className="space-y-2 rounded-xl border border-orange-200 bg-orange-50/50 p-3.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-orange-950">Live Recipient Summary</span>
                    {previewQuery.isFetching && (
                      <span className="text-[11px] text-muted-foreground">Calculating...</span>
                    )}
                  </div>
                  {!canPreviewAudience ? (
                    <p className="text-amber-800">
                      Select one or more shifts above to count eligible recipients.
                    </p>
                  ) : preview ? (
                    <>
                      <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                        <div className="rounded-lg border bg-white p-2">
                          <p className="text-[11px] text-muted-foreground">Matched</p>
                          <p className="text-base font-bold text-slate-900">
                            {preview.totalMatched}
                          </p>
                        </div>
                        <div className="rounded-lg border border-emerald-200 bg-white p-2">
                          <p className="text-[11px] text-emerald-700">Eligible</p>
                          <p className="text-base font-bold text-emerald-700">
                            {preview.eligibleCount}
                          </p>
                        </div>
                        <div className="rounded-lg border border-rose-200 bg-white p-2">
                          <p className="text-[11px] text-rose-700">Excluded</p>
                          <p className="text-base font-bold text-rose-700">
                            {preview.excludedCount}
                          </p>
                        </div>
                      </div>
                      {preview.excludedCount > 0 && (
                        <p className="text-[11px] text-slate-600">
                          Excluded: {preview.exclusionBreakdown.INACTIVE_STUDENT} inactive,{' '}
                          {preview.exclusionBreakdown.EXPIRED_MEMBERSHIP} expired,{' '}
                          {preview.exclusionBreakdown.INACTIVE_ADMISSION} inactive admission,{' '}
                          {preview.exclusionBreakdown.OPTED_OUT} opted out,{' '}
                          {preview.exclusionBreakdown.INVALID_PHONE} invalid phone.
                        </p>
                      )}
                    </>
                  ) : null}
                </div>
              </CardContent>
            </Card>

            {/* Step 2: Message Composer */}
            <Card className="border-orange-200/80">
              <CardHeader className="border-b border-orange-100 bg-orange-50/40 pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base text-slate-900">
                      <Send className="h-4 w-4 text-orange-600" />
                      2. Compose Announcement
                    </CardTitle>
                    <CardDescription>
                      Write plain-text announcements in English or Hindi. Student names personalize
                      automatically.
                    </CardDescription>
                  </div>
                  {editingDraftId && (
                    <Badge variant="secondary">Editing Draft</Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-4 pt-4">
                <div className="space-y-1.5">
                  <Label htmlFor="broadcast-title">Announcement Title *</Label>
                  <Input
                    id="broadcast-title"
                    maxLength={MAX_BROADCAST_TITLE_LENGTH}
                    disabled={isReadOnly}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Emergency Library Closure / कल पुस्तकालय बंद रहेगा"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-slate-700">
                    Insert Placeholders (Click to insert)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {WHATSAPP_BROADCAST_PLACEHOLDERS.map((token) => (
                      <Button
                        key={token}
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isReadOnly}
                        onClick={() => insertPlaceholder(token)}
                        className="h-7 border-blue-200 px-2 font-mono text-[11px] hover:border-orange-300 hover:bg-orange-50"
                      >
                        {token}
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="broadcast-message">
                      Announcement Message (English / Hindi)
                    </Label>
                    <span className="text-[11px] text-muted-foreground">
                      {message.length} / {MAX_BROADCAST_MESSAGE_LENGTH}
                    </span>
                  </div>
                  <textarea
                    ref={textareaRef}
                    id="broadcast-message"
                    rows={7}
                    maxLength={MAX_BROADCAST_MESSAGE_LENGTH}
                    disabled={isReadOnly}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                  />
                  {!messageValidation.valid && (
                    <p role="alert" className="text-xs font-medium text-destructive">
                      {messageValidation.error}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <Eye className="h-3.5 w-3.5 text-blue-700" />
                    Live Preview (Sample Recipient: Rahul Sharma)
                  </div>
                  <div
                    aria-label="Broadcast message live preview"
                    className="whitespace-pre-wrap rounded-lg border border-blue-200 bg-blue-50/40 p-3 text-xs leading-relaxed text-slate-800"
                  >
                    {samplePreview}
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={publishToWebsite}
                    disabled={isReadOnly}
                    onChange={(e) => setPublishToWebsite(e.target.checked)}
                  />
                  <Globe className="h-3.5 w-3.5 text-blue-700" />
                  <span>Also Publish on Website (Notice Board)</span>
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      isReadOnly ||
                      !titleValid ||
                      !messageValidation.valid ||
                      !canPreviewAudience ||
                      saveDraftMutation.isPending
                    }
                    onClick={() => saveDraftMutation.mutate()}
                  >
                    <Save className="mr-1.5 h-3.5 w-3.5" />
                    {saveDraftMutation.isPending ? 'Saving...' : 'Save Draft'}
                  </Button>

                  <Button
                    type="button"
                    disabled={!canLaunch || sendBroadcastMutation.isPending}
                    onClick={() => setConfirmOpen(true)}
                    className="gap-1.5"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Review &amp; Send Broadcast ({preview?.eligibleCount ?? 0})
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Active Manual Broadcast Queue */}
          {activeManualBroadcast && (
            <Card className="border-emerald-300 shadow-xs">
              <CardHeader className="flex flex-wrap items-center justify-between gap-2 bg-emerald-50/60 pb-3">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base text-emerald-950">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Manual WhatsApp Dispatch Queue: {activeManualBroadcast.title}
                  </CardTitle>
                  <CardDescription>
                    Click <strong>Open WhatsApp</strong> beside each student to launch WhatsApp with
                    their personalized message and send manually.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setActiveManualBroadcastId(null)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </CardHeader>
              <CardContent className="p-0">{renderRecipientList(activeManualBroadcast)}</CardContent>
            </Card>
          )}
        </div>
      )}

      {/* TAB 2: BROADCAST HISTORY */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['', 'All'],
                  ['PENDING', 'Pending'],
                  ['IN_PROGRESS', 'In Progress'],
                  ['COMPLETED', 'Completed'],
                  ['PARTIALLY_FAILED', 'Partially Failed'],
                  ['FAILED', 'Failed'],
                  ['CANCELLED', 'Cancelled'],
                ] as const
              ).map(([val, label]) => (
                <Button
                  key={label}
                  type="button"
                  size="sm"
                  variant={historyFilter === val ? 'default' : 'outline'}
                  onClick={() => setHistoryFilter(val)}
                >
                  {label}
                </Button>
              ))}
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void broadcastsQuery.refetch()}
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              Refresh
            </Button>
          </div>

          {historyBroadcasts.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                No WhatsApp broadcasts match this filter yet.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {historyBroadcasts.map((bc) => {
                const badge = formatStatusBadge(bc.status);
                const isExpanded = expandedHistoryId === bc.id;
                return (
                  <Card key={bc.id} className="overflow-hidden">
                    <CardContent className="space-y-3 pt-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-semibold text-slate-900">{bc.title}</h3>
                            <Badge variant={badge.variant}>{badge.label}</Badge>
                            <Badge variant="outline">{bc.whatsappMode}</Badge>
                            {bc.websiteAnnouncementId && (
                              <Badge variant="secondary">Published on Website</Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Audience: <strong>{bc.targetAudienceLabel}</strong> • Eligible:{' '}
                            {bc.eligibleCount} • Excluded: {bc.excludedCount} • Created:{' '}
                            {new Date(bc.createdAt).toLocaleString()}
                          </p>
                          <p className="text-xs text-slate-700">
                            {bc.whatsappMode === 'MANUAL'
                              ? `Manually Opened: ${bc.manualOpenedCount} / ${bc.eligibleCount}`
                              : `Sent: ${bc.sentCount} • Delivered: ${bc.deliveredCount} • Read: ${bc.readCount} • Failed: ${bc.failedCount}`}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setExpandedHistoryId(isExpanded ? null : bc.id)
                            }
                          >
                            <Eye className="mr-1.5 h-3.5 w-3.5" />
                            {isExpanded ? 'Hide Recipients' : 'View Recipients'}
                          </Button>
                          {bc.whatsappMode === 'AUTOMATIC' &&
                            bc.failedCount > 0 &&
                            bc.status !== 'CANCELLED' &&
                            !isReadOnly && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={retryMutation.isPending}
                                onClick={() => retryMutation.mutate(bc.id)}
                              >
                                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                                Retry Failed
                              </Button>
                            )}
                          {(bc.status === 'PENDING' || bc.status === 'IN_PROGRESS') &&
                            !isReadOnly && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={cancelMutation.isPending}
                                onClick={() => cancelMutation.mutate(bc.id)}
                              >
                                <XCircle className="mr-1.5 h-3.5 w-3.5 text-rose-600" />
                                Cancel
                              </Button>
                            )}
                        </div>
                      </div>
                    </CardContent>
                    {isExpanded && renderRecipientList(bc)}
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SAVED DRAFTS */}
      {activeTab === 'drafts' && (
        <div className="space-y-3">
          {draftBroadcasts.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                No saved announcement drafts yet. Save a draft from Create Broadcast.
              </CardContent>
            </Card>
          ) : (
            draftBroadcasts.map((draft) => (
              <Card key={draft.id}>
                <CardContent className="flex flex-wrap items-start justify-between gap-4 pt-5">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-slate-900">{draft.title}</h3>
                      <Badge variant="outline">DRAFT</Badge>
                      <Badge variant="secondary">{draft.targetAudienceLabel}</Badge>
                      {draft.publishToWebsite && (
                        <Badge variant="outline">Website Notice Enabled</Badge>
                      )}
                    </div>
                    <p className="line-clamp-2 text-xs text-slate-600">{draft.message}</p>
                    <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Clock className="h-3 w-3" />
                      Updated {new Date(draft.updatedAt).toLocaleString()} • Eligible snapshot:{' '}
                      {draft.eligibleCount}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isReadOnly}
                      onClick={() => loadDraftIntoComposer(draft, false)}
                    >
                      <Edit3 className="mr-1.5 h-3.5 w-3.5" />
                      Edit Draft
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={isReadOnly}
                      onClick={() => loadDraftIntoComposer(draft, true)}
                    >
                      <Send className="mr-1.5 h-3.5 w-3.5" />
                      Review &amp; Send
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Delete draft ${draft.title}`}
                      disabled={isReadOnly || deleteDraftMutation.isPending}
                      onClick={() => deleteDraftMutation.mutate(draft.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}

      {/* CONFIRMATION MODAL */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div
            role="dialog"
            aria-label="Confirm WhatsApp Broadcast"
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border bg-card p-6 shadow-xl"
          >
            <div className="mb-4 flex items-start justify-between border-b pb-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Confirm WhatsApp Broadcast
                </h2>
                <p className="text-xs text-muted-foreground">
                  Review audience counts and message before launching.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close confirmation modal"
                onClick={() => setConfirmOpen(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3.5 space-y-1.5">
                <p>
                  <strong>Announcement:</strong> {title}
                </p>
                <p>
                  <strong>Selected Audience:</strong>{' '}
                  {preview?.targetAudienceLabel ?? 'All Active Students'}
                </p>
                <p>
                  <strong>WhatsApp Mode:</strong>{' '}
                  {whatsappMode === 'AUTOMATIC' ? 'Automatic Cloud API' : 'Manual WhatsApp Links'}
                </p>
                <p>
                  <strong>Website Notice Board:</strong>{' '}
                  {publishToWebsite ? 'Yes — Also Publish on Website' : 'No'}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border bg-white p-2.5">
                  <p className="text-[11px] text-muted-foreground">Total Matching</p>
                  <p className="text-lg font-bold text-slate-900">{preview?.totalMatched ?? 0}</p>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-2.5">
                  <p className="text-[11px] text-emerald-700">Eligible Recipients</p>
                  <p className="text-lg font-bold text-emerald-700">
                    {preview?.eligibleCount ?? 0}
                  </p>
                </div>
                <div className="rounded-lg border border-rose-200 bg-rose-50/40 p-2.5">
                  <p className="text-[11px] text-rose-700">Excluded</p>
                  <p className="text-lg font-bold text-rose-700">{preview?.excludedCount ?? 0}</p>
                </div>
              </div>

              {whatsappMode === 'AUTOMATIC' && !automaticAuthorized && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    Automatic Broadcast is not enabled or Meta-template approved by Super Admin yet.
                  </span>
                </div>
              )}

              <div className="space-y-1">
                <p className="font-semibold text-slate-800">Message Preview</p>
                <div className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border bg-slate-50 p-3 text-slate-800">
                  {samplePreview}
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t pt-4">
              <Button type="button" variant="outline" onClick={() => setConfirmOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={!canLaunch || sendBroadcastMutation.isPending}
                onClick={() => sendBroadcastMutation.mutate()}
              >
                <Send className="mr-1.5 h-3.5 w-3.5" />
                {sendBroadcastMutation.isPending
                  ? 'Preparing...'
                  : whatsappMode === 'MANUAL'
                    ? 'Confirm & Prepare WhatsApp Links'
                    : 'Confirm & Dispatch Broadcast'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
