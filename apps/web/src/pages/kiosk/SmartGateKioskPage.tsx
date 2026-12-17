import type { LivenessChallengeType } from '@librarypilot/shared';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  DoorClosed,
  DoorOpen,
  HelpCircle,
  RefreshCw,
  ScanFace,
  ShieldAlert,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  buildFaceSamplePayload,
  createMediaPipeFaceLandmarker,
  executeLivenessChallenge,
  type FaceLandmarkerController,
} from '@/lib/faceCapture';
import {
  kioskHeartbeatApi,
  kioskIssueChallengeApi,
  kioskVerifyFaceApi,
  pairKioskDeviceApi,
  type VirtualFaceVerifyResponseDto,
} from '@/lib/smartGateApi';

const KIOSK_TOKEN_STORAGE_KEY = 'lp_smart_gate_kiosk_token';
const KIOSK_META_STORAGE_KEY = 'lp_smart_gate_kiosk_meta';

function challengeInstruction(action: LivenessChallengeType): string {
  if (action === 'BLINK') return 'Blink naturally once';
  if (action === 'TURN_LEFT') return 'Turn head slightly LEFT';
  return 'Turn head slightly RIGHT';
}

export function SmartGateKioskPage() {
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
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [statusText, setStatusText] = useState('Position your face inside the oval guide.');
  const [livenessPrompt, setLivenessPrompt] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [result, setResult] = useState<VirtualFaceVerifyResponseDto | null>(null);
  const [staffHelpOpen, setStaffHelpOpen] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<FaceLandmarkerController | null>(null);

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

  // Heartbeat loop + revoke detection (no Owner JWT ever stored)
  useEffect(() => {
    if (!kioskToken) return;
    let active = true;

    const sendHeartbeat = async () => {
      try {
        const hb = await kioskHeartbeatApi(kioskToken);
        if (!active) return;
        setDeviceRevokedMsg(null);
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

  // Camera + MediaPipe setup + WakeLock when paired
  useEffect(() => {
    if (!kioskToken) return;
    let cancelled = false;
    let wakeLockSentinel: any = null;

    const startCamera = async () => {
      setCameraError(null);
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
        setStatusText('Ready. Tap "Scan Face to Enter" below.');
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
    };
  }, [kioskToken]);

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
    localStorage.removeItem(KIOSK_TOKEN_STORAGE_KEY);
    localStorage.removeItem(KIOSK_META_STORAGE_KEY);
    setKioskToken(null);
    setKioskMeta(null);
    setResult(null);
  };

  const runLiveScanWithChallenge = async () => {
    if (!kioskToken || !isOnline || deviceRevokedMsg) {
      setStatusText('Fail-closed: gate offline or unauthorized.');
      return;
    }
    if (!videoRef.current || !landmarkerRef.current) {
      setStatusText('Camera not ready. Tap Retry Camera.');
      return;
    }

    setIsVerifying(true);
    setResult(null);
    setStaffHelpOpen(false);

    try {
      const challenge = await kioskIssueChallengeApi(kioskToken);
      const completedSteps = await executeLivenessChallenge({
        video: videoRef.current,
        landmarker: landmarkerRef.current,
        sequence: challenge.sequence,
        onPrompt: (action, guidance) => {
          setLivenessPrompt(challengeInstruction(action));
          if (guidance) setStatusText(guidance);
        },
      });

      setLivenessPrompt('Look straight & hold steady — verifying identity & anti-spoofing...');
      let finalFrame = landmarkerRef.current.analyzeFrame(videoRef.current, true);
      const neutralDeadline = Date.now() + 900;
      while (
        Date.now() < neutralDeadline &&
        (!finalFrame.ok ||
          !finalFrame.alignedCropBase64 ||
          Math.abs(finalFrame.yawDeg) > 14 ||
          finalFrame.eyeOpenScore < 0.45)
      ) {
        await new Promise<void>((r) => window.setTimeout(r, 140));
        finalFrame = landmarkerRef.current.analyzeFrame(videoRef.current, true);
      }
      if (!finalFrame.ok || !finalFrame.alignedCropBase64) {
        setStatusText(finalFrame.guidance);
        setLivenessPrompt(null);
        setIsVerifying(false);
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
      setStatusText(verifyRes.reasonMessage);
    } catch (err: any) {
      setStatusText(err?.message ?? 'Verification failed. Fail-closed gate remains locked.');
    } finally {
      setLivenessPrompt(null);
      setIsVerifying(false);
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
        <div className="flex flex-col items-end gap-1">
          <Badge variant={isOnline && !deviceRevokedMsg ? 'success' : 'warning'}>
            {isOnline && !deviceRevokedMsg ? (
              <span className="inline-flex items-center gap-1"><Wifi className="h-3 w-3" /> Online</span>
            ) : (
              <span className="inline-flex items-center gap-1"><WifiOff className="h-3 w-3" /> Offline</span>
            )}
          </Badge>
          <button type="button" onClick={handleUnpair} className="text-[11px] text-slate-400 underline">
            Unpair
          </button>
        </div>
      </header>

      {/* Main Vertical Viewport */}
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center space-y-4">
        {deviceRevokedMsg && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 p-3 text-xs text-rose-200">
            <ShieldAlert className="mb-1 inline h-4 w-4 mr-1" />
            {deviceRevokedMsg}
          </div>
        )}

        <div className="relative overflow-hidden rounded-3xl border-2 border-slate-800 bg-black aspect-[3/4] shadow-xl">
          <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              className={`h-64 w-48 rounded-full border-4 border-dashed transition-colors ${
                result?.decision === 'ALLOW'
                  ? 'border-emerald-400'
                  : result?.decision === 'DENY'
                    ? 'border-rose-400'
                    : 'border-white/75'
              }`}
            />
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
                  {result.decision === 'ALLOW' ? 'ACCESS GRANTED' : result.decision}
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
            {result.decision === 'ALLOW' && result.attendanceAction === 'MARKED_PRESENT' && (
              <div className="rounded-lg bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-200">
                First Entry — Attendance Marked PRESENT
              </div>
            )}
            {result.decision === 'ALLOW' && result.attendanceAction === 'MARKED_LATE' && (
              <div className="rounded-lg bg-amber-500/20 px-2.5 py-1 text-xs font-semibold text-amber-200">
                First Entry — Attendance Marked LATE
              </div>
            )}
            {result.decision === 'ALLOW' && result.attendanceAction === 'REENTRY_PRESERVED' && (
              <div className="rounded-lg bg-sky-500/20 px-2.5 py-1 text-xs font-semibold text-sky-200">
                Valid Re-Entry — Already Checked In (Original Time Preserved)
              </div>
            )}
            {result.decision === 'ALLOW' && result.attendanceAction === 'COOLDOWN_PRESERVED' && (
              <div className="rounded-lg bg-blue-500/20 px-2.5 py-1 text-xs font-semibold text-blue-200">
                Cooldown Scan — Access Granted (Already Checked In)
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

        <div className="text-center text-xs text-slate-300">{statusText}</div>

        <div className="grid grid-cols-2 gap-2.5">
          <Button
            type="button"
            disabled={isVerifying || !isOnline || Boolean(deviceRevokedMsg) || Boolean(cameraError)}
            onClick={runLiveScanWithChallenge}
            className="col-span-2 h-12 bg-orange-500 text-base font-bold text-white hover:bg-orange-600"
          >
            <Camera className="mr-2 h-5 w-5" />
            {isVerifying ? 'Verifying...' : 'Scan Face to Enter'}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setResult(null);
              setStatusText('Ready. Tap "Scan Face to Enter".');
            }}
            className="border-slate-700 bg-slate-900 text-white hover:bg-slate-800"
          >
            <RefreshCw className="mr-1.5 h-4 w-4" />
            Retry
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setStaffHelpOpen((prev) => !prev)}
            className="border-slate-700 bg-slate-900 text-white hover:bg-slate-800"
          >
            <HelpCircle className="mr-1.5 h-4 w-4" />
            Staff Assistance
          </Button>
        </div>

        {staffHelpOpen && (
          <div className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs text-slate-300">
            Please contact library reception for manual shift check-in or face re-enrollment. This kiosk never grants unverified physical unlock.
          </div>
        )}
      </main>

      <footer className="mx-auto w-full max-w-md pt-3 text-center text-[11px] text-slate-500">
        Virtual Smart Gate POC • Emergency exits must always remain hardware-independent.
      </footer>
    </div>
  );
}
