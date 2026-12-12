import type { TenantStatus } from '@librarypilot/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Edit3,
  Eye,
  LogOut,
  Mail,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  fetchAdminOverview,
  fetchLibrariesApi,
  fetchSubscriptionPlans,
  resendLibraryInviteApi,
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
    <div className="min-h-screen bg-slate-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight">Supreme Admin Portal</h1>
              <Badge variant="success">
                <ShieldCheck className="mr-1 h-3.5 w-3.5" />
                {user?.role}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Signed in as {user?.name} ({user?.email})
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => setShowCreateModal(true)}>
              <Plus className="mr-1.5 h-4 w-4" />
              Create Library
            </Button>
            <Button variant="outline" size="sm" onClick={handleLogout}>
              <LogOut className="mr-1.5 h-4 w-4" />
              Sign Out
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
        <div className="flex flex-wrap gap-2 border-b pb-3">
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
              variant={adminTab === key ? 'default' : 'outline'}
              onClick={() => setAdminTab(key)}
            >
              {label}
            </Button>
          ))}
        </div>

        {adminTab === 'leads' && <AdminLeadsPanel />}
        {adminTab === 'cms' && <AdminCmsPanel />}
        {adminTab === 'revenue' && <AdminRevenuePanel />}

        {adminTab === 'libraries' && feedbackBanner && (
          <div
            role="status"
            className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
              feedbackBanner.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : feedbackBanner.type === 'warning'
                  ? 'border-amber-300 bg-amber-50 text-amber-950'
                  : 'border-red-200 bg-red-50 text-red-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedbackBanner.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <span>{feedbackBanner.message}</span>
            </div>
            <div className="flex items-center gap-2">
              {feedbackBanner.libraryId && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => resendMutation.mutate(feedbackBanner.libraryId!)}
                  disabled={resendMutation.isPending}
                >
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  Resend Invitation
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setFeedbackBanner(null)}>
                Dismiss
              </Button>
            </div>
          </div>
        )}

        {adminTab === 'libraries' && (
        <>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Total Libraries</CardDescription>
              <CardTitle className="text-2xl">{overview?.totalLibraries ?? '—'}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              {overview ? `${overview.activeLibraries} active, ${overview.trialLibraries} trial` : 'Loading...'}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Suspended Accounts</CardDescription>
              <CardTitle className="text-2xl">{overview?.suspendedLibraries ?? '—'}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Blocked from login & public sites
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Active Monthly Plan Value</CardDescription>
              <CardTitle className="text-2xl">
                {overview ? `INR ${overview.estimatedMrr.toLocaleString()}` : '—'}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Active non-trial subscriptions
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Failed Email Deliveries</CardDescription>
              <CardTitle className="text-2xl">{overview?.failedEmails ?? '—'}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Requires SMTP check & resend
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Building2 className="h-5 w-5 text-primary" />
                  Registered Libraries
                </CardTitle>
                <CardDescription>
                  Provision tenants, manage activation invites, suspend/activate accounts, and
                  launch read-only inspections.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    aria-label="Search libraries"
                    placeholder="Search name, slug, owner..."
                    className="w-60 pl-8"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <select
                  aria-label="Filter by status"
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as TenantStatus | '')}
                >
                  <option value="">All Statuses</option>
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="TRIAL">TRIAL</option>
                  <option value="SUSPENDED">SUSPENDED</option>
                </select>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {librariesQuery.isLoading ? (
              <div className="py-10 text-center text-sm text-muted-foreground">
                Loading libraries...
              </div>
            ) : librariesQuery.isError ? (
              <div className="py-8 text-center text-sm text-red-600">
                Failed to load libraries.
              </div>
            ) : libraries.length === 0 ? (
              <div className="rounded-lg border border-dashed py-12 text-center">
                <p className="text-sm font-medium">No libraries found</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Create your first library tenant to generate its subdomain and owner invitation.
                </p>
                <Button size="sm" className="mt-4" onClick={() => setShowCreateModal(true)}>
                  <Plus className="mr-1.5 h-4 w-4" />
                  Create Library
                </Button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-3 pr-4">Library & Subdomain</th>
                      <th className="py-3 pr-4">Owner</th>
                      <th className="py-3 pr-4">Plan</th>
                      <th className="py-3 pr-4">Status</th>
                      <th className="py-3 pr-4">Welcome Email</th>
                      <th className="py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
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
