import { useQuery } from '@tanstack/react-query';
import { Building2, Globe, ShieldCheck } from 'lucide-react';
import { Link, Route, Routes } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { fetchApiHealth } from '@/lib/api';
import { getClientHostClassification } from '@/lib/host';

function PlatformLandingShell() {
  const hostInfo = getClientHostClassification();
  const healthQuery = useQuery({
    queryKey: ['api-health'],
    queryFn: fetchApiHealth,
    retry: false,
  });

  const isTenantHost =
    hostInfo.kind === 'TENANT_SUBDOMAIN' || hostInfo.kind === 'CUSTOM_DOMAIN';

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <span className="text-lg font-bold tracking-tight">LibraryPilot</span>
              <p className="text-xs text-muted-foreground">
                {isTenantHost ? `Tenant Host: ${hostInfo.host}` : 'Multi-Tenant Library SaaS'}
              </p>
            </div>
          </div>
          <nav className="flex items-center gap-3">
            <Link to="/admin">
              <Button variant="outline" size="sm">
                Supreme Admin
              </Button>
            </Link>
            <Link to="/owner">
              <Button size="sm">Library Owner</Button>
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-10 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">Phase 1 Foundation</Badge>
          <Badge variant="outline">
            <Globe className="mr-1.5 h-3.5 w-3.5" />
            Host Mode: {hostInfo.kind}
            {hostInfo.slug ? ` (${hostInfo.slug})` : ''}
          </Badge>
          {healthQuery.isSuccess ? (
            <Badge variant="success">
              <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
              API Online ({healthQuery.data.environment})
            </Badge>
          ) : healthQuery.isLoading ? (
            <Badge variant="warning">Checking API...</Badge>
          ) : (
            <Badge variant="outline">API Offline (start @librarypilot/api)</Badge>
          )}
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>SaaS Platform Shell</CardTitle>
              <CardDescription>Main domain & dynamic CMS foundation</CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Routes incoming traffic cleanly across <code>library.masterdesk.in</code>,{' '}
              <code>*.library.masterdesk.in</code>, and verified custom domains.
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Supreme Admin Portal</CardTitle>
              <CardDescription>Platform provisioning & read-only inspection</CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Dedicated control plane for creating libraries, managing subscriptions, CMS, leads,
              and read-only tenant auditing.
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Library Owner Workspace</CardTitle>
              <CardDescription>Floor plans, shifts, students, fees & website</CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Isolated tenant workspace ready for Phase 2 PostgreSQL RLS and Phase 6 Konva floor
              plan studio.
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}

function RoleShellPlaceholder({ title, description }: { title: string; description: string }) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <Card>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent>
          <Link to="/">
            <Button variant="outline">Back to Home</Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<PlatformLandingShell />} />
      <Route
        path="/admin/*"
        element={
          <RoleShellPlaceholder
            title="Supreme Admin Portal"
            description="Authentication and library provisioning will be wired in Phases 3 and 4."
          />
        }
      />
      <Route
        path="/owner/*"
        element={
          <RoleShellPlaceholder
            title="Library Owner Dashboard"
            description="Tenant authentication and owner workspace will be wired in Phases 3 and 5."
          />
        }
      />
      <Route
        path="*"
        element={
          <RoleShellPlaceholder
            title="Page Not Found"
            description="The requested route does not exist."
          />
        }
      />
    </Routes>
  );
}
