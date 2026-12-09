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
  Palette,
  Receipt,
  Users,
} from 'lucide-react';
import { NavLink, Route, Routes, useNavigate } from 'react-router-dom';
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
  const { user } = useAuthStore();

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
    <div className="min-h-screen bg-slate-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={libraryName}
                className="h-9 w-9 rounded-lg border object-contain p-0.5"
              />
            ) : (
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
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

          <div className="flex items-center gap-2">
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

      <div className="mx-auto grid w-full max-w-[1600px] grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[230px_minmax(0,1fr)]">
        <aside className="min-w-0 space-y-1">
          <NavLink to="/owner" end className={navLinkClass}>
            <LayoutDashboard className="h-4 w-4" />
            Overview
          </NavLink>
          <NavLink to="/owner/floor-plan" className={navLinkClass}>
            <Grid2x2 className="h-4 w-4" />
            Floor Plan Builder
          </NavLink>
          <NavLink to="/owner/seats" className={navLinkClass}>
            <Armchair className="h-4 w-4" />
            Seats & Bookings
          </NavLink>
          <NavLink to="/owner/shifts-fees" className={navLinkClass}>
            <Clock className="h-4 w-4" />
            Shifts & Fees
          </NavLink>
          <NavLink to="/owner/students" className={navLinkClass}>
            <Users className="h-4 w-4" />
            Students & Attendance
          </NavLink>
          <NavLink to="/owner/billing" className={navLinkClass}>
            <Receipt className="h-4 w-4" />
            Invoices & WhatsApp
          </NavLink>
          <NavLink to="/owner/website" className={navLinkClass}>
            <Globe className="h-4 w-4" />
            Website & Domains
          </NavLink>
          <NavLink to="/owner/reports" className={navLinkClass}>
            <BarChart3 className="h-4 w-4" />
            Reports & Plan
          </NavLink>
          <NavLink to="/owner/settings" className={navLinkClass}>
            <Palette className="h-4 w-4" />
            Branding & Profile
          </NavLink>
        </aside>

        <main className="min-w-0">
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
