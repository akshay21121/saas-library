import { zodResolver } from '@hookform/resolvers/zod';
import { passwordSchema } from '@librarypilot/shared';
import { CheckCircle2, KeyRound, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError, activateAccountApi } from '@/lib/api';

const formSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

type FormValues = z.infer<typeof formSchema>;

export function ActivateAccountPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [activatedEmail, setActivatedEmail] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { password: '', confirmPassword: '' },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    if (!token) {
      setServerError('Missing activation token in URL.');
      return;
    }
    try {
      const result = await activateAccountApi({ token, password: values.password });
      setActivatedEmail(result.email);
    } catch (err) {
      setServerError(
        err instanceof ApiClientError ? err.message : 'Unable to activate account.',
      );
    }
  });

  return (
    <div className="md-app-canvas flex min-h-screen items-center justify-center px-4 py-12">
      <Card className="w-full max-w-md overflow-hidden shadow-xl">
        <div className="h-1.5 w-full bg-gradient-to-r from-[#123B60] via-blue-600 to-[#F28C28]" />
        <CardHeader className="text-center">
          <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#123B60] to-[#F28C28] text-white shadow-sm">
            <KeyRound className="h-5 w-5" />
          </div>
          <CardTitle className="text-xl text-[#123B60]">Activate Your Library Account</CardTitle>
          <CardDescription>
            Set a secure password to activate your LibraryPilot owner account.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {activatedEmail ? (
            <div className="space-y-4">
              <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Account <strong>{activatedEmail}</strong> is now active. You can sign in below.
                </span>
              </div>
              <Link to="/login" className="block">
                <Button className="w-full">Continue to Login</Button>
              </Link>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="space-y-4" noValidate>
              {!token && (
                <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  No activation token found. Use the exact link from your welcome email.
                </div>
              )}
              {serverError && (
                <div
                  role="alert"
                  className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                >
                  {serverError}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="password">New Password</Label>
                <Input id="password" type="password" {...form.register('password')} />
                <p className="text-xs text-muted-foreground">
                  Minimum 8 characters with uppercase, lowercase, and a number.
                </p>
                {form.formState.errors.password && (
                  <p className="text-xs text-red-600">{form.formState.errors.password.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="confirmPassword">Confirm Password</Label>
                <Input
                  id="confirmPassword"
                  type="password"
                  {...form.register('confirmPassword')}
                />
                {form.formState.errors.confirmPassword && (
                  <p className="text-xs text-red-600">
                    {form.formState.errors.confirmPassword.message}
                  </p>
                )}
              </div>

              <Button
                type="submit"
                className="w-full"
                disabled={form.formState.isSubmitting || !token}
              >
                {form.formState.isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Activate & Set Password
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
