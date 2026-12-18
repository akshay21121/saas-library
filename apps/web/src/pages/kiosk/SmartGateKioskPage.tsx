import { KIOSK_PIN_REGEX, type LivenessChallengeType } from '@librarypilot/shared';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  DoorClosed,
  DoorOpen,
  HelpCircle,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  ScanFace,
  ShieldAlert,
  ShieldCheck,
  Users,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useInRouterContext, useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { OtpChallengePayload } from '@/lib/api';
import {
  buildFaceSamplePayload,
  createMediaPipeFaceLandmarker,
  executeLivenessChallenge,
  type FaceLandmarkerController,
} from '@/lib/faceCapture';
import {
  KIOSK_META_STORAGE_KEY,
  KIOSK_TOKEN_STORAGE_KEY,
  kioskHeartbeatApi,
  kioskIssueChallengeApi,
  kioskOwnerGetStatusApi,
  kioskOwnerLockApi,
  kioskOwnerLoginApi,
  kioskOwnerMemoryAuth,
  kioskOwnerResendOtpApi,
  kioskOwnerSetupPinApi,
  kioskOwnerVerifyOtpApi,
  kioskOwnerVerifyPinApi,
  kioskVerifyFaceApi,
  pairKioskDeviceApi,
  type KioskOwnerPinStatusDto,
  type KioskOwnerSessionDto,
  type LivenessChallengeResponseDto,
  type VirtualFaceVerifyResponseDto,
} from '@/lib/smartGateApi';

type AutoScanPhase =
  | 'INITIALIZING'
  | 'LOOKING_FOR_FACE'
  | 'FACE_ADJUST'
  | 'MULTIPLE_FACES'
  | 'STABILIZING'
  | 'SCANNING_LIVENESS'
  | 'SHOWING_RESULT'
  | 'WAIT_FACE_LEAVE';

type OwnerModalStep = 'LOADING' | 'ERROR' | 'PIN' | 'CREDENTIALS' | 'OTP' | 'SETUP_PIN';

const AUTO_STABLE_REQUIRED_MS = 500;
const MIN_STABLE_CONSECUTIVE_FRAMES = 3;
const CHALLENGE_PREFETCH_AFTER_MS = 220;
const SPECULATIVE_CHALLENGE_COOLDOWN_MS = 1500;
const SPECULATIVE_CHALLENGE_MAX_AGE_MS = 2000;
const AUTO_POLL_INTERVAL_MS = 85;
const RESULT_DISPLAY_MS = 2500;
const FACE_LEAVE_CLEAR_MS = 600;

interface PreLivenessTimingTrace {
  firstFaceFrameAtMs?: number;
  firstValidDetectionAtMs?: number;
  validationDoneAtMs?: number;
  stabilityStartAtMs?: number;
  stabilityCompleteAtMs?: number;
  challengeReqAtMs?: number;
  challengeResAtMs?: number;
  livenessPromptRenderedAtMs?: number;
}

function challengeInstruction(action: LivenessChallengeType): string {
  if (action === 'BLINK') return 'Blink naturally once';
  if (action === 'TURN_LEFT') return 'Turn head slightly LEFT';
  return 'Turn head slightly RIGHT';
}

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

