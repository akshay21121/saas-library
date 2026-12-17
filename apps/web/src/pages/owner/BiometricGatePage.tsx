import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BIOMETRIC_FINGER_LABELS,
  type BiometricEntryCutoffMode,
} from '@librarypilot/shared';
import {
  CheckCircle2,
  Clock,
  Cpu,
  DoorClosed,
  DoorOpen,
  Fingerprint,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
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
  confirmBiometricEntryApi,
  createBiometricDeviceApi,
  deleteStudentBiometricApi,
  fetchBiometricWorkspace,
  mapStudentBiometricApi,
  updateBiometricDeviceApi,
  updateBiometricSettingsApi,
  virtualBiometricScanApi,
  type VirtualScanResponseDto,
} from '@/lib/biometricApi';
import { useTenantTheme } from '@/lib/tenantTheme';
import { useAuthStore } from '@/store/authStore';

export function BiometricGatePage({ embeddedLegacy = false }: { embeddedLegacy?: boolean }) {
  const qc = useQueryClient();
  const theme = useTenantTheme();
  const { user } = useAuthStore();
  const isReadOnly = user?.inspection?.readOnly === true;

  const workspaceQuery = useQuery({
    queryKey: ['owner-biometric-workspace'],
    queryFn: fetchBiometricWorkspace,
  });

  const data = workspaceQuery.data;

  // Settings state
  const [enabled, setEnabled] = useState(false);
  const [earlyMinutes, setEarlyMinutes] = useState(15);
  const [cutoffMode, setCutoffMode] = useState<BiometricEntryCutoffMode>('SHIFT_END');
  const [cutoffMinutes, setCutoffMinutes] = useState(30);
  const [cooldownSeconds, setCooldownSeconds] = useState(60);

  // Device form state
  const [deviceName, setDeviceName] = useState('');
  const [deviceCode, setDeviceCode] = useState('');
  const [deviceMode, setDeviceMode] = useState<'VIRTUAL_POC' | 'GATEWAY'>('VIRTUAL_POC');
  const [newCredentials, setNewCredentials] = useState<{
    deviceName: string;
    apiKey: string;
    hmacSecret: string;
  } | null>(null);

  // Student mapping state
  const [mapStudentId, setMapStudentId] = useState('');
  const [mapDeviceUserId, setMapDeviceUserId] = useState('');
  const [mapFingerLabel, setMapFingerLabel] = useState<string>(BIOMETRIC_FINGER_LABELS[1]);
  const [mapDeviceId, setMapDeviceId] = useState('');

  // Virtual POC Simulator state
  const [simDeviceId, setSimDeviceId] = useState('');
  const [simDeviceUserId, setSimDeviceUserId] = useState('');
  const [simDate, setSimDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [simTime, setSimTime] = useState('11:45');
  const [lastScanResult, setLastScanResult] = useState<VirtualScanResponseDto | null>(null);
  const [entryMessage, setEntryMessage] = useState<string | null>(null);

  // Logs filter
  const [logFilter, setLogFilter] = useState<'ALL' | 'ALLOW' | 'DENY'>('ALL');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!data) return;
    setEnabled(data.settings.biometricAccessEnabled);
    setEarlyMinutes(data.settings.biometricEarlyEntryMinutes);
    setCutoffMode(data.settings.biometricEntryCutoffMode);
    setCutoffMinutes(data.settings.biometricEntryCutoffMinutes ?? 30);
    setCooldownSeconds(data.settings.biometricDuplicateCooldownSeconds);
    if (!simDeviceId && data.devices.length > 0) {
      setSimDeviceId(data.devices[0]!.id);
    }
    if (!simDeviceUserId && data.identities.length > 0) {
      setSimDeviceUserId(data.identities[0]!.deviceUserId);
    }
  }, [data, simDeviceId, simDeviceUserId]);

  const refreshWorkspace = async () => {
    await qc.invalidateQueries({ queryKey: ['owner-biometric-workspace'] });
    await qc.invalidateQueries({ queryKey: ['attendance'] });
  };

  const settingsMutation = useMutation({
    mutationFn: () =>
      updateBiometricSettingsApi({
        biometricAccessEnabled: enabled,
        biometricEarlyEntryMinutes: Number(earlyMinutes),
        biometricEntryCutoffMode: cutoffMode,
        biometricEntryCutoffMinutes: cutoffMode === 'MINUTES_AFTER_START' ? Number(cutoffMinutes) : null,
        biometricDuplicateCooldownSeconds: Number(cooldownSeconds),
      }),
    onSuccess: async () => {
      setFeedback({ type: 'ok', text: 'Access timing settings saved.' });
      await refreshWorkspace();
    },
    onError: (err: any) => {
      setFeedback({ type: 'err', text: err?.message ?? 'Failed to save settings' });
    },
  });

  const createDeviceMutation = useMutation({
    mutationFn: () =>
      createBiometricDeviceApi({
        name: deviceName.trim(),
        deviceCode: deviceCode.trim(),
        mode: deviceMode,
        direction: 'ENTRY',
        requireEntryConfirmation: true,
      }),
    onSuccess: async (res) => {
      setNewCredentials({
        deviceName: res.device.name,
        apiKey: res.credentials.apiKey,
        hmacSecret: res.credentials.hmacSecret,
      });
      setDeviceName('');
      setDeviceCode('');
      setSimDeviceId(res.device.id);
      setFeedback({
        type: 'ok',
        text: `Device "${res.device.name}" registered. Copy the API Key & HMAC Secret below.`,
      });
      await refreshWorkspace();
    },
    onError: (err: any) => {
      setFeedback({ type: 'err', text: err?.message ?? 'Failed to register device' });
    },
  });

  const toggleDeviceMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      updateBiometricDeviceApi(id, { isActive }),
    onSuccess: refreshWorkspace,
    onError: (err: any) => {
      setFeedback({ type: 'err', text: err?.message ?? 'Failed to update device' });
    },
  });

  const mapIdentityMutation = useMutation({
    mutationFn: () =>
      mapStudentBiometricApi({
        studentId: mapStudentId,
        deviceId: mapDeviceId || null,
        deviceUserId: mapDeviceUserId.trim(),
        fingerLabel: mapFingerLabel,
        isActive: true,
      }),
    onSuccess: async (res) => {
      setSimDeviceUserId(res.identity.deviceUserId);
      setMapDeviceUserId('');
      setFeedback({
        type: 'ok',
        text: `Mapped "${res.identity.deviceUserId}" to ${res.identity.student.fullName}.`,
      });
      await refreshWorkspace();
    },
    onError: (err: any) => {
      setFeedback({ type: 'err', text: err?.message ?? 'Failed to map student fingerprint ID' });
    },
  });

  const deleteIdentityMutation = useMutation({
    mutationFn: (id: string) => deleteStudentBiometricApi(id),
    onSuccess: refreshWorkspace,
  });

  const virtualScanMutation = useMutation({
    mutationFn: () =>
      virtualBiometricScanApi({
        deviceId: simDeviceId,
        deviceUserId: simDeviceUserId.trim(),
        simulatedDate: simDate || undefined,
        simulatedTime: simTime || undefined,
      }),
    onSuccess: async (res) => {
      setLastScanResult(res);
      setEntryMessage(null);
      await refreshWorkspace();
    },
    onError: (err: any) => {
      setFeedback({ type: 'err', text: err?.message ?? 'Virtual fingerprint scan failed' });
    },
  });

  const confirmEntryMutation = useMutation({
    mutationFn: ({ commandId, outcome }: { commandId: string; outcome: 'CONFIRMED' | 'FAILED' }) =>
      confirmBiometricEntryApi({
        commandId,
        outcome,
        isSimulated: true,
      }),
    onSuccess: async (res) => {
      setEntryMessage(
        res.command.status === 'CONFIRMED'
          ? res.attendanceCreated
            ? `Entry confirmed! Attendance marked PRESENT (${res.attendance?.id.slice(0, 8)}).`
            : 'Entry confirmed! Existing attendance record preserved (no duplicate).'
          : `Entry marked ${res.command.status}. Door not entered — attendance was NOT marked.`,
      );
      setLastScanResult((prev) =>
        prev && prev.doorCommand?.id === res.command.id
          ? {
              ...prev,
              doorCommand: res.command,
            }
          : prev,
      );
      await refreshWorkspace();
    },
    onError: (err: any) => {
      setFeedback({ type: 'err', text: err?.message ?? 'Entry confirmation failed' });
    },
  });

  const filteredLogs = (data?.logs ?? []).filter((log) =>
    logFilter === 'ALL' ? true : log.decision === logFilter,
  );

  return (
    <div className="space-y-6">
      {/* Header Banner (Orange + Blue theme) */}
      {!embeddedLegacy && (
        <div
          className="rounded-2xl p-6 text-white shadow-sm"
          style={{ background: theme.gradient }}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Fingerprint className="h-6 w-6" />
                <h2 className="text-xl font-bold tracking-tight sm:text-2xl">
                  Biometric Fingerprint Gate (Software POC)
                </h2>
                <Badge className="border-white/30 bg-white/15 text-white">
                  {enabled ? 'Enabled' : 'Disabled by Default'}
                </Badge>
              </div>
              <p className="max-w-3xl text-sm text-white/90">
                Shift-aware virtual door access control & attendance POC. Stores only opaque device user IDs (zero raw fingerprint images/templates).
              </p>
            </div>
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
      )}

      {/* Physical Hardware Safety Notice */}
      <div
        role="note"
        className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950"
      >
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <div>
          <strong>Emergency Exit Safety Requirement:</strong>{' '}
          {data?.emergencyExitNote ??
            'Emergency exit / Push-to-Exit button must cut lock power directly in hardware and never depend on software or membership checks.'}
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
          <button
            type="button"
            className="ml-3 text-xs underline"
            onClick={() => setFeedback(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Row 1: Access Timing Settings & Virtual Fingerprint Test */}
      <div className="grid gap-6 xl:grid-cols-2">
        {/* 1. Access Timing Settings */}
        <Card className="border-slate-200/80 shadow-xs">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock className="h-4 w-4" style={{ color: theme.primary }} />
              Access Timing Settings
            </CardTitle>
            <CardDescription>
              Configure early-entry grace period, entry cutoff, and repeated scan protection.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium">
              <input
                type="checkbox"
                checked={enabled}
                disabled={isReadOnly}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              <span>Enable Biometric Gate Access Control for this Library</span>
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="bio-early-min">Early-Entry Grace (Minutes)</Label>
                <Input
                  id="bio-early-min"
                  type="number"
                  min={0}
                  max={120}
                  disabled={isReadOnly}
                  value={earlyMinutes}
                  onChange={(e) => setEarlyMinutes(Number(e.target.value))}
                />
                <p className="text-[11px] text-muted-foreground">
                  Default 15 min (e.g. 12:00 PM shift opens at 11:45 AM).
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bio-cooldown-sec">Duplicate Scan Cooldown (Seconds)</Label>
                <Input
                  id="bio-cooldown-sec"
                  type="number"
                  min={5}
                  max={3600}
                  disabled={isReadOnly}
                  value={cooldownSeconds}
                  onChange={(e) => setCooldownSeconds(Number(e.target.value))}
                />
                <p className="text-[11px] text-muted-foreground">
                  Prevents repeated door unlocks on double-taps.
                </p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="bio-cutoff-mode">Entry Cutoff Rule</Label>
                <select
                  id="bio-cutoff-mode"
                  disabled={isReadOnly}
                  value={cutoffMode}
                  onChange={(e) => setCutoffMode(e.target.value as BiometricEntryCutoffMode)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-2xs"
                >
                  <option value="SHIFT_END">Allow Until Shift End Time</option>
                  <option value="MINUTES_AFTER_START">Cutoff N Minutes After Shift Start</option>
                </select>
              </div>

              {cutoffMode === 'MINUTES_AFTER_START' && (
                <div className="space-y-1.5">
                  <Label htmlFor="bio-cutoff-min">Cutoff Minutes After Start</Label>
                  <Input
                    id="bio-cutoff-min"
                    type="number"
                    min={5}
                    max={720}
                    disabled={isReadOnly}
                    value={cutoffMinutes}
                    onChange={(e) => setCutoffMinutes(Number(e.target.value))}
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-2">
              <span className="text-xs text-muted-foreground">
                Timezone: <strong>{data?.settings.timezone ?? 'Asia/Kolkata'}</strong>
              </span>
              <Button
                type="button"
                disabled={isReadOnly || settingsMutation.isPending}
                onClick={() => settingsMutation.mutate()}
                style={{ backgroundColor: theme.primary }}
                className="text-white"
              >
                {settingsMutation.isPending ? 'Saving...' : 'Save Timing Settings'}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* 2. Virtual Fingerprint Test Simulator */}
        <Card className="border-slate-200/80 shadow-xs">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <DoorOpen className="h-4 w-4" style={{ color: theme.accent }} />
              Virtual Fingerprint Test Simulator
            </CardTitle>
            <CardDescription>
              Simulate fingerprint scans at any shift time, verify gate unlock & confirm physical entry before marking attendance.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="sim-device">Gate Device</Label>
                <select
                  id="sim-device"
                  disabled={isReadOnly}
                  value={simDeviceId}
                  onChange={(e) => setSimDeviceId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-2xs"
                >
                  <option value="">Select a registered device...</option>
                  {(data?.devices ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.deviceCode}) {d.isActive ? '' : '[Inactive]'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sim-user-id">Scanned Device User ID</Label>
                <Input
                  id="sim-user-id"
                  placeholder="e.g. FP-101"
                  disabled={isReadOnly}
                  value={simDeviceUserId}
                  onChange={(e) => setSimDeviceUserId(e.target.value)}
                />
              </div>
            </div>

            {(data?.identities ?? []).length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-muted-foreground">Quick select:</span>
                {(data?.identities ?? []).map((ident) => (
                  <button
                    key={ident.id}
                    type="button"
                    onClick={() => setSimDeviceUserId(ident.deviceUserId)}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium hover:bg-slate-100"
                  >
                    {ident.student.fullName} ({ident.deviceUserId})
                  </button>
                ))}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="sim-date">Simulated Local Date</Label>
                <Input
                  id="sim-date"
                  type="date"
                  disabled={isReadOnly}
                  value={simDate}
                  onChange={(e) => setSimDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sim-time">Simulated Local Time (24h)</Label>
                <Input
                  id="sim-time"
                  type="time"
                  disabled={isReadOnly}
                  value={simTime}
                  onChange={(e) => setSimTime(e.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-muted-foreground">POC time presets (12:00–18:00 shift):</span>
              {['11:30', '11:45', '12:30', '18:01'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setSimTime(preset)}
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                    simTime === preset
                      ? 'border-orange-400 bg-orange-50 text-orange-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <Button
              type="button"
              disabled={
                isReadOnly ||
                !simDeviceId ||
                !simDeviceUserId.trim() ||
                virtualScanMutation.isPending
              }
              onClick={() => virtualScanMutation.mutate()}
              style={{ backgroundColor: theme.accent }}
              className="w-full text-white"
            >
              <Fingerprint className="mr-2 h-4 w-4" />
              {virtualScanMutation.isPending ? 'Evaluating Access...' : 'Simulate Fingerprint Scan'}
            </Button>

            {lastScanResult && (
              <div
                className={`space-y-3 rounded-xl border p-4 ${
                  lastScanResult.decision === 'ALLOW'
                    ? 'border-emerald-300 bg-emerald-50/70'
                    : 'border-rose-300 bg-rose-50/70'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {lastScanResult.decision === 'ALLOW' ? (
                      <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                    ) : (
                      <XCircle className="h-5 w-5 text-rose-600" />
                    )}
                    <span className="text-sm font-bold">
                      {lastScanResult.decision} — {lastScanResult.reasonCode}
                    </span>
                  </div>
                  <Badge
                    variant={lastScanResult.decision === 'ALLOW' ? 'success' : 'warning'}
                    className={
                      lastScanResult.decision === 'DENY'
                        ? 'border-rose-300 bg-rose-100 text-rose-800'
                        : undefined
                    }
                  >
                    {lastScanResult.doorCommand
                      ? lastScanResult.doorCommand.status === 'CONFIRMED'
                        ? 'Entry Confirmed'
                        : `Door Unlock Issued (${lastScanResult.doorCommand.unlockDurationMs / 1000}s)`
                      : lastScanResult.duplicateCooldown
                        ? 'Unlock Suppressed (Cooldown)'
                        : 'Door Remains Locked'}
                  </Badge>
                </div>

                <p className="text-xs text-slate-800">{lastScanResult.reasonMessage}</p>

                {lastScanResult.doorCommand && lastScanResult.doorCommand.status === 'ISSUED' && (
                  <div className="space-y-2 rounded-lg border border-emerald-200 bg-white p-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-900">
                      <DoorOpen className="h-4 w-4 text-emerald-600" />
                      Step 2: Attendance is NOT marked yet — confirm physical gate entry:
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={confirmEntryMutation.isPending}
                        onClick={() =>
                          confirmEntryMutation.mutate({
                            commandId: lastScanResult.doorCommand!.id,
                            outcome: 'CONFIRMED',
                          })
                        }
                        style={{ backgroundColor: theme.primary }}
                        className="text-white"
                      >
                        Confirm Entry Passed (Mark Attendance)
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={confirmEntryMutation.isPending}
                        onClick={() =>
                          confirmEntryMutation.mutate({
                            commandId: lastScanResult.doorCommand!.id,
                            outcome: 'FAILED',
                          })
                        }
                      >
                        <DoorClosed className="mr-1.5 h-3.5 w-3.5" />
                        Simulate Door Not Entered
                      </Button>
                    </div>
                  </div>
                )}

                {entryMessage && (
                  <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-900">
                    {entryMessage}
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 2: Biometric Devices & Student Fingerprint Mapping */}
      <div className="grid gap-6 xl:grid-cols-2">
        {/* 3. Biometric Devices */}
        <Card className="border-slate-200/80 shadow-xs">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Cpu className="h-4 w-4" style={{ color: theme.primary }} />
              Biometric Devices ({data?.devices.length ?? 0})
            </CardTitle>
            <CardDescription>
              Register a Virtual POC simulator or future hardware gateway with API key + HMAC credentials.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="dev-name">Device Name</Label>
                <Input
                  id="dev-name"
                  placeholder="Main Entry Gate"
                  disabled={isReadOnly}
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="dev-code">Device Code</Label>
                <Input
                  id="dev-code"
                  placeholder="GATE-POC-1"
                  disabled={isReadOnly}
                  value={deviceCode}
                  onChange={(e) => setDeviceCode(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="dev-mode">Mode</Label>
                <select
                  id="dev-mode"
                  disabled={isReadOnly}
                  value={deviceMode}
                  onChange={(e) => setDeviceMode(e.target.value as 'VIRTUAL_POC' | 'GATEWAY')}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-2xs"
                >
                  <option value="VIRTUAL_POC">Virtual POC</option>
                  <option value="GATEWAY">Hardware Gateway</option>
                </select>
              </div>
            </div>

            <Button
              type="button"
              size="sm"
              disabled={isReadOnly || !deviceName.trim() || !deviceCode.trim() || createDeviceMutation.isPending}
              onClick={() => createDeviceMutation.mutate()}
              style={{ backgroundColor: theme.primary }}
              className="text-white"
            >
              <Plus className="mr-1.5 h-4 w-4" />
              Register Biometric Device
            </Button>

            {newCredentials && (
              <div className="space-y-1.5 rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-950">
                <div className="flex items-center gap-1.5 font-bold">
                  <KeyRound className="h-3.5 w-3.5" />
                  One-Time Gateway Credentials ({newCredentials.deviceName})
                </div>
                <div>
                  <strong>API Key (X-Biometric-Key):</strong>{' '}
                  <code className="break-all rounded bg-white px-1.5 py-0.5">{newCredentials.apiKey}</code>
                </div>
                <div>
                  <strong>HMAC Secret:</strong>{' '}
                  <code className="break-all rounded bg-white px-1.5 py-0.5">{newCredentials.hmacSecret}</code>
                </div>
              </div>
            )}

            <div className="space-y-2">
              {(data?.devices ?? []).map((d) => (
                <div
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-semibold">
                      <span>{d.name}</span>
                      <Badge variant="outline">{d.deviceCode}</Badge>
                      <Badge variant="secondary">{d.mode}</Badge>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Key Prefix: <code>{d.apiKeyPrefix}...</code> • Status:{' '}
                      {d.isActive ? 'Active' : 'Inactive'}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isReadOnly || toggleDeviceMutation.isPending}
                    onClick={() => toggleDeviceMutation.mutate({ id: d.id, isActive: !d.isActive })}
                  >
                    {d.isActive ? 'Deactivate' : 'Activate'}
                  </Button>
                </div>
              ))}
              {(data?.devices ?? []).length === 0 && (
                <p className="text-xs text-muted-foreground">
                  No devices registered yet. Register a Virtual POC device above to run simulator tests.
                </p>
              )}
            </div>
          </CardContent>
        </Card>

        {/* 4. Student Fingerprint Mapping */}
        <Card className="border-slate-200/80 shadow-xs">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <UserCheck className="h-4 w-4" style={{ color: theme.accent }} />
              Student Fingerprint Mapping ({data?.identities.length ?? 0})
            </CardTitle>
            <CardDescription>
              Map each student to a device user ID (e.g. FP-101). Raw fingerprint templates are never stored.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="map-student">Student</Label>
                <select
                  id="map-student"
                  disabled={isReadOnly}
                  value={mapStudentId}
                  onChange={(e) => setMapStudentId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-2xs"
                >
                  <option value="">Select student...</option>
                  {(data?.students ?? []).map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.fullName} ({st.mobile}){st.isActive ? '' : ' [Inactive]'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="map-uid">Device User ID</Label>
                <Input
                  id="map-uid"
                  placeholder="FP-101"
                  disabled={isReadOnly}
                  value={mapDeviceUserId}
                  onChange={(e) => setMapDeviceUserId(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="map-finger">Finger Label</Label>
                <select
                  id="map-finger"
                  disabled={isReadOnly}
                  value={mapFingerLabel}
                  onChange={(e) => setMapFingerLabel(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-2xs"
                >
                  {BIOMETRIC_FINGER_LABELS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="map-dev">Device Scope (Optional)</Label>
                <select
                  id="map-dev"
                  disabled={isReadOnly}
                  value={mapDeviceId}
                  onChange={(e) => setMapDeviceId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-2xs"
                >
                  <option value="">All Library Gate Devices</option>
                  {(data?.devices ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.deviceCode})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <Button
              type="button"
              size="sm"
              disabled={
                isReadOnly || !mapStudentId || !mapDeviceUserId.trim() || mapIdentityMutation.isPending
              }
              onClick={() => mapIdentityMutation.mutate()}
              style={{ backgroundColor: theme.accent }}
              className="text-white"
            >
              <Plus className="mr-1.5 h-4 w-4" />
              Save Fingerprint ID Mapping
            </Button>

            <div className="space-y-2">
              {(data?.identities ?? []).map((ident) => (
                <div
                  key={ident.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 font-semibold">
                      <span>{ident.student.fullName}</span>
                      <Badge variant="outline">{ident.deviceUserId}</Badge>
                      <span className="text-xs font-normal text-muted-foreground">
                        {ident.fingerLabel}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {ident.activeShifts.length > 0
                        ? ident.activeShifts
                            .map((s) => `${s.shiftName} (${s.startTime}–${s.endTime})`)
                            .join(', ')
                        : 'No active shift booking'}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={isReadOnly || deleteIdentityMutation.isPending}
                    onClick={() => deleteIdentityMutation.mutate(ident.id)}
                    aria-label={`Remove mapping ${ident.deviceUserId}`}
                  >
                    <Trash2 className="h-4 w-4 text-rose-500" />
                  </Button>
                </div>
              ))}
              {(data?.identities ?? []).length === 0 && (
                <p className="text-xs text-muted-foreground">
                  No students mapped yet. Map Student A and Student B above to test POC rules.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 5. Access Logs */}
      <Card className="border-slate-200/80 shadow-xs">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4" style={{ color: theme.primary }} />
                Access Gate Logs ({filteredLogs.length})
              </CardTitle>
              <CardDescription>
                Real-time audit log of allowed entries, denied attempts, and confirmed attendance.
              </CardDescription>
            </div>
            <div className="flex gap-1.5">
              {(['ALL', 'ALLOW', 'DENY'] as const).map((f) => (
                <Button
                  key={f}
                  type="button"
                  size="sm"
                  variant={logFilter === f ? 'default' : 'outline'}
                  style={logFilter === f ? { backgroundColor: theme.primary, color: '#fff' } : undefined}
                  onClick={() => setLogFilter(f)}
                >
                  {f}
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
                  <th className="py-2 pr-3">Local Date / Time</th>
                  <th className="py-2 pr-3">Device User</th>
                  <th className="py-2 pr-3">Student</th>
                  <th className="py-2 pr-3">Decision</th>
                  <th className="py-2 pr-3">Entry & Attendance</th>
                  <th className="py-2">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="align-top">
                    <td className="whitespace-nowrap py-2.5 pr-3 font-mono">
                      {log.localDate} {log.localTime}
                      {log.isSimulated && (
                        <Badge variant="outline" className="ml-1.5 text-[10px]">
                          POC SIM
                        </Badge>
                      )}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3 font-medium">
                      {log.deviceUserId}
                    </td>
                    <td className="py-2.5 pr-3">{log.student?.fullName ?? 'Unknown'}</td>
                    <td className="whitespace-nowrap py-2.5 pr-3">
                      <Badge
                        variant={log.decision === 'ALLOW' ? 'success' : 'warning'}
                        className={
                          log.decision === 'DENY'
                            ? 'border-rose-300 bg-rose-100 text-rose-800'
                            : undefined
                        }
                      >
                        {log.decision} ({log.reasonCode})
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3">
                      {log.entryConfirmed
                        ? log.attendanceId
                          ? 'Confirmed + Attendance'
                          : 'Entry Confirmed'
                        : log.decision === 'ALLOW'
                          ? 'Awaiting Entry'
                          : 'Blocked'}
                    </td>
                    <td className="py-2.5 text-slate-600">{log.reasonMessage}</td>
                  </tr>
                ))}
                {filteredLogs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-muted-foreground">
                      No biometric gate events logged yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
