import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  fetchOwnerNotifications,
  markAllOwnerNotificationsRead,
  markOwnerNotificationRead,
  type OwnerNotificationDto,
} from '@/lib/ownerApi';
import { useTenantTheme } from '@/lib/tenantTheme';
import { ChannelStatusBadge, formatCategoryBadge } from './NotificationStatusBadges';

function renderAlertMetadataLines(notif: OwnerNotificationDto) {
  const meta = (notif.metadata && typeof notif.metadata === 'object' ? notif.metadata : {}) as Record<
    string,
    unknown
  >;
  const currency = typeof meta.currency === 'string' ? meta.currency : 'INR';
  const feeAmount = typeof meta.feeAmount === 'number' ? meta.feeAmount : null;
  const feeDueDate = typeof meta.feeDueDate === 'string' ? meta.feeDueDate : null;
  const membershipExpiryDate =
    typeof meta.membershipExpiryDate === 'string' ? meta.membershipExpiryDate : null;
  const membershipDays =
    typeof meta.membershipDaysRemaining === 'number' ? meta.membershipDaysRemaining : null;
  const planName = typeof meta.planName === 'string' ? meta.planName : null;
  const expiryDate = typeof meta.expiryDate === 'string' ? meta.expiryDate : null;

  return (
    <div className="mt-1.5 space-y-0.5 text-[11px] text-slate-600">
      {feeAmount !== null && (
        <p>
          Fee Due:{' '}
          <strong className="text-slate-900">
            {currency} {feeAmount.toLocaleString('en-IN')}
          </strong>
          {feeDueDate ? ` • Due Date: ${feeDueDate}` : ''}
        </p>
      )}
      {membershipExpiryDate && (
        <p>
          Membership:{' '}
          <strong className="text-slate-900">
            {membershipDays !== null
              ? membershipDays < 0
                ? `Expired ${Math.abs(membershipDays)}d ago`
                : membershipDays === 0
                  ? 'Expires Today'
                  : `In ${membershipDays} day(s)`
              : membershipExpiryDate}
          </strong>{' '}
          (Expiry: {membershipExpiryDate})
        </p>
      )}
      {planName && expiryDate && (
        <p>
          Plan: <strong className="text-slate-900">{planName}</strong> • Expiry: {expiryDate}
        </p>
      )}
    </div>
  );
}

export function OwnerNotificationDrawer({
  fallbackUnreadCount,
  isReadOnly,
}: {
  fallbackUnreadCount: number;
  isReadOnly: boolean;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const themeTokens = useTenantTheme();

  const notificationsQuery = useQuery({
    queryKey: ['owner-notifications-drawer'],
    queryFn: () => fetchOwnerNotifications({ filter: 'all', limit: 15 }),
  });

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open]);

  const markReadMutation = useMutation({
    mutationFn: (id: string) => markOwnerNotificationRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['owner-notifications-drawer'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: markAllOwnerNotificationsRead,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['owner-notifications-drawer'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
    },
  });

  const unreadCount = notificationsQuery.data?.unreadCount ?? fallbackUnreadCount;
  const notifications = notificationsQuery.data?.notifications ?? [];
  const subAlert = notificationsQuery.data?.subscriptionAlert;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label={`${unreadCount} unread notifications`}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="relative flex items-center gap-1.5 rounded-lg border bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50"
      >
        <Bell className="h-3.5 w-3.5" style={{ color: themeTokens.primary }} />
        <span>{unreadCount}</span>
        {unreadCount > 0 && (
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: themeTokens.accent }}
          />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notification Center"
          className="fixed inset-x-3 top-16 z-50 max-h-[80vh] overflow-hidden rounded-xl border bg-white shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[420px]"
        >
          <div className="flex items-center justify-between border-b bg-slate-50/80 px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Notification Center</h2>
              <p className="text-[11px] text-muted-foreground">
                {unreadCount} unread alert{unreadCount === 1 ? '' : 's'}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && !isReadOnly && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  disabled={markAllReadMutation.isPending}
                  onClick={() => markAllReadMutation.mutate()}
                >
                  <CheckCheck className="mr-1 h-3.5 w-3.5" />
                  Mark All Read
                </Button>
              )}
              <button
                type="button"
                aria-label="Close notification center"
                onClick={() => setOpen(false)}
                className="rounded p-1 text-slate-500 hover:bg-slate-200/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {subAlert && (
            <div className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <p className="font-semibold">
                      {subAlert.isExpired
                        ? `MasterDesk Subscription Expired (${subAlert.planName})`
                        : `Subscription Expiring in ${subAlert.daysRemaining} Day(s)`}
                    </p>
                    <p className="text-[11px]">
                      Expiry Date: {subAlert.expiryDate}. Review your subscription to avoid
                      interruption.
                    </p>
                  </div>
                </div>
                <Link
                  to="/owner/reports"
                  onClick={() => setOpen(false)}
                  className="shrink-0 font-semibold text-amber-900 underline"
                >
                  Renew
                </Link>
              </div>
            </div>
          )}

          <div className="max-h-[400px] divide-y overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                No notifications yet.
              </div>
            ) : (
              notifications.map((notif) => {
                const cat = formatCategoryBadge(notif.category);
                return (
                  <div
                    key={notif.id}
                    className={`px-4 py-3 text-xs transition ${
                      notif.isRead ? 'bg-white' : 'bg-blue-50/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="mb-1 flex flex-wrap items-center gap-1.5">
                          <Badge variant={cat.variant}>{cat.label}</Badge>
                          {!notif.isRead && (
                            <span className="inline-block h-1.5 w-1.5 rounded-full bg-blue-600" />
                          )}
                          <span className="text-[10px] text-muted-foreground">
                            {new Date(notif.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="font-semibold text-slate-900">{notif.title}</p>
                        {renderAlertMetadataLines(notif)}
                        {!notif.metadata?.feeAmount && !notif.metadata?.membershipExpiryDate && (
                          <p className="mt-1 whitespace-pre-line text-[11px] text-slate-600">
                            {notif.body}
                          </p>
                        )}
                        {(notif.whatsappStatus || notif.emailStatus) && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {notif.whatsappStatus && (
                              <ChannelStatusBadge channel="whatsapp" status={notif.whatsappStatus} />
                            )}
                            {notif.emailStatus && (
                              <ChannelStatusBadge channel="email" status={notif.emailStatus} />
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      {notif.actionPath ? (
                        <button
                          type="button"
                          onClick={() => {
                            setOpen(false);
                            navigate(notif.actionPath!);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                        >
                          Open Record
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      ) : (
                        <span />
                      )}

                      {!notif.isRead && !isReadOnly && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-6 px-2 text-[11px]"
                          disabled={markReadMutation.isPending}
                          onClick={() => markReadMutation.mutate(notif.id)}
                        >
                          <CheckCircle2 className="mr-1 h-3 w-3" />
                          Mark as Read
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="border-t bg-slate-50 px-4 py-2.5 text-center">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full justify-center gap-1.5 text-xs font-semibold text-primary"
              onClick={() => {
                setOpen(false);
                navigate('/owner/notifications');
              }}
            >
              View All Notifications &amp; Delivery History
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
