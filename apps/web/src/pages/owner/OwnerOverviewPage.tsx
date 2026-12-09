import { useQuery } from '@tanstack/react-query';
import {
  Armchair,
  CheckCircle2,
  Circle,
  CreditCard,
  Globe,
  IndianRupee,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { fetchOwnerOverview } from '@/lib/ownerApi';

export function OwnerOverviewPage() {
  const overviewQuery = useQuery({
    queryKey: ['owner-overview'],
    queryFn: fetchOwnerOverview,
  });

  if (overviewQuery.isLoading) {
    return (
      <div className="py-12 text-center text-sm text-muted-foreground">
        Loading library overview...
      </div>
    );
  }

  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Unable to load library overview. Please refresh and try again.
      </div>
    );
  }

  const { library, subscription, metrics, setupChecklist, recentPayments, recentAdmissions } =
    overviewQuery.data;

  const checklistItems = [
    { label: 'Upload library logo & branding', done: setupChecklist.brandingConfigured, to: '/owner/settings' },
    { label: 'Configure shifts, working days & fees', done: setupChecklist.shiftsConfigured, to: '/owner/shifts-fees' },
    { label: 'Design floor plan & bookable seats', done: setupChecklist.floorPlanDesigned, to: '/owner/floor-plan' },
    { label: 'Create seats & assign students', done: setupChecklist.seatsCreated, to: '/owner/seats' },
    { label: 'Publish your library website', done: setupChecklist.websitePublished, to: '/owner/website' },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Seats & Occupancy</span>
              <Armchair className="h-4 w-4 text-muted-foreground" />
            </CardDescription>
            <CardTitle className="text-2xl">
              {metrics.activeBookings} / {metrics.activeSeats}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {metrics.occupancyPercent}% shift occupancy across {metrics.activeShifts} active shifts
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Active Students</span>
              <Users className="h-4 w-4 text-muted-foreground" />
            </CardDescription>
            <CardTitle className="text-2xl">{metrics.activeStudents}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Managed in your library student directory
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Monthly Collections</span>
              <IndianRupee className="h-4 w-4 text-muted-foreground" />
            </CardDescription>
            <CardTitle className="text-2xl">
              {library.currency} {metrics.monthlyCollections.toLocaleString()}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Expenses this month: {library.currency} {metrics.monthlyExpenses.toLocaleString()}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Pending Dues</span>
              <CreditCard className="h-4 w-4 text-muted-foreground" />
            </CardDescription>
            <CardTitle className="text-2xl">
              {library.currency} {metrics.pendingAmount.toLocaleString()}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {metrics.pendingInvoicesCount} unpaid or overdue invoices
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Library Setup Checklist</CardTitle>
            <CardDescription>
              Complete these milestones to launch bookings, branded receipts, and your public
              website.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {checklistItems.map((item) => (
              <div
                key={item.label}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-sm"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  {item.done ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <Circle className="h-4 w-4 shrink-0 text-slate-400" />
                  )}
                  <span className={`min-w-0 break-words ${item.done ? 'font-medium text-emerald-900' : 'text-slate-700'}`}>
                    {item.label}
                  </span>
                </div>
                {item.to && (
                  <Link to={item.to} className="shrink-0">
                    <Button variant="outline" size="sm">
                      Configure
                    </Button>
                  </Link>
                )}
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-primary" />
              Website & Plan
            </CardTitle>
            <CardDescription>Tenant domain & subscription capacity</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">Assigned Subdomain</p>
              <p className="font-medium break-all">
                {library.domainHostname ?? `${library.subdomainSlug}.library.masterdesk.in`}
              </p>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Account Status</span>
              <Badge variant={library.status === 'ACTIVE' ? 'success' : 'warning'}>
                {library.status}
              </Badge>
            </div>
            {subscription && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Plan</span>
                  <span className="font-medium">
                    {subscription.planName} ({subscription.status})
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Limits</span>
                  <span className="text-xs">
                    Up to {subscription.maxSeats} seats / {subscription.maxFloors} floors
                  </span>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Recent Payments</CardTitle>
            <CardDescription>Latest recorded fee payments</CardDescription>
          </CardHeader>
          <CardContent>
            {recentPayments.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No fee payments recorded yet.
              </p>
            ) : (
              <div className="divide-y text-sm">
                {recentPayments.map((p) => (
                  <div key={p.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <p className="font-medium">{p.studentName}</p>
                      <p className="text-xs text-muted-foreground">{p.method}</p>
                    </div>
                    <span className="font-medium">
                      {library.currency} {p.amount.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent Admissions</CardTitle>
            <CardDescription>Latest student admissions</CardDescription>
          </CardHeader>
          <CardContent>
            {recentAdmissions.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No student admissions recorded yet.
              </p>
            ) : (
              <div className="divide-y text-sm">
                {recentAdmissions.map((a) => (
                  <div key={a.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <p className="font-medium">{a.studentName}</p>
                      <p className="text-xs text-muted-foreground">#{a.admissionNo}</p>
                    </div>
                    <Badge variant="outline">{a.status}</Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
