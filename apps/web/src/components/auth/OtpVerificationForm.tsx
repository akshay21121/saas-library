import { zodResolver } from '@hookform/resolvers/zod';
import { OTP_CONFIG, verifyLoginOtpSchema } from '@librarypilot/shared';
import { ArrowLeft, KeyRound, Loader2, MailCheck, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  ApiClientError,
  resendLoginOtpApi,
  verifyLoginOtpApi,
  type AuthResponsePayload,
  type OtpChallengePayload,
} from '@/lib/api';

const otpInputSchema = verifyLoginOtpSchema.pick({ otp: true });
type OtpFormValues = z.infer<typeof otpInputSchema>;

interface OtpVerificationFormProps {
  challenge: OtpChallengePayload;
  accentColor?: string;
  onChallengeUpdated: (nextChallenge: OtpChallengePayload) => void;
  onVerified: (auth: AuthResponsePayload) => void;
  onCancel: () => void;
}

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function OtpVerificationForm({
  challenge,
  accentColor,
  onChallengeUpdated,
  onVerified,
  onCancel,
}: OtpVerificationFormProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);
  const [expiresLeft, setExpiresLeft] = useState<number>(
    challenge.expiresInSeconds ?? OTP_CONFIG.EXPIRY_SECONDS,
  );
  const [resendCooldown, setResendCooldown] = useState<number>(
    challenge.resendCooldownSeconds ?? OTP_CONFIG.RESEND_COOLDOWN_SECONDS,
  );

  const form = useForm<OtpFormValues>({
    resolver: zodResolver(otpInputSchema),
    defaultValues: { otp: '' },
  });

  useEffect(() => {
    setExpiresLeft(challenge.expiresInSeconds ?? OTP_CONFIG.EXPIRY_SECONDS);
    setResendCooldown(challenge.resendCooldownSeconds ?? OTP_CONFIG.RESEND_COOLDOWN_SECONDS);
    form.reset({ otp: '' });
  }, [challenge.challengeToken, challenge.expiresInSeconds, challenge.resendCooldownSeconds, form]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setExpiresLeft((prev) => (prev > 0 ? prev - 1 : 0));
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    setInfoMessage(null);
    try {
      const auth = await verifyLoginOtpApi({
        challengeToken: challenge.challengeToken,
        otp: values.otp,
      });
      onVerified(auth);
    } catch (err) {
      setServerError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to verify OTP. Please check the 6-digit code and try again.',
      );
    }
  });

  const handleResend = async () => {
    setServerError(null);
    setInfoMessage(null);
    setIsResending(true);
    try {
      const next = await resendLoginOtpApi({ challengeToken: challenge.challengeToken });
      onChallengeUpdated(next);
      setInfoMessage(`A fresh 6-digit OTP has been sent to ${next.maskedEmail}.`);
    } catch (err) {
      setServerError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to resend OTP right now. Please try again shortly.',
      );
    } finally {
      setIsResending(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div className="rounded-xl border border-blue-200 bg-gradient-to-r from-blue-50/80 to-indigo-50/50 p-3.5 text-sm text-slate-700">
        <div className="flex items-start gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
            <MailCheck className="h-4 w-4" />
          </div>
          <div className="space-y-0.5">
            <p className="font-semibold text-slate-900">Email Verification Required</p>
            <p className="text-xs text-slate-600">
              Enter the 6-digit verification code sent to{' '}
              <span className="font-semibold text-slate-900">{challenge.maskedEmail}</span>.
            </p>
          </div>
        </div>
      </div>

      {serverError && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {serverError}
        </div>
      )}

      {infoMessage && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {infoMessage}
        </div>
      )}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="otp-code">6-Digit Email OTP</Label>
          <span
            className={`text-xs font-medium ${
              expiresLeft <= 60 ? 'text-amber-600' : 'text-slate-500'
            }`}
          >
            Expires in {formatCountdown(expiresLeft)}
          </span>
        </div>
        <Input
          id="otp-code"
          type="text"
          inputMode="numeric"
          maxLength={OTP_CONFIG.LENGTH}
          autoComplete="one-time-code"
          placeholder="000000"
          className="text-center text-lg font-semibold tracking-[0.4em]"
          {...form.register('otp')}
        />
        {form.formState.errors.otp && (
          <p className="text-xs text-red-600">{form.formState.errors.otp.message}</p>
        )}
      </div>

      <Button
        type="submit"
        className="w-full"
        disabled={form.formState.isSubmitting || expiresLeft === 0}
        style={accentColor ? { backgroundColor: accentColor, borderColor: accentColor } : undefined}
      >
        {form.formState.isSubmitting ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        ) : (
          <KeyRound className="mr-2 h-4 w-4" />
        )}
        Verify OTP & Sign In
      </Button>

      <div className="flex items-center justify-between gap-2 pt-1 text-xs">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Use different account
        </button>

        <button
          type="button"
          onClick={() => void handleResend()}
          disabled={resendCooldown > 0 || isResending}
          className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline disabled:cursor-not-allowed disabled:text-slate-400 disabled:no-underline"
        >
          {isResending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          {resendCooldown > 0 ? `Resend OTP (${resendCooldown}s)` : 'Resend OTP'}
        </button>
      </div>
    </form>
  );
}
