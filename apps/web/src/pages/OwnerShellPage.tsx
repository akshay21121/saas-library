import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Armchair,
  BarChart3,
  Building2,
  Clock,
  Globe,
  Grid2x2,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Palette,
  Receipt,
  ScanFace,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { OwnerNotificationDrawer } from '@/components/notifications/OwnerNotificationDrawer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { logoutApi } from '@/lib/api';
import { fetchOwnerNotifications, fetchOwnerOverview } from '@/lib/ownerApi';
import { buildTenantThemeTokens, TenantThemeContext } from '@/lib/tenantTheme';
import { useAuthStore } from '@/store/authStore';
import { FloorPlanBuilderPage } from './owner/FloorPlanBuilderPage';
import { NotificationsCenterPage } from './owner/NotificationsCenterPage';
import { OwnerBrandingPage } from './owner/OwnerBrandingPage';
import { OwnerOverviewPage } from './owner/OwnerOverviewPage';
import { SeatManagementPage } from './owner/SeatManagementPage';
import { ShiftsFeesPage } from './owner/ShiftsFeesPage';
import { StudentsAttendancePage } from './owner/StudentsAttendancePage';
import { SmartGatePage } from './owner/SmartGatePage';
import { BillingWhatsappPage } from './owner/BillingWhatsappPage';
import { WhatsappBroadcastPage } from './owner/WhatsappBroadcastPage';
import { WebsiteDomainsPage } from './owner/WebsiteDomainsPage';
import { SubscriptionReportsPage } from './owner/SubscriptionReportsPage';

