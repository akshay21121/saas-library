import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DEFAULT_FACE_PAD_THRESHOLD,
  FACE_CONSENT_TEXT_VERSION,
  KIOSK_PIN_REGEX,
  type BiometricEntryCutoffMode,
  type FaceCaptureSampleInput,
  type GateFacePadMode,
} from '@librarypilot/shared';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Cpu,
  DoorClosed,
  DoorOpen,
  Eye,
  Fingerprint,
  KeyRound,
  Plus,
  RefreshCw,
  ScanFace,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  VideoOff,
  XCircle,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  buildFaceSamplePayload,
  createMediaPipeFaceLandmarker,
  executeLivenessChallenge,
  type FaceLandmarkerController,
} from '@/lib/faceCapture';
import {
  createScannerDeviceApi,
  deleteStudentFaceApi,
  enrollStudentFaceApi,
  fetchSmartGateWorkspace,
  ownerIssueVirtualChallengeApi,
  ownerVerifyFaceVirtualApi,
  revokeStudentFaceApi,
  rotateScannerPairingCodeApi,
  updateOwnerKioskPinApi,
  updateScannerStatusApi,
  updateSmartGateSettingsApi,
  type VirtualFaceVerifyResponseDto,
} from '@/lib/smartGateApi';
import { useTenantTheme } from '@/lib/tenantTheme';
import { useAuthStore } from '@/store/authStore';
import { BiometricGatePage } from './BiometricGatePage';

type SmartGateTab =
  | 'overview'
  | 'enrollment'
  | 'scanners'
  | 'virtual-test'
  | 'logs'
  | 'settings'
  | 'legacy';

const ENROLLMENT_POSES: Array<{ pose: FaceCaptureSampleInput['poseLabel']; prompt: string }> = [
  { pose: 'CENTER', prompt: 'Look straight into the camera (good front light).' },
  { pose: 'LEFT', prompt: 'Turn your head slightly left (~12°) while staying centered.' },
  { pose: 'RIGHT', prompt: 'Turn your head slightly right (~12°) while staying centered.' },
];

