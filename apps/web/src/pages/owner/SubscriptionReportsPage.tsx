import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, Check, Crown } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Reports &amp; SaaS Subscription
          </h1>
          <p className="text-sm text-muted-foreground">
            Track monthly financial P&amp;L, shift occupancy, attendance trends, and manage your
            LibraryPilot plan.
          </p>
        </div>
        <Input
          type="month"
          aria-label="Report month"
          className="w-44"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
        />
      </div>

      {error && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700">
          {feedback}
        </div>
      )}

      {data && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardContent className="py-4">
                <p className="text-xs text-muted-foreground">Monthly Collections</p>
                <p className="text-2xl font-bold text-emerald-600">
                  ₹{data.reports.totalCollections.toLocaleString('en-IN')}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="py-4">
                <p className="text-xs text-muted-foreground">Monthly Expenses</p>
                <p className="text-2xl font-bold text-rose-600">
                  ₹{data.reports.totalExpenses.toLocaleString('en-IN')}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="py-4">
                <p className="text-xs text-muted-foreground">Net Surplus</p>
                <p className="text-2xl font-bold">
                  ₹{data.reports.netSurplus.toLocaleString('en-IN')}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="py-4">
                <p className="text-xs text-muted-foreground">
                  Pending Dues ({data.reports.pendingInvoicesCount} invoices)
                </p>
                <p className="text-2xl font-bold text-amber-600">
                  ₹{data.reports.pendingDues.toLocaleString('en-IN')}
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <BarChart3 className="h-4 w-4" />
                  Shift Occupancy &amp; Attendance ({data.reports.attendanceRate}%)
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {data.reports.occupancyByShift.map((s) => (
                  <div key={s.shiftId} className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="font-medium">
                        {s.shortLabel} — {s.name}
                      </span>
                      <span>
                        {s.booked} / {s.capacity} ({s.occupancyPercent}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full bg-primary"
                        style={{ width: `${Math.min(100, s.occupancyPercent)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Crown className="h-4 w-4 text-amber-500" />
                    Current Plan: {data.subscription?.planName ?? 'Trial'}
                  </CardTitle>
                  {data.subscription && (
                    <Badge variant="outline">{data.subscription.status}</Badge>
                  )}
                </div>
                <CardDescription>
                  Usage: {data.usage.seatsUsed} / {data.subscription?.maxSeats ?? '-'} seats
                  • {data.usage.floorsUsed} / {data.subscription?.maxFloors ?? '-'} floors
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {data.availablePlans.map((plan) => {
                  const isCurrent = data.subscription?.planId === plan.id;
                  return (
                    <div
                      key={plan.id}
                      className="flex items-center justify-between rounded-md border p-3 text-xs"
                    >
                      <div>
                        <p className="text-sm font-semibold">{plan.name}</p>
                        <p className="text-muted-foreground">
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
                            <Check className="mr-1 h-3.5 w-3.5" /> Current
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
