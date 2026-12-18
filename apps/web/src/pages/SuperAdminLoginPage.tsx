import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, type LoginInput } from '@librarypilot/shared';
import { Loader2, LockKeyhole, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { OtpVerificationForm } from '@/components/auth/OtpVerificationForm';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  adminLoginApi,
  ApiClientError,
  type AuthResponsePayload,
  type OtpChallengePayload,
} from '@/lib/api';
import { getClientHostClassification } from '@/lib/host';
import { useAuthStore } from '@/store/authStore';

export function SuperAdminLoginPage() {
  const navigate = useNavigate();
  const { user, setAuth } = useAuthStore();
  const [serverError, setServerError] = useState<string | null>(null);
  const [otpChallenge, setOtpChallenge] = useState<OtpChallengePayload | null>(null);

  const hostInfo = getClientHostClassification();
  const isTenantHost =
    hostInfo.kind === 'TENANT_SUBDOMAIN' || hostInfo.kind === 'CUSTOM_DOMAIN';

  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  if (isTenantHost) {
    return (
      <div className="md-app-canvas flex min-h-screen items-center justify-center px-4 py-12">
        <Card className="w-full max-w-md overflow-hidden border-slate-200 shadow-lg">
          <div className="h-1.5 w-full bg-rose-500" />
          <CardHeader className="text-center">
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <CardTitle>Super Admin Portal Unavailable</CardTitle>
            <CardDescription>
              Platform administration is strictly restricted to the main platform domain.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center gap-2">
            <Link to="/">
              <Button variant="outline">Back to Library Website</Button>
            </Link>
            <Link to="/login">
              <Button>Library Owner Login</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (user) {
    return <Navigate to={user.role === 'SUPREME_ADMIN' ? '/admin' : '/owner'} replace />;
  }

  const onSubmitCredentials = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      const challenge = await adminLoginApi(values);
      setOtpChallenge(challenge);
    } catch (err) {
      setServerError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to verify Super Admin credentials. Please try again.',
      );
    }
  });

  const handleOtpVerified = (auth: AuthResponsePayload) => {
    setAuth(auth.accessToken, auth.user);
    navigate('/admin', { replace: true });
  };

  return (
    <div
      className="font-body flex min-h-screen items-center justify-center px-4 py-12 text-slate-100"
      style={{
        background:
          'radial-gradient(circle at 20% 15%, rgba(37,99,235,0.22), transparent 45%), radial-gradient(circle at 80% 85%, rgba(242,140,40,0.18), transparent 45%), #07192D',
      }}
    >
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#F28C28] to-amber-500 text-white shadow-lg ring-4 ring-orange-400/20">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-orange-300">
            LibraryPilot Control Plane
          </p>
          <h1 className="font-display mt-1 text-2xl font-bold tracking-tight text-white">
            Super Admin Console
          </h1>
          <p className="mt-1 text-sm text-slate-300">
            Restricted platform operator access with mandatory Email OTP verification.
          </p>
        </div>

        <Card className="overflow-hidden border-white/15 bg-white text-slate-900 shadow-2xl">
          <div className="h-1.5 w-full bg-gradient-to-r from-[#123B60] via-blue-600 to-[#F28C28]" />
          <CardHeader className="pb-4">
            <CardTitle className="flex items-center gap-2 text-lg">
              <LockKeyhole className="h-4 w-4 text-slate-700" />
              {otpChallenge ? 'Verify One-Time Password' : 'Super Admin Sign In'}
            </CardTitle>
            <CardDescription>
              {otpChallenge
                ? 'Step 2 of 2 — Confirm the 6-digit code sent to your Super Admin email.'
                : 'Step 1 of 2 — Enter your platform administrator credentials.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {otpChallenge ? (
              <OtpVerificationForm
                challenge={otpChallenge}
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
                  <Label htmlFor="admin-email">Super Admin Email</Label>
                  <Input
                    id="admin-email"
                    type="email"
                    autoComplete="email"
                    placeholder="admin@library.masterdesk.in"
                    {...form.register('email')}
                  />
                  {form.formState.errors.email && (
                    <p className="text-xs text-red-600">{form.formState.errors.email.message}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="admin-password">Password</Label>
                    <Link to="/forgot-password" className="text-xs text-blue-700 hover:underline">
                      Forgot password?
                    </Link>
                  </div>
                  <Input
                    id="admin-password"
                    type="password"
                    autoComplete="current-password"
                    {...form.register('password')}
                  />
                  {form.formState.errors.password && (
                    <p className="text-xs text-red-600">
                      {form.formState.errors.password.message}
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  className="w-full bg-slate-900 text-white hover:bg-slate-800"
                  disabled={form.formState.isSubmitting}
                >
                  {form.formState.isSubmitting && (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  )}
                  Continue with Email OTP
                </Button>
              </form>
            )}
          </CardContent>
        </Card>

        <p className="text-center text-xs text-slate-500">
          Every login issues a single-use 6-digit OTP to the verified administrator email address.
        </p>
      </div>
    </div>
  );
}
