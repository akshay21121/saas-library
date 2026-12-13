import { useQuery } from '@tanstack/react-query';
import {
  Armchair,
  ArrowUpRight,
  CalendarCheck,
  CheckCircle2,
  Circle,
  Clock,
  CreditCard,
  Globe,
  Grid2x2,
  IndianRupee,
  Megaphone,
  Palette,
  Plus,
  Receipt,
  Sparkles,
  UserPlus,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  DoughnutBreakdownChart,
  MiniSparkline,
  OccupancyAreaChart,
  RevenueBarChart,
} from '@/components/owner/DashboardCharts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { fetchOwnerOverview } from '@/lib/ownerApi';
import { useTenantTheme } from '@/lib/tenantTheme';

type OccupancyRange = 'daily' | 'weekly' | 'monthly';

export function OwnerOverviewPage() {
  const theme = useTenantTheme();
  const [occRange, setOccRange] = useState<OccupancyRange>('daily');

  const overviewQuery = useQuery({
    queryKey: ['owner-overview'],
    queryFn: fetchOwnerOverview,
  });

  if (overviewQuery.isLoading) {
    return (
      <div className="space-y-5 animate-pulse" aria-label="Loading dashboard">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-32 rounded-2xl border bg-white/80 p-5" />
          ))}
        </div>
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="h-72 rounded-2xl border bg-white/80 lg:col-span-7" />
          <div className="h-72 rounded-2xl border bg-white/80 lg:col-span-5" />
        </div>
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="h-60 rounded-2xl border bg-white/80" />
          <div className="h-60 rounded-2xl border bg-white/80" />
        </div>
      </div>
    );
  }

  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
        Unable to load library overview. Please refresh and try again.
      </div>
    );
  }

  const {
    library,
    subscription,
    metrics,
    setupChecklist,
    analytics,
    recentBookings = [],
    recentPayments,
    recentAdmissions,
  } = overviewQuery.data;

  const checklistItems = [
    {
      label: 'Upload library logo & branding',
      done: setupChecklist.brandingConfigured,
      to: '/owner/settings',
    },
    {
      label: 'Configure shifts, working days & fees',
      done: setupChecklist.shiftsConfigured,
      to: '/owner/shifts-fees',
    },
    {
      label: 'Design floor plan & bookable seats',
      done: setupChecklist.floorPlanDesigned,
      to: '/owner/floor-plan',
    },
    {
      label: 'Create seats & assign students',
      done: setupChecklist.seatsCreated,
      to: '/owner/seats',
    },
    {
      label: 'Publish your library website',
      done: setupChecklist.websitePublished,
      to: '/owner/website',
    },
  ];

  const completedSteps = checklistItems.filter((c) => c.done).length;
  const setupProgressPct = Math.round((completedSteps / checklistItems.length) * 100);

  const occupancySeries = analytics?.occupancyTrend?.[occRange] ?? [];
  const dailyRates = (analytics?.occupancyTrend?.daily ?? []).map((d) => d.rate);
  const monthlyCollectedSeries = (analytics?.monthlyRevenue ?? []).map((m) => m.collected);

  const shiftSlices = (analytics?.shiftOccupancy ?? [])
    .filter((s) => s.bookedCount > 0 || (analytics?.shiftOccupancy ?? []).length > 0)
    .map((s, idx) => ({
      label: `${s.shiftName} (${s.shortLabel})`,
      value: s.bookedCount,
      sublabel: `${s.occupancyPercent}%`,
      color: theme.chartPalette[idx % theme.chartPalette.length]!,
    }));

  const paymentStatus = analytics?.paymentStatus;
  const paymentSlices = paymentStatus
    ? [
        {
          label: 'Paid Invoices',
          value: paymentStatus.paidCount,
          sublabel: `${library.currency} ${paymentStatus.paidAmount.toLocaleString()}`,
          color: '#10b981',
        },
        {
          label: 'Pending / Partial',
          value: paymentStatus.pendingCount,
          sublabel: `${library.currency} ${paymentStatus.pendingAmount.toLocaleString()}`,
          color: theme.accent,
        },
        {
          label: 'Overdue Invoices',
          value: paymentStatus.overdueCount,
          sublabel: `${library.currency} ${paymentStatus.overdueAmount.toLocaleString()}`,
          color: '#ef4444',
        },
      ].filter((s) => s.value > 0)
    : [];

  const quickActions = [
    { label: 'Add Student', to: '/owner/students', icon: UserPlus },
    { label: 'Manage Seats', to: '/owner/seats', icon: Armchair },
    { label: 'Floor Plan Builder', to: '/owner/floor-plan', icon: Grid2x2 },
    { label: 'Create Booking', to: '/owner/seats', icon: CalendarCheck },
    { label: 'Manage Fees', to: '/owner/shifts-fees', icon: Clock },
    { label: 'Send Announcement', to: '/owner/broadcast', icon: Megaphone },
    { label: 'Website Builder', to: '/owner/website', icon: Globe },
  ];

  return (
    <div className="min-w-0 space-y-5">
      {/* TOP KPI CARDS */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 1: Prominent Dynamic Gradient KPI */}
        <Card
          className="relative overflow-hidden border-0 shadow-md transition-transform duration-200 hover:-translate-y-0.5"
          style={{
            background: theme.gradient,
            color: theme.gradientContrast,
          }}
        >
          <div
            className="pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full bg-white/10"
            aria-hidden="true"
          />
          <CardHeader className="pb-2">
            <CardDescription
              className="flex items-center justify-between text-xs font-medium opacity-90"
              style={{ color: theme.gradientContrast }}
            >
              <span>Seats &amp; Occupancy</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15">
                <Armchair className="h-4 w-4" />
              </span>
            </CardDescription>
            <div className="flex items-end justify-between gap-2 pt-1">
              <CardTitle className="text-2xl font-bold tracking-tight sm:text-3xl">
                {metrics.activeBookings} / {metrics.activeSeats}
              </CardTitle>
              <MiniSparkline values={dailyRates} strokeColor={theme.gradientContrast} />
            </div>
          </CardHeader>
          <CardContent className="text-xs opacity-90">
            {metrics.occupancyPercent}% shift occupancy across {metrics.activeShifts} active shifts
          </CardContent>
        </Card>

        {/* Card 2: Active Students */}
        <Card className="relative overflow-hidden rounded-2xl border-slate-200/80 bg-white shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
          <div
            className="h-1 w-full"
            style={{ backgroundColor: theme.primary }}
          />
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs font-medium text-slate-600">
              <span>Active Students</span>
              <span
                className="flex h-8 w-8 items-center justify-center rounded-lg"
                style={{ backgroundColor: theme.primarySoft, color: theme.primary }}
              >
                <Users className="h-4 w-4" />
              </span>
            </CardDescription>
            <CardTitle className="pt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {metrics.activeStudents}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Managed in your student directory</span>
            <Link
              to="/owner/students"
              className="inline-flex items-center font-medium hover:underline"
              style={{ color: theme.primary }}
            >
              View
              <ArrowUpRight className="ml-0.5 h-3 w-3" />
            </Link>
          </CardContent>
        </Card>

        {/* Card 3: Monthly Collections */}
        <Card className="relative overflow-hidden rounded-2xl border-slate-200/80 bg-white shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
          <div className="h-1 w-full bg-emerald-500" />
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs font-medium text-slate-600">
              <span>Monthly Collections</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                <IndianRupee className="h-4 w-4" />
              </span>
            </CardDescription>
            <div className="flex items-end justify-between gap-2 pt-1">
              <CardTitle className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                {library.currency} {metrics.monthlyCollections.toLocaleString()}
              </CardTitle>
              <MiniSparkline values={monthlyCollectedSeries} strokeColor={theme.primary} />
            </div>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Expenses this month: {library.currency} {metrics.monthlyExpenses.toLocaleString()}
          </CardContent>
        </Card>

        {/* Card 4: Pending Dues */}
        <Card className="relative overflow-hidden rounded-2xl border-slate-200/80 bg-white shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
          <div
            className="h-1 w-full"
            style={{ backgroundColor: theme.accent }}
          />
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs font-medium text-slate-600">
              <span>Pending Dues</span>
              <span
                className="flex h-8 w-8 items-center justify-center rounded-lg"
                style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
              >
                <CreditCard className="h-4 w-4" />
              </span>
            </CardDescription>
            <CardTitle className="pt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {library.currency} {metrics.pendingAmount.toLocaleString()}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{metrics.pendingInvoicesCount} unpaid or overdue invoices</span>
            <Link
              to="/owner/billing"
              className="inline-flex items-center font-medium hover:underline"
              style={{ color: theme.accent }}
            >
              Collect
              <ArrowUpRight className="ml-0.5 h-3 w-3" />
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* QUICK ACTIONS */}
      <Card className="rounded-2xl border-slate-200/80 bg-white shadow-xs">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
            <Sparkles className="h-3.5 w-3.5" style={{ color: theme.accent }} />
            Quick Actions
          </div>
          <div className="flex flex-wrap gap-2">
            {quickActions.map((qa) => {
              const Icon = qa.icon;
              return (
                <Link key={qa.label} to={qa.to}>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 rounded-lg border-slate-200 bg-slate-50/70 text-xs font-medium hover:bg-white"
                  >
                    <Icon className="mr-1.5 h-3.5 w-3.5" style={{ color: theme.primary }} />
                    {qa.label}
                  </Button>
                </Link>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* ANALYTICS ROW 1: SEAT OCCUPANCY TREND + MONTHLY COLLECTIONS */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="rounded-2xl border-slate-200/80 bg-white shadow-xs lg:col-span-7">
          <CardHeader className="flex flex-wrap items-center justify-between gap-3 pb-3">
            <div>
              <CardTitle className="text-base font-semibold">Seat Occupancy Trend</CardTitle>
              <CardDescription className="text-xs">
                Occupied shift slots vs active capacity ({metrics.activeSeats * metrics.activeShifts} slots)
              </CardDescription>
            </div>
            <div className="inline-flex rounded-lg border bg-slate-50 p-0.5 text-xs">
              {(['daily', 'weekly', 'monthly'] as const).map((mode) => {
                const active = occRange === mode;
                const label = mode === 'daily' ? 'Day' : mode === 'weekly' ? 'Week' : 'Month';
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setOccRange(mode)}
                    className="rounded-md px-2.5 py-1 font-medium transition-colors"
                    style={
                      active
                        ? { backgroundColor: theme.primary, color: theme.primaryContrast }
                        : { color: '#475569' }
                    }
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </CardHeader>
          <CardContent>
            <OccupancyAreaChart
              data={occupancySeries}
              primaryColor={theme.primary}
              accentColor={theme.accent}
            />
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-slate-200/80 bg-white shadow-xs lg:col-span-5">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold">Monthly Fee Collections</CardTitle>
            <CardDescription className="text-xs">
              Collected revenue vs operating expenses (last 6 months)
            </CardDescription>
          </CardHeader>
          <CardContent>
            <RevenueBarChart
              data={analytics?.monthlyRevenue ?? []}
              currency={library.currency}
              primaryColor={theme.primary}
              accentColor={theme.accent}
            />
          </CardContent>
        </Card>
      </div>

      {/* ANALYTICS ROW 2: SHIFT-WISE OCCUPANCY + PAYMENT STATUS */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="rounded-2xl border-slate-200/80 bg-white shadow-xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold">Shift-Wise Occupancy</CardTitle>
            <CardDescription className="text-xs">
              Active bookings distributed across configured library shifts
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DoughnutBreakdownChart
              slices={shiftSlices}
              centerValue={String(metrics.activeBookings)}
              centerLabel="Active Slots"
              emptyText="No active shifts or seat bookings configured yet."
            />
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-slate-200/80 bg-white shadow-xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold">Invoice &amp; Payment Status</CardTitle>
            <CardDescription className="text-xs">
              Breakdown across paid, pending, and overdue student invoices
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DoughnutBreakdownChart
              slices={paymentSlices}
              centerValue={String(
                (paymentStatus?.paidCount ?? 0) +
                  (paymentStatus?.pendingCount ?? 0) +
                  (paymentStatus?.overdueCount ?? 0),
              )}
              centerLabel="Invoices"
              emptyText="No student invoices issued yet."
            />
          </CardContent>
        </Card>
      </div>

      {/* SETUP CHECKLIST + WEBSITE & PLAN */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="rounded-2xl border-slate-200/80 bg-white shadow-xs lg:col-span-2">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base font-semibold">Library Setup Checklist</CardTitle>
                <CardDescription className="text-xs">
                  Complete these milestones to launch bookings, branded receipts, and your public website.
                </CardDescription>
              </div>
              <Badge
                variant="secondary"
                style={{
                  backgroundColor: theme.primarySoft,
                  color: theme.primary,
                  borderColor: theme.primaryBorder,
                }}
              >
                {completedSteps} / {checklistItems.length} ({setupProgressPct}%)
              </Badge>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${setupProgressPct}%`, background: theme.gradient }}
              />
            </div>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {checklistItems.map((item) => (
              <div
                key={item.label}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/40 px-3.5 py-2.5 text-sm transition-colors hover:bg-white"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  {item.done ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <Circle className="h-4 w-4 shrink-0 text-slate-400" />
                  )}
                  <span
                    className={`min-w-0 break-words ${
                      item.done ? 'font-medium text-emerald-900' : 'text-slate-700'
                    }`}
                  >
                    {item.label}
                  </span>
                </div>
                {item.to && (
                  <Link to={item.to} className="shrink-0">
                    <Button variant="outline" size="sm" className="h-7 rounded-lg text-xs">
                      Configure
                    </Button>
                  </Link>
                )}
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-slate-200/80 bg-white shadow-xs">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base font-semibold">
              <Globe className="h-4 w-4" style={{ color: theme.primary }} />
              Website &amp; Plan
            </CardTitle>
            <CardDescription className="text-xs">
              Tenant domain, theme &amp; subscription capacity
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">Assigned Subdomain / Domain</p>
              <p className="break-all font-medium text-slate-900">
                {library.domainHostname ?? `${library.subdomainSlug}.library.masterdesk.in`}
              </p>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Website Status</span>
              <Badge variant={setupChecklist.websitePublished ? 'success' : 'secondary'}>
                {setupChecklist.websitePublished ? 'Published' : 'Draft'}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Account Status</span>
              <Badge variant={library.status === 'ACTIVE' ? 'success' : 'warning'}>
                {library.status}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Dashboard Theme</span>
              <Link
                to="/owner/website"
                className="inline-flex items-center gap-1.5 text-xs font-medium hover:underline"
                style={{ color: theme.primary }}
              >
                <span
                  className="inline-block h-3.5 w-3.5 rounded-full border border-white shadow-2xs"
                  style={{ backgroundColor: theme.primary }}
                  title={`Primary: ${theme.primary}`}
                />
                <span
                  className="inline-block h-3.5 w-3.5 rounded-full border border-white shadow-2xs"
                  style={{ backgroundColor: theme.accent }}
                  title={`Accent: ${theme.accent}`}
                />
                <Palette className="h-3 w-3" />
                Customize
              </Link>
            </div>
            {subscription && (
              <>
                <div className="flex items-center justify-between border-t pt-2.5">
                  <span className="text-xs text-muted-foreground">Plan</span>
                  <span className="font-medium text-slate-900">
                    {subscription.planName} ({subscription.status})
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Capacity Limits</span>
                  <span className="text-xs text-slate-700">
                    {subscription.maxSeats} seats / {subscription.maxFloors} floors
                  </span>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* RECENT BOOKINGS + RECENT PAYMENTS + RECENT ADMISSIONS */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="rounded-2xl border-slate-200/80 bg-white shadow-xs">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold">Recent Bookings</CardTitle>
                <CardDescription className="text-xs">Latest student seat assignments</CardDescription>
              </div>
              <Link to="/owner/seats">
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs">
                  <Plus className="mr-1 h-3 w-3" />
                  Assign
                </Button>
              </Link>
            </div>
          </CardHeader>
          <CardContent>
            {recentBookings.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No seat bookings recorded yet.
              </p>
            ) : (
              <div className="divide-y text-sm">
                {recentBookings.map((b) => (
                  <div key={b.id} className="flex items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{b.studentName}</p>
                      <p className="text-xs text-muted-foreground">
                        Seat #{b.seatNumber} • {b.shiftName} ({b.shortLabel})
                      </p>
                    </div>
                    <Badge variant={b.status === 'BOOKED' ? 'success' : 'outline'} className="shrink-0">
                      {b.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-slate-200/80 bg-white shadow-xs">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold">Recent Payments</CardTitle>
                <CardDescription className="text-xs">Latest recorded fee payments</CardDescription>
              </div>
              <Link to="/owner/billing">
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs">
                  <Receipt className="mr-1 h-3 w-3" />
                  Billing
                </Button>
              </Link>
            </div>
          </CardHeader>
          <CardContent>
            {recentPayments.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No fee payments recorded yet.
              </p>
            ) : (
              <div className="divide-y text-sm">
                {recentPayments.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{p.studentName}</p>
                      <p className="text-xs text-muted-foreground">{p.method}</p>
                    </div>
                    <span className="shrink-0 font-semibold text-emerald-700">
                      {library.currency} {p.amount.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-slate-200/80 bg-white shadow-xs">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold">Recent Admissions</CardTitle>
                <CardDescription className="text-xs">Latest student admissions</CardDescription>
              </div>
              <Link to="/owner/students">
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs">
                  <Users className="mr-1 h-3 w-3" />
                  Students
                </Button>
              </Link>
            </div>
          </CardHeader>
          <CardContent>
            {recentAdmissions.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No student admissions recorded yet.
              </p>
            ) : (
              <div className="divide-y text-sm">
                {recentAdmissions.map((a) => (
                  <div key={a.id} className="flex items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{a.studentName}</p>
                      <p className="text-xs text-muted-foreground">#{a.admissionNo}</p>
                    </div>
                    <Badge variant="outline" className="shrink-0">
                      {a.status}
                    </Badge>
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
