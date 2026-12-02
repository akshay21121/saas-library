import { LogOut, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { logoutApi } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';

export function AdminShellPage() {
  const navigate = useNavigate();
  const { user } = useAuthStore();

  const handleLogout = async () => {
    await logoutApi();
    navigate('/login', { replace: true });
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">Supreme Admin Portal</h1>
            <Badge variant="success">
              <ShieldCheck className="mr-1 h-3.5 w-3.5" />
              {user?.role}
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
          <CardTitle>Authentication & RBAC Active</CardTitle>
          <CardDescription>
            Phase 4 will add Library Provisioning, Subscription Management, Welcome Emails, and
            Read-Only Library Inspection launch controls here.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Session secured with Argon2id password hashing, rotating HTTP-only refresh tokens, and
          role-guarded API endpoints.
        </CardContent>
      </Card>
    </div>
  );
}
