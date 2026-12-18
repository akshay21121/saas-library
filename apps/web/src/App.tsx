import { Link, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getClientHostClassification } from '@/lib/host';
import { ActivateAccountPage } from '@/pages/ActivateAccountPage';
import { AdminShellPage } from '@/pages/AdminShellPage';
import { ForgotPasswordPage } from '@/pages/ForgotPasswordPage';
import { LoginPage } from '@/pages/LoginPage';
import { OwnerShellPage } from '@/pages/OwnerShellPage';
import { ResetPasswordPage } from '@/pages/ResetPasswordPage';
import { SuperAdminLoginPage } from '@/pages/SuperAdminLoginPage';
import { KioskOwnerEnrollPage } from '@/pages/kiosk/KioskOwnerEnrollPage';
import { SmartGateKioskPage } from '@/pages/kiosk/SmartGateKioskPage';
import { SaasMarketingSitePage } from '@/pages/public/SaasMarketingSitePage';
import { TenantPublicWebsitePage } from '@/pages/public/TenantPublicWebsitePage';

function RootHostDispatcher() {
  const hostInfo = getClientHostClassification();
  const isTenantHost =
    hostInfo.kind === 'TENANT_SUBDOMAIN' || hostInfo.kind === 'CUSTOM_DOMAIN';
  return isTenantHost ? <TenantPublicWebsitePage /> : <SaasMarketingSitePage />;
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<RootHostDispatcher />} />
      <Route path="/site" element={<TenantPublicWebsitePage />} />
      <Route path="/site/:slug" element={<TenantPublicWebsitePage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/kiosk" element={<SmartGateKioskPage />} />
      <Route path="/kiosk/enroll" element={<KioskOwnerEnrollPage />} />
      <Route path="/activate" element={<ActivateAccountPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route
        path="/admin/*"
        element={
          <ProtectedRoute
            allowedRole="SUPREME_ADMIN"
            unauthenticatedFallback={<SuperAdminLoginPage />}
          >
            <AdminShellPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/owner/*"
        element={
          <ProtectedRoute allowedRole="LIBRARY_OWNER" allowInspection>
            <OwnerShellPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="*"
        element={
          <div className="md-app-canvas flex min-h-screen items-center justify-center px-4 py-12">
            <Card className="w-full max-w-md overflow-hidden text-center shadow-lg">
              <div className="h-1.5 w-full bg-gradient-to-r from-[#123B60] via-blue-600 to-[#F28C28]" />
              <CardHeader className="space-y-2 pb-3">
                <div className="mx-auto inline-flex items-center rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-bold uppercase tracking-wider text-orange-700">
                  404 • Route Not Found
                </div>
                <CardTitle className="text-2xl text-[#123B60]">Page Not Found</CardTitle>
                <CardDescription>
                  The requested route does not exist or may have moved to another workspace address.
                </CardDescription>
              </CardHeader>
              <CardContent className="pb-6">
                <Link to="/">
                  <Button variant="default" className="w-full sm:w-auto">
                    Back to Home
                  </Button>
                </Link>
              </CardContent>
            </Card>
          </div>
        }
      />
    </Routes>
  );
}
