import { Building2, LogOut } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { logoutApi } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';

export function OwnerShellPage() {
  const navigate = useNavigate();
  const { user } = useAuthStore();

  const isReadOnly = user?.inspection?.readOnly === true;
  const libraryName = user?.inspection?.tenantName ?? user?.tenantName ?? 'Library Workspace';

  const handleLogout = async () => {
    await logoutApi();
    navigate('/login', { replace: true });
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-primary" />
            <h1 className="text-2xl font-bold tracking-tight">{libraryName}</h1>
            <Badge variant={isReadOnly ? 'warning' : 'secondary'}>
              {isReadOnly ? 'READ_ONLY_INSPECTION' : user?.role}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Signed in as {user?.name} ({user?.email})
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={handleLogout}>
          <LogOut className="mr-2 h-4 w-4" />
          Sign Out
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Library Owner Workspace</CardTitle>
          <CardDescription>
            Phase 5+ will build out Library Branding, Visual Floor Plan Builder, Shifts, Fees,
            Students, Invoices, and Public Website Builder inside this tenant-isolated workspace.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          {isReadOnly
            ? 'Read-only inspection mode is active: all mutation APIs reject changes with 403 READ_ONLY_ACCESS_DENIED.'
            : 'All requests are scoped strictly to your library tenant on the server.'}
        </CardContent>
      </Card>
    </div>
  );
}