export function SmartGatePage() {
  const qc = useQueryClient();
  const theme = useTenantTheme();
  const { user } = useAuthStore();
  const [searchParams] = useSearchParams();
  const isReadOnly = user?.inspection?.readOnly === true;

  const initialTabParam = searchParams.get('tab') as SmartGateTab | null;
  const validTabs: SmartGateTab[] = [
    'overview',
    'enrollment',
    'scanners',
    'virtual-test',
    'logs',
    'settings',
    'legacy',
  ];
  const [activeTab, setActiveTab] = useState<SmartGateTab>(
    initialTabParam && validTabs.includes(initialTabParam) ? initialTabParam : 'overview',
  );
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const wsQuery = useQuery({
    queryKey: ['owner-smart-gate-workspace'],
    queryFn: fetchSmartGateWorkspace,
  });
  const data = wsQuery.data;

  // Settings state
  const [gateFaceEnabled, setGateFaceEnabled] = useState(false);
  const [gateFaceAutoAttendanceEnabled, setGateFaceAutoAttendanceEnabled] = useState(false);
  const [threshold, setThreshold] = useState(0.42);
  const [marginGap, setMarginGap] = useState(0.08);
  const [livenessRequired, setLivenessRequired] = useState(true);
  const [gateFacePadMode, setGateFacePadMode] = useState<GateFacePadMode>('OFF');
  const [gateFacePadThreshold, setGateFacePadThreshold] = useState(DEFAULT_FACE_PAD_THRESHOLD);
  const [retentionDays, setRetentionDays] = useState(30);
  const [earlyMinutes, setEarlyMinutes] = useState(15);
  const [cutoffMode, setCutoffMode] = useState<BiometricEntryCutoffMode>('SHIFT_END');
  const [cutoffMinutes, setCutoffMinutes] = useState(30);
  const [cooldownSeconds, setCooldownSeconds] = useState(60);
  const [kioskPinInput, setKioskPinInput] = useState('');
  const [kioskPinConfirmInput, setKioskPinConfirmInput] = useState('');

  // Enrollment state
  const [enrollStudentId, setEnrollStudentId] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [capturedSamples, setCapturedSamples] = useState<FaceCaptureSampleInput[]>([]);
  const [cameraActive, setCameraActive] = useState(false);
  const [enrollmentFacingMode, setEnrollmentFacingMode] = useState<'user' | 'environment'>('user');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraGuidance, setCameraGuidance] = useState('Open camera to begin guided multi-angle capture.');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<FaceLandmarkerController | null>(null);

  // Scanner registration state
  const [scannerName, setScannerName] = useState('');
  const [scannerCode, setScannerCode] = useState('');
  const [pairingNotice, setPairingNotice] = useState<{
    deviceCode: string;
    pairingCode: string;
    pairingExpiresAt: string;
  } | null>(null);

  // Virtual Gate testing state
  const [testScannerId, setTestScannerId] = useState('');
  const [simDate, setSimDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [simTime, setSimTime] = useState('11:45');
  const [lastVirtualResult, setLastVirtualResult] = useState<VirtualFaceVerifyResponseDto | null>(
    null,
  );
  const testVideoRef = useRef<HTMLVideoElement | null>(null);
  const testStreamRef = useRef<MediaStream | null>(null);
  const [testCamActive, setTestCamActive] = useState(false);

  // Logs filters
  const [logDecisionFilter, setLogDecisionFilter] = useState<'ALL' | 'ALLOW' | 'DENY'>('ALL');
  const [logTypeFilter, setLogTypeFilter] = useState<'ALL' | 'FACE_1TON' | 'FINGERPRINT_ID'>('ALL');

  useEffect(() => {
    if (!data) return;
    setGateFaceEnabled(data.settings.gateFaceEnabled);
    setGateFaceAutoAttendanceEnabled(Boolean(data.settings.gateFaceAutoAttendanceEnabled));
    setThreshold(data.settings.gateFaceThreshold);
    setMarginGap(data.settings.gateFaceMarginGap);
    setLivenessRequired(data.settings.gateFaceLivenessRequired);
    setGateFacePadMode(data.settings.gateFacePadMode ?? 'OFF');
    setGateFacePadThreshold(data.settings.gateFacePadThreshold ?? DEFAULT_FACE_PAD_THRESHOLD);
    setRetentionDays(data.settings.gateFaceRetentionDays);
    setEarlyMinutes(data.settings.biometricEarlyEntryMinutes);
    setCutoffMode(data.settings.biometricEntryCutoffMode);
    setCutoffMinutes(data.settings.biometricEntryCutoffMinutes ?? 30);
    setCooldownSeconds(data.settings.biometricDuplicateCooldownSeconds);
    if (!testScannerId && data.devices.length > 0) {
      setTestScannerId(data.devices[0]!.id);
    }
  }, [data, testScannerId]);

  const stopAllCameras = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (testStreamRef.current) {
      testStreamRef.current.getTracks().forEach((t) => t.stop());
      testStreamRef.current = null;
    }
    if (landmarkerRef.current) {
      landmarkerRef.current.dispose();
      landmarkerRef.current = null;
    }
    setCameraActive(false);
    setTestCamActive(false);
  };

  useEffect(() => {
    return () => stopAllCameras();
  }, []);

  const refreshWorkspace = async () => {
    await qc.invalidateQueries({ queryKey: ['owner-smart-gate-workspace'] });
  };

  const startEnrollmentCamera = async (overrideFacing?: 'user' | 'environment') => {
    setCameraError(null);
    const facing = overrideFacing ?? enrollmentFacingMode;
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Browser camera access requires HTTPS and a supported mobile/desktop browser.');
      return;
    }
    try {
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
      stopAllCameras();
      setCameraError(err?.message ?? 'Camera or MediaPipe FaceLandmarker failed to initialize.');
    }
  };

  const captureNextEnrollmentPose = () => {
    if (!videoRef.current || !landmarkerRef.current) {
      setCameraError('Start camera first.');
      return;
    }
    const poseInfo = ENROLLMENT_POSES[capturedSamples.length] ?? ENROLLMENT_POSES[0]!;
    const analyzed = landmarkerRef.current.analyzeFrame(videoRef.current, true);
    setCameraGuidance(analyzed.guidance);
    if (!analyzed.ok || !analyzed.alignedCropBase64) {
      setFeedback({ type: 'err', text: analyzed.guidance });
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
    setFeedback({ type: 'ok', text: `Captured ${poseInfo.pose} pose (${next.length}/3).` });
    if (next.length < ENROLLMENT_POSES.length) {
      setCameraGuidance(ENROLLMENT_POSES[next.length]!.prompt);
    } else {
      setCameraGuidance('All 3 angle samples captured. Click Save Face Profile.');
    }
  };

  const saveSettingsMutation = useMutation({
    mutationFn: () =>
      updateSmartGateSettingsApi({
        gateFaceEnabled,
        gateFaceAutoAttendanceEnabled,
        gateFaceThreshold: Number(threshold),
        gateFaceMarginGap: Number(marginGap),
        gateFaceLivenessRequired: livenessRequired,
        gateFacePadMode,
        gateFacePadThreshold: Number(gateFacePadThreshold),
        gateFaceRetentionDays: Number(retentionDays),
        biometricEarlyEntryMinutes: Number(earlyMinutes),
        biometricEntryCutoffMode: cutoffMode,
        biometricEntryCutoffMinutes: cutoffMode === 'MINUTES_AFTER_START' ? Number(cutoffMinutes) : null,
        biometricDuplicateCooldownSeconds: Number(cooldownSeconds),
      }),
    onSuccess: async () => {
      setFeedback({ type: 'ok', text: 'Smart Gate security & timing settings saved.' });
      await refreshWorkspace();
    },
    onError: (err: any) => setFeedback({ type: 'err', text: err?.message ?? 'Save failed' }),
  });

  const enrollMutation = useMutation({
    mutationFn: () =>
      enrollStudentFaceApi(enrollStudentId, {
        consentAccepted: true,
        consentTextVersion: FACE_CONSENT_TEXT_VERSION,
        replaceExisting: true,
        samples: capturedSamples,
      }),
    onSuccess: async (res) => {
      setCapturedSamples([]);
      setConsentAccepted(false);
      stopAllCameras();
      setFeedback({
        type: 'ok',
        text: `Enrolled face profile (${res.profile.sampleCount} samples, quality ${(res.profile.qualityScore * 100).toFixed(0)}%, model ${res.profile.modelVersion}).`,
      });
      await refreshWorkspace();
    },
    onError: (err: any) =>
      setFeedback({ type: 'err', text: err?.message ?? 'Face enrollment failed.' }),
  });

  const saveKioskPinMutation = useMutation({
    mutationFn: (pin: string) => updateOwnerKioskPinApi(pin),
    onSuccess: async () => {
      setKioskPinInput('');
      setKioskPinConfirmInput('');
      setFeedback({
        type: 'ok',
        text: '8-digit Kiosk Owner PIN saved securely (server-hashed, never cached on device).',
      });
      await refreshWorkspace();
    },
    onError: (err: any) =>
      setFeedback({ type: 'err', text: err?.message ?? 'Failed to save 8-digit Kiosk PIN.' }),
  });

  const revokeMutation = useMutation({
    mutationFn: (studentId: string) => revokeStudentFaceApi(studentId),
    onSuccess: async () => {
      setFeedback({ type: 'ok', text: 'Student face profile revoked.' });
      await refreshWorkspace();
    },
  });

  const deleteFaceMutation = useMutation({
    mutationFn: (studentId: string) => deleteStudentFaceApi(studentId),
    onSuccess: async () => {
      setFeedback({ type: 'ok', text: 'Student face biometric template permanently deleted.' });
      await refreshWorkspace();
    },
  });

  const createScannerMutation = useMutation({
    mutationFn: () =>
      createScannerDeviceApi({
        name: scannerName.trim(),
        deviceCode: scannerCode.trim(),
      }),
    onSuccess: async (res) => {
      setScannerName('');
      setScannerCode('');
      setTestScannerId(res.device.id);
      setPairingNotice({
        deviceCode: res.device.deviceCode,
        pairingCode: res.pairingCode,
        pairingExpiresAt: res.pairingExpiresAt,
      });
      setFeedback({
        type: 'ok',
        text: `Scanner "${res.device.name}" registered. Enter the pairing code at /kiosk.`,
      });
      await refreshWorkspace();
    },
    onError: (err: any) =>
      setFeedback({ type: 'err', text: err?.message ?? 'Failed to register scanner.' }),
  });

  const rotatePairingMutation = useMutation({
    mutationFn: (deviceId: string) => rotateScannerPairingCodeApi(deviceId),
    onSuccess: (res) => {
      setPairingNotice(res);
      setFeedback({
        type: 'ok',
        text: `New pairing code issued for ${res.deviceCode}: ${res.pairingCode}`,
      });
    },
  });

  const scannerStatusMutation = useMutation({
    mutationFn: (params: { deviceId: string; isActive: boolean }) =>
      updateScannerStatusApi(params.deviceId, params.isActive),
    onSuccess: async (res) => {
      setFeedback({
        type: 'ok',
        text: res.device.isActive
          ? `Scanner "${res.device.name}" reactivated. Issue a new pairing code to connect.`
          : `Scanner "${res.device.name}" deactivated and token revoked immediately.`,
      });
      await refreshWorkspace();
    },
    onError: (err: any) =>
      setFeedback({ type: 'err', text: err?.message ?? 'Failed to update scanner status.' }),
  });

  const startTestCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setFeedback({ type: 'err', text: 'Camera unavailable in this browser context.' });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      testStreamRef.current = stream;
      if (testVideoRef.current) {
        testVideoRef.current.srcObject = stream;
        await testVideoRef.current.play();
      }
      if (!landmarkerRef.current) {
        landmarkerRef.current = await createMediaPipeFaceLandmarker();
      }
      setTestCamActive(true);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message ?? 'Failed to start test camera.' });
    }
  };

  const runVirtualCameraTest = async () => {
    if (!testScannerId || !testVideoRef.current || !landmarkerRef.current) return;
    try {
      let livenessPayload:
        | {
            challengeId: string;
            challengeNonce: string;
            completedSteps: Array<{
              action: 'BLINK' | 'TURN_LEFT' | 'TURN_RIGHT';
              imageBase64: string;
              observedDelta?: number;
              capturedAtMs: number;
            }>;
          }
        | undefined;

      if (data?.settings.gateFaceLivenessRequired) {
        const ch = await ownerIssueVirtualChallengeApi(testScannerId);
        const completedSteps = await executeLivenessChallenge({
          video: testVideoRef.current,
          landmarker: landmarkerRef.current,
          sequence: ch.sequence,
          onPrompt: (action) => setFeedback({ type: 'ok', text: `Perform liveness prompt: ${action}` }),
        });
        livenessPayload = {
          challengeId: ch.challengeId,
          challengeNonce: ch.challengeNonce,
          completedSteps,
        };
      }

      const analyzed = landmarkerRef.current.analyzeFrame(testVideoRef.current, true);
      if (!analyzed.ok || !analyzed.alignedCropBase64) {
        setFeedback({ type: 'err', text: analyzed.guidance });
        return;
      }

      const res = await ownerVerifyFaceVirtualApi(testScannerId, {
        liveness: livenessPayload,
        samples: [
          buildFaceSamplePayload({
            imageBase64: analyzed.alignedCropBase64,
            wideContextBase64: analyzed.wideContextBase64,
            poseLabel: 'LIVE',
            centeredScore: analyzed.centeredScore,
            yawDeg: analyzed.yawDeg,
            eyeOpenScore: analyzed.eyeOpenScore,
          }),
        ],
        simulatedDate: simDate || undefined,
        simulatedTime: simTime || undefined,
      });
      setLastVirtualResult(res);
      await refreshWorkspace();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message ?? 'Virtual verification failed.' });
    }
  };

  const selectedEnrollStudent = (data?.students ?? []).find((s) => s.id === enrollStudentId) ?? null;

  const filteredLogs = (data?.logs ?? []).filter((log) => {
    if (logDecisionFilter !== 'ALL' && log.decision !== logDecisionFilter) return false;
    if (logTypeFilter !== 'ALL' && log.credentialType !== logTypeFilter) return false;
    return true;
  });

  const tabs: Array<{ id: SmartGateTab; label: string; icon: typeof ScanFace }> = [
    { id: 'overview', label: 'Overview', icon: ShieldCheck },
    { id: 'enrollment', label: 'Face Enrollment', icon: Users },
    { id: 'scanners', label: 'Scanner Devices', icon: Cpu },
    { id: 'virtual-test', label: 'Virtual Gate Testing', icon: DoorOpen },
    { id: 'logs', label: 'Access Logs', icon: Eye },
    { id: 'settings', label: 'Security Settings', icon: Settings2 },
    { id: 'legacy', label: 'Legacy Fingerprint POC', icon: Fingerprint },
  ];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div
        className="rounded-2xl p-6 text-white shadow-sm"
        style={{ background: theme.gradient }}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <ScanFace className="h-6 w-6" />
              <h2 className="text-xl font-bold tracking-tight sm:text-2xl">
                Smart Gate Access
              </h2>
              <Badge className="border-white/30 bg-white/15 text-white">
                {data?.settings.gateFaceEnabled ? 'Face POC Active' : 'Disabled by Default'}
              </Badge>
              <Badge className="border-white/30 bg-white/15 text-white">
                {data?.settings.gateFaceAutoAttendanceEnabled
                  ? 'Virtual Lock • Auto-Attendance Enabled'
                  : 'Virtual Only (Real Attendance Untouched)'}
              </Badge>
            </div>
            <p className="max-w-3xl text-sm text-white/90">
              Face-First 1:N student recognition POC with MediaPipe active liveness, encrypted server-side SFace embeddings, shift authorization, and Android web kiosk (/kiosk).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href="/kiosk"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center rounded-lg border border-white/30 bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
            >
              <DoorOpen className="mr-1.5 h-4 w-4" />
              Open Kiosk (/kiosk)
            </a>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => refreshWorkspace()}
              className="border-white/30 bg-white/10 text-white hover:bg-white/20"
            >
              <RefreshCw className="mr-1.5 h-4 w-4" />
              Refresh
            </Button>
          </div>
        </div>
      </div>

      {/* Phase 1 Safety & Model Status Notice */}
      <div className="grid gap-3 md:grid-cols-2">
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-950"
        >
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
          <div>
            <strong>Phase 1 Virtual Gate Safety:</strong> Face verifications simulate ALLOW/DENY decisions and{' '}
            <em>Simulated Attendance</em> only. Real student Attendance and hardware door locks remain 100% untouched.
          </div>
        </div>
        <div
          role="note"
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs ${
            data?.engineStatus.available
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : 'border-amber-300 bg-amber-50 text-amber-950'
          }`}
        >
          <AlertTriangle
            className={`mt-0.5 h-4 w-4 shrink-0 ${
              data?.engineStatus.available ? 'text-emerald-600' : 'text-amber-600'
            }`}
          />
          <div>
            <strong>ONNX Embedding Engine ({data?.engineStatus.modelVersion ?? 'sface_2021dec_onnx_v1'}):</strong>{' '}
            {data?.engineStatus.available
              ? 'Model weights loaded and ready.'
              : data?.engineStatus.reason ?? 'Checking server model availability...'}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-sm ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" className="ml-3 text-xs underline" onClick={() => setFeedback(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div role="tablist" aria-label="Smart Gate sections" className="flex flex-wrap gap-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                if (tab.id !== 'enrollment' && tab.id !== 'virtual-test') stopAllCameras();
                setActiveTab(tab.id);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                active
                  ? 'border-transparent text-white shadow-xs'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
              style={active ? { backgroundColor: theme.primary } : undefined}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 1. OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Enrolled Face Profiles</CardDescription>
                <CardTitle className="text-2xl">{data?.metrics.totalEnrolledStudents ?? 0}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {data?.metrics.studentsWithoutFaceEnrollment ?? 0} active student(s) awaiting enrollment
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Active Kiosk Scanners</CardDescription>
                <CardTitle className="text-2xl">
                  {data?.metrics.onlineScanners ?? 0} / {data?.metrics.activeScanners ?? 0}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Online now (heartbeat &le; 2 min)
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Virtual Face Allowed</CardDescription>
                <CardTitle className="text-2xl text-emerald-600">
                  {data?.metrics.faceAllowedCount ?? 0}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Simulated gate unlocks only
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Virtual Face Denied</CardDescription>
                <CardTitle className="text-2xl text-rose-600">
                  {data?.metrics.faceDeniedCount ?? 0}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Out of {data?.metrics.recentFaceAttempts ?? 0} recent face attempt(s)
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Students Pending Face Enrollment</CardTitle>
              <CardDescription>
                Select a student to record consent and enroll multi-angle face samples.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {(data?.students ?? [])
                .filter((s) => s.isActive && (!s.faceProfile || s.faceProfile.status !== 'ACTIVE'))
                .map((s) => (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    <div>
                      <span className="font-semibold">{s.fullName}</span>{' '}
                      <span className="text-xs text-muted-foreground">({s.mobile})</span>
                      <div className="text-xs text-muted-foreground">
                        {s.activeShifts.length > 0
                          ? s.activeShifts.map((sh) => `${sh.shiftName} (${sh.startTime}–${sh.endTime})`).join(', ')
                          : 'No active booking'}
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setEnrollStudentId(s.id);
                        setCapturedSamples([]);
                        setActiveTab('enrollment');
                      }}
                      style={{ backgroundColor: theme.accent }}
                      className="text-white"
                    >
                      Enroll Face
                    </Button>
                  </div>
                ))}
              {(data?.students ?? []).filter((s) => s.isActive && (!s.faceProfile || s.faceProfile.status !== 'ACTIVE')).length === 0 && (
                <p className="text-xs text-muted-foreground">All active students currently have active face profiles.</p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* 2. FACE ENROLLMENT */}
      {activeTab === 'enrollment' && (
        <div className="grid gap-6 xl:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Enroll Student Face Profile</CardTitle>
              <CardDescription>
                Captures 3 guided angles, validates lighting/blur/single-face, and stores ONLY encrypted embeddings.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="enroll-student">Select Student</Label>
                <select
                  id="enroll-student"
                  disabled={isReadOnly}
                  value={enrollStudentId}
                  onChange={(e) => {
                    setEnrollStudentId(e.target.value);
                    setCapturedSamples([]);
                  }}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-2xs"
                >
                  <option value="">Choose student...</option>
                  {(data?.students ?? []).map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.fullName} ({st.mobile}){st.isActive ? '' : ' [Inactive]'}
                    </option>
                  ))}
                </select>
              </div>

              {selectedEnrollStudent && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                  <div>
                    <strong>Student:</strong> {selectedEnrollStudent.fullName} ({selectedEnrollStudent.mobile})
                  </div>
                  <div>
                    <strong>Membership:</strong>{' '}
                    {selectedEnrollStudent.activeAdmission
                      ? `${selectedEnrollStudent.activeAdmission.admissionNo} (Ends: ${selectedEnrollStudent.activeAdmission.endDate?.slice(0, 10) ?? 'Ongoing'})`
                      : 'No active admission'}
                  </div>
                  <div>
                    <strong>Shifts:</strong>{' '}
                    {selectedEnrollStudent.activeShifts.length > 0
                      ? selectedEnrollStudent.activeShifts.map((s) => `${s.shiftName} (${s.startTime}–${s.endTime})`).join(', ')
                      : 'None assigned'}
                  </div>
                </div>
              )}

              <label className="flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-xs text-slate-800">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  disabled={isReadOnly}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                />
                <span>
                  <strong>Biometric Consent ({FACE_CONSENT_TEXT_VERSION}):</strong> The student consents to extracting an encrypted mathematical facial vector strictly for Smart Gate entry POC testing. Raw camera frames are discarded immediately and can be revoked/deleted anytime.
                </span>
              </label>

              <div className="space-y-2">
                <div className="relative overflow-hidden rounded-xl border border-slate-300 bg-slate-950 aspect-[4/3]">
                  <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="h-48 w-36 rounded-full border-2 border-dashed border-white/75" />
                  </div>
                </div>
                <p className="text-xs font-medium text-slate-700">{cameraGuidance}</p>
                {cameraError && (
                  <p className="text-xs font-medium text-rose-700">{cameraError}</p>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {!cameraActive ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isReadOnly}
                      onClick={() => startEnrollmentCamera()}
                    >
                      <Camera className="mr-1.5 h-4 w-4" />
                      Start Camera
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isReadOnly}
                      onClick={() =>
                        setEnrollmentFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'))
                      }
                    >
                      <RefreshCw className="mr-1.5 h-4 w-4" />
                      {enrollmentFacingMode === 'user' ? 'Front Camera' : 'Rear Camera'}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      type="button"
                      disabled={isReadOnly || capturedSamples.length >= 3}
                      onClick={captureNextEnrollmentPose}
                      style={{ backgroundColor: theme.accent }}
                      className="text-white"
                    >
                      Capture Pose ({capturedSamples.length}/3)
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        const next = enrollmentFacingMode === 'user' ? 'environment' : 'user';
                        setEnrollmentFacingMode(next);
                        stopAllCameras();
                        void startEnrollmentCamera(next);
                      }}
                    >
                      <RefreshCw className="mr-1.5 h-4 w-4" />
                      Switch to {enrollmentFacingMode === 'user' ? 'Rear' : 'Front'}
                    </Button>
                    <Button type="button" variant="outline" onClick={stopAllCameras}>
                      <VideoOff className="mr-1.5 h-4 w-4" />
                      Stop Camera
                    </Button>
                  </>
                )}

                <Button
                  type="button"
                  disabled={
                    isReadOnly ||
                    !enrollStudentId ||
                    !consentAccepted ||
                    capturedSamples.length < 3 ||
                    enrollMutation.isPending
                  }
                  onClick={() => enrollMutation.mutate()}
                  style={{ backgroundColor: theme.primary }}
                  className="text-white"
                >
                  {enrollMutation.isPending ? 'Generating Profile...' : 'Save Face Profile'}
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Enrolled Student Profiles</CardTitle>
              <CardDescription>
                Manage enrollment status, re-enrollment, consent revocation, and template deletion.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {(data?.students ?? [])
                .filter((s) => Boolean(s.faceProfile))
                .map((s) => (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-xs"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                        <span>{s.fullName}</span>
                        <Badge variant={s.faceProfile!.status === 'ACTIVE' ? 'success' : 'warning'}>
                          {s.faceProfile!.status}
                        </Badge>
                      </div>
                      <div className="text-muted-foreground">
                        Samples: {s.faceProfile!.sampleCount} • Quality:{' '}
                        {(s.faceProfile!.qualityScore * 100).toFixed(0)}% • Model:{' '}
                        {s.faceProfile!.modelVersion}
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      {s.faceProfile!.status === 'ACTIVE' && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isReadOnly || revokeMutation.isPending}
                          onClick={() => revokeMutation.mutate(s.id)}
                        >
                          Revoke
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isReadOnly || deleteFaceMutation.isPending}
                        onClick={() => deleteFaceMutation.mutate(s.id)}
                        aria-label={`Delete face profile ${s.fullName}`}
                      >
                        <Trash2 className="h-4 w-4 text-rose-500" />
                      </Button>
                    </div>
                  </div>
                ))}
              {(data?.students ?? []).filter((s) => Boolean(s.faceProfile)).length === 0 && (
                <p className="text-xs text-muted-foreground">No student face profiles enrolled yet.</p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* 3. SCANNER DEVICES */}
      {activeTab === 'scanners' && (
        <div className="grid gap-6 xl:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Register Android Web Kiosk Scanner</CardTitle>
              <CardDescription>
                Pair an old Android smartphone at /kiosk without giving it Owner Dashboard credentials.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="scan-name">Scanner Name</Label>
                  <Input
                    id="scan-name"
                    placeholder="Entrance Android Kiosk"
                    disabled={isReadOnly}
                    value={scannerName}
                    onChange={(e) => setScannerName(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="scan-code">Device Code</Label>
                  <Input
                    id="scan-code"
                    placeholder="KIOSK-FRONT-1"
                    disabled={isReadOnly}
                    value={scannerCode}
                    onChange={(e) => setScannerCode(e.target.value)}
                  />
                </div>
              </div>

              <Button
                type="button"
                disabled={isReadOnly || !scannerName.trim() || !scannerCode.trim() || createScannerMutation.isPending}
                onClick={() => createScannerMutation.mutate()}
                style={{ backgroundColor: theme.primary }}
                className="text-white"
              >
                <Plus className="mr-1.5 h-4 w-4" />
                Register Kiosk Scanner
              </Button>

              {pairingNotice && (
                <div className="space-y-1 rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-950">
                  <div className="flex items-center gap-1.5 font-bold">
                    <KeyRound className="h-3.5 w-3.5" />
                    10-Minute Kiosk Pairing Code
                  </div>
                  <div>Device Code: <code>{pairingNotice.deviceCode}</code></div>
                  <div>Pairing Code: <strong className="text-base tracking-widest">{pairingNotice.pairingCode}</strong></div>
                  <div>Open <code>{window.location.origin}/kiosk</code> on your Android phone and enter these codes.</div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Registered Scanners & Gateways</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {(data?.devices ?? []).map((d) => (
                <div
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-xs"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                      <span>{d.name}</span>
                      <Badge variant="outline">{d.deviceCode}</Badge>
                      <Badge variant={d.isActive ? (d.isOnline ? 'success' : 'secondary') : 'warning'}>
                        {!d.isActive ? 'Revoked' : d.isOnline ? 'Online' : 'Offline'}
                      </Badge>
                    </div>
                    <div className="text-muted-foreground">
                      Role: {d.deviceRole} • Paired: {d.pairedAt ? d.pairedAt.slice(0, 16) : 'Pending'}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isReadOnly || rotatePairingMutation.isPending}
                      onClick={() => rotatePairingMutation.mutate(d.id)}
                    >
                      New Pairing Code
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={d.isActive ? 'destructive' : 'outline'}
                      disabled={isReadOnly || scannerStatusMutation.isPending}
                      onClick={() =>
                        scannerStatusMutation.mutate({ deviceId: d.id, isActive: !d.isActive })
                      }
                    >
                      {d.isActive ? 'Deactivate / Revoke' : 'Reactivate'}
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {/* 4. VIRTUAL GATE TESTING */}
      {activeTab === 'virtual-test' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Virtual Face Gate Verification Test</CardTitle>
            <CardDescription>
              Test 1:N face identification + liveness + shift timing (11:30 DENY, 11:45 ALLOW, 12:30 ALLOW, 18:01 DENY). Real Attendance is never modified.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6 xl:grid-cols-2">
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="vtest-scanner">Scanner</Label>
                  <select
                    id="vtest-scanner"
                    value={testScannerId}
                    onChange={(e) => setTestScannerId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-2xs"
                  >
                    <option value="">Select device...</option>
                    {(data?.devices ?? []).map((d) => (
                      <option key={d.id} value={d.id}>{d.name} ({d.deviceCode})</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="vtest-date">Simulated Date</Label>
                  <Input id="vtest-date" type="date" value={simDate} onChange={(e) => setSimDate(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="vtest-time">Simulated Time</Label>
                  <Input id="vtest-time" type="time" value={simTime} onChange={(e) => setSimTime(e.target.value)} />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {['11:30', '11:45', '12:30', '18:01'].map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setSimTime(t)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${
                      simTime === t ? 'border-orange-400 bg-orange-50 text-orange-800' : 'border-slate-200 bg-white'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-300 bg-slate-950 aspect-[4/3]">
                <video ref={testVideoRef} playsInline muted className="h-full w-full object-cover" />
              </div>

              <div className="flex flex-wrap gap-2">
                {!testCamActive ? (
                  <Button type="button" variant="outline" onClick={startTestCamera}>
                    <Camera className="mr-1.5 h-4 w-4" />
                    Start Test Camera
                  </Button>
                ) : (
                  <>
                    <Button
                      type="button"
                      disabled={isReadOnly || !testScannerId}
                      onClick={runVirtualCameraTest}
                      style={{ backgroundColor: theme.accent }}
                      className="text-white"
                    >
                      <ScanFace className="mr-1.5 h-4 w-4" />
                      Verify Live Face (Virtual)
                    </Button>
                    <Button type="button" variant="outline" onClick={stopAllCameras}>
                      Stop Camera
                    </Button>
                  </>
                )}
              </div>
            </div>

            <div>
              {lastVirtualResult ? (
                <div
                  className={`space-y-3 rounded-2xl border p-5 ${
                    lastVirtualResult.decision === 'ALLOW'
                      ? 'border-emerald-300 bg-emerald-50/75'
                      : 'border-rose-300 bg-rose-50/75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-lg font-bold">
                      {lastVirtualResult.decision === 'ALLOW' ? (
                        <CheckCircle2 className="h-6 w-6 text-emerald-600" />
                      ) : (
                        <XCircle className="h-6 w-6 text-rose-600" />
                      )}
                      <span>{lastVirtualResult.decision}</span>
                    </div>
                    <Badge variant={lastVirtualResult.decision === 'ALLOW' ? 'success' : 'warning'}>
                      {lastVirtualResult.simulatedDoorState}
                    </Badge>
                  </div>
                  <div className="text-sm font-semibold">
                    Student: {lastVirtualResult.student?.fullName ?? 'Unidentified'}
                  </div>
                  <div className="text-xs text-slate-700">{lastVirtualResult.reasonMessage}</div>
                  {lastVirtualResult.simulatedAttendanceStatus && (
                    <div className="rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-medium text-blue-900">
                      Attendance Simulation: <strong>{lastVirtualResult.simulatedAttendanceStatus}</strong> (Real Attendance table untouched)
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex h-full items-center justify-center rounded-2xl border border-dashed border-slate-300 p-8 text-center text-xs text-muted-foreground">
                  Start test camera (or mount an Android phone at /kiosk) to run live Face-First virtual checks.
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 5. ACCESS LOGS */}
      {activeTab === 'logs' && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">Smart Gate Access Logs ({filteredLogs.length})</CardTitle>
                <CardDescription>Virtual face recognition events & legacy fingerprint gate events.</CardDescription>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(['ALL', 'FACE_1TON', 'FINGERPRINT_ID'] as const).map((t) => (
                  <Button
                    key={t}
                    type="button"
                    size="sm"
                    variant={logTypeFilter === t ? 'default' : 'outline'}
                    onClick={() => setLogTypeFilter(t)}
                  >
                    {t}
                  </Button>
                ))}
                {(['ALL', 'ALLOW', 'DENY'] as const).map((d) => (
                  <Button
                    key={d}
                    type="button"
                    size="sm"
                    variant={logDecisionFilter === d ? 'default' : 'outline'}
                    onClick={() => setLogDecisionFilter(d)}
                  >
                    {d}
                  </Button>
                ))}
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th className="py-2 pr-3">Time</th>
                    <th className="py-2 pr-3">Mode</th>
                    <th className="py-2 pr-3">Student</th>
                    <th className="py-2 pr-3">Decision</th>
                    <th className="py-2 pr-3">Score & Liveness</th>
                    <th className="py-2 pr-3">Simulated Attendance</th>
                    <th className="py-2">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredLogs.map((log) => (
                    <tr key={log.id} className="align-top">
                      <td className="whitespace-nowrap py-2 pr-3 font-mono">{log.localDate} {log.localTime}</td>
                      <td className="whitespace-nowrap py-2 pr-3">
                        <Badge variant="outline">{log.credentialType}</Badge>
                      </td>
                      <td className="py-2 pr-3 font-medium">{log.student?.fullName ?? 'Unknown'}</td>
                      <td className="whitespace-nowrap py-2 pr-3">
                        <Badge variant={log.decision === 'ALLOW' ? 'success' : 'warning'}>
                          {log.decision} ({log.reasonCode})
                        </Badge>
                      </td>
                      <td className="whitespace-nowrap py-2 pr-3">
                        {log.matchConfidence !== null ? `sim=${log.matchConfidence.toFixed(2)}` : '—'}
                        {log.livenessPassed !== null ? ` • live=${log.livenessPassed ? 'OK' : 'FAIL'}` : ''}
                        {log.padDecision && log.padDecision !== 'SKIPPED'
                          ? ` • PAD=${log.padDecision}${log.padScore !== null && log.padScore !== undefined ? `(${log.padScore.toFixed(2)})` : ''}`
                          : ''}
                      </td>
                      <td className="whitespace-nowrap py-2 pr-3">
                        {log.attendanceAction ?? log.simulatedAttendanceStatus ?? '—'}
                      </td>
                      <td className="py-2 text-slate-600">{log.reasonMessage}</td>
                    </tr>
                  ))}
                  {filteredLogs.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-muted-foreground">No access logs matching filters.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 6. SECURITY SETTINGS */}
      {activeTab === 'settings' && (
        <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Face Recognition Security & Shift Timing Settings</CardTitle>
            <CardDescription>
              POC thresholds are configurable per library and require real doorway calibration before any future physical hardware phase.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium">
              <input
                type="checkbox"
                checked={gateFaceEnabled}
                disabled={isReadOnly}
                onChange={(e) => setGateFaceEnabled(e.target.checked)}
              />
              <span>Enable Face-First Smart Gate Virtual POC for this Library</span>
            </label>

            <label className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50/70 px-3 py-2.5 text-sm font-medium text-amber-950">
              <input
                type="checkbox"
                className="mt-1"
                checked={gateFaceAutoAttendanceEnabled}
                disabled={isReadOnly || !gateFaceEnabled}
                onChange={(e) => setGateFaceAutoAttendanceEnabled(e.target.checked)}
              />
              <span>
                <strong>Enable Automatic Face Attendance on Live Kiosk (Phase 2A Safe Mode)</strong>
                <span className="block text-xs font-normal text-amber-900">
                  Off by default. When enabled, the first live /kiosk check-in marks PRESENT/LATE automatically; valid re-entries grant access without duplicate rows or checkout timestamps. Owner Virtual Testing remains strictly simulated, and physical door commands remain disabled.
                </span>
              </span>
            </label>

            <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium">
              <input
                type="checkbox"
                checked={livenessRequired}
                disabled={isReadOnly}
                onChange={(e) => setLivenessRequired(e.target.checked)}
              />
              <span>Require Server-Issued Randomized Liveness Challenge</span>
            </label>

            <div className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="sg-pad-mode">Passive Anti-Spoofing (MiniFASNetV2 PAD Mode)</Label>
                <select
                  id="sg-pad-mode"
                  disabled={isReadOnly}
                  value={gateFacePadMode}
                  onChange={(e) => setGateFacePadMode(e.target.value as GateFacePadMode)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-2xs"
                >
                  <option value="OFF">OFF — Phase 2A baseline (default)</option>
                  <option value="LOG_ONLY">LOG_ONLY — Evaluate & log PAD without blocking</option>
                  <option value="ENFORCE">ENFORCE — Fail closed on spoof / uncertain PAD</option>
                </select>
                <p className="text-[11px] text-slate-500">
                  {data?.padEngineStatus?.available
                    ? `PAD Engine Ready (${data.padEngineStatus.padModelVersion})`
                    : data?.padEngineStatus?.reason ?? 'PAD ONNX weights not verified yet.'}
                </p>
              </div>
              <div className="space-y-1">
                <Label htmlFor="sg-pad-thresh">PAD Live Score Threshold (default 0.70)</Label>
                <Input
                  id="sg-pad-thresh"
                  type="number"
                  step="0.02"
                  min={0.4}
                  max={0.98}
                  disabled={isReadOnly || gateFacePadMode === 'OFF'}
                  value={gateFacePadThreshold}
                  onChange={(e) => setGateFacePadThreshold(Number(e.target.value))}
                />
                <p className="text-[11px] text-slate-500">
                  Use LOG_ONLY first on your entrance Android camera to calibrate before switching to ENFORCE.
                </p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="sg-thresh">Match Threshold (SFace default 0.42)</Label>
                <Input
                  id="sg-thresh"
                  type="number"
                  step="0.01"
                  min={0.25}
                  max={0.95}
                  disabled={isReadOnly}
                  value={threshold}
                  onChange={(e) => setThreshold(Number(e.target.value))}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sg-margin">Ambiguity Margin Gap (default 0.08)</Label>
                <Input
                  id="sg-margin"
                  type="number"
                  step="0.01"
                  min={0.02}
                  max={0.4}
                  disabled={isReadOnly}
                  value={marginGap}
                  onChange={(e) => setMarginGap(Number(e.target.value))}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sg-retain">Post-Expiry Retention (Days)</Label>
                <Input
                  id="sg-retain"
                  type="number"
                  min={1}
                  max={365}
                  disabled={isReadOnly}
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(Number(e.target.value))}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="sg-early">Early-Entry Grace (Minutes)</Label>
                <Input
                  id="sg-early"
                  type="number"
                  min={0}
                  max={120}
                  disabled={isReadOnly}
                  value={earlyMinutes}
                  onChange={(e) => setEarlyMinutes(Number(e.target.value))}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sg-cutoff-mode">Cutoff Rule</Label>
                <select
                  id="sg-cutoff-mode"
                  disabled={isReadOnly}
                  value={cutoffMode}
                  onChange={(e) => setCutoffMode(e.target.value as BiometricEntryCutoffMode)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-2xs"
                >
                  <option value="SHIFT_END">Until Shift End</option>
                  <option value="MINUTES_AFTER_START">Minutes After Shift Start</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="sg-cooldown">Duplicate Scan Cooldown (Sec)</Label>
                <Input
                  id="sg-cooldown"
                  type="number"
                  min={5}
                  max={3600}
                  disabled={isReadOnly}
                  value={cooldownSeconds}
                  onChange={(e) => setCooldownSeconds(Number(e.target.value))}
                />
              </div>
            </div>

            {cutoffMode === 'MINUTES_AFTER_START' && (
              <div className="max-w-xs space-y-1">
                <Label htmlFor="sg-cutoff-min">Cutoff Minutes After Start</Label>
                <Input
                  id="sg-cutoff-min"
                  type="number"
                  min={5}
                  max={720}
                  disabled={isReadOnly}
                  value={cutoffMinutes}
                  onChange={(e) => setCutoffMinutes(Number(e.target.value))}
                />
              </div>
            )}

            <div className="flex justify-end">
              <Button
                type="button"
                disabled={isReadOnly || saveSettingsMutation.isPending}
                onClick={() => saveSettingsMutation.mutate()}
                style={{ backgroundColor: theme.primary }}
                className="text-white"
              >
                {saveSettingsMutation.isPending ? 'Saving...' : 'Save Security Settings'}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyRound className="h-4 w-4 text-orange-500" />
              Kiosk Owner Access PIN (8-Digit Server-Enforced)
            </CardTitle>
            <CardDescription>
              Used on paired entrance Android scanners (/kiosk) when switching into Scoped Owner Face Enrollment (/kiosk/enroll). Validated strictly on the backend with rate-limiting and 5-attempt lockout.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm">
              <span>
                Status:{' '}
                <strong>
                  {data?.settings?.gateKioskPinConfigured ? 'Configured' : 'Not Configured'}
                </strong>
              </span>
              {data?.settings?.gateKioskPinUpdatedAt && (
                <span className="text-xs text-slate-500">
                  Last updated {new Date(data.settings.gateKioskPinUpdatedAt).toLocaleString()}
                </span>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="sg-kiosk-pin">New 8-Digit Numeric PIN</Label>
                <Input
                  id="sg-kiosk-pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={8}
                  disabled={isReadOnly}
                  placeholder="8 digits (e.g. 24681357)"
                  value={kioskPinInput}
                  onChange={(e) => setKioskPinInput(e.target.value.replace(/\D/g, '').slice(0, 8))}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sg-kiosk-pin-confirm">Confirm 8-Digit PIN</Label>
                <Input
                  id="sg-kiosk-pin-confirm"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={8}
                  disabled={isReadOnly}
                  placeholder="Re-enter 8 digits"
                  value={kioskPinConfirmInput}
                  onChange={(e) =>
                    setKioskPinConfirmInput(e.target.value.replace(/\D/g, '').slice(0, 8))
                  }
                />
              </div>
            </div>
            <div className="flex justify-end">
              <Button
                type="button"
                disabled={
                  isReadOnly ||
                  saveKioskPinMutation.isPending ||
                  !KIOSK_PIN_REGEX.test(kioskPinInput) ||
                  kioskPinInput !== kioskPinConfirmInput
                }
                onClick={() => saveKioskPinMutation.mutate(kioskPinInput)}
                style={{ backgroundColor: theme.primary }}
                className="text-white"
              >
                {saveKioskPinMutation.isPending ? 'Saving Kiosk PIN...' : 'Update Kiosk Owner PIN'}
              </Button>
            </div>
          </CardContent>
        </Card>
        </div>
      )}

      {/* 7. LEGACY FINGERPRINT POC */}
      {activeTab === 'legacy' && <BiometricGatePage embeddedLegacy />}
    </div>
  );
}
