import {
  DEFAULT_MEMBERSHIP_EXPIRY_SCHEDULE,
  type MembershipExpirySchedule,
  type NotificationFilter,
} from '@librarypilot/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  History,
  Settings2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  ChannelStatusBadge,
  formatCategoryBadge,
  formatEmailStatusLabel,
  formatWhatsappStatusLabel,
} from '@/components/notifications/NotificationStatusBadges';
import {
  fetchOwnerNotificationHistory,
  fetchOwnerNotifications,
  markAllOwnerNotificationsRead,
  markOwnerNotificationRead,
  updateOwnerNotificationPreferencesApi,
} from '@/lib/ownerApi';
import { useAuthStore } from '@/store/authStore';

const FILTER_OPTIONS: Array<{ value: NotificationFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'unread', label: 'Unread' },
  { value: 'fee', label: 'Fee Alerts' },
  { value: 'membership', label: 'Membership Alerts' },
  { value: 'subscription', label: 'Subscription Alerts' },
  { value: 'email', label: 'Email' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'failed', label: 'Failed Notifications' },
];

export function NotificationsCenterPage() {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const isReadOnly = user?.inspection?.readOnly === true;

  const [activeTab, setActiveTab] = useState<'alerts' | 'history' | 'preferences'>('alerts');
  const [filter, setFilter] = useState<NotificationFilter>('all');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const notificationsQuery = useQuery({
    queryKey: ['owner-notifications', filter],
    queryFn: () => fetchOwnerNotifications({ filter, limit: 100 }),
  });

  const historyQuery = useQuery({
    queryKey: ['owner-notification-history', filter],
    queryFn: () => fetchOwnerNotificationHistory({ filter, limit: 150 }),
    enabled: activeTab === 'history',
  });

  const savedPrefs = notificationsQuery.data?.preferences;
  const [emailsEnabled, setEmailsEnabled] = useState(true);
  const [memSchedule, setMemSchedule] = useState<MembershipExpirySchedule>(
    DEFAULT_MEMBERSHIP_EXPIRY_SCHEDULE,
  );

  useEffect(() => {
    if (savedPrefs) {
      setEmailsEnabled(savedPrefs.studentEmailNotificationsEnabled);
      setMemSchedule(savedPrefs.membershipExpirySchedule ?? DEFAULT_MEMBERSHIP_EXPIRY_SCHEDULE);
    }
  }, [savedPrefs]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['owner-notifications'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-notifications-drawer'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-notification-history'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
  };

  const markReadMutation = useMutation({
    mutationFn: (id: string) => markOwnerNotificationRead(id),
    onSuccess: invalidateAll,
  });

  const markAllReadMutation = useMutation({
    mutationFn: markAllOwnerNotificationsRead,
    onSuccess: () => {
      setStatusMessage('All unread notifications marked as read.');
      invalidateAll();
    },
  });

  const savePrefsMutation = useMutation({
    mutationFn: () =>
      updateOwnerNotificationPreferencesApi({
        studentEmailNotificationsEnabled: emailsEnabled,
        membershipExpirySchedule: memSchedule,
      }),
    onSuccess: () => {
      setStatusMessage('Notification reminder preferences updated.');
      invalidateAll();
    },
  });

  const notifications = notificationsQuery.data?.notifications ?? [];
  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;
  const subAlert = notificationsQuery.data?.subscriptionAlert;
  const historyItems = historyQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Notification Center &amp; Delivery History
          </h1>
          <p className="text-sm text-muted-foreground">
            Track combined student fee &amp; membership alerts, Email/WhatsApp delivery statuses, and
            MasterDesk subscription expiry notices.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={activeTab === 'alerts' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setActiveTab('alerts')}
          >
            <Bell className="mr-1.5 h-4 w-4" />
            Alerts ({unreadCount} unread)
          </Button>
          <Button
            type="button"
            variant={activeTab === 'history' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setActiveTab('history')}
          >
            <History className="mr-1.5 h-4 w-4" />
            Delivery History
          </Button>
          <Button
            type="button"
            variant={activeTab === 'preferences' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setActiveTab('preferences')}
          >
            <Settings2 className="mr-1.5 h-4 w-4" />
            Alert Preferences
          </Button>
          {unreadCount > 0 && !isReadOnly && activeTab !== 'preferences' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={markAllReadMutation.isPending}
              onClick={() => markAllReadMutation.mutate()}
            >
              <CheckCheck className="mr-1.5 h-4 w-4" />
              Mark All Read
            </Button>
          )}
        </div>
      </div>

      {statusMessage && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900"
        >
          {statusMessage}
        </div>
      )}

      {subAlert && (
        <Card className="border-amber-300 bg-amber-50/90">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div>
                <p className="text-sm font-semibold text-amber-950">
                  {subAlert.isExpired
                    ? `MasterDesk Subscription Expired — ${subAlert.planName}`
                    : `MasterDesk Subscription Expiring Soon — ${subAlert.daysRemaining} day(s) remaining`}
                </p>
                <p className="text-xs text-amber-900">
                  Plan: <strong>{subAlert.planName}</strong> • Expiry Date:{' '}
                  <strong>{subAlert.expiryDate}</strong> • Please review your subscription to avoid
                  service interruption.
                </p>
              </div>
            </div>
            <Link to="/owner/reports">
              <Button size="sm" variant="default">
                Review Subscription
              </Button>
            </Link>
          </CardContent>
        </Card>
      )}

      {activeTab !== 'preferences' && (
        <div className="flex flex-wrap gap-2">
          {FILTER_OPTIONS.map((opt) => (
            <Button
              key={opt.value}
              type="button"
              size="sm"
              variant={filter === opt.value ? 'default' : 'outline'}
              onClick={() => setFilter(opt.value)}
            >
              {opt.label}
            </Button>
          ))}
        </div>
      )}

      {activeTab === 'alerts' && (
        <div className="space-y-3">
          {notifications.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                No notifications match the selected filter.
              </CardContent>
            </Card>
          ) : (
            notifications.map((notif) => {
              const cat = formatCategoryBadge(notif.category);
              const meta = (notif.metadata && typeof notif.metadata === 'object'
                ? notif.metadata
                : {}) as Record<string, unknown>;
              return (
                <Card
                  key={notif.id}
                  className={notif.isRead ? 'bg-white' : 'border-blue-200 bg-blue-50/30'}
                >
                  <CardContent className="flex flex-wrap items-start justify-between gap-4 py-4">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={cat.variant}>{cat.label}</Badge>
                        <Badge variant={notif.isRead ? 'outline' : 'default'}>
                          {notif.isRead ? 'Read' : 'Unread'}
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          {new Date(notif.createdAt).toLocaleString()}
                        </span>
                      </div>

                      <h3 className="text-sm font-semibold text-slate-900">{notif.title}</h3>
                      <p className="whitespace-pre-line text-xs text-slate-700">{notif.body}</p>

                      {typeof meta.planName === 'string' && typeof meta.expiryDate === 'string' && (
                        <p className="text-xs text-slate-600">
                          Plan: <strong>{meta.planName}</strong> • Expiry:{' '}
                          <strong>{meta.expiryDate}</strong>
                          {typeof meta.daysRemaining === 'number'
                            ? ` (${
                                meta.daysRemaining < 0
                                  ? 'Expired'
                                  : `${meta.daysRemaining} day(s) remaining`
                              })`
                            : ''}
                        </p>
                      )}

                      {(notif.whatsappStatus || notif.emailStatus) && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {notif.whatsappStatus && (
                            <ChannelStatusBadge channel="whatsapp" status={notif.whatsappStatus} />
                          )}
                          {notif.emailStatus && (
                            <ChannelStatusBadge channel="email" status={notif.emailStatus} />
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {notif.actionPath && (
                        <Link to={notif.actionPath}>
                          <Button type="button" size="sm" variant="outline" className="gap-1.5">
                            Open
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Button>
                        </Link>
                      )}
                      {!notif.isRead && !isReadOnly && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={markReadMutation.isPending}
                          onClick={() => markReadMutation.mutate(notif.id)}
                        >
                          <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                          Mark as Read
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
      )}

      {activeTab === 'history' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Multi-Channel Notification Delivery History</CardTitle>
            <CardDescription>
              Actual verified status across In-App Alerts, SMTP Email, and WhatsApp (Manual Link
              Opens vs Meta Cloud API Webhooks).
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {historyItems.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                No delivery history records match this filter.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-y bg-slate-50 text-[11px] uppercase text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5">Type &amp; Subject</th>
                      <th className="px-4 py-2.5">Student / Owner</th>
                      <th className="px-4 py-2.5">Channel</th>
                      <th className="px-4 py-2.5">Delivery Status</th>
                      <th className="px-4 py-2.5">Failure Reason</th>
                      <th className="px-4 py-2.5">Last Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y bg-white">
                    {historyItems.map((item) => {
                      const statusLabel =
                        item.channel === 'EMAIL'
                          ? formatEmailStatusLabel(item.status)
                          : item.channel === 'WHATSAPP'
                            ? formatWhatsappStatusLabel(item.status)
                            : item.status;

                      return (
                        <tr key={item.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-900">{item.title}</p>
                            {item.relatedLabel && (
                              <p className="text-[11px] text-muted-foreground">{item.relatedLabel}</p>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-800">{item.subjectName}</p>
                            {item.recipient && (
                              <p className="text-[11px] text-muted-foreground">{item.recipient}</p>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant="outline">{item.channel}</Badge>
                          </td>
                          <td className="px-4 py-3">
                            <Badge
                              variant={
                                item.status === 'FAILED'
                                  ? 'warning'
                                  : item.status === 'DELIVERED' ||
                                      item.status === 'READ' ||
                                      item.status === 'SENT' ||
                                      item.status === 'PROVIDER_ACCEPTED'
                                    ? 'success'
                                    : 'secondary'
                              }
                            >
                              {statusLabel}
                            </Badge>
                          </td>
                          <td className="max-w-[220px] px-4 py-3 text-[11px] text-rose-700">
                            {item.failureReason || '—'}
                          </td>
                          <td className="px-4 py-3 text-[11px] text-muted-foreground">
                            {new Date(item.updatedAt).toLocaleString()}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {activeTab === 'preferences' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Membership &amp; Student Email Alert Preferences</CardTitle>
            <CardDescription>
              Configure student email alerts and membership expiry reminder timings. WhatsApp reminder
              mode remains managed by Super Admin.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="flex items-center gap-2.5 rounded-lg border bg-slate-50 px-3 py-2.5 text-sm">
              <input
                type="checkbox"
                checked={emailsEnabled}
                disabled={isReadOnly}
                onChange={(e) => setEmailsEnabled(e.target.checked)}
              />
              <span>Send Fee &amp; Membership Expiry Email alerts to students with valid email</span>
            </label>

            <div className="space-y-2 rounded-lg border p-4 text-xs">
              <p className="font-semibold text-slate-900">Membership Expiry Reminder Timings</p>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={memSchedule.before7Enabled}
                  disabled={isReadOnly}
                  onChange={(e) =>
                    setMemSchedule((prev) => ({ ...prev, before7Enabled: e.target.checked }))
                  }
                />
                <span>7 Days Before Expiry</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={memSchedule.before3Enabled}
                  disabled={isReadOnly}
                  onChange={(e) =>
                    setMemSchedule((prev) => ({ ...prev, before3Enabled: e.target.checked }))
                  }
                />
                <span>3 Days Before Expiry</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={memSchedule.before1Enabled}
                  disabled={isReadOnly}
                  onChange={(e) =>
                    setMemSchedule((prev) => ({ ...prev, before1Enabled: e.target.checked }))
                  }
                />
                <span>1 Day Before Expiry</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={memSchedule.onExpiryEnabled}
                  disabled={isReadOnly}
                  onChange={(e) =>
                    setMemSchedule((prev) => ({ ...prev, onExpiryEnabled: e.target.checked }))
                  }
                />
                <span>On Expiry Date</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={memSchedule.afterExpiryEnabled}
                  disabled={isReadOnly}
                  onChange={(e) =>
                    setMemSchedule((prev) => ({ ...prev, afterExpiryEnabled: e.target.checked }))
                  }
                />
                <span>After Expiry (if still unrenewed)</span>
              </label>
            </div>

            <Button
              type="button"
              disabled={isReadOnly || savePrefsMutation.isPending}
              onClick={() => savePrefsMutation.mutate()}
            >
              Save Alert Preferences
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