export function OwnerShellPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuthStore();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
    setMobileNavOpen(false);
  }, [location.pathname]);

  const overviewQuery = useQuery({
    queryKey: ['owner-overview'],
    queryFn: fetchOwnerOverview,
  });

  const subAlertQuery = useQuery({
    queryKey: ['owner-notifications-drawer'],
    queryFn: () => fetchOwnerNotifications({ filter: 'all', limit: 15 }),
  });
  const subscriptionAlert = subAlertQuery.data?.subscriptionAlert;

  const isReadOnly = user?.inspection?.readOnly === true;
  const libraryName =
    overviewQuery.data?.library.name ??
    user?.inspection?.tenantName ??
    user?.tenantName ??
    'Library Workspace';
  const logoUrl = overviewQuery.data?.library.logoUrl;
  const unreadCount = overviewQuery.data?.metrics.unreadNotifications ?? 0;

  const themeTokens = useMemo(
    () =>
      buildTenantThemeTokens(
        overviewQuery.data?.theme?.primaryColor,
        overviewQuery.data?.theme?.accentColor,
      ),
    [overviewQuery.data?.theme?.primaryColor, overviewQuery.data?.theme?.accentColor],
  );

  const handleLogout = async () => {
    await logoutApi();
    navigate('/login', { replace: true });
  };

  const navItems = [
    { to: '/owner', end: true, label: 'Overview', icon: LayoutDashboard },
    { to: '/owner/floor-plan', end: false, label: 'Floor Plan Builder', icon: Grid2x2 },
    { to: '/owner/seats', end: false, label: 'Seats & Bookings', icon: Armchair },
    { to: '/owner/shifts-fees', end: false, label: 'Shifts & Fees', icon: Clock },
    { to: '/owner/students', end: false, label: 'Students & Attendance', icon: Users },
    { to: '/owner/gate', end: false, label: 'Smart Gate Access', icon: ScanFace },
    { to: '/owner/billing', end: false, label: 'Invoices & WhatsApp', icon: Receipt },
    { to: '/owner/broadcast', end: false, label: 'WhatsApp Broadcast', icon: Megaphone },
    { to: '/owner/website', end: false, label: 'Website & Domains', icon: Globe },
    { to: '/owner/reports', end: false, label: 'Reports & Plan', icon: BarChart3 },
    { to: '/owner/settings', end: false, label: 'Branding & Profile', icon: Palette },
  ];

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all ${
      isActive
        ? 'shadow-md ring-1 ring-white/20'
        : 'text-slate-200/90 hover:bg-white/10 hover:text-white'
    }`;

  const navLinkStyle = ({ isActive }: { isActive: boolean }) =>
    isActive
      ? {
          background: `linear-gradient(135deg, ${themeTokens.primary} 0%, ${themeTokens.accent} 100%)`,
          color: '#ffffff',
        }
      : undefined;

  return (
    <TenantThemeContext.Provider value={themeTokens}>
      <div
        style={{ ...themeTokens.cssVariables, backgroundColor: themeTokens.pageBg }}
        className="owner-panel-root flex min-h-screen flex-col overflow-x-hidden lg:h-screen lg:overflow-hidden"
      >
        <header className="sticky top-0 z-30 shrink-0 border-b border-slate-200/80 bg-white/95 shadow-xs backdrop-blur-md">
          <div
            className="h-1 w-full"
            style={{ background: themeTokens.gradient }}
          />
          <div className="mx-auto flex w-full max-w-[1640px] flex-wrap items-center justify-between gap-2.5 px-3 py-3 sm:gap-4 sm:px-6">
            <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
              <button
                type="button"
                aria-label="Toggle sidebar navigation"
                aria-expanded={mobileNavOpen}
                onClick={() => setMobileNavOpen((prev) => !prev)}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-2xs hover:bg-slate-50 lg:hidden"
              >
                {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </button>
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt={libraryName}
                  className="h-10 w-10 shrink-0 rounded-xl border border-slate-200/80 bg-white object-contain p-0.5 shadow-xs"
                />
              ) : (
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl shadow-xs"
                  style={{
                    background: themeTokens.gradient,
                    color: '#ffffff',
                  }}
                >
                  <Building2 className="h-5 w-5" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <h1 className="font-display text-sm font-bold leading-tight tracking-tight text-slate-900 sm:text-lg">
                    {libraryName}
                  </h1>
                  <Badge
                    variant={isReadOnly ? 'warning' : 'secondary'}
                    style={
                      !isReadOnly
                        ? {
                            backgroundColor: themeTokens.accentSoft,
                            color: themeTokens.primary,
                            borderColor: themeTokens.accentBorder,
                          }
                        : undefined
                    }
                  >
                    {isReadOnly ? 'READ_ONLY_INSPECTION' : user?.role}
                  </Badge>
                </div>
                <p className="truncate text-xs text-slate-500">
                  Signed in as <span className="font-medium text-slate-700">{user?.name}</span> ({user?.email})
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <OwnerNotificationDrawer
                fallbackUnreadCount={unreadCount}
                isReadOnly={isReadOnly}
              />
              <Button
                variant="outline"
                size="sm"
                onClick={handleLogout}
                className="rounded-xl border-slate-200/90 bg-white text-slate-700 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
              >
                <LogOut className="mr-1.5 h-4 w-4" />
                Sign Out
              </Button>
            </div>
          </div>
        </header>

        <div className="mx-auto flex min-h-0 w-full max-w-[1640px] flex-1 flex-col px-4 sm:px-6 lg:grid lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-6">
          <aside
            aria-label="Owner sidebar navigation"
            className={`${
              mobileNavOpen
                ? '-mx-4 block px-4 pb-4 pt-2 sm:-mx-6 sm:px-6'
                : 'hidden'
            } min-w-0 lg:mx-0 lg:block lg:h-full lg:overflow-y-auto lg:py-5 lg:pr-1`}
          >
            <div
              style={{
                background: themeTokens.sidebarBg,
                borderColor: themeTokens.sidebarBorder,
              }}
              className="flex flex-col justify-between rounded-2xl border p-3 shadow-lg lg:min-h-full"
            >
              <div>
                <div className="mb-2 flex items-center justify-between px-2.5 pt-1">
                  <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-300/80">
                    Workspace Menu
                  </span>
                  <span
                    className="h-1.5 w-6 rounded-full"
                    style={{ backgroundColor: themeTokens.accent }}
                  />
                </div>
                <nav className="space-y-1">
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        end={item.end}
                        className={navLinkClass}
                        style={navLinkStyle}
                        onClick={() => setMobileNavOpen(false)}
                      >
                        {({ isActive }) => (
                          <>
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                                isActive
                                  ? 'bg-white/20 text-white'
                                  : 'bg-white/10 text-orange-300/90 group-hover:bg-white/15 group-hover:text-white'
                              }`}
                            >
                              <Icon className="h-4 w-4" />
                            </span>
                            <span className="truncate">{item.label}</span>
                          </>
                        )}
                      </NavLink>
                    );
                  })}
                </nav>
              </div>

              <div className="mt-4 hidden rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-[11px] text-slate-300 lg:block">
                <div className="font-semibold text-white">MasterDesk Owner Portal</div>
                <div className="mt-0.5 text-slate-300/80">
                  {isReadOnly ? 'Read-Only Inspection Active' : 'Synchronized Multi-Tenant SaaS'}
                </div>
              </div>
            </div>
          </aside>

          <main
            ref={mainRef}
            className="min-w-0 flex-1 py-4 sm:py-5 lg:h-full lg:overflow-y-auto lg:pr-1"
          >
            {subscriptionAlert && (
              <div
                role="status"
                className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 shadow-2xs"
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    <strong>
                      {subscriptionAlert.isExpired
                        ? `MasterDesk Subscription Expired (${subscriptionAlert.planName})`
                        : `MasterDesk Subscription Expires in ${subscriptionAlert.daysRemaining} Day(s)`}
                    </strong>{' '}
                    • Plan: {subscriptionAlert.planName} • Expiry Date: {subscriptionAlert.expiryDate}
                  </span>
                </div>
                <Link
                  to="/owner/reports"
                  className="font-semibold text-amber-900 underline hover:text-amber-700"
                >
                  Review Subscription
                </Link>
              </div>
            )}
            <Routes>
              <Route index element={<OwnerOverviewPage />} />
              <Route path="floor-plan" element={<FloorPlanBuilderPage />} />
              <Route path="seats" element={<SeatManagementPage />} />
              <Route path="shifts-fees" element={<ShiftsFeesPage />} />
              <Route path="students" element={<StudentsAttendancePage />} />
              <Route path="gate" element={<SmartGatePage />} />
              <Route path="biometric" element={<SmartGatePage />} />
              <Route path="billing" element={<BillingWhatsappPage />} />
              <Route path="broadcast" element={<WhatsappBroadcastPage />} />
              <Route path="website" element={<WebsiteDomainsPage />} />
              <Route path="reports" element={<SubscriptionReportsPage />} />
              <Route path="settings" element={<OwnerBrandingPage />} />
              <Route path="notifications" element={<NotificationsCenterPage />} />
            </Routes>
          </main>
        </div>
      </div>
    </TenantThemeContext.Provider>
  );
}
