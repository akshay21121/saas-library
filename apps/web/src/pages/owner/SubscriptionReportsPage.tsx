import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BarChart3,
  Check,
  Crown,
  IndianRupee,
  Receipt,
  TrendingDown,
  Wallet,
} from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { OwnerPageHeader } from '@/components/owner/OwnerPageHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AlertBanner, LoadingState, StatCard } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { ApiClientError } from '@/lib/api';
import {
  fetchOwnerSubscriptionReportsApi,
  ownerChangePlanApi,
} from '@/lib/platformGrowthApi';
import { useAuthStore } from '@/store/authStore';

export function SubscriptionReportsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const isReadOnly = user?.inspection?.readOnly === true;

  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const dataQuery = useQuery({
    queryKey: ['owner-subscription-reports', month],
    queryFn: () => fetchOwnerSubscriptionReportsApi(month),
  });

  const changePlanMutation = useMutation({
    mutationFn: (params: { planId: string; billingCycle: 'MONTHLY' | 'YEARLY' }) =>
      ownerChangePlanApi(params),
    onSuccess: () => {
      setError(null);
      setFeedback('Subscription plan updated.');
      void queryClient.invalidateQueries({ queryKey: ['owner-subscription-reports'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
    },
    onError: (e) =>
      setError(e instanceof ApiClientError ? e.message : 'Unable to switch plan'),
  });

  const data = dataQuery.data;

  return (
    <div className="space-y-6">
      <OwnerPageHeader
        title="Reports & SaaS Subscription"
        description="Track monthly financial P&L, shift occupancy, attendance trends, and manage your LibraryPilot plan."
        icon={<BarChart3 className="h-5 w-5" />}
        actions={
          <Input
            type="month"
            aria-label="Report month"
            className="w-44"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
        }
      />

      {error && (
        <AlertBanner tone="error" onDismiss={() => setError(null)}>
          {error}
        </AlertBanner>
      )}
      {feedback && (
        <AlertBanner tone="success" onDismiss={() => setFeedback(null)}>
          {feedback}
        </AlertBanner>
      )}

      {dataQuery.isLoading && !data && <LoadingState message="Loading financial reports & plan usage..." />}

      {data && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Monthly Collections"
              value={`₹${data.reports.totalCollections.toLocaleString('en-IN')}`}
              hint="Collected in selected month"
              icon={<IndianRupee className="h-4 w-4" />}
              accent="emerald"
            />
            <StatCard
              label="Monthly Expenses"
              value={`₹${data.reports.totalExpenses.toLocaleString('en-IN')}`}
              hint="Operational library expenses"
              icon={<TrendingDown className="h-4 w-4" />}
              accent="rose"
            />
            <StatCard
              label="Net Surplus"
              value={`₹${data.reports.netSurplus.toLocaleString('en-IN')}`}
              hint="Collections minus expenses"
              icon={<Wallet className="h-4 w-4" />}
              accent="navy"
            />
            <StatCard
              label={`Pending Dues (${data.reports.pendingInvoicesCount} invoices)`}
              value={`₹${data.reports.pendingDues.toLocaleString('en-IN')}`}
              hint="Outstanding student balances"
              icon={<AlertTriangle className="h-4 w-4" />}
              accent="orange"
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="border-b border-slate-100 pb-4">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Receipt className="h-4 w-4 text-blue-600" />
                    Shift Occupancy &amp; Attendance ({data.reports.attendanceRate}%)
                  </CardTitle>
                  <Badge variant="info" className="text-[11px]">
                    {data.reports.attendanceRate}% Present
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3.5 pt-5">
                {data.reports.occupancyByShift.map((s) => (
                  <div key={s.shiftId} className="space-y-1.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold text-slate-800">
                        {s.shortLabel} — {s.name}
                      </span>
                      <span className="font-semibold text-[#123B60]">
                        {s.booked} / {s.capacity} ({s.occupancyPercent}%)
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#123B60] via-blue-600 to-[#F28C28] transition-all"
                        style={{ width: `${Math.min(100, s.occupancyPercent)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b border-slate-100 pb-4">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Crown className="h-4 w-4 text-[#F28C28]" />
                    Current Plan: {data.subscription?.planName ?? 'Trial'}
                  </CardTitle>
                  {data.subscription && (
                    <Badge variant={data.subscription.status === 'ACTIVE' ? 'success' : 'warning'}>
                      {data.subscription.status}
                    </Badge>
                  )}
                </div>
                <CardDescription>
                  Usage: {data.usage.seatsUsed} / {data.subscription?.maxSeats ?? '-'} seats
                  • {data.usage.floorsUsed} / {data.subscription?.maxFloors ?? '-'} floors
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 pt-5">
                {data.availablePlans.map((plan) => {
                  const isCurrent = data.subscription?.planId === plan.id;
                  return (
                    <div
                      key={plan.id}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 text-xs transition ${
                        isCurrent
                          ? 'border-blue-300 bg-gradient-to-r from-blue-50/70 via-white to-orange-50/60 shadow-2xs'
                          : 'border-slate-200/90 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="font-display text-sm font-bold text-slate-900">{plan.name}</p>
                          {isCurrent && <Badge variant="accent">Active Plan</Badge>}
                        </div>
                        <p className="mt-0.5 text-slate-500">
                          ₹{plan.monthlyPrice}/mo • Up to {plan.maxSeats} seats,{' '}
                          {plan.maxFloors} floors
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant={isCurrent ? 'outline' : 'default'}
                        disabled={isReadOnly || isCurrent || changePlanMutation.isPending}
                        onClick={() =>
                          changePlanMutation.mutate({
                            planId: plan.id,
                            billingCycle: 'MONTHLY',
                          })
                        }
                      >
                        {isCurrent ? (
                          <>
                            <Check className="mr-1 h-3.5 w-3.5 text-emerald-600" /> Current
                          </>
                        ) : (
                          'Switch Plan'
                        )}
                      </Button>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
