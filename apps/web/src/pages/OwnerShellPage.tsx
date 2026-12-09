import { useQuery } from '@tanstack/react-query';
import {
  Armchair,
  BarChart3,
  Bell,
  Building2,
  Clock,
  Globe,
  Grid2x2,
  LayoutDashboard,
  LogOut,
  Menu,
  Palette,
  Receipt,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { logoutApi } from '@/lib/api';
import { fetchOwnerOverview } from '@/lib/ownerApi';
import { useAuthStore } from '@/store/authStore';
import { FloorPlanBuilderPage } from './owner/FloorPlanBuilderPage';
import { OwnerBrandingPage } from './owner/OwnerBrandingPage';
import { OwnerOverviewPage } from './owner/OwnerOverviewPage';
import { SeatManagementPage } from './owner/SeatManagementPage';
import { ShiftsFeesPage } from './owner/ShiftsFeesPage';
import { StudentsAttendancePage } from './owner/StudentsAttendancePage';
import { BillingWhatsappPage } from './owner/BillingWhatsappPage';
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

  const isReadOnly = user?.inspection?.readOnly === true;
  const libraryName =
    overviewQuery.data?.library.name ??
    user?.inspection?.tenantName ??
    user?.tenantName ??
    'Library Workspace';
  const logoUrl = overviewQuery.data?.library.logoUrl;
  const unreadCount = overviewQuery.data?.metrics.unreadNotifications ?? 0;

  const handleLogout = async () => {
    await logoutApi();
    navigate('/login', { replace: true });
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
      isActive
        ? 'bg-primary text-primary-foreground'
        : 'text-slate-700 hover:bg-slate-100'
    }`;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 lg:h-screen lg:overflow-hidden">
      <header className="sticky top-0 z-30 shrink-0 border-b bg-white">
        <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Toggle sidebar navigation"
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen((prev) => !prev)}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 lg:hidden"
            >
              {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={libraryName}
                className="h-9 w-9 shrink-0 rounded-lg border object-contain p-0.5"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Building2 className="h-5 w-5" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-lg font-bold tracking-tight">{libraryName}</h1>
                <Badge variant={isReadOnly ? 'warning' : 'secondary'}>
                  {isReadOnly ? 'READ_ONLY_INSPECTION' : user?.role}
                </Badge>
              </div>
              <p className="truncate text-xs text-muted-foreground">
                Signed in as {user?.name} ({user?.email})
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div className="relative flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs text-muted-foreground">
              <Bell className="h-3.5 w-3.5" />
              <span>{unreadCount}</span>
            </div>
            <Button variant="outline" size="sm" onClick={handleLogout}>
              <LogOut className="mr-1.5 h-4 w-4" />
              Sign Out
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 flex-col px-4 sm:px-6 lg:grid lg:grid-cols-[230px_minmax(0,1fr)] lg:gap-6">
        <aside
          aria-label="Owner sidebar navigation"
          className={`${
            mobileNavOpen
              ? '-mx-4 block border-b bg-white px-4 py-3 sm:-mx-6 sm:px-6'
              : 'hidden'
          } min-w-0 space-y-1 lg:mx-0 lg:block lg:h-full lg:overflow-y-auto lg:border-b-0 lg:bg-transparent lg:px-0 lg:py-6 lg:pr-1`}
        >
          <NavLink to="/owner" end className={navLinkClass} onClick={() => setMobileNavOpen(false)}>
            <LayoutDashboard className="h-4 w-4 shrink-0" />
            Overview
          </NavLink>
          <NavLink to="/owner/floor-plan" className={navLinkClass} onClick={() => setMobileNavOpen(false)}>
            <Grid2x2 className="h-4 w-4 shrink-0" />
            Floor Plan Builder
          </NavLink>
          <NavLink to="/owner/seats" className={navLinkClass} onClick={() => setMobileNavOpen(false)}>
            <Armchair className="h-4 w-4 shrink-0" />
            Seats & Bookings
          </NavLink>
          <NavLink to="/owner/shifts-fees" className={navLinkClass} onClick={() => setMobileNavOpen(false)}>
            <Clock className="h-4 w-4 shrink-0" />
            Shifts & Fees
          </NavLink>
          <NavLink to="/owner/students" className={navLinkClass} onClick={() => setMobileNavOpen(false)}>
            <Users className="h-4 w-4 shrink-0" />
            Students & Attendance
          </NavLink>
          <NavLink to="/owner/billing" className={navLinkClass} onClick={() => setMobileNavOpen(false)}>
            <Receipt className="h-4 w-4 shrink-0" />
            Invoices & WhatsApp
          </NavLink>
          <NavLink to="/owner/website" className={navLinkClass} onClick={() => setMobileNavOpen(false)}>
            <Globe className="h-4 w-4 shrink-0" />
            Website & Domains
          </NavLink>
          <NavLink to="/owner/reports" className={navLinkClass} onClick={() => setMobileNavOpen(false)}>
            <BarChart3 className="h-4 w-4 shrink-0" />
            Reports & Plan
          </NavLink>
          <NavLink to="/owner/settings" className={navLinkClass} onClick={() => setMobileNavOpen(false)}>
            <Palette className="h-4 w-4 shrink-0" />
            Branding & Profile
          </NavLink>
        </aside>

        <main
          ref={mainRef}
          className="min-w-0 flex-1 py-4 sm:py-6 lg:h-full lg:overflow-y-auto lg:pr-1"
        >
          <Routes>
            <Route index element={<OwnerOverviewPage />} />
            <Route path="floor-plan" element={<FloorPlanBuilderPage />} />
            <Route path="seats" element={<SeatManagementPage />} />
            <Route path="shifts-fees" element={<ShiftsFeesPage />} />
            <Route path="students" element={<StudentsAttendancePage />} />
            <Route path="billing" element={<BillingWhatsappPage />} />
            <Route path="website" element={<WebsiteDomainsPage />} />
            <Route path="reports" element={<SubscriptionReportsPage />} />
            <Route path="settings" element={<OwnerBrandingPage />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
