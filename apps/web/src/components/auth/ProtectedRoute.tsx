import type { AppRole } from '@librarypilot/shared';
import { Eye, Loader2 } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { refreshSession, stopInspectionApi } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';

interface ProtectedRouteProps {
  allowedRole: AppRole;
  allowInspection?: boolean;
  unauthenticatedFallback?: ReactNode;
  children: ReactNode;
}

export function ProtectedRoute({
  allowedRole,
  allowInspection = false,
  unauthenticatedFallback,
  children,
}: ProtectedRouteProps) {
  const navigate = useNavigate();
  const { user, isBootstrapping, setAuth } = useAuthStore();

  useEffect(() => {
    if (isBootstrapping && !user) {
      void refreshSession();
    }
  }, [isBootstrapping, user]);

  if (isBootstrapping && !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Verifying session...
        </div>
      </div>
    );
  }

  if (!user) {
    if (unauthenticatedFallback) {
      return <>{unauthenticatedFallback}</>;
    }
    return <Navigate to="/login" replace />;
  }

  const isInspectingOwnerPortal =
    allowInspection && user.role === 'SUPREME_ADMIN' && user.inspection?.readOnly === true;

  if (user.role !== allowedRole && !isInspectingOwnerPortal) {
    return <Navigate to={user.role === 'SUPREME_ADMIN' ? '/admin' : '/owner'} replace />;
  }

  const handleExitInspection = async () => {
    const res = await stopInspectionApi();
    setAuth(res.accessToken, res.user);
    navigate('/admin', { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-50">
      {isInspectingOwnerPortal && user.inspection && (
        <div className="border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-950">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-medium">
              <Eye className="h-4 w-4 text-amber-700" />
              <span>
                READ-ONLY INSPECTION MODE: Viewing{' '}
                <strong>{user.inspection.tenantName}</strong> ({user.inspection.subdomainSlug}
                .library.masterdesk.in). All edits are disabled.
              </span>
            </div>
            <Button variant="outline" size="sm" onClick={handleExitInspection}>
              Exit Inspection
            </Button>
          </div>
        </div>
      )}
      {children}
    </div>
  );
}
