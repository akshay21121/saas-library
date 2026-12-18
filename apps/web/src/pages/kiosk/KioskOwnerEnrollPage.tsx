import {
  FACE_CONSENT_TEXT_VERSION,
  KIOSK_PIN_REGEX,
  type FaceCaptureSampleInput,
} from '@librarypilot/shared';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  KeyRound,
  Loader2,
  LogOut,
  RefreshCw,
  ScanFace,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  VideoOff,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useInRouterContext, useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AlertBanner } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { OtpChallengePayload } from '@/lib/api';
import {
  buildFaceSamplePayload,
  createMediaPipeFaceLandmarker,
  type FaceLandmarkerController,
} from '@/lib/faceCapture';
import {
  KIOSK_TOKEN_STORAGE_KEY,
  kioskOwnerEnrollFaceApi,
  kioskOwnerGetStatusApi,
  kioskOwnerListStudentsApi,
  kioskOwnerLockApi,
  kioskOwnerLoginApi,
  kioskOwnerLogoutApi,
  kioskOwnerMemoryAuth,
  kioskOwnerResendOtpApi,
  kioskOwnerResumeApi,
  kioskOwnerSetupPinApi,
  kioskOwnerVerifyOtpApi,
  kioskOwnerVerifyPinApi,
  type KioskOwnerSessionDto,
  type KioskOwnerStudentItemDto,
} from '@/lib/smartGateApi';

const ENROLLMENT_POSES: Array<{ pose: FaceCaptureSampleInput['poseLabel']; prompt: string }> = [
  { pose: 'CENTER', prompt: 'Look straight into the camera (good front light).' },
  { pose: 'LEFT', prompt: 'Turn head slightly left (~12°) while staying centered.' },
  { pose: 'RIGHT', prompt: 'Turn head slightly right (~12°) while staying centered.' },
];

type UnlockStep = 'CHECKING' | 'PIN' | 'CREDENTIALS' | 'OTP' | 'SETUP_PIN' | 'UNLOCKED';

function useSafeNavigate() {
  const inRouter = useInRouterContext();
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const navigate = inRouter ? useNavigate() : null;
  return useCallback(
    (to: string, opts?: { replace?: boolean }) => {
      if (navigate) {
        navigate(to, opts);
      } else {
        window.location.assign(to);
      }
    },
    [navigate],
  );
}