export function SmartGateKioskPage() {
  const safeNavigate = useSafeNavigate();

  const [kioskToken, setKioskToken] = useState<string | null>(() =>
    localStorage.getItem(KIOSK_TOKEN_STORAGE_KEY),
  );
  const [kioskMeta, setKioskMeta] = useState<{
    deviceName: string;
    deviceCode: string;
    tenantName: string;
  } | null>(() => {
    try {
      const raw = localStorage.getItem(KIOSK_META_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  // Pairing form
  const [pairCodeInput, setPairCodeInput] = useState('');
  const [deviceCodeInput, setDeviceCodeInput] = useState('');
  const [tenantSlugInput, setTenantSlugInput] = useState('');
  const [pairError, setPairError] = useState<string | null>(null);
  const [isPairing, setIsPairing] = useState(false);

  // Kiosk live status
  const [isOnline, setIsOnline] = useState<boolean>(() => navigator.onLine);
  const [deviceRevokedMsg, setDeviceRevokedMsg] = useState<string | null>(null);
  const [gateFaceEnabled, setGateFaceEnabled] = useState<boolean>(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [autoPhase, setAutoPhase] = useState<AutoScanPhase>('INITIALIZING');
  const [stabilityProgressPct, setStabilityProgressPct] = useState(0);
  const [statusText, setStatusText] = useState('Initializing Smart Gate camera...');
  const [livenessPrompt, setLivenessPrompt] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [result, setResult] = useState<VirtualFaceVerifyResponseDto | null>(null);
  const [staffHelpOpen, setStaffHelpOpen] = useState(false);

  // Owner Access Gate Modal state (never persists PIN/passwords in localStorage)
  const [ownerModalOpen, setOwnerModalOpen] = useState(false);
  const [ownerStep, setOwnerStep] = useState<OwnerModalStep>('LOADING');
  const [ownerStatus, setOwnerStatus] = useState<KioskOwnerPinStatusDto | null>(null);
  const [ownerError, setOwnerError] = useState<string | null>(null);
  const [ownerBusy, setOwnerBusy] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinGrantToken, setPinGrantToken] = useState<string | undefined>(undefined);
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [otpChallenge, setOtpChallenge] = useState<OtpChallengePayload | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [pendingOwnerSession, setPendingOwnerSession] = useState<KioskOwnerSessionDto | null>(null);
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmNewPinInput, setConfirmNewPinInput] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<FaceLandmarkerController | null>(null);

  // Auto-scan refs for glitch-free single-flight tracking & zero redundant re-renders
  const autoPhaseRef = useRef<AutoScanPhase>('INITIALIZING');
  const lastStatusTextRef = useRef<string>('Initializing Smart Gate camera...');
  const lastProgressPctRef = useRef<number>(0);
  const scanInFlightRef = useRef(false);
  const stableSinceMsRef = useRef<number | null>(null);
  const stableFrameCountRef = useRef<number>(0);
  const lastSpeculativeChallengeAtMsRef = useRef<number>(0);
  const prefetchedChallengeRef = useRef<{
    startedAtMs: number;
    promise: Promise<LivenessChallengeResponseDto>;
  } | null>(null);
  const stageTimingRef = useRef<PreLivenessTimingTrace>({});
  const noFaceSinceMsRef = useRef<number | null>(null);
  const resultShownAtMsRef = useRef<number>(0);

  const setPhase = useCallback((next: AutoScanPhase) => {
    if (autoPhaseRef.current === next) return;
    autoPhaseRef.current = next;
    setAutoPhase(next);
  }, []);

  const setStatusIfChanged = useCallback((next: string) => {
    if (lastStatusTextRef.current === next) return;
    lastStatusTextRef.current = next;
    setStatusText(next);
  }, []);

  const setProgressIfChanged = useCallback((next: number) => {
    if (lastProgressPctRef.current === next) return;
    lastProgressPctRef.current = next;
    setStabilityProgressPct(next);
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Re-lock active PIN window whenever Scanner View mounts (covers both "Back to Scanner" and browser Back)
  useEffect(() => {
    kioskOwnerMemoryAuth.clear();
    if (kioskToken) {
      void kioskOwnerLockApi(kioskToken).catch(() => undefined);
    }
  }, [kioskToken]);

  // Heartbeat loop + revoke detection (no Owner JWT ever stored on kiosk device)
  useEffect(() => {
    if (!kioskToken) return;
    let active = true;

    const sendHeartbeat = async () => {
      try {
        const hb = await kioskHeartbeatApi(kioskToken);
        if (!active) return;
        setDeviceRevokedMsg(null);
        setGateFaceEnabled(hb.config.gateFaceEnabled);
        setKioskMeta({
          deviceName: hb.device.name,
          deviceCode: hb.device.deviceCode,
          tenantName: hb.tenant.name,
        });
      } catch (err: any) {
        if (!active) return;
        if (err?.status === 401 || err?.status === 403) {
          localStorage.removeItem(KIOSK_TOKEN_STORAGE_KEY);
          setDeviceRevokedMsg(
            err.message ?? 'Kiosk device credentials revoked or expired. Re-pair from Owner Dashboard.',
          );
        }
      }
    };

    void sendHeartbeat();
    const timer = window.setInterval(sendHeartbeat, 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [kioskToken]);

  // Camera + MediaPipe setup + WakeLock when paired (pauses while Owner modal is open)
  useEffect(() => {
    if (!kioskToken || ownerModalOpen) {
      setCameraReady(false);
      return;
    }
    let cancelled = false;
    let wakeLockSentinel: any = null;

    const startCamera = async () => {
      setCameraError(null);
      setCameraReady(false);
      setPhase('INITIALIZING');
      stableSinceMsRef.current = null;
      stableFrameCountRef.current = 0;
      prefetchedChallengeRef.current = null;
      stageTimingRef.current = {};
      noFaceSinceMsRef.current = null;
      setProgressIfChanged(0);

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera unavailable. Open /kiosk over HTTPS on a supported Android browser.');
        return;
      }
      try {
        if ('wakeLock' in navigator && typeof (navigator as any).wakeLock?.request === 'function') {
          wakeLockSentinel = await (navigator as any).wakeLock.request('screen').catch(() => null);
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        landmarkerRef.current = await createMediaPipeFaceLandmarker();
        if (cancelled) {
          landmarkerRef.current?.dispose();
          landmarkerRef.current = null;
          return;
        }
        setCameraReady(true);
        setPhase('LOOKING_FOR_FACE');
        setStatusIfChanged('Auto-Scan Ready — step in front of the camera.');
      } catch (err: any) {
        setCameraError(
          err?.name === 'NotAllowedError'
            ? 'Camera permission denied. Allow camera permission in Android Chrome settings and tap Retry.'
            : err?.message ?? 'Camera failed to initialize.',
        );
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      wakeLockSentinel?.release?.().catch?.(() => undefined);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      landmarkerRef.current?.dispose();
      landmarkerRef.current = null;
      setCameraReady(false);
    };
  }, [kioskToken, ownerModalOpen, setPhase]);

  const runLiveScanWithChallenge = useCallback(async (
    prefetched?: { startedAtMs: number; promise: Promise<LivenessChallengeResponseDto> } | null,
  ) => {
    if (scanInFlightRef.current) return;
    if (!kioskToken || !isOnline || deviceRevokedMsg || !gateFaceEnabled) {
      setStatusIfChanged(
        !gateFaceEnabled
          ? 'Face Gate is disabled in Library Settings.'
          : 'Fail-closed: gate offline or unauthorized.',
      );
      return;
    }
    if (!videoRef.current || !landmarkerRef.current) {
      setStatusIfChanged('Camera not ready. Tap Retry.');
      return;
    }

    scanInFlightRef.current = true;
    setPhase('SCANNING_LIVENESS');
    setProgressIfChanged(100);
    stableSinceMsRef.current = null;
    stableFrameCountRef.current = 0;
    prefetchedChallengeRef.current = null;
    noFaceSinceMsRef.current = null;
    setIsVerifying(true);
    setResult(null);
    setStaffHelpOpen(false);

    const trace: PreLivenessTimingTrace = { ...stageTimingRef.current };
    const usablePrefetch =
      prefetched && Date.now() - prefetched.startedAtMs <= SPECULATIVE_CHALLENGE_MAX_AGE_MS
        ? prefetched
        : null;
    try {
      if (!usablePrefetch) {
        trace.challengeReqAtMs = performance.now();
      }
      const challenge = usablePrefetch
        ? await usablePrefetch.promise
        : await kioskIssueChallengeApi(kioskToken);
      trace.challengeResAtMs = performance.now();

      let loggedFirstPrompt = false;
      const completedSteps = await executeLivenessChallenge({
        video: videoRef.current,
        landmarker: landmarkerRef.current,
        sequence: challenge.sequence,
        onPrompt: (action, guidance) => {
          setLivenessPrompt(challengeInstruction(action));
          if (!loggedFirstPrompt) {
            loggedFirstPrompt = true;
            trace.livenessPromptRenderedAtMs = performance.now();
            const originMs = trace.firstFaceFrameAtMs ?? trace.stabilityStartAtMs ?? trace.challengeReqAtMs;
            const summary = {
              ...trace,
              totalPreLivenessMs:
                originMs !== undefined
                  ? Number((trace.livenessPromptRenderedAtMs - originMs).toFixed(1))
                  : undefined,
            };
            (window as unknown as Record<string, unknown>).__smartGateLastTiming = summary;
            console.info('[SmartGateTiming]', summary);
          }
          if (guidance) setStatusIfChanged(guidance);
        },
      });

      setLivenessPrompt('Hold steady — verifying identity & anti-spoofing...');
      let finalFrame = landmarkerRef.current.analyzeFrame(videoRef.current, true);
      const neutralDeadline = Date.now() + 900;
      while (
        Date.now() < neutralDeadline &&
        (!finalFrame.ok ||
          !finalFrame.alignedCropBase64 ||
          Math.abs(finalFrame.yawDeg) > 14 ||
          finalFrame.eyeOpenScore < 0.45)
      ) {
        await new Promise<void>((r) => window.setTimeout(r, 120));
        if (!videoRef.current || !landmarkerRef.current) break;
        finalFrame = landmarkerRef.current.analyzeFrame(videoRef.current, true);
      }

      if (!finalFrame.ok || !finalFrame.alignedCropBase64) {
        setStatusIfChanged(finalFrame.guidance || 'Could not capture steady face. Please step forward again.');
        setResult(null);
        resultShownAtMsRef.current = Date.now();
        noFaceSinceMsRef.current = null;
        setPhase('WAIT_FACE_LEAVE');
        return;
      }

      const verifyRes = await kioskVerifyFaceApi(kioskToken, {
        liveness: {
          challengeId: challenge.challengeId,
          challengeNonce: challenge.challengeNonce,
          completedSteps,
        },
        samples: [
          buildFaceSamplePayload({
            imageBase64: finalFrame.alignedCropBase64,
            wideContextBase64: finalFrame.wideContextBase64,
            poseLabel: 'LIVE',
            centeredScore: finalFrame.centeredScore,
            yawDeg: finalFrame.yawDeg,
            eyeOpenScore: finalFrame.eyeOpenScore,
          }),
        ],
      });

      setResult(verifyRes);
      setStatusIfChanged(verifyRes.reasonMessage);
      resultShownAtMsRef.current = Date.now();
      noFaceSinceMsRef.current = null;
      setPhase('SHOWING_RESULT');
    } catch (err: any) {
      setStatusIfChanged(err?.message ?? 'Verification failed. Fail-closed gate remains locked.');
      resultShownAtMsRef.current = Date.now();
      noFaceSinceMsRef.current = null;
      setPhase('WAIT_FACE_LEAVE');
    } finally {
      setLivenessPrompt(null);
      setIsVerifying(false);
      setProgressIfChanged(0);
      stageTimingRef.current = {};
      scanInFlightRef.current = false;
    }
  }, [
    deviceRevokedMsg,
    gateFaceEnabled,
    isOnline,
    kioskToken,
    setPhase,
    setProgressIfChanged,
    setStatusIfChanged,
  ]);

  // Hands-Free Automatic Face Detection -> Fast 500ms Multi-Frame Stability -> Parallel Challenge -> Liveness Loop
  useEffect(() => {
    if (
      !kioskToken ||
      !cameraReady ||
      !isOnline ||
      Boolean(deviceRevokedMsg) ||
      Boolean(cameraError) ||
      ownerModalOpen ||
      !gateFaceEnabled
    ) {
      prefetchedChallengeRef.current = null;
      return;
    }

    const timer = window.setInterval(() => {
      if (scanInFlightRef.current) return;
      const video = videoRef.current;
      const landmarker = landmarkerRef.current;
      if (!video || !landmarker) return;

      const phase = autoPhaseRef.current;
      if (phase === 'SCANNING_LIVENESS') return;

      const perfBeforeDetect = performance.now();
      const frame = landmarker.analyzeFrame(video, false);
      const perfAfterDetect = performance.now();
      const now = Date.now();

      if (phase === 'SHOWING_RESULT') {
        if (frame.faceCount === 0) {
          if (noFaceSinceMsRef.current === null) {
            noFaceSinceMsRef.current = now;
          }
        } else {
          noFaceSinceMsRef.current = null;
        }

        if (now - resultShownAtMsRef.current >= RESULT_DISPLAY_MS) {
          setResult(null);
          if (
            noFaceSinceMsRef.current !== null &&
            now - noFaceSinceMsRef.current >= FACE_LEAVE_CLEAR_MS
          ) {
            setPhase('LOOKING_FOR_FACE');
            setStatusIfChanged('Ready for next student — step in front of the camera.');
          } else {
            setPhase('WAIT_FACE_LEAVE');
            setStatusIfChanged('Scan complete — step aside for the next student.');
          }
        }
        return;
      }

      if (phase === 'WAIT_FACE_LEAVE') {
        if (frame.faceCount === 0) {
          if (noFaceSinceMsRef.current === null) {
            noFaceSinceMsRef.current = now;
          } else if (now - noFaceSinceMsRef.current >= FACE_LEAVE_CLEAR_MS) {
            noFaceSinceMsRef.current = null;
            setResult(null);
            setPhase('LOOKING_FOR_FACE');
            setStatusIfChanged('Ready for next student — step in front of the camera.');
          }
        } else {
          noFaceSinceMsRef.current = null;
          setStatusIfChanged('Scan complete — step aside before scanning again.');
        }
        return;
      }

      // Active Looking / Stabilizing phases
      if (frame.faceCount > 1) {
        stableSinceMsRef.current = null;
        stableFrameCountRef.current = 0;
        prefetchedChallengeRef.current = null;
        stageTimingRef.current = {};
        setProgressIfChanged(0);
        setPhase('MULTIPLE_FACES');
        setStatusIfChanged('Multiple faces detected. Only one student may stand at the gate.');
        return;
      }

      if (frame.faceCount === 0) {
        if (stableSinceMsRef.current !== null || phase === 'STABILIZING') {
          setStatusIfChanged('Face left frame — auto-scan cancelled. Position face inside oval.');
        } else {
          setStatusIfChanged('Auto-Scan Active — stand in front of the camera.');
        }
        stableSinceMsRef.current = null;
        stableFrameCountRef.current = 0;
        prefetchedChallengeRef.current = null;
        stageTimingRef.current = {};
        setProgressIfChanged(0);
        setPhase('LOOKING_FOR_FACE');
        return;
      }

      // First camera frame containing >= 1 face
      if (stageTimingRef.current.firstFaceFrameAtMs === undefined) {
        stageTimingRef.current.firstFaceFrameAtMs = perfBeforeDetect;
      }

      // Centering/quality validation
      if (!frame.ok || frame.centeredScore < 0.55) {
        stableSinceMsRef.current = null;
        stableFrameCountRef.current = 0;
        prefetchedChallengeRef.current = null;
        setProgressIfChanged(0);
        setPhase('FACE_ADJUST');
        setStatusIfChanged(frame.guidance || 'Center your face inside the alignment oval.');
        return;
      }

      if (stageTimingRef.current.firstValidDetectionAtMs === undefined) {
        stageTimingRef.current.firstValidDetectionAtMs = perfAfterDetect;
        stageTimingRef.current.validationDoneAtMs = perfAfterDetect;
      }

      if (stableSinceMsRef.current === null) {
        stableSinceMsRef.current = now;
        stableFrameCountRef.current = 1;
        stageTimingRef.current.stabilityStartAtMs = perfAfterDetect;
        setPhase('STABILIZING');
        setProgressIfChanged(25);
        setStatusIfChanged('Face detected — starting quick scan...');
        return;
      }

      stableFrameCountRef.current += 1;
      const elapsed = now - stableSinceMsRef.current;

      // Speculative challenge fetch after >= 220ms and >= 2 valid consecutive frames, throttled by 1.5s cooldown to prevent spam
      if (
        !prefetchedChallengeRef.current &&
        elapsed >= CHALLENGE_PREFETCH_AFTER_MS &&
        stableFrameCountRef.current >= 2 &&
        now - lastSpeculativeChallengeAtMsRef.current >= SPECULATIVE_CHALLENGE_COOLDOWN_MS
      ) {
        lastSpeculativeChallengeAtMsRef.current = now;
        stageTimingRef.current.challengeReqAtMs = performance.now();
        const p = kioskIssueChallengeApi(kioskToken).catch((err) => {
          prefetchedChallengeRef.current = null;
          throw err;
        });
        prefetchedChallengeRef.current = { startedAtMs: now, promise: p };
      }

      if (elapsed >= AUTO_STABLE_REQUIRED_MS && stableFrameCountRef.current >= MIN_STABLE_CONSECUTIVE_FRAMES) {
        stageTimingRef.current.stabilityCompleteAtMs = performance.now();
        const inFlightChallenge = prefetchedChallengeRef.current;
        stableSinceMsRef.current = null;
        stableFrameCountRef.current = 0;
        prefetchedChallengeRef.current = null;
        void runLiveScanWithChallenge(inFlightChallenge);
      } else {
        setProgressIfChanged(elapsed >= CHALLENGE_PREFETCH_AFTER_MS ? 75 : 35);
      }
    }, AUTO_POLL_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [
    cameraError,
    cameraReady,
    deviceRevokedMsg,
    gateFaceEnabled,
    isOnline,
    kioskToken,
    ownerModalOpen,
    runLiveScanWithChallenge,
    setPhase,
    setProgressIfChanged,
    setStatusIfChanged,
  ]);

  const handlePair = async () => {
    setPairError(null);
    setIsPairing(true);
    try {
      const paired = await pairKioskDeviceApi({
        deviceCode: deviceCodeInput.trim(),
        pairingCode: pairCodeInput.trim().toUpperCase(),
        ...(tenantSlugInput.trim() ? { tenantSlug: tenantSlugInput.trim().toLowerCase() } : {}),
      });
      localStorage.setItem(KIOSK_TOKEN_STORAGE_KEY, paired.kioskToken);
      const meta = {
        deviceName: paired.device.name,
        deviceCode: paired.device.deviceCode,
        tenantName: paired.tenant.name,
      };
      localStorage.setItem(KIOSK_META_STORAGE_KEY, JSON.stringify(meta));
      setKioskToken(paired.kioskToken);
      setKioskMeta(meta);
      setDeviceRevokedMsg(null);
    } catch (err: any) {
      setPairError(err?.message ?? 'Failed to pair scanner.');
    } finally {
      setIsPairing(false);
    }
  };

  const handleUnpair = () => {
    kioskOwnerMemoryAuth.clear();
    localStorage.removeItem(KIOSK_TOKEN_STORAGE_KEY);
    localStorage.removeItem(KIOSK_META_STORAGE_KEY);
    setKioskToken(null);
    setKioskMeta(null);
    setResult(null);
  };

  const closeOwnerModal = () => {
    setOwnerModalOpen(false);
    setOwnerError(null);
    setPinInput('');
    setPinGrantToken(undefined);
    setPasswordInput('');
    setOtpChallenge(null);
    setOtpInput('');
    setPendingOwnerSession(null);
    setNewPinInput('');
    setConfirmNewPinInput('');
  };

  const openOwnerAccessModal = async () => {
    if (!kioskToken) return;
    setOwnerModalOpen(true);
    setOwnerError(null);
    setOwnerStep('LOADING');
    setPinInput('');
    setPinGrantToken(undefined);
    setPasswordInput('');
    setOtpChallenge(null);
    setOtpInput('');
    setPendingOwnerSession(null);
    setNewPinInput('');
    setConfirmNewPinInput('');

    try {
      const status = await kioskOwnerGetStatusApi(kioskToken);
      setOwnerStatus(status);
      if (status.pinConfigured) {
        setOwnerStep('PIN');
      } else {
        setOwnerStep('CREDENTIALS');
      }
    } catch (err: any) {
      setOwnerError(err?.message ?? 'Unable to verify kiosk owner access status.');
      setOwnerStep('ERROR');
    }
  };

  const handleVerifyOwnerPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kioskToken) return;
    if (!KIOSK_PIN_REGEX.test(pinInput.trim())) {
      setOwnerError('Enter an exact 8-digit numeric Owner PIN.');
      return;
    }
    setOwnerBusy(true);
    setOwnerError(null);
    try {
      const res = await kioskOwnerVerifyPinApi(kioskToken, pinInput.trim());
      setPinInput('');
      if (res.status === 'AUTHENTICATED') {
        kioskOwnerMemoryAuth.setSession({
          accessToken: res.accessToken,
          user: res.user,
          sessionExpiresAt: res.sessionExpiresAt,
          pinConfigured: true,
        });
        setOwnerModalOpen(false);
        safeNavigate('/kiosk/enroll');
        return;
      }
      setPinGrantToken(res.pinGrantToken);
      setOwnerStep('CREDENTIALS');
    } catch (err: any) {
      setOwnerError(err?.message ?? 'Invalid 8-digit Owner PIN.');
    } finally {
      setOwnerBusy(false);
    }
  };

  const handleOwnerCredentialsLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kioskToken) return;
    setOwnerBusy(true);
    setOwnerError(null);
    try {
      const challenge = await kioskOwnerLoginApi(kioskToken, {
        email: emailInput.trim(),
        password: passwordInput,
        ...(pinGrantToken ? { pinGrantToken } : {}),
      });
      setPasswordInput('');
      setOtpChallenge(challenge);
      setOwnerStep('OTP');
    } catch (err: any) {
      setOwnerError(err?.message ?? 'Invalid email or password.');
    } finally {
      setOwnerBusy(false);
    }
  };

  const handleOwnerVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kioskToken || !otpChallenge) return;
    setOwnerBusy(true);
    setOwnerError(null);
    try {
      const session = await kioskOwnerVerifyOtpApi(kioskToken, {
        challengeToken: otpChallenge.challengeToken,
        otp: otpInput.trim(),
        ...(pinGrantToken ? { pinGrantToken } : {}),
      });
      setOtpInput('');
      if (session.pinConfigured) {
        kioskOwnerMemoryAuth.setSession(session);
        setOwnerModalOpen(false);
        safeNavigate('/kiosk/enroll');
        return;
      }
      setPendingOwnerSession(session);
      setOwnerStep('SETUP_PIN');
    } catch (err: any) {
      setOwnerError(err?.message ?? 'OTP verification failed.');
    } finally {
      setOwnerBusy(false);
    }
  };

  const handleResendOwnerOtp = async () => {
    if (!kioskToken || !otpChallenge) return;
    setOwnerBusy(true);
    setOwnerError(null);
    try {
      const nextChallenge = await kioskOwnerResendOtpApi(kioskToken, otpChallenge.challengeToken);
      setOtpChallenge(nextChallenge);
    } catch (err: any) {
      setOwnerError(err?.message ?? 'Failed to resend OTP.');
    } finally {
      setOwnerBusy(false);
    }
  };

  const handleSetupFirstKioskPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kioskToken || !pendingOwnerSession) return;
    if (!KIOSK_PIN_REGEX.test(newPinInput.trim())) {
      setOwnerError('Kiosk PIN must be exactly 8 numeric digits.');
      return;
    }
    if (newPinInput.trim() !== confirmNewPinInput.trim()) {
      setOwnerError('PIN confirmation does not match.');
      return;
    }
    setOwnerBusy(true);
    setOwnerError(null);
    try {
      await kioskOwnerSetupPinApi(
        kioskToken,
        pendingOwnerSession.accessToken,
        newPinInput.trim(),
      );
      kioskOwnerMemoryAuth.setSession({ ...pendingOwnerSession, pinConfigured: true });
      setOwnerModalOpen(false);
      safeNavigate('/kiosk/enroll');
    } catch (err: any) {
      setOwnerError(err?.message ?? 'Failed to configure 8-digit Kiosk PIN.');
    } finally {
      setOwnerBusy(false);
    }
  };

  if (!kioskToken) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-4 text-white">
        <Card className="w-full max-w-md border-slate-800 bg-slate-900 text-white">
          <CardHeader>
            <div className="flex items-center gap-2 text-orange-400">
              <ScanFace className="h-6 w-6" />
              <span className="text-xs font-bold uppercase tracking-wider">MasterDesk Smart Gate</span>
            </div>
            <CardTitle className="text-xl">Pair Entrance Kiosk</CardTitle>
            <CardDescription className="text-slate-400">
              Enter the 6-character pairing code generated in Library Owner Dashboard &rarr; Smart Gate Access &rarr; Scanner Devices.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {pairError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                {pairError}
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="kiosk-dev-code" className="text-slate-200">Device Code</Label>
              <Input
                id="kiosk-dev-code"
                placeholder="KIOSK-FRONT-1"
                className="border-slate-700 bg-slate-950 text-white"
                value={deviceCodeInput}
                onChange={(e) => setDeviceCodeInput(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kiosk-pair-code" className="text-slate-200">Pairing Code</Label>
              <Input
                id="kiosk-pair-code"
                placeholder="ABC123"
                className="border-slate-700 bg-slate-950 font-mono uppercase tracking-widest text-white"
                value={pairCodeInput}
                onChange={(e) => setPairCodeInput(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kiosk-tenant-slug" className="text-slate-200">Library Subdomain (Optional)</Label>
              <Input
                id="kiosk-tenant-slug"
                placeholder="test5"
                className="border-slate-700 bg-slate-950 text-white"
                value={tenantSlugInput}
                onChange={(e) => setTenantSlugInput(e.target.value)}
              />
            </div>
            <Button
              type="button"
              disabled={isPairing || !deviceCodeInput.trim() || !pairCodeInput.trim()}
              onClick={handlePair}
              className="w-full bg-orange-500 text-white hover:bg-orange-600"
            >
              {isPairing ? 'Pairing Scanner...' : 'Pair This Phone'}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col justify-between bg-slate-950 p-4 text-white sm:p-6">
      {/* Top Kiosk Header */}
      <header className="mx-auto flex w-full max-w-md items-center justify-between gap-2 pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-orange-400">
            <ScanFace className="h-4 w-4" />
            <span>MasterDesk Smart Gate POC</span>
          </div>
          <h1 className="truncate text-base font-bold">{kioskMeta?.tenantName ?? 'Library Entrance'}</h1>
          <p className="truncate text-[11px] text-slate-400">
            {kioskMeta?.deviceName} ({kioskMeta?.deviceCode})
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <div className="flex items-center gap-1.5">
            <Badge variant={isOnline && !deviceRevokedMsg ? 'success' : 'warning'} className="whitespace-nowrap">
              {isOnline && !deviceRevokedMsg ? (
                <span className="inline-flex items-center gap-1"><Wifi className="h-3 w-3" /> Online</span>
              ) : (
                <span className="inline-flex items-center gap-1"><WifiOff className="h-3 w-3" /> Offline</span>
              )}
            </Badge>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="kiosk-owner-access-btn"
              onClick={() => void openOwnerAccessModal()}
              className="h-7 shrink-0 whitespace-nowrap border-slate-700 bg-slate-900 px-2.5 text-[11px] font-semibold text-orange-300 hover:bg-slate-800 hover:text-orange-200"
            >
              <Lock className="mr-1 h-3 w-3" />
              Owner Access
            </Button>
          </div>
          <button type="button" onClick={handleUnpair} className="text-[11px] text-slate-400 underline">
            Unpair
          </button>
        </div>
      </header>

      {/* Main Vertical Viewport */}
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center space-y-3">
        {deviceRevokedMsg && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 p-3 text-xs text-rose-200">
            <ShieldAlert className="mr-1 inline h-4 w-4" />
            {deviceRevokedMsg}
          </div>
        )}

        {!gateFaceEnabled && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/15 p-3 text-xs text-amber-200">
            Face Gate verification is currently disabled for this library in Owner Security Settings.
          </div>
        )}

        <div className="relative aspect-[3/4] overflow-hidden rounded-3xl border-2 border-slate-800 bg-black shadow-xl">
          <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              className={`h-64 w-48 rounded-full border-4 border-dashed transition-colors ${
                result?.decision === 'ALLOW'
                  ? 'border-emerald-400'
                  : result?.decision === 'DENY' || autoPhase === 'MULTIPLE_FACES'
                    ? 'border-rose-400'
                    : autoPhase === 'STABILIZING'
                      ? 'border-orange-400'
                      : 'border-white/75'
              }`}
            />
          </div>

          {/* Live Hands-Free Auto-Scan Status Badge */}
          <div className="absolute inset-x-3 bottom-3 flex flex-col items-center gap-1.5">
            <div className="rounded-full bg-slate-950/80 px-3 py-1 text-[11px] font-semibold text-slate-200 backdrop-blur">
              {autoPhase === 'STABILIZING' && `Hold steady (${stabilityProgressPct}%)`}
              {autoPhase === 'LOOKING_FOR_FACE' && 'Hands-Free Auto-Scan Active'}
              {autoPhase === 'FACE_ADJUST' && 'Align face inside oval'}
              {autoPhase === 'MULTIPLE_FACES' && (
                <span className="inline-flex items-center gap-1 text-rose-300">
                  <Users className="h-3.5 w-3.5" /> Multiple faces detected
                </span>
              )}
              {autoPhase === 'WAIT_FACE_LEAVE' && 'Step aside for next student'}
              {autoPhase === 'SCANNING_LIVENESS' && 'Verifying...'}
              {autoPhase === 'INITIALIZING' && 'Starting camera...'}
            </div>
            {autoPhase === 'STABILIZING' && (
              <div className="h-1.5 w-40 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-orange-400 transition-all duration-150"
                  style={{ width: `${stabilityProgressPct}%` }}
                />
              </div>
            )}
          </div>

          {livenessPrompt && (
            <div className="absolute inset-x-4 top-4 rounded-xl bg-blue-600/90 px-3 py-2 text-center text-sm font-bold text-white shadow">
              {livenessPrompt}
            </div>
          )}

          {cameraError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 p-6 text-center text-xs text-rose-200">
              <AlertTriangle className="mb-2 h-8 w-8 text-rose-400" />
              <p>{cameraError}</p>
            </div>
          )}
        </div>

        {/* ALLOW / DENY + Virtual Gate Animation */}
        {result && (
          <div
            className={`space-y-2 rounded-2xl border p-4 transition-all ${
              result.decision === 'ALLOW'
                ? 'border-emerald-400 bg-emerald-950/80 text-emerald-50'
                : 'border-rose-500 bg-rose-950/80 text-rose-50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xl font-extrabold">
                {result.decision === 'ALLOW' ? (
                  <CheckCircle2 className="h-7 w-7 text-emerald-400" />
                ) : (
                  <XCircle className="h-7 w-7 text-rose-400" />
                )}
                <span>
                  {result.decision === 'ALLOW' ? 'ACCESS GRANTED' : 'ACCESS DENIED'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                {result.decision === 'ALLOW' ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-1 text-emerald-300 animate-pulse">
                    <DoorOpen className="h-4 w-4" /> Virtual Gate Opening
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2.5 py-1 text-rose-300">
                    <DoorClosed className="h-4 w-4" /> Virtual Gate Locked
                  </span>
                )}
              </div>
            </div>

            {result.student && (
              <div className="text-base font-bold">{result.student.fullName}</div>
            )}
            {result.matchedShift && (
              <div className="text-xs text-emerald-200">
                Shift: {result.matchedShift.shiftName} ({result.matchedShift.startTime}–{result.matchedShift.endTime})
              </div>
            )}
            {result.decision === 'ALLOW' &&
              (result.attendanceAction === 'MARKED_PRESENT' ||
                result.attendanceAction === 'MARKED_LATE') && (
                <div className="rounded-lg bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-200">
                  Attendance Marked — First Entry ({result.attendanceAction === 'MARKED_LATE' ? 'LATE' : 'PRESENT'})
                </div>
              )}
            {result.decision === 'ALLOW' &&
              (result.attendanceAction === 'REENTRY_PRESERVED' ||
                result.attendanceAction === 'COOLDOWN_PRESERVED') && (
                <div className="rounded-lg bg-sky-500/20 px-2.5 py-1 text-xs font-semibold text-sky-200">
                  Re-Entry Allowed — Already Checked In (Original Time Preserved)
                </div>
              )}
            <p className="text-xs opacity-90">{result.reasonMessage}</p>
            {result.simulatedAttendanceStatus && (
              <div className="text-[11px] text-blue-200">
                Simulated Attendance: {result.simulatedAttendanceStatus} (Real DB Attendance untouched)
              </div>
            )}
          </div>
        )}

        <div className="text-center text-xs font-medium text-slate-200" aria-live="polite">
          {statusText}
        </div>

        {/* Subtle Manual Fallback + Controls (automatic scanning requires zero taps) */}
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={
              isVerifying ||
              !isOnline ||
              !gateFaceEnabled ||
              Boolean(deviceRevokedMsg) ||
              Boolean(cameraError)
            }
            onClick={() => void runLiveScanWithChallenge()}
            className="col-span-2 h-10 border-orange-500/60 bg-orange-500/15 text-xs font-semibold text-orange-200 hover:bg-orange-500/25"
          >
            <Camera className="mr-1.5 h-4 w-4" />
            {isVerifying ? 'Verifying...' : 'Scan Face to Enter (Manual Fallback)'}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setResult(null);
              stableSinceMsRef.current = null;
              stableFrameCountRef.current = 0;
              prefetchedChallengeRef.current = null;
              stageTimingRef.current = {};
              noFaceSinceMsRef.current = null;
              setProgressIfChanged(0);
              setPhase('LOOKING_FOR_FACE');
              setStatusIfChanged('Auto-Scan Ready — step in front of the camera.');
            }}
            className="border-slate-700 bg-slate-900 text-xs text-white hover:bg-slate-800"
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Reset / Retry
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setStaffHelpOpen((prev) => !prev)}
            className="border-slate-700 bg-slate-900 text-xs text-white hover:bg-slate-800"
          >
            <HelpCircle className="mr-1.5 h-3.5 w-3.5" />
            Staff Assistance
          </Button>
        </div>

        {staffHelpOpen && (
          <div className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs text-slate-300">
            Please contact library reception for manual shift check-in or face enrollment. This kiosk never grants unverified physical unlock.
          </div>
        )}
      </main>

      <footer className="mx-auto w-full max-w-md pt-3 text-center text-[11px] text-slate-500">
        Virtual Smart Gate POC • Emergency exits must always remain hardware-independent.
      </footer>

      {/* Owner Access Modal — 8-Digit PIN + 12-Hour Server Session + Email OTP */}
      {ownerModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="kiosk-owner-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
        >
          <Card className="w-full max-w-md border-slate-700 bg-slate-900 text-white shadow-2xl">
            <CardHeader>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-orange-400">
                  <ShieldCheck className="h-5 w-5" />
                  <span className="text-xs font-bold uppercase tracking-wider">Owner Kiosk Access</span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={closeOwnerModal}
                  className="text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  Cancel
                </Button>
              </div>
              <CardTitle id="kiosk-owner-dialog-title" className="text-lg">
                {ownerStep === 'PIN' && 'Enter 8-Digit Owner PIN'}
                {ownerStep === 'CREDENTIALS' && 'Verify Owner Account'}
                {ownerStep === 'OTP' && 'Enter Email Verification OTP'}
                {ownerStep === 'SETUP_PIN' && 'Set 8-Digit Kiosk Owner PIN'}
                {ownerStep === 'LOADING' && 'Checking Owner Session...'}
                {ownerStep === 'ERROR' && 'Owner Access Unavailable'}
              </CardTitle>
              <CardDescription className="text-slate-400">
                {ownerStep === 'PIN' &&
                  'Required on every entry. Unlocks dedicated Smart Gate Face Enrollment only.'}
                {ownerStep === 'CREDENTIALS' &&
                  (ownerStatus?.pinConfigured
                    ? 'First kiosk access or 12-hour session expired. Sign in with Owner Email, Password, and Email OTP.'
                    : '8-Digit Kiosk PIN Setup Required: Sign in once with Owner Email, Password & Email OTP to configure your 8-digit PIN, or set it in Desktop Owner Dashboard → Smart Gate Access → Security Settings.')}
                {ownerStep === 'OTP' &&
                  `Enter the 6-digit verification code sent to ${otpChallenge?.maskedEmail ?? 'your email'}.`}
                {ownerStep === 'SETUP_PIN' &&
                  'Create an 8-digit numeric PIN for fast re-entry during your 12-hour kiosk session.'}
                {ownerStep === 'ERROR' &&
                  'Could not verify server Owner Access status. Check internet/server status and retry.'}
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
              {ownerStep === 'CREDENTIALS' && ownerStatus && !ownerStatus.pinConfigured && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs text-amber-200">
                  <strong>PIN Setup Required:</strong> No 8-digit Kiosk Owner PIN has been configured yet for this library. Verify your Owner account below to create one securely.
                </div>
              )}

              {ownerError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                  {ownerError}
                </div>
              )}

              {ownerStep === 'ERROR' && (
                <div className="space-y-2">
                  <Button
                    type="button"
                    onClick={() => void openOwnerAccessModal()}
                    className="w-full bg-orange-500 font-bold text-white hover:bg-orange-600"
                  >
                    <RefreshCw className="mr-2 h-4 w-4" />
                    Retry Connection
                  </Button>
                </div>
              )}

              {ownerStep === 'LOADING' && (
                <div className="flex items-center justify-center py-6 text-sm text-slate-300">
                  <Loader2 className="mr-2 h-5 w-5 animate-spin text-orange-400" />
                  Verifying device security status...
                </div>
              )}

              {ownerStep === 'PIN' && (
                <form onSubmit={handleVerifyOwnerPin} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="owner-kiosk-pin" className="text-slate-200">
                      8-Digit Kiosk PIN
                    </Label>
                    <Input
                      id="owner-kiosk-pin"
                      type="password"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={8}
                      placeholder="••••••••"
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 8))}
                      className="border-slate-700 bg-slate-950 text-center font-mono text-lg tracking-[0.4em] text-white"
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={ownerBusy || pinInput.length !== 8}
                    className="w-full bg-orange-500 font-bold text-white hover:bg-orange-600"
                  >
                    <KeyRound className="mr-2 h-4 w-4" />
                    {ownerBusy ? 'Verifying PIN...' : 'Unlock Face Enrollment'}
                  </Button>
                </form>
              )}

              {ownerStep === 'CREDENTIALS' && (
                <form onSubmit={handleOwnerCredentialsLogin} className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="owner-kiosk-email" className="text-slate-200">
                      Owner Email
                    </Label>
                    <Input
                      id="owner-kiosk-email"
                      type="email"
                      required
                      autoComplete="username"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="owner@library.com"
                      className="border-slate-700 bg-slate-950 text-white"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="owner-kiosk-password" className="text-slate-200">
                      Password
                    </Label>
                    <Input
                      id="owner-kiosk-password"
                      type="password"
                      required
                      autoComplete="current-password"
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      className="border-slate-700 bg-slate-950 text-white"
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={ownerBusy || !emailInput.trim() || !passwordInput}
                    className="w-full bg-orange-500 font-bold text-white hover:bg-orange-600"
                  >
                    {ownerBusy ? 'Sending Email OTP...' : 'Continue to Email OTP'}
                  </Button>
                </form>
              )}

              {ownerStep === 'OTP' && (
                <form onSubmit={handleOwnerVerifyOtp} className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="owner-kiosk-otp" className="text-slate-200">
                      6-Digit Email OTP
                    </Label>
                    <Input
                      id="owner-kiosk-otp"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="123456"
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className="border-slate-700 bg-slate-950 text-center font-mono text-lg tracking-[0.35em] text-white"
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={ownerBusy || otpInput.length !== 6}
                    className="w-full bg-orange-500 font-bold text-white hover:bg-orange-600"
                  >
                    {ownerBusy ? 'Verifying OTP...' : 'Verify & Open Enrollment'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={ownerBusy}
                    onClick={() => void handleResendOwnerOtp()}
                    className="w-full text-xs text-slate-300 hover:bg-slate-800"
                  >
                    Resend OTP
                  </Button>
                </form>
              )}

              {ownerStep === 'SETUP_PIN' && (
                <form onSubmit={handleSetupFirstKioskPin} className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="owner-setup-pin" className="text-slate-200">
                      New 8-Digit PIN
                    </Label>
                    <Input
                      id="owner-setup-pin"
                      type="password"
                      inputMode="numeric"
                      maxLength={8}
                      value={newPinInput}
                      onChange={(e) => setNewPinInput(e.target.value.replace(/\D/g, '').slice(0, 8))}
                      className="border-slate-700 bg-slate-950 text-center font-mono text-lg tracking-[0.35em] text-white"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="owner-setup-pin-confirm" className="text-slate-200">
                      Confirm 8-Digit PIN
                    </Label>
                    <Input
                      id="owner-setup-pin-confirm"
                      type="password"
                      inputMode="numeric"
                      maxLength={8}
                      value={confirmNewPinInput}
                      onChange={(e) =>
                        setConfirmNewPinInput(e.target.value.replace(/\D/g, '').slice(0, 8))
                      }
                      className="border-slate-700 bg-slate-950 text-center font-mono text-lg tracking-[0.35em] text-white"
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={
                      ownerBusy || newPinInput.length !== 8 || confirmNewPinInput.length !== 8
                    }
                    className="w-full bg-orange-500 font-bold text-white hover:bg-orange-600"
                  >
                    {ownerBusy ? 'Saving PIN...' : 'Save PIN & Continue'}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
