import type { TenantStatus } from '@librarypilot/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bell,
  Building2,
  CheckCheck,
  Edit3,
  Eye,
  IndianRupee,
  LogOut,
  Mail,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AlertBanner, EmptyState, LoadingState, StatCard } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import {
  fetchAdminNotifications,
  fetchAdminOverview,
  fetchLibrariesApi,
  fetchSubscriptionPlans,
  markAdminNotificationRead,
  markAllAdminNotificationsRead,
  resendLibraryInviteApi,
  runScheduledNotificationsApi,
  startInspectionApi,
  updateLibraryStatusApi,
  type EmailDeliveryDto,
  type LibraryListItemDto,
} from '@/lib/adminApi';
import { ApiClientError, logoutApi } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { CreateLibraryModal } from './admin/CreateLibraryModal';
import { EditLibraryModal } from './admin/EditLibraryModal';
import {
  AdminCmsPanel,
  AdminLeadsPanel,
  AdminRevenuePanel,
} from './admin/AdminGrowthPanels';

export function AdminShellPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, setAuth } = useAuthStore();

  const [adminTab, setAdminTab] = useState<'libraries' | 'leads' | 'cms' | 'revenue'>('libraries');
  const [notifOpen, setNotifOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<TenantStatus | ''>('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingLibrary, setEditingLibrary] = useState<LibraryListItemDto | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'warning' | 'error';
    libraryId?: string;
    message: string;
  } | null>(null);

  const overviewQuery = useQuery({
    queryKey: ['admin-overview'],
    queryFn: fetchAdminOverview,
  });

  const plansQuery = useQuery({
    queryKey: ['admin-plans'],
    queryFn: fetchSubscriptionPlans,
  });

  const librariesQuery = useQuery({
    queryKey: ['admin-libraries', search, statusFilter],
    queryFn: () => fetchLibrariesApi({ search, status: statusFilter }),
  });

  const adminNotifsQuery = useQuery({
    queryKey: ['admin-notifications'],
    queryFn: () => fetchAdminNotifications('all'),
  });

  const markAdminReadMutation = useMutation({
    mutationFn: (id: string) => markAdminNotificationRead(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin-notifications'] }),
  });

  const markAllAdminReadMutation = useMutation({
    mutationFn: markAllAdminNotificationsRead,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin-notifications'] }),
  });

  const runAlertSchedulerMutation = useMutation({
    mutationFn: runScheduledNotificationsApi,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      setFeedbackBanner({
        type: 'success',
        message: 'Scheduled fee, membership, WhatsApp, email, and subscription alert checks completed.',
      });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: TenantStatus }) =>
      updateLibraryStatusApi(id, status),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-libraries'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
    },
  });

  const resendMutation = useMutation({
    mutationFn: (id: string) => resendLibraryInviteApi(id),
    onSuccess: (res, id) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-libraries'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      if (res.emailDelivery.status === 'SENT') {
        setFeedbackBanner({
          type: 'success',
          message: 'Welcome invitation email sent successfully.',
        });
      } else {
        setFeedbackBanner({
          type: 'warning',
          libraryId: id,
          message: `Welcome email delivery failed: ${res.emailDelivery.errorMessage ?? 'SMTP error'}.`,
        });
      }
    },
    onError: (err) => {
      setFeedbackBanner({
        type: 'error',
        message: err instanceof ApiClientError ? err.message : 'Unable to resend invitation.',
      });
    },
  });

  const inspectMutation = useMutation({
    mutationFn: (tenantId: string) => startInspectionApi(tenantId),
    onSuccess: (res) => {
      setAuth(res.accessToken, res.user);
      navigate('/owner');
    },
  });

  const handleLogout = async () => {
    await logoutApi();
    navigate('/admin', { replace: true });
  };

  const handleCreated = (result: {
    libraryId: string;
    libraryName: string;
    emailDelivery: EmailDeliveryDto;
  }) => {
    setShowCreateModal(false);
    void queryClient.invalidateQueries({ queryKey: ['admin-libraries'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });

    if (result.emailDelivery.status === 'SENT') {
      setFeedbackBanner({
        type: 'success',
        message: `Library "${result.libraryName}" created and welcome invitation email sent.`,
      });
    } else {
      setFeedbackBanner({
        type: 'warning',
        libraryId: result.libraryId,
        message: `Library "${result.libraryName}" created, but welcome email failed (${result.emailDelivery.errorMessage ?? 'SMTP error'}). You can resend the invitation once SMTP is configured.`,
      });
    }
  };

  const overview = overviewQuery.data;
  const libraries = librariesQuery.data?.items ?? [];

  return (
    <div className="md-app-canvas min-h-screen">
      <header className="sticky top-0 z-30 border-b border-slate-800/40 bg-[#0B2844] text-white shadow-md">
        <div className="h-1 w-full bg-gradient-to-r from-blue-500 via-[#F28C28] to-amber-400" />
        <div className="mx-auto flex max-w-[1640px] flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F28C28] to-amber-500 text-white shadow-sm">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-lg font-bold tracking-tight text-white sm:text-xl">
                  Supreme Admin Portal
                </h1>
                <Badge className="border-orange-400/40 bg-[#F28C28]/20 text-orange-200">
                  {user?.role}
                </Badge>
              </div>
              <p className="text-xs text-slate-300">
                Signed in as {user?.name} ({user?.email})
              </p>
            </div>
          </div>
          <div className="relative flex items-center gap-2">
            <button
              type="button"
              aria-label="Admin Notifications"
              onClick={() => setNotifOpen((prev) => !prev)}
              className="relative inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              <Bell className="h-4 w-4 text-orange-300" />
              <span>{adminNotifsQuery.data?.unreadCount ?? 0}</span>
            </button>
            {notifOpen && (
              <div
                role="dialog"
                aria-label="Admin Notification Center"
                className="fixed inset-x-3 top-16 z-50 max-h-[75vh] overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96"
              >
                <div className="flex items-center justify-between border-b bg-slate-50 px-3.5 py-2.5">
                  <span className="text-xs font-semibold text-slate-900">
                    Platform Alerts ({adminNotifsQuery.data?.unreadCount ?? 0} unread)
                  </span>
                  <div className="flex items-center gap-1">
                    {(adminNotifsQuery.data?.unreadCount ?? 0) > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-[11px]"
                        onClick={() => markAllAdminReadMutation.mutate()}
                      >
                        <CheckCheck className="mr-1 h-3 w-3" />
                        Read All
                      </Button>
                    )}
                    <button
                      type="button"
                      aria-label="Close admin notifications"
                      onClick={() => setNotifOpen(false)}
                      className="rounded p-1 text-slate-500 hover:bg-slate-200/60"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="max-h-80 divide-y overflow-y-auto">
                  {(adminNotifsQuery.data?.notifications ?? []).length === 0 ? (
                    <p className="px-4 py-6 text-center text-xs text-slate-500">
                      No platform alerts yet.
                    </p>
                  ) : (
                    (adminNotifsQuery.data?.notifications ?? []).map((n) => (
                      <div
                        key={n.id}
                        className={`px-3.5 py-2.5 text-xs ${n.isRead ? 'bg-white' : 'bg-blue-50/50'}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">{n.title}</span>
                          {!n.isRead && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-6 px-1.5 text-[10px]"
                              onClick={() => markAdminReadMutation.mutate(n.id)}
                            >
                              Mark Read
                            </Button>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] text-slate-600">{n.body}</p>
                        <p className="mt-1 text-[10px] text-slate-400">
                          {new Date(n.createdAt).toLocaleString()}
                        </p>
                      </div>
                    ))
                  )}
                </div>
                <div className="border-t bg-slate-50 px-3.5 py-2 text-right">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-[11px]"
                    disabled={runAlertSchedulerMutation.isPending}
                    onClick={() => runAlertSchedulerMutation.mutate()}
                  >
                    <RefreshCw className="mr-1 h-3 w-3" />
                    Run Alert Check Now
                  </Button>
                </div>
              </div>
            )}
            <Button size="sm" variant="orange" onClick={() => setShowCreateModal(true)}>
              <Plus className="mr-1.5 h-4 w-4" />
              Create Library
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleLogout}
              className="border-white/20 bg-white/10 text-white hover:border-rose-300/60 hover:bg-rose-500/20 hover:text-white"
            >
              <LogOut className="mr-1.5 h-4 w-4" />
              Sign Out
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1640px] space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        <div className="inline-flex max-w-full flex-wrap gap-1.5 rounded-2xl border border-slate-200/90 bg-white p-1.5 shadow-2xs">
          {(
            [
              ['libraries', 'Libraries & Provisioning'],
              ['leads', 'Leads & Enquiries'],
              ['cms', 'SaaS CMS & Blog'],
              ['revenue', 'Revenue & Subscriptions'],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              type="button"
              size="sm"
              variant={adminTab === key ? 'default' : 'ghost'}
              onClick={() => setAdminTab(key)}
              className="rounded-xl"
            >
              {label}
            </Button>
          ))}
        </div>

        {adminTab === 'leads' && <AdminLeadsPanel />}
        {adminTab === 'cms' && <AdminCmsPanel />}
        {adminTab === 'revenue' && <AdminRevenuePanel />}

        {adminTab === 'libraries' && feedbackBanner && (
          <AlertBanner
            tone={feedbackBanner.type}
            onDismiss={() => setFeedbackBanner(null)}
            actions={
              feedbackBanner.libraryId ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => resendMutation.mutate(feedbackBanner.libraryId!)}
                  disabled={resendMutation.isPending}
                >
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  Resend Invitation
                </Button>
              ) : undefined
            }
          >
            {feedbackBanner.message}
          </AlertBanner>
        )}

        {adminTab === 'libraries' && (
        <>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Total Libraries"
            value={overview?.totalLibraries ?? '—'}
            hint={overview ? `${overview.activeLibraries} active, ${overview.trialLibraries} trial` : 'Loading...'}
            icon={<Building2 className="h-4 w-4" />}
            accent="navy"
          />
          <StatCard
            label="Suspended Accounts"
            value={overview?.suspendedLibraries ?? '—'}
            hint="Blocked from login & public sites"
            icon={<ShieldAlert className="h-4 w-4" />}
            accent="rose"
          />
          <StatCard
            label="Active Monthly Plan Value"
            value={overview ? `INR ${overview.estimatedMrr.toLocaleString()}` : '—'}
            hint="Active non-trial subscriptions"
            icon={<IndianRupee className="h-4 w-4" />}
            accent="emerald"
          />
          <StatCard
            label="Failed Email Deliveries"
            value={overview?.failedEmails ?? '—'}
            hint="Requires SMTP check & resend"
            icon={<AlertTriangle className="h-4 w-4" />}
            accent="orange"
          />
        </div>

        <Card className="overflow-hidden">
          <CardHeader className="border-b border-slate-100 bg-gradient-to-r from-slate-50/80 via-white to-orange-50/40">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Building2 className="h-5 w-5 text-[#123B60]" />
                  Registered Libraries
                </CardTitle>
                <CardDescription>
                  Provision tenants, manage activation invites, suspend/activate accounts, and
                  launch read-only inspections.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    aria-label="Search libraries"
                    placeholder="Search name, slug, owner..."
                    className="w-60 pl-8"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <Select
                  aria-label="Filter by status"
                  className="w-40"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as TenantStatus | '')}
                >
                  <option value="">All Statuses</option>
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="TRIAL">TRIAL</option>
                  <option value="SUSPENDED">SUSPENDED</option>
                </Select>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {librariesQuery.isLoading ? (
              <div className="p-6">
                <LoadingState message="Loading registered libraries..." />
              </div>
            ) : librariesQuery.isError ? (
              <div className="p-6">
                <AlertBanner tone="error">Failed to load libraries.</AlertBanner>
              </div>
            ) : libraries.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Building2 className="h-5 w-5" />}
                  title="No libraries found"
                  description="Create your first library tenant to generate its subdomain and owner invitation."
                  action={
                    <Button size="sm" variant="orange" onClick={() => setShowCreateModal(true)}>
                      <Plus className="mr-1.5 h-4 w-4" />
                      Create Library
                    </Button>
                  }
                />
              </div>
            ) : (
              <div className="md-table-wrap rounded-none border-0">
                <table className="md-table">
                  <thead>
                    <tr>
                      <th>Library &amp; Subdomain</th>
                      <th>Owner</th>
                      <th>Plan</th>
                      <th>Status</th>
                      <th>Welcome Email</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {libraries.map((lib) => (
                      <tr key={lib.id} className="align-top">
                        <td className="py-3 pr-4">
                          <div className="font-medium">{lib.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {lib.domainHostname}
                          </div>
                          {lib.city && (
                            <div className="text-xs text-muted-foreground">
                              {lib.city}, {lib.country}
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <div>{lib.ownerName}</div>
                          <div className="text-xs text-muted-foreground">{lib.ownerEmail}</div>
                          <Badge
                            variant={lib.ownerActivated ? 'success' : 'warning'}
                            className="mt-1"
                          >
                            {lib.ownerActivated ? 'Activated' : 'Pending Activation'}
                          </Badge>
                        </td>
                        <td className="py-3 pr-4">
                          <div>{lib.subscription?.planName ?? '—'}</div>
                          <div className="text-xs text-muted-foreground">
                            {lib.subscription?.trialDays
                              ? `${lib.subscription.trialDays}d trial`
                              : 'Standard'}
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <Badge
                            variant={
                              lib.status === 'ACTIVE'
                                ? 'success'
                                : lib.status === 'TRIAL'
                                  ? 'warning'
                                  : 'outline'
                            }
                          >
                            {lib.status}
                          </Badge>
                          {lib.whatsappConfig && (
                            <div className="mt-1">
                              <Badge variant="outline" className="text-[11px]">
                                WA: {lib.whatsappConfig.whatsappReminderMode}
                              </Badge>
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          {lib.latestEmailLog ? (
                            <div className="space-y-1">
                              <Badge
                                variant={
                                  lib.latestEmailLog.status === 'SENT' ? 'success' : 'warning'
                                }
                              >
                                <Mail className="mr-1 h-3 w-3" />
                                {lib.latestEmailLog.status}
                              </Badge>
                              {!lib.ownerActivated && (
                                <div>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 px-2 text-xs"
                                    onClick={() => resendMutation.mutate(lib.id)}
                                    disabled={resendMutation.isPending}
                                  >
                                    Resend Invite
                                  </Button>
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="py-3 text-right">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => inspectMutation.mutate(lib.id)}
                              disabled={inspectMutation.isPending}
                              title="Inspect Read-Only"
                            >
                              <Eye className="mr-1 h-3.5 w-3.5" />
                              Inspect
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setEditingLibrary(lib)}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </Button>
                            {lib.status === 'SUSPENDED' ? (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  statusMutation.mutate({ id: lib.id, status: 'ACTIVE' })
                                }
                              >
                                <PlayCircle className="mr-1 h-3.5 w-3.5" />
                                Activate
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  statusMutation.mutate({ id: lib.id, status: 'SUSPENDED' })
                                }
                              >
                                <PauseCircle className="mr-1 h-3.5 w-3.5" />
                                Suspend
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
        </>
        )}
      </main>

      {showCreateModal && (
        <CreateLibraryModal
          plans={plansQuery.data ?? []}
          onClose={() => setShowCreateModal(false)}
          onCreated={handleCreated}
        />
      )}

      {editingLibrary && (
        <EditLibraryModal
          library={editingLibrary}
          plans={plansQuery.data ?? []}
          onClose={() => setEditingLibrary(null)}
          onSaved={() => {
            setEditingLibrary(null);
            void queryClient.invalidateQueries({ queryKey: ['admin-libraries'] });
            setFeedbackBanner({ type: 'success', message: 'Library details updated.' });
          }}
        />
      )}
    </div>
  );
}