export function KioskOwnerEnrollPage() {
  const safeNavigate = useSafeNavigate();
  const [kioskToken] = useState<string | null>(() => localStorage.getItem(KIOSK_TOKEN_STORAGE_KEY));

  // Lock/Unlock state (zero PIN/password in localStorage)
  const [step, setStep] = useState<UnlockStep>('CHECKING');
  const [session, setSession] = useState<KioskOwnerSessionDto | null>(() =>
    kioskOwnerMemoryAuth.getSession(),
  );
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinGrantToken, setPinGrantToken] = useState<string | undefined>(undefined);
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [otpChallenge, setOtpChallenge] = useState<OtpChallengePayload | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [pendingSession, setPendingSession] = useState<KioskOwnerSessionDto | null>(null);
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');

  // Scoped Student Enrollment state
  const [ownerInfo, setOwnerInfo] = useState<{ name: string; email: string } | null>(null);
  const [libraryName, setLibraryName] = useState('');
  const [students, setStudents] = useState<KioskOwnerStudentItemDto[]>([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [reEnrollConfirmed, setReEnrollConfirmed] = useState(false);
  const [capturedSamples, setCapturedSamples] = useState<FaceCaptureSampleInput[]>([]);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('environment');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraGuidance, setCameraGuidance] = useState(
    'Select a student and open camera to capture Front, Left, and Right poses.',
  );
  const [enrollFeedback, setEnrollFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [savingEnroll, setSavingEnroll] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<FaceLandmarkerController | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (landmarkerRef.current) {
      landmarkerRef.current.dispose();
      landmarkerRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  // Verify active unlocked session or attempt server-cookie resume on browser refresh
  useEffect(() => {
    if (!kioskToken) {
      safeNavigate('/kiosk', { replace: true });
      return;
    }

    const memSession = kioskOwnerMemoryAuth.getSession();
    if (memSession) {
      setSession(memSession);
      setStep('UNLOCKED');
      return;
    }

    let cancelled = false;
    const resume = async () => {
      try {
        const resumed = await kioskOwnerResumeApi(kioskToken);
        if (cancelled) return;
        kioskOwnerMemoryAuth.setSession(resumed);
        setSession(resumed);
        setStep('UNLOCKED');
      } catch {
        if (cancelled) return;
        try {
          const status = await kioskOwnerGetStatusApi(kioskToken);
          if (cancelled) return;
          setStep(status.pinConfigured ? 'PIN' : 'CREDENTIALS');
        } catch {
          if (!cancelled) setStep('PIN');
        }
      }
    };

    void resume();
    return () => {
      cancelled = true;
    };
  }, [kioskToken, safeNavigate]);

  const loadStudents = useCallback(
    async (activeSession: KioskOwnerSessionDto, q?: string) => {
      if (!kioskToken) return;
      setStudentsLoading(true);
      try {
        const res = await kioskOwnerListStudentsApi(kioskToken, activeSession.accessToken, q);
        setOwnerInfo(res.owner);
        setLibraryName(res.libraryName);
        setStudents(res.students);
      } catch (err: any) {
        if (err?.status === 401 || err?.status === 403) {
          kioskOwnerMemoryAuth.clear();
          setSession(null);
          stopCamera();
          setAuthError('Owner session locked or expired. Enter your 8-digit PIN to continue.');
          setStep('PIN');
          return;
        }
        setEnrollFeedback({ type: 'err', text: err?.message ?? 'Failed to load students.' });
      } finally {
        setStudentsLoading(false);
      }
    },
    [kioskToken, stopCamera],
  );

  useEffect(() => {
    if (step !== 'UNLOCKED' || !session) return;
    const handle = window.setTimeout(() => {
      void loadStudents(session, searchQuery);
    }, 150);
    return () => window.clearTimeout(handle);
  }, [loadStudents, searchQuery, session, step]);

  const selectedStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId) ?? null,
    [selectedStudentId, students],
  );
  const needsReEnrollConfirm = selectedStudent?.faceProfile?.status === 'ACTIVE';

  const handleBackToScanner = async () => {
    stopCamera();
    kioskOwnerMemoryAuth.clear();
    setSession(null);
    if (kioskToken) {
      await kioskOwnerLockApi(kioskToken).catch(() => undefined);
    }
    safeNavigate('/kiosk', { replace: true });
  };

  const handleOwnerLogout = async () => {
    stopCamera();
    kioskOwnerMemoryAuth.clear();
    setSession(null);
    if (kioskToken) {
      await kioskOwnerLogoutApi(kioskToken).catch(() => undefined);
    }
    safeNavigate('/kiosk', { replace: true });
  };

  const handlePinUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kioskToken) return;
    if (!KIOSK_PIN_REGEX.test(pinInput.trim())) {
      setAuthError('Enter your exact 8-digit Owner PIN.');
      return;
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await kioskOwnerVerifyPinApi(kioskToken, pinInput.trim());
      setPinInput('');
      if (res.status === 'AUTHENTICATED') {
        const s: KioskOwnerSessionDto = {
          accessToken: res.accessToken,
          user: res.user,
          sessionExpiresAt: res.sessionExpiresAt,
          pinConfigured: true,
        };
        kioskOwnerMemoryAuth.setSession(s);
        setSession(s);
        setStep('UNLOCKED');
        return;
      }
      setPinGrantToken(res.pinGrantToken);
      setStep('CREDENTIALS');
    } catch (err: any) {
      setAuthError(err?.message ?? 'Invalid 8-digit PIN.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kioskToken) return;
    setAuthBusy(true);
    setAuthError(null);
    try {
      const challenge = await kioskOwnerLoginApi(kioskToken, {
        email: emailInput.trim(),
        password: passwordInput,
        ...(pinGrantToken ? { pinGrantToken } : {}),
      });
      setPasswordInput('');
      setOtpChallenge(challenge);
      setStep('OTP');
    } catch (err: any) {
      setAuthError(err?.message ?? 'Invalid credentials.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kioskToken || !otpChallenge) return;
    setAuthBusy(true);
    setAuthError(null);
    try {
      const nextSession = await kioskOwnerVerifyOtpApi(kioskToken, {
        challengeToken: otpChallenge.challengeToken,
        otp: otpInput.trim(),
        ...(pinGrantToken ? { pinGrantToken } : {}),
      });
      setOtpInput('');
      if (nextSession.pinConfigured) {
        kioskOwnerMemoryAuth.setSession(nextSession);
        setSession(nextSession);
        setStep('UNLOCKED');
        return;
      }
      setPendingSession(nextSession);
      setStep('SETUP_PIN');
    } catch (err: any) {
      setAuthError(err?.message ?? 'Invalid OTP.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleResendOtp = async () => {
    if (!kioskToken || !otpChallenge) return;
    setAuthBusy(true);
    setAuthError(null);
    try {
      const next = await kioskOwnerResendOtpApi(kioskToken, otpChallenge.challengeToken);
      setOtpChallenge(next);
    } catch (err: any) {
      setAuthError(err?.message ?? 'Failed to resend OTP.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSetupPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kioskToken || !pendingSession) return;
    if (!KIOSK_PIN_REGEX.test(newPinInput.trim())) {
      setAuthError('PIN must be exactly 8 numeric digits.');
      return;
    }
    if (newPinInput.trim() !== confirmPinInput.trim()) {
      setAuthError('PIN confirmation does not match.');
      return;
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      await kioskOwnerSetupPinApi(kioskToken, pendingSession.accessToken, newPinInput.trim());
      const finalized = { ...pendingSession, pinConfigured: true };
      kioskOwnerMemoryAuth.setSession(finalized);
      setSession(finalized);
      setStep('UNLOCKED');
    } catch (err: any) {
      setAuthError(err?.message ?? 'Failed to save Kiosk PIN.');
    } finally {
      setAuthBusy(false);
    }
  };

  const startEnrollmentCamera = async (overrideFacing?: 'user' | 'environment') => {
    setCameraError(null);
    const facing = overrideFacing ?? facingMode;
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Browser camera access requires HTTPS.');
      return;
    }
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
      setCameraGuidance('Loading MediaPipe FaceLandmarker...');
      landmarkerRef.current = await createMediaPipeFaceLandmarker();
      setCameraGuidance(
        ENROLLMENT_POSES[capturedSamples.length]?.prompt ?? 'All 3 poses captured!',
      );
    } catch (err: any) {
      stopCamera();
      setCameraError(err?.message ?? 'Camera failed to initialize.');
    }
  };

  const captureNextPose = () => {
    if (!videoRef.current || !landmarkerRef.current) {
      setCameraError('Start camera first.');
      return;
    }
    const poseInfo = ENROLLMENT_POSES[capturedSamples.length] ?? ENROLLMENT_POSES[0]!;
    const analyzed = landmarkerRef.current.analyzeFrame(videoRef.current, true);
    setCameraGuidance(analyzed.guidance);
    if (!analyzed.ok || !analyzed.alignedCropBase64) {
      setEnrollFeedback({ type: 'err', text: analyzed.guidance });
      return;
    }

    const sample = buildFaceSamplePayload({
      imageBase64: analyzed.alignedCropBase64,
      poseLabel: poseInfo.pose,
      centeredScore: analyzed.centeredScore,
      yawDeg: analyzed.yawDeg,
      eyeOpenScore: analyzed.eyeOpenScore,
    });
    const next = [...capturedSamples, sample];
    setCapturedSamples(next);
    setEnrollFeedback({ type: 'ok', text: `Captured ${poseInfo.pose} pose (${next.length}/3).` });
    if (next.length < ENROLLMENT_POSES.length) {
      setCameraGuidance(ENROLLMENT_POSES[next.length]!.prompt);
    } else {
      setCameraGuidance('All 3 poses captured. Save Face Profile below.');
    }
  };

  const handleSaveEnrollment = async () => {
    if (!kioskToken || !session || !selectedStudent) return;
    if (needsReEnrollConfirm && !reEnrollConfirmed) {
      setEnrollFeedback({
        type: 'err',
        text: 'Confirm replacing this student’s existing active face profile before saving.',
      });
      return;
    }
    setSavingEnroll(true);
    setEnrollFeedback(null);
    try {
      await kioskOwnerEnrollFaceApi(kioskToken, session.accessToken, selectedStudent.id, {
        consentAccepted: true,
        consentTextVersion: FACE_CONSENT_TEXT_VERSION,
        replaceExisting: needsReEnrollConfirm ? reEnrollConfirmed : false,
        samples: capturedSamples,
      });
      setEnrollFeedback({
        type: 'ok',
        text: `Face profile saved for ${selectedStudent.fullName}. Ready for live entrance scanning.`,
      });
      setCapturedSamples([]);
      setConsentAccepted(false);
      setReEnrollConfirmed(false);
      stopCamera();
      await loadStudents(session, searchQuery);
    } catch (err: any) {
      if (err?.status === 401 || err?.status === 403) {
        kioskOwnerMemoryAuth.clear();
        setSession(null);
        stopCamera();
        setStep('PIN');
        return;
      }
      setEnrollFeedback({ type: 'err', text: err?.message ?? 'Failed to save face profile.' });
    } finally {
      setSavingEnroll(false);
    }
  };

  // Dedicated Lock Screen — never exposes enrollment controls until PIN/OTP verified
  if (step !== 'UNLOCKED' || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-4 text-white">
        <Card className="w-full max-w-md border-slate-700 bg-slate-900 text-white shadow-2xl">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-orange-400">
                <ShieldCheck className="h-5 w-5" />
                <span className="text-xs font-bold uppercase tracking-wider">Smart Gate Owner Access</span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => void handleBackToScanner()}
                className="text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <ArrowLeft className="mr-1 h-4 w-4" />
                Scanner
              </Button>
            </div>
            <CardTitle className="text-lg">
              {step === 'CHECKING' && 'Checking Owner Session...'}
              {step === 'PIN' && 'Enter 8-Digit Owner PIN'}
              {step === 'CREDENTIALS' && 'Verify Owner Credentials'}
              {step === 'OTP' && 'Enter Email Verification OTP'}
              {step === 'SETUP_PIN' && 'Set 8-Digit Kiosk Owner PIN'}
            </CardTitle>
            <CardDescription className="text-slate-400">
              {step === 'PIN' &&
                'Enter your 8-digit Owner PIN to unlock Student Face Enrollment.'}
              {step === 'CREDENTIALS' &&
                '12-hour Owner session required. Enter Owner Email and Password.'}
              {step === 'OTP' &&
                `Enter the 6-digit OTP sent to ${otpChallenge?.maskedEmail ?? 'owner email'}.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {authError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                {authError}
              </div>
            )}

            {step === 'CHECKING' && (
              <div className="flex items-center justify-center py-6 text-sm text-slate-300">
                <Loader2 className="mr-2 h-5 w-5 animate-spin text-orange-400" />
                Verifying Owner Unlock...
              </div>
            )}

            {step === 'PIN' && (
              <form onSubmit={handlePinUnlock} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="enroll-lock-pin" className="text-slate-200">
                    8-Digit Kiosk PIN
                  </Label>
                  <Input
                    id="enroll-lock-pin"
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={8}
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    className="border-slate-700 bg-slate-950 text-center font-mono text-lg tracking-[0.4em] text-white"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={authBusy || pinInput.length !== 8}
                  className="w-full bg-orange-500 font-bold text-white hover:bg-orange-600"
                >
                  <KeyRound className="mr-2 h-4 w-4" />
                  {authBusy ? 'Verifying...' : 'Unlock Face Enrollment'}
                </Button>
              </form>
            )}

            {step === 'CREDENTIALS' && (
              <form onSubmit={handleCredentialsSubmit} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="enroll-lock-email" className="text-slate-200">
                    Owner Email
                  </Label>
                  <Input
                    id="enroll-lock-email"
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    className="border-slate-700 bg-slate-950 text-white"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="enroll-lock-password" className="text-slate-200">
                    Password
                  </Label>
                  <Input
                    id="enroll-lock-password"
                    type="password"
                    required
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    className="border-slate-700 bg-slate-950 text-white"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={authBusy || !emailInput.trim() || !passwordInput}
                  className="w-full bg-orange-500 font-bold text-white hover:bg-orange-600"
                >
                  {authBusy ? 'Sending OTP...' : 'Continue to Email OTP'}
                </Button>
              </form>
            )}

            {step === 'OTP' && (
              <form onSubmit={handleOtpSubmit} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="enroll-lock-otp" className="text-slate-200">
                    6-Digit Email OTP
                  </Label>
                  <Input
                    id="enroll-lock-otp"
                    inputMode="numeric"
                    maxLength={6}
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="border-slate-700 bg-slate-950 text-center font-mono text-lg tracking-[0.35em] text-white"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={authBusy || otpInput.length !== 6}
                  className="w-full bg-orange-500 font-bold text-white hover:bg-orange-600"
                >
                  {authBusy ? 'Verifying...' : 'Verify & Unlock'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={authBusy}
                  onClick={() => void handleResendOtp()}
                  className="w-full text-xs text-slate-300 hover:bg-slate-800"
                >
                  Resend OTP
                </Button>
              </form>
            )}

            {step === 'SETUP_PIN' && (
              <form onSubmit={handleSetupPinSubmit} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="enroll-setup-pin" className="text-slate-200">
                    New 8-Digit PIN
                  </Label>
                  <Input
                    id="enroll-setup-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={newPinInput}
                    onChange={(e) => setNewPinInput(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    className="border-slate-700 bg-slate-950 text-center font-mono text-lg tracking-[0.35em] text-white"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="enroll-setup-confirm" className="text-slate-200">
                    Confirm 8-Digit PIN
                  </Label>
                  <Input
                    id="enroll-setup-confirm"
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={confirmPinInput}
                    onChange={(e) =>
                      setConfirmPinInput(e.target.value.replace(/\D/g, '').slice(0, 8))
                    }
                    className="border-slate-700 bg-slate-950 text-center font-mono text-lg tracking-[0.35em] text-white"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={authBusy || newPinInput.length !== 8 || confirmPinInput.length !== 8}
                  className="w-full bg-orange-500 font-bold text-white hover:bg-orange-600"
                >
                  {authBusy ? 'Saving PIN...' : 'Save PIN & Continue'}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  const expiryText = session.sessionExpiresAt
    ? new Date(session.sessionExpiresAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '12h';

  return (
    <div className="md-app-canvas min-h-screen text-slate-900">
      {/* Dedicated Scoped Header — NO Owner Dashboard Sidebar / Navigation */}
      <header className="sticky top-0 z-20 border-b border-slate-200/90 bg-white/95 shadow-xs backdrop-blur-md">
        <div className="h-1 w-full bg-gradient-to-r from-[#123B60] via-blue-600 to-[#F28C28]" />
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#F28C28]">
              <ScanFace className="h-4 w-4" />
              <span>Smart Gate Face Enrollment</span>
              <Badge variant="accent" className="text-[10px]">
                Kiosk Scoped
              </Badge>
            </div>
            <h1 className="font-display truncate text-base font-bold text-[#123B60]">
              {libraryName || 'Library Smart Gate'}
            </h1>
            <p className="truncate text-xs text-slate-500">
              Owner: {ownerInfo?.name ?? session.user.name} ({ownerInfo?.email ?? session.user.email}) • Session valid until {expiryText}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleBackToScanner()}
              className="border-slate-300"
            >
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              Back to Scanner
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void handleOwnerLogout()}
              className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
            >
              <LogOut className="mr-1.5 h-4 w-4" />
              Sign Out Owner
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
        {enrollFeedback && (
          <AlertBanner
            tone={enrollFeedback.type === 'ok' ? 'success' : 'error'}
            onDismiss={() => setEnrollFeedback(null)}
          >
            {enrollFeedback.text}
          </AlertBanner>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          {/* Student Search & Selection */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">1. Find Student for Face Enrollment</CardTitle>
              <CardDescription>
                Search active library students by name, admission ID, or mobile number.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  aria-label="Search Students"
                  placeholder="Search name, ADM ID, or mobile..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9"
                />
              </div>

              <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                {studentsLoading && (
                  <div className="flex items-center justify-center py-8 text-xs text-slate-500">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading students...
                  </div>
                )}

                {!studentsLoading && students.length === 0 && (
                  <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                    No matching students found.
                  </div>
                )}

                {students.map((student) => {
                  const isSelected = student.id === selectedStudentId;
                  const isEnrolled = student.faceProfile?.status === 'ACTIVE';
                  return (
                    <button
                      key={student.id}
                      type="button"
                      onClick={() => {
                        setSelectedStudentId(student.id);
                        setCapturedSamples([]);
                        setConsentAccepted(false);
                        setReEnrollConfirmed(false);
                        setEnrollFeedback(null);
                      }}
                      className={`flex w-full items-start justify-between gap-2 rounded-xl border p-3 text-left transition ${
                        isSelected
                          ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-slate-900">
                          {student.fullName}
                        </div>
                        <div className="text-xs text-slate-500">
                          {student.admissionNo ?? 'No Admission #'} • {student.mobile}
                        </div>
                        {student.activeShifts.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {student.activeShifts.map((sh) => (
                              <span
                                key={sh.shiftId}
                                className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
                              >
                                {sh.shiftName} ({sh.startTime}–{sh.endTime})
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <Badge variant={isEnrolled ? 'success' : 'secondary'}>
                        {isEnrolled ? 'Enrolled' : 'Not Enrolled'}
                      </Badge>
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          {/* Guided Face Capture & Re-Enroll Confirmation */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">2. Guided 3-Pose Face Capture</CardTitle>
              <CardDescription>
                Captures Front, slight Left, and slight Right samples. Raw photos are discarded after encrypted SFace template extraction.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {!selectedStudent ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
                  Select a student on the left to enroll or re-enroll their face profile.
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                    <div>
                      <div className="text-sm font-bold text-slate-900">
                        {selectedStudent.fullName}
                      </div>
                      <div className="text-xs text-slate-500">
                        Status:{' '}
                        {selectedStudent.faceProfile?.status === 'ACTIVE'
                          ? `ACTIVE (${selectedStudent.faceProfile.sampleCount} samples)`
                          : 'Not Enrolled'}
                      </div>
                    </div>
                    <Badge
                      variant={
                        selectedStudent.faceProfile?.status === 'ACTIVE' ? 'success' : 'warning'
                      }
                    >
                      {selectedStudent.faceProfile?.status === 'ACTIVE' ? 'Re-Enroll' : 'New Profile'}
                    </Badge>
                  </div>

                  {needsReEnrollConfirm && (
                    <label className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                      <input
                        type="checkbox"
                        checked={reEnrollConfirmed}
                        onChange={(e) => setReEnrollConfirmed(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span>
                        <strong>Confirm Replacing Existing Face Profile:</strong>{' '}
                        {selectedStudent.fullName} already has an ACTIVE face profile. Check this box to overwrite it.
                      </span>
                    </label>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const next = facingMode === 'environment' ? 'user' : 'environment';
                        setFacingMode(next);
                        if (cameraActive) {
                          void startEnrollmentCamera(next);
                        }
                      }}
                    >
                      <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                      Camera: {facingMode === 'environment' ? 'Rear Camera' : 'Front Camera'}
                    </Button>

                    {!cameraActive ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void startEnrollmentCamera()}
                        className="bg-orange-500 text-white hover:bg-orange-600"
                      >
                        <Camera className="mr-1.5 h-4 w-4" />
                        Start Camera
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={stopCamera}
                      >
                        <VideoOff className="mr-1.5 h-4 w-4" />
                        Stop Camera
                      </Button>
                    )}
                  </div>

                  <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-slate-200 bg-slate-950">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="h-full w-full object-cover"
                    />
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="h-44 w-36 rounded-full border-2 border-dashed border-white/80" />
                    </div>
                    {cameraError && (
                      <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 p-4 text-center text-xs text-rose-200">
                        {cameraError}
                      </div>
                    )}
                  </div>

                  <div className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700">
                    {cameraGuidance}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {ENROLLMENT_POSES.map((p, idx) => (
                        <Badge
                          key={p.pose}
                          variant={idx < capturedSamples.length ? 'success' : 'outline'}
                        >
                          {idx < capturedSamples.length && <CheckCircle2 className="mr-1 h-3 w-3" />}
                          {p.pose}
                        </Badge>
                      ))}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={!cameraActive || capturedSamples.length >= ENROLLMENT_POSES.length}
                      onClick={captureNextPose}
                      className="bg-blue-700 text-white hover:bg-blue-800"
                    >
                      Capture {ENROLLMENT_POSES[capturedSamples.length]?.pose ?? 'Done'}
                    </Button>
                  </div>

                  <label className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={consentAccepted}
                      onChange={(e) => setConsentAccepted(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      Student consent verified for encrypted Smart Gate face template ({FACE_CONSENT_TEXT_VERSION}).
                    </span>
                  </label>

                  <Button
                    type="button"
                    disabled={
                      savingEnroll ||
                      capturedSamples.length < ENROLLMENT_POSES.length ||
                      !consentAccepted ||
                      (needsReEnrollConfirm && !reEnrollConfirmed)
                    }
                    onClick={() => void handleSaveEnrollment()}
                    className="w-full bg-orange-500 font-bold text-white hover:bg-orange-600"
                  >
                    <UserCheck className="mr-2 h-4 w-4" />
                    {savingEnroll ? 'Saving Face Profile...' : 'Save Face Profile'}
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500">
          <ShieldAlert className="mr-1.5 inline h-4 w-4 text-orange-500" />
          This kiosk panel is strictly restricted to Smart Gate Face Enrollment. Library accounting, billing, seat layouts, shifts, and website management are accessible only from the Owner Desktop Portal.
        </div>
      </main>
    </div>
  );
}
