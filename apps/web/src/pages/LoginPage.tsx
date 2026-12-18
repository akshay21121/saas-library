import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, type LoginInput } from '@librarypilot/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Building2, Globe2, Loader2, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { OtpVerificationForm } from '@/components/auth/OtpVerificationForm';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  ApiClientError,
  fetchPublicAuthContextApi,
  ownerLoginApi,
  type AuthResponsePayload,
  type OtpChallengePayload,
} from '@/lib/api';
import { getClientHostClassification } from '@/lib/host';
import { useAuthStore } from '@/store/authStore';

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, setAuth } = useAuthStore();
  const [serverError, setServerError] = useState<string | null>(null);
  const [otpChallenge, setOtpChallenge] = useState<OtpChallengePayload | null>(null);
  const [workspaceSlug, setWorkspaceSlug] = useState('');

  const slugParam = searchParams.get('slug')?.trim().toLowerCase() || '';
  const rawNext = searchParams.get('next')?.trim() || '';
  const safeNextPath =
    rawNext.startsWith('/owner') &&
    !rawNext.startsWith('//') &&
    !/^https?:/i.test(rawNext)
      ? rawNext
      : null;
  const hostInfo = getClientHostClassification();
  const isTenantHost =
    hostInfo.kind === 'TENANT_SUBDOMAIN' || hostInfo.kind === 'CUSTOM_DOMAIN';
  const isMainSaasPortalFinder = hostInfo.kind === 'SAAS_MAIN' && !slugParam;

  const authContextQuery = useQuery({
    queryKey: ['public-auth-context', hostInfo.host, slugParam],
    queryFn: () => fetchPublicAuthContextApi(slugParam || undefined),
    enabled: !isMainSaasPortalFinder,
    retry: false,
  });

  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  if (user) {
    return (
      <Navigate
        to={
          user.role === 'SUPREME_ADMIN'
            ? '/admin'
            : safeNextPath || '/owner'
        }
        replace
      />
    );
  }

  if (isMainSaasPortalFinder) {
    const mainDomain =
      import.meta.env.VITE_MAIN_SAAS_DOMAIN?.trim().toLowerCase() ||
      import.meta.env.VITE_MAIN_DOMAIN?.trim().toLowerCase() ||
      hostInfo.host ||
      'library.masterdesk.in';

    const handleWorkspaceRedirect = (event: React.FormEvent) => {
      event.preventDefault();
      const cleaned = workspaceSlug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
      if (!cleaned) return;
      window.location.href = `${window.location.protocol}//${cleaned}.${mainDomain}/login`;
    };

    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
        <Card className="w-full max-w-md border-slate-200 shadow-lg">
          <CardHeader className="space-y-2 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-blue-600 text-white">
              <Globe2 className="h-5 w-5" />
            </div>
            <CardTitle className="text-xl">Library Owner Sign In</CardTitle>
            <CardDescription>
              Every library has its own dedicated login portal on its subdomain or custom domain.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleWorkspaceRedirect} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="workspace-slug">Your Library Subdomain</Label>
                <div className="flex items-center rounded-md border border-input bg-white pr-3 focus-within:ring-2 focus-within:ring-ring">
                  <Input
                    id="workspace-slug"
                    value={workspaceSlug}
                    onChange={(e) => setWorkspaceSlug(e.target.value)}
                    placeholder="apex"
                    className="border-0 focus-visible:ring-0"
                    required
                  />
                  <span className="shrink-0 text-xs font-medium text-slate-500">
                    .{mainDomain}/login
                  </span>
                </div>
              </div>
              <Button type="submit" className="w-full">
                Continue to Library Portal
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
              <div className="text-center text-xs text-muted-foreground">
                <Link to="/" className="hover:underline">
                  Back to LibraryPilot Home
                </Link>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  const tenant = authContextQuery.data?.library ?? null;
  const unresolvedTenantHost =
    isTenantHost && !authContextQuery.isLoading && authContextQuery.isFetched && !tenant;

  if (unresolvedTenantHost) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
        <Card className="w-full max-w-md border-red-200">
          <CardHeader className="text-center">
            <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <CardTitle>Library Portal Not Found</CardTitle>
            <CardDescription>
              No active study library is registered for hostname <strong>{hostInfo.host}</strong>.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-center">
            <Link to="/">
              <Button variant="outline">Back to Home</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const primaryColor = tenant?.primaryColor || '#0f172a';
  const accentColor = tenant?.accentColor || tenant?.primaryColor || '#2563eb';
  const portalTitle = tenant ? `${tenant.name} Owner Portal` : 'Library Owner Portal';
  const portalSubtitle =
    tenant?.tagline ||
    (hostInfo.slug
      ? `${hostInfo.slug}.library.masterdesk.in — Sign in with Email OTP`
      : 'Sign in with your library owner credentials and Email OTP');

  const onSubmitCredentials = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      const challenge = await ownerLoginApi({
        ...values,
        tenantSlug: slugParam || undefined,
      });
      setOtpChallenge(challenge);
    } catch (err) {
      setServerError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to sign in. Please verify your credentials and try again.',
      );
    }
  });

  const handleOtpVerified = (auth: AuthResponsePayload) => {
    setAuth(auth.accessToken, auth.user);
    navigate(auth.user.role === 'SUPREME_ADMIN' ? '/admin' : safeNextPath || '/owner', {
      replace: true,
    });
  };

  return (
    <div
      className="flex min-h-screen items-center justify-center px-4 py-12"
      style={{
        background: `linear-gradient(135deg, ${primaryColor}12 0%, #f8fafc 55%, ${accentColor}12 100%)`,
      }}
    >
      <Card className="w-full max-w-md overflow-hidden border-slate-200 shadow-lg">
        <div className="h-2 w-full" style={{ backgroundColor: accentColor }} />
        <CardHeader className="space-y-2 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            {tenant?.logoUrl ? (
              <img
                src={tenant.logoUrl}
                alt={`${tenant.name} logo`}
                className="h-full w-full object-contain p-1"
              />
            ) : (
              <div
                className="flex h-full w-full items-center justify-center text-white"
                style={{ backgroundColor: primaryColor }}
              >
                <Building2 className="h-5 w-5" />
              </div>
            )}
          </div>
          <CardTitle className="text-xl text-slate-900">{portalTitle}</CardTitle>
          <CardDescription>{portalSubtitle}</CardDescription>
        </CardHeader>

        <CardContent>
          {otpChallenge ? (
            <OtpVerificationForm
              challenge={otpChallenge}
              accentColor={accentColor}
              onChallengeUpdated={setOtpChallenge}
              onVerified={handleOtpVerified}
              onCancel={() => {
                setOtpChallenge(null);
                setServerError(null);
              }}
            />
          ) : (
            <form onSubmit={onSubmitCredentials} className="space-y-4" noValidate>
              {serverError && (
                <div
                  role="alert"
                  className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                >
                  {serverError}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="email">Owner Email Address</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder={tenant ? `owner@${tenant.subdomainSlug}.com` : 'owner@library.com'}
                  {...form.register('email')}
                />
                {form.formState.errors.email && (
                  <p className="text-xs text-red-600">{form.formState.errors.email.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">Password</Label>
                  <Link
                    to="/forgot-password"
                    className="text-xs font-medium hover:underline"
                    style={{ color: accentColor }}
                  >
                    Forgot password?
                  </Link>
                </div>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  {...form.register('password')}
                />
                {form.formState.errors.password && (
                  <p className="text-xs text-red-600">{form.formState.errors.password.message}</p>
                )}
              </div>

              <Button
                type="submit"
                className="w-full text-white"
                disabled={form.formState.isSubmitting}
                style={{ backgroundColor: accentColor, borderColor: accentColor }}
              >
                {form.formState.isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Sign In with Email OTP
              </Button>

              <div className="text-center text-xs text-muted-foreground">
                <Link to={slugParam ? `/site/${slugParam}` : '/'} className="hover:underline">
                  Back to {tenant ? tenant.name : 'Home'}
                </Link>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
