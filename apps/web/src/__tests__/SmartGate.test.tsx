import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KioskOwnerEnrollPage } from '../pages/kiosk/KioskOwnerEnrollPage';
import { SmartGateKioskPage } from '../pages/kiosk/SmartGateKioskPage';
import { OwnerShellPage } from '../pages/OwnerShellPage';
import { useAuthStore } from '../store/authStore';

const mockAnalyzeFrame = vi.fn();

vi.mock('../lib/faceCapture', () => ({
  createMediaPipeFaceLandmarker: vi.fn(async () => ({
    analyzeFrame: mockAnalyzeFrame,
    dispose: vi.fn(),
  })),
  executeLivenessChallenge: vi.fn(async ({ sequence, onPrompt }: any) => {
    onPrompt?.(sequence[0]);
    return sequence.map((action: any, idx: number) => ({
      action,
      imageBase64: `data:image/jpeg;base64,${String.fromCharCode(65 + idx).repeat(96)}`,
      observedDelta: action === 'BLINK' ? 0.5 : 14,
      capturedAtMs: Date.now() + idx * 300,
    }));
  }),
    buildFaceSamplePayload: vi.fn((p: any) => ({
    imageBase64: p.imageBase64,
    ...(p.wideContextBase64 ? { wideContextBase64: p.wideContextBase64 } : {}),
    poseLabel: p.poseLabel,
    faceCount: 1,
    centeredScore: p.centeredScore ?? 0.9,
    yawDeg: p.yawDeg ?? 0,
    eyeOpenScore: p.eyeOpenScore ?? 0.85,
  })),
}));

describe('Phase 1 Face-First Smart Gate Access UI & Android Kiosk', () => {
  beforeEach(() => {
    localStorage.clear();
    useAuthStore.setState({
      accessToken: 'owner-jwt',
      isBootstrapping: false,
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'owner@test5.in',
        name: 'Test5 Owner',
        role: 'LIBRARY_OWNER',
        tenantId: '22222222-2222-4222-8222-222222222222',
        tenantName: 'Test5 Study Library',
        subdomainSlug: 'test5',
        inspection: null,
      },
    });
    vi.restoreAllMocks();
    mockAnalyzeFrame.mockReset();

    Object.defineProperty(HTMLMediaElement.prototype, 'play', {
      configurable: true,
      value: vi.fn().mockResolvedValue(undefined),
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        }),
      },
    });
  });

  it('manages Smart Gate Owner dashboard tabs: enrollment lifecycle, kiosk pairing codes, logs, and security settings', async () => {
    let gateFaceEnabled = false;
    let gateFaceAutoAttendanceEnabled = false;
    let faceStatus: 'ACTIVE' | 'REVOKED' = 'ACTIVE';
    const devices: any[] = [];
    const events: any[] = [
      {
        id: 'ev-1',
        deviceId: 'dev-1',
        studentId: 'stu-1',
        deviceUserId: 'face-stu-1',
        credentialType: 'FACE_1TON',
        decision: 'ALLOW',
        reasonCode: 'VIRTUAL_ACCESS_ALLOWED',
        reasonMessage: 'Authorized Afternoon shift virtual entry.',
        localDate: '2026-12-17',
        localTime: '11:45',
        entryConfirmed: false,
        entryConfirmedAt: null,
        isSimulated: true,
        isVirtualGate: true,
        matchConfidence: 0.78,
        secondBestConfidence: 0.21,
        modelVersion: 'sface_2021dec_onnx_v1',
        livenessPassed: true,
        simulatedAttendanceStatus: 'WOULD_MARK_PRESENT',
        createdAt: '2026-12-17T06:15:00Z',
        student: { id: 'stu-1', fullName: 'Aarav Afternoon', mobile: '9800000001' },
        device: { id: 'dev-1', name: 'Entrance Kiosk', deviceCode: 'KIOSK-FRONT-1', deviceRole: 'KIOSK_SCANNER' },
      },
    ];

    let verifyCount = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';

        if (url.includes('/owner/overview')) {
          return {
            ok: true,
            json: async () => ({
              library: { id: '22222222-2222-4222-8222-222222222222', name: 'Test5 Study Library', currency: 'INR', logoUrl: null },
              subscription: { status: 'ACTIVE', planName: 'Starter', endsAt: '2027-01-01' },
              metrics: { activeSeats: 10, activeShifts: 2, activeBookings: 5, occupancyPercent: 25, activeStudents: 2, monthlyCollections: 1000, monthlyExpenses: 0, pendingInvoicesCount: 0, pendingAmount: 0, unreadNotifications: 0 },
              setupChecklist: { brandingConfigured: true, shiftsConfigured: true, floorPlanDesigned: true, seatsCreated: true, websitePublished: true },
              theme: { primaryColor: '#0B3954', accentColor: '#FF8427' },
              analytics: { occupancyTrend: { daily: [], weekly: [], monthly: [] }, monthlyRevenue: [], shiftOccupancy: [], paymentStatus: { paidCount: 1, pendingCount: 0, overdueCount: 0, paidAmount: 1000, pendingAmount: 0, overdueAmount: 0 } },
              recentPayments: [],
              recentAdmissions: [],
              recentBookings: [],
            }),
          };
        }
        if (url.includes('/owner/notifications')) {
          return { ok: true, json: async () => ({ notifications: [], unreadCount: 0, subscriptionAlert: null }) };
        }
        if (url.includes('/owner/gate/workspace')) {
          return {
            ok: true,
            json: async () => ({
              settings: {
                timezone: 'Asia/Kolkata',
                gateFaceEnabled,
                gateFaceAutoAttendanceEnabled,
                gateFaceThreshold: 0.42,
                gateFaceMarginGap: 0.08,
                gateFaceLivenessRequired: true,
                gateFaceRetentionDays: 30,
                biometricAccessEnabled: false,
                biometricEarlyEntryMinutes: 15,
                biometricEntryCutoffMode: 'SHIFT_END',
                biometricEntryCutoffMinutes: null,
                biometricDuplicateCooldownSeconds: 60,
              },
              engineStatus: {
                available: true,
                modelVersion: 'sface_2021dec_onnx_v1',
                preprocessVersion: 'aligned_rgb_112x112_u8_nchw_v1',
                modelPath: '/models/face_recognition_sface_2021dec_int8.onnx',
              },
              metrics: {
                totalEnrolledStudents: faceStatus === 'ACTIVE' ? 1 : 0,
                activeScanners: devices.length,
                onlineScanners: 0,
                recentFaceAttempts: events.length,
                faceAllowedCount: 1,
                faceDeniedCount: 0,
                studentsWithoutFaceEnrollment: faceStatus === 'ACTIVE' ? 0 : 1,
              },
              devices,
              students: [
                {
                  id: 'stu-1',
                  fullName: 'Aarav Afternoon',
                  mobile: '9800000001',
                  isActive: true,
                  activeAdmission: { id: 'adm-1', admissionNo: 'ADM-001', startDate: '2026-12-01', endDate: '2027-01-31' },
                  activeShifts: [{ shiftId: 's1', shiftName: 'Afternoon', shiftShortLabel: 'A', startTime: '12:00', endTime: '18:00', seatNumber: 1 }],
                  faceProfile: {
                    id: 'fp-1',
                    studentId: 'stu-1',
                    status: faceStatus,
                    modelVersion: 'sface_2021dec_onnx_v1',
                    preprocessVersion: 'aligned_rgb_112x112_u8_nchw_v1',
                    embeddingDim: 128,
                    sampleCount: 3,
                    qualityScore: 0.91,
                    consentGivenAt: '2026-12-17T05:00:00Z',
                    consentTextVersion: 'v1.0-biometric-poc-2026',
                    revokedAt: null,
                    updatedAt: '2026-12-17T05:00:00Z',
                  },
                },
              ],
              logs: events,
            }),
          };
        }

        if (url.includes('/owner/gate/scanners') && method === 'POST') {
          const body = JSON.parse(String(init?.body ?? '{}'));
          const dev = {
            id: 'dev-1',
            tenantId: '22222222-2222-4222-8222-222222222222',
            name: body.name,
            deviceCode: body.deviceCode,
            mode: 'VIRTUAL_POC',
            deviceRole: 'KIOSK_SCANNER',
            direction: 'ENTRY',
            apiKeyPrefix: 'pending_pair',
            pairingExpiresAt: '2026-12-17T07:00:00Z',
            pairedAt: null,
            isActive: true,
            isOnline: false,
            lastHeartbeatAt: null,
            createdAt: '2026-12-17T06:00:00Z',
          };
          devices.push(dev);
          return {
            ok: true,
            json: async () => ({
              device: dev,
              pairingCode: 'PAIR99',
              pairingExpiresAt: '2026-12-17T07:00:00Z',
            }),
          };
        }

        if (url.includes('/owner/gate/scanners/dev-1/status') && method === 'PATCH') {
          const body = JSON.parse(String(init?.body ?? '{}'));
          if (devices[0]) devices[0].isActive = body.isActive;
          return { ok: true, json: async () => ({ device: devices[0] }) };
        }

        if (url.includes('/owner/gate/students/stu-1/face-revoke') && method === 'POST') {
          faceStatus = 'REVOKED';
          return { ok: true, json: async () => ({ ok: true, mode: 'REVOKE' }) };
        }

        if (url.includes('/owner/gate/settings') && method === 'PATCH') {
          const body = JSON.parse(String(init?.body ?? '{}'));
          gateFaceEnabled = body.gateFaceEnabled;
          gateFaceAutoAttendanceEnabled = Boolean(body.gateFaceAutoAttendanceEnabled);
          return { ok: true, json: async () => ({ settings: body }) };
        }

        return { ok: true, json: async () => ({}) };
      }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/owner']}>
          <Routes>
            <Route path="/owner/*" element={<OwnerShellPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const navLink = await screen.findByRole('link', { name: 'Smart Gate Access' });
    fireEvent.click(navLink);

    expect(await screen.findByText(/Phase 1 Virtual Gate Safety/i)).toBeInTheDocument();
    expect(await screen.findByText(/Model weights loaded and ready/i)).toBeInTheDocument();

    // 1. Register Scanner -> 10-minute Pairing Code -> Deactivate / Revoke scanner
    fireEvent.click(screen.getByRole('tab', { name: /Scanner Devices/i }));
    fireEvent.change(screen.getByLabelText(/Scanner Name/i), { target: { value: 'Front Door Android' } });
    fireEvent.change(screen.getByLabelText(/Device Code/i), { target: { value: 'KIOSK-FRONT-1' } });
    fireEvent.click(screen.getByRole('button', { name: /Register Kiosk Scanner/i }));
    expect(await screen.findByText('PAIR99')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Deactivate \/ Revoke/i }));
    expect(await screen.findByText(/token revoked immediately/i)).toBeInTheDocument();

    // 2. Face Enrollment -> Save disabled until consent + 3 captures, plus revoke flow
    fireEvent.click(screen.getByRole('tab', { name: /Face Enrollment/i }));
    expect(screen.getByRole('button', { name: /Save Face Profile/i })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /^Revoke$/i }));
    expect(await screen.findByText(/Student face profile revoked/i)).toBeInTheDocument();

    // 3. Access Logs -> displays virtual gate decision + Simulated Attendance badge
    fireEvent.click(screen.getByRole('tab', { name: /Access Logs/i }));
    expect(screen.getByText(/VIRTUAL_ACCESS_ALLOWED/i)).toBeInTheDocument();
    expect(screen.getByText(/WOULD_MARK_PRESENT/i)).toBeInTheDocument();

    // 4. Security Settings -> toggle Enable Face Gate + Phase 2A Automatic Face Attendance + Kiosk PIN
    fireEvent.click(screen.getByRole('tab', { name: /Security Settings/i }));
    expect(screen.getByText(/Kiosk Owner Access PIN/i)).toBeInTheDocument();
    const autoAttCheckbox = screen.getByLabelText(/Enable Automatic Face Attendance on Live Kiosk/i);
    expect(autoAttCheckbox).not.toBeChecked();
    expect(autoAttCheckbox).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/Enable Face-First Smart Gate Virtual POC/i));
    expect(autoAttCheckbox).not.toBeDisabled();
    expect(screen.getByLabelText(/Passive Anti-Spoofing/i)).toHaveValue('OFF');
    fireEvent.click(autoAttCheckbox);
    fireEvent.click(screen.getByRole('button', { name: /Save Security Settings/i }));
    expect(await screen.findByText(/Smart Gate security & timing settings saved/i)).toBeInTheDocument();
  });

  it('pairs Android Kiosk at /kiosk, runs liveness challenge -> ALLOW Virtual Gate, and fails closed offline', async () => {
    let callIdx = 0;
    mockAnalyzeFrame.mockImplementation(() => {
      callIdx += 1;
      // Progression across baseline -> blink dip -> yaw left -> final aligned capture
      return {
        ok: true,
        faceCount: 1,
        centeredScore: 0.92,
        yawDeg: callIdx >= 3 ? -14 : 0,
        eyeOpenScore: callIdx === 2 ? 0.12 : 0.85,
        guidance: 'Centered',
        alignedCropBase64: `data:image/jpeg;base64,${'K'.repeat(96)}`,
        wideContextBase64: `data:image/jpeg;base64,${'W'.repeat(96)}`,
      };
    });

    let verifyCount = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/kiosk/pair')) {
          return {
            ok: true,
            json: async () => ({
              kioskToken: 'lp_kiosk_abc123',
              device: { id: 'dev-1', name: 'Entrance Android', deviceCode: 'KIOSK-FRONT-1' },
              tenant: { id: 't-1', name: 'Test5 Study Library', subdomainSlug: 'test5' },
            }),
          };
        }
        if (url.includes('/kiosk/heartbeat')) {
          return {
            ok: true,
            json: async () => ({
              device: { id: 'dev-1', name: 'Entrance Android', deviceCode: 'KIOSK-FRONT-1', isActive: true, lastHeartbeatAt: '2026-12-17T06:00:00Z' },
              tenant: { name: 'Test5 Study Library', subdomainSlug: 'test5' },
              config: { gateFaceEnabled: true, livenessRequired: true, timezone: 'Asia/Kolkata', enrolledCount: 1, engineAvailable: true },
            }),
          };
        }
        if (url.includes('/kiosk/challenge')) {
          return {
            ok: true,
            json: async () => ({
              challengeId: '11111111-1111-4111-8111-111111111111',
              challengeNonce: 'nonce-secret-123456',
              sequence: ['BLINK', 'TURN_LEFT'],
              expiresAt: new Date(Date.now() + 30_000).toISOString(),
            }),
          };
        }
        if (url.includes('/kiosk/verify-face')) {
          verifyCount += 1;
          const isFirst = verifyCount === 1;
          return {
            ok: true,
            json: async () => ({
              decision: 'ALLOW',
              reasonCode: isFirst ? 'ACCESS_ALLOWED' : 'REENTRY_ALLOWED',
              reasonMessage: isFirst
                ? 'Access granted for Aarav Afternoon (Afternoon): attendance marked PRESENT.'
                : 'Access granted (re-entry) for Aarav Afternoon (Afternoon): already checked in; original check-in preserved.',
              isVirtualGateOnly: true,
              simulatedDoorState: 'UNLOCKED_VIRTUAL',
              simulatedAttendanceStatus: null,
              attendanceMarked: isFirst,
              isReentry: !isFirst,
              attendanceAction: isFirst ? 'MARKED_PRESENT' : 'REENTRY_PRESERVED',
              attendanceId: 'att-1',
              student: { id: 'stu-1', fullName: 'Aarav Afternoon' },
              matchedShift: {
                shiftId: 's1',
                shiftName: 'Afternoon',
                shiftShortLabel: 'A',
                startTime: '12:00',
                endTime: '18:00',
                sessionDateIso: '2026-12-17',
                allowedFromHhMm: '11:45',
                allowedUntilHhMm: '18:00',
              },
              matchConfidence: 0.84,
              livenessPassed: true,
              event: { id: 'ev-99' },
            }),
          };
        }
        return { ok: true, json: async () => ({}) };
      }),
    );

    render(
      <MemoryRouter initialEntries={['/kiosk']}>
        <Routes>
          <Route path="/kiosk" element={<SmartGateKioskPage />} />
          <Route path="/kiosk/enroll" element={<KioskOwnerEnrollPage />} />
        </Routes>
      </MemoryRouter>,
    );

    // Renders unpaired form first
    expect(screen.getByText(/Pair Entrance Kiosk/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Device Code/i), { target: { value: 'KIOSK-FRONT-1' } });
    fireEvent.change(screen.getByLabelText(/Pairing Code/i), { target: { value: 'PAIR99' } });
    fireEvent.click(screen.getByRole('button', { name: /Pair This Phone/i }));

    // Transitions to paired scanner viewport and stores only scoped kiosk token
    expect(await screen.findByText(/MasterDesk Smart Gate POC/i)).toBeInTheDocument();
    expect(localStorage.getItem('lp_smart_gate_kiosk_token')).toBe('lp_kiosk_abc123');

    const scanBtn = screen.getByRole('button', { name: /Scan Face to Enter/i });
    await waitFor(() => expect(scanBtn).not.toBeDisabled());
    fireEvent.click(scanBtn);

    expect(await screen.findByText('ACCESS GRANTED')).toBeInTheDocument();
    expect(screen.getByText(/Virtual Gate Opening/i)).toBeInTheDocument();
    expect(screen.getByText('Aarav Afternoon')).toBeInTheDocument();
    expect(screen.getByText(/Attendance Marked — First Entry \(PRESENT\)/i)).toBeInTheDocument();

    // Valid re-entry shows ACCESS GRANTED + Re-entry badge cleanly
    await waitFor(() => expect(scanBtn).not.toBeDisabled());
    fireEvent.click(scanBtn);
    expect(await screen.findByText(/Re-Entry Allowed — Already Checked In/i)).toBeInTheDocument();

    // Offline outage fails closed -> disables Scan Face button
    fireEvent(window, new Event('offline'));
    await waitFor(() => expect(screen.getByRole('button', { name: /Scan Face to Enter/i })).toBeDisabled());
  });

  it('automatically detects centered stable face, blocks stationary re-scans until face leaves, cancels on disappearance, and warns on multiple faces', async () => {
    localStorage.setItem('lp_smart_gate_kiosk_token', 'lp_kiosk_auto_123');
    localStorage.setItem(
      'lp_smart_gate_kiosk_meta',
      JSON.stringify({ deviceName: 'Entrance Android', deviceCode: 'KIOSK-AUTO-1', tenantName: 'Test5 Library' }),
    );

    let mode: 'NONE' | 'ONE' | 'TWO' = 'ONE';
    let frameCall = 0;
    mockAnalyzeFrame.mockImplementation(() => {
      frameCall += 1;
      if (mode === 'NONE') {
        return { ok: false, faceCount: 0, centeredScore: 0, yawDeg: 0, eyeOpenScore: 1, guidance: 'No face detected' };
      }
      if (mode === 'TWO') {
        return { ok: false, faceCount: 2, centeredScore: 0, yawDeg: 0, eyeOpenScore: 1, guidance: 'Multiple faces detected' };
      }
      return {
        ok: true,
        faceCount: 1,
        centeredScore: 0.91,
        yawDeg: frameCall % 2 === 0 ? -13 : 0,
        eyeOpenScore: frameCall % 3 === 0 ? 0.14 : 0.86,
        guidance: 'Centered',
        alignedCropBase64: `data:image/jpeg;base64,${'K'.repeat(96)}`,
        wideContextBase64: `data:image/jpeg;base64,${'W'.repeat(96)}`,
      };
    });

    let verifyCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/kiosk/heartbeat')) {
          return {
            ok: true,
            json: async () => ({
              device: { id: 'dev-1', name: 'Entrance Android', deviceCode: 'KIOSK-AUTO-1', isActive: true },
              tenant: { name: 'Test5 Library', subdomainSlug: 'test5' },
              config: { gateFaceEnabled: true, livenessRequired: true, timezone: 'Asia/Kolkata', enrolledCount: 2, engineAvailable: true },
            }),
          };
        }
        if (url.includes('/kiosk/challenge')) {
          return {
            ok: true,
            json: async () => ({
              challengeId: '11111111-1111-4111-8111-111111111111',
              challengeNonce: 'nonce-auto-123456',
              sequence: ['BLINK'],
              expiresAt: new Date(Date.now() + 30_000).toISOString(),
            }),
          };
        }
        if (url.includes('/kiosk/verify-face')) {
          verifyCalls += 1;
          return {
            ok: true,
            json: async () => ({
              decision: 'ALLOW',
              reasonCode: verifyCalls === 1 ? 'ACCESS_ALLOWED' : 'REENTRY_ALLOWED',
              reasonMessage: 'Access granted automatically.',
              isVirtualGateOnly: true,
              simulatedDoorState: 'UNLOCKED_VIRTUAL',
              simulatedAttendanceStatus: null,
              attendanceMarked: verifyCalls === 1,
              isReentry: verifyCalls > 1,
              attendanceAction: verifyCalls === 1 ? 'MARKED_PRESENT' : 'REENTRY_PRESERVED',
              student: { id: 'stu-1', fullName: 'Auto Student' },
              matchConfidence: 0.86,
              livenessPassed: true,
            }),
          };
        }
        return { ok: true, json: async () => ({}) };
      }),
    );

    render(
      <MemoryRouter initialEntries={['/kiosk']}>
        <Routes>
          <Route path="/kiosk" element={<SmartGateKioskPage />} />
        </Routes>
      </MemoryRouter>,
    );

    // 1. Automatically triggers scan after ~1.2s stability WITHOUT tapping any button
    expect(await screen.findByText('Auto Student', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(verifyCalls).toBe(1);

    // 2. Stationary face stays in front of camera -> after 2.5s result closes, STILL does NOT re-trigger
    await new Promise((r) => setTimeout(r, 2900));
    expect(verifyCalls).toBe(1);
    expect(screen.getByText(/^Step aside for next student$/i)).toBeInTheDocument();

    // 3. Face leaves >= 600ms -> scanner re-arms cleanly, then 2 faces blocks with warning
    mode = 'NONE';
    await waitFor(() => expect(screen.getByText(/Ready for next student/i)).toBeInTheDocument(), { timeout: 2500 });

    mode = 'TWO';
    await waitFor(() => expect(screen.getAllByText(/Multiple faces detected/i).length).toBeGreaterThanOrEqual(1), { timeout: 1500 });
    expect(verifyCalls).toBe(1);

    // 4. Single new student arrives -> auto-scans cleanly
    mode = 'ONE';
    await waitFor(() => expect(verifyCalls).toBe(2), { timeout: 4000 });
  }, 15_000);

  it('enforces server 8-digit Owner PIN + credentials + OTP, isolates dedicated /kiosk/enroll UI, requires re-enroll confirmation, and re-locks on return', async () => {
    localStorage.setItem('lp_smart_gate_kiosk_token', 'lp_kiosk_owner_123');
    localStorage.setItem(
      'lp_smart_gate_kiosk_meta',
      JSON.stringify({ deviceName: 'Entrance Android', deviceCode: 'KIOSK-1', tenantName: 'Test5 Library' }),
    );
    mockAnalyzeFrame.mockReturnValue({
      ok: true,
      faceCount: 1,
      centeredScore: 0.9,
      yawDeg: 0,
      eyeOpenScore: 0.9,
      guidance: 'Aligned',
      alignedCropBase64: `data:image/jpeg;base64,${'E'.repeat(96)}`,
    });

    let locked = true;
    let enrolledStatus: 'ACTIVE' | null = 'ACTIVE';
    let lastReplaceExisting = false;
    let lockCalls = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/kiosk/heartbeat')) {
          return {
            ok: true,
            json: async () => ({
              device: { id: 'dev-1', name: 'Entrance Android', deviceCode: 'KIOSK-1', isActive: true },
              tenant: { name: 'Test5 Library', subdomainSlug: 'test5' },
              config: { gateFaceEnabled: true, livenessRequired: true, timezone: 'Asia/Kolkata', enrolledCount: 1, engineAvailable: true },
            }),
          };
        }
        if (url.includes('/kiosk/owner-access/status')) {
          return { ok: true, json: async () => ({ pinConfigured: true, pinUpdatedAt: '2026-12-18T00:00:00Z', lockedUntil: null }) };
        }
        if (url.includes('/kiosk/owner-access/verify-pin')) {
          return { ok: true, json: async () => ({ status: 'NEEDS_CREDENTIALS', pinGrantToken: 'grant-1' }) };
        }
        if (url.includes('/kiosk/owner-access/login')) {
          return {
            ok: true,
            json: async () => ({
              otpRequired: true,
              challengeToken: 'ch-1',
              maskedEmail: 'ow***@test5.in',
              expiresInSeconds: 300,
              resendCooldownSeconds: 60,
              role: 'LIBRARY_OWNER',
            }),
          };
        }
        if (url.includes('/kiosk/owner-access/verify-otp')) {
          locked = false;
          return {
            ok: true,
            json: async () => ({
              accessToken: 'kiosk-owner-jwt',
              sessionExpiresAt: new Date(Date.now() + 12 * 3600_000).toISOString(),
              pinConfigured: true,
              user: { id: 'u-1', name: 'Test5 Owner', email: 'owner@test5.in', role: 'LIBRARY_OWNER', tenantId: 't-1' },
            }),
          };
        }
        if (url.includes('/kiosk/owner-access/lock')) {
          lockCalls += 1;
          locked = true;
          return { ok: true, json: async () => ({ ok: true }) };
        }
        if (url.includes('/kiosk/owner-access/resume')) {
          if (locked) {
            return { ok: false, status: 401, json: async () => ({ error: { message: 'PIN required' } }) };
          }
          return {
            ok: true,
            json: async () => ({
              accessToken: 'kiosk-owner-jwt',
              sessionExpiresAt: new Date(Date.now() + 12 * 3600_000).toISOString(),
              pinConfigured: true,
              user: { id: 'u-1', name: 'Test5 Owner', email: 'owner@test5.in', role: 'LIBRARY_OWNER', tenantId: 't-1' },
            }),
          };
        }
        if (url.includes('/kiosk/owner-access/students') && (init?.method ?? 'GET') === 'GET') {
          return {
            ok: true,
            json: async () => ({
              owner: { name: 'Test5 Owner', email: 'owner@test5.in' },
              libraryName: 'Test5 Library',
              sessionExpiresAt: new Date(Date.now() + 12 * 3600_000).toISOString(),
              students: [
                {
                  id: 'stu-1',
                  fullName: 'Aarav Sharma',
                  mobile: '9800000001',
                  isActive: true,
                  admissionNo: 'ADM-101',
                  activeShifts: [{ shiftId: 's1', shiftName: 'Morning', shiftShortLabel: 'M', startTime: '06:00', endTime: '12:00' }],
                  faceProfile: enrolledStatus ? { id: 'fp-1', studentId: 'stu-1', status: 'ACTIVE', sampleCount: 3 } : null,
                },
              ],
            }),
          };
        }
        if (url.includes('/face-enroll') && init?.method === 'POST') {
          const body = JSON.parse(String(init.body ?? '{}'));
          lastReplaceExisting = Boolean(body.replaceExisting);
          return { ok: true, json: async () => ({ profile: { id: 'fp-1', status: 'ACTIVE', sampleCount: 3 } }) };
        }
        return { ok: true, json: async () => ({}) };
      }),
    );

    render(
      <MemoryRouter initialEntries={['/kiosk']}>
        <Routes>
          <Route path="/kiosk" element={<SmartGateKioskPage />} />
          <Route path="/kiosk/enroll" element={<KioskOwnerEnrollPage />} />
        </Routes>
      </MemoryRouter>,
    );

    // 1. Open Owner Access modal -> enter 8-digit PIN (never persisted in localStorage)
    fireEvent.click(screen.getByRole('button', { name: /Owner Access/i }));
    const pinInput = await screen.findByLabelText(/8-Digit Kiosk PIN/i);
    fireEvent.change(pinInput, { target: { value: '24681357' } });
    fireEvent.click(screen.getByRole('button', { name: /Unlock Face Enrollment/i }));
    expect(localStorage.getItem('lp_kiosk_pin')).toBeNull();
    expect(JSON.stringify(localStorage)).not.toContain('24681357');

    // 2. Credentials + Email OTP on first access
    fireEvent.change(await screen.findByLabelText(/Owner Email/i), { target: { value: 'owner@test5.in' } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'SecretPass1!' } });
    fireEvent.click(screen.getByRole('button', { name: /Continue to Email OTP/i }));

    fireEvent.change(await screen.findByLabelText(/6-Digit Email OTP/i), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify & Open Enrollment/i }));

    // 3. Dedicated Enrollment Panel opens cleanly with zero Owner Dashboard navigation links
    expect(await screen.findByText(/2\. Guided 3-Pose Face Capture/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Overview|Seats|Billing|Website/i })).not.toBeInTheDocument();

    // 4. Select student already enrolled -> requires explicit Re-Enroll confirmation checkbox
    const stuBtn = await screen.findByText('Aarav Sharma');
    fireEvent.click(stuBtn);
    fireEvent.click(screen.getByRole('button', { name: /Start Camera/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Capture CENTER/i })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: /Capture CENTER/i }));
    fireEvent.click(screen.getByRole('button', { name: /Capture LEFT/i }));
    fireEvent.click(screen.getByRole('button', { name: /Capture RIGHT/i }));
    fireEvent.click(screen.getByLabelText(/Student consent verified/i));

    const saveBtn = screen.getByRole('button', { name: /Save Face Profile/i });
    expect(saveBtn).toBeDisabled(); // blocked until explicit re-enroll confirmation checked!
    fireEvent.click(screen.getByLabelText(/Confirm Replacing Existing Face Profile/i));
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);
    expect(await screen.findByText(/Face profile saved for Aarav Sharma/i)).toBeInTheDocument();
    expect(lastReplaceExisting).toBe(true);

    // 5. Back to Scanner locks active PIN window cleanly
    fireEvent.click(screen.getByRole('button', { name: /Back to Scanner/i }));
    expect(await screen.findByText(/MasterDesk Smart Gate POC/i)).toBeInTheDocument();
    await waitFor(() => expect(lockCalls).toBeGreaterThanOrEqual(1));
  });

  it('keeps Owner Access visible when PIN is not configured, renders setup-required state, completes first-time PIN setup, and handles status retry', async () => {
    localStorage.setItem('lp_smart_gate_kiosk_token', 'lp_kiosk_nopin_123');
    localStorage.setItem(
      'lp_smart_gate_kiosk_meta',
      JSON.stringify({ deviceName: 'Very Long Android Entrance Device Name', deviceCode: 'KIOSK-FRONT-1', tenantName: 'MasterDesk Very Long Study Library Name' }),
    );
    mockAnalyzeFrame.mockReturnValue({
      ok: false,
      faceCount: 0,
      centeredScore: 0,
      yawDeg: 0,
      eyeOpenScore: 1,
      guidance: 'Looking for face',
    });

    let failStatusOnce = true;
    let setupPinSaved = '';

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/kiosk/heartbeat')) {
          return {
            ok: true,
            json: async () => ({
              device: { id: 'dev-1', name: 'Entrance Android', deviceCode: 'KIOSK-FRONT-1', isActive: true },
              tenant: { name: 'MasterDesk Study Library', subdomainSlug: 'test5' },
              config: { gateFaceEnabled: true, livenessRequired: true, timezone: 'Asia/Kolkata', enrolledCount: 0, engineAvailable: true },
            }),
          };
        }
        if (url.includes('/kiosk/owner-access/status')) {
          if (failStatusOnce) {
            failStatusOnce = false;
            return { ok: false, status: 503, json: async () => ({ error: { message: 'Temporary error' } }) };
          }
          return { ok: true, json: async () => ({ pinConfigured: false, pinUpdatedAt: null, lockedUntil: null }) };
        }
        if (url.includes('/kiosk/owner-access/login')) {
          return {
            ok: true,
            json: async () => ({
              otpRequired: true,
              challengeToken: 'ch-first',
              maskedEmail: 'ow***@test5.in',
              expiresInSeconds: 300,
              resendCooldownSeconds: 60,
              role: 'LIBRARY_OWNER',
            }),
          };
        }
        if (url.includes('/kiosk/owner-access/verify-otp')) {
          return {
            ok: true,
            json: async () => ({
              accessToken: 'kiosk-owner-jwt-first',
              sessionExpiresAt: new Date(Date.now() + 12 * 3600_000).toISOString(),
              pinConfigured: false,
              user: { id: 'u-1', name: 'Test5 Owner', email: 'owner@test5.in', role: 'LIBRARY_OWNER', tenantId: 't-1' },
            }),
          };
        }
        if (url.includes('/kiosk/owner-access/setup-pin')) {
          const body = JSON.parse(String(init?.body ?? '{}'));
          setupPinSaved = body.pin;
          return { ok: true, json: async () => ({ pinConfigured: true, pinUpdatedAt: new Date().toISOString() }) };
        }
        if (url.includes('/kiosk/owner-access/students')) {
          return {
            ok: true,
            json: async () => ({
              owner: { name: 'Test5 Owner', email: 'owner@test5.in' },
              libraryName: 'Test5 Library',
              sessionExpiresAt: new Date(Date.now() + 12 * 3600_000).toISOString(),
              students: [],
            }),
          };
        }
        return { ok: true, json: async () => ({}) };
      }),
    );

    render(
      <MemoryRouter initialEntries={['/kiosk']}>
        <Routes>
          <Route path="/kiosk" element={<SmartGateKioskPage />} />
          <Route path="/kiosk/enroll" element={<KioskOwnerEnrollPage />} />
        </Routes>
      </MemoryRouter>,
    );

    // Owner Access button is always visible on paired kiosk & non-shrinking for Android viewport
    const ownerBtn = await screen.findByTestId('kiosk-owner-access-btn');
    expect(ownerBtn).toBeVisible();
    expect(ownerBtn.className).toContain('whitespace-nowrap');

    // First status failure offers Retry Connection cleanly instead of hiding entry point
    fireEvent.click(ownerBtn);
    expect(await screen.findByText(/Owner Access Unavailable/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Retry Connection/i }));

    // Unconfigured PIN displays clear Setup Required callout -> Email/Password -> OTP -> First-time 8-digit PIN
    expect(await screen.findByText(/^PIN Setup Required:$/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Owner Email/i), { target: { value: 'owner@test5.in' } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'SecretPass1!' } });
    fireEvent.click(screen.getByRole('button', { name: /Continue to Email OTP/i }));

    fireEvent.change(await screen.findByLabelText(/6-Digit Email OTP/i), { target: { value: '654321' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify & Open Enrollment/i }));

    fireEvent.change(await screen.findByLabelText(/^New 8-Digit PIN$/i), { target: { value: '13572468' } });
    fireEvent.change(screen.getByLabelText(/Confirm 8-Digit PIN/i), { target: { value: '13572468' } });
    fireEvent.click(screen.getByRole('button', { name: /Save PIN & Continue/i }));

    expect(await screen.findByText(/1\. Find Student for Face Enrollment/i)).toBeInTheDocument();
    expect(setupPinSaved).toBe('13572468');
  });

  it('starts liveness within ~0.5-1s once stable, avoids premature/duplicate challenge calls on unstable or multi-face frames, and records timing telemetry', async () => {
    localStorage.setItem('lp_smart_gate_kiosk_token', 'lp_kiosk_perf_123');
    localStorage.setItem(
      'lp_smart_gate_kiosk_meta',
      JSON.stringify({ deviceName: 'Entrance Android', deviceCode: 'KIOSK-PERF-1', tenantName: 'Test5 Library' }),
    );

    let frameState: 'NONE' | 'UNSTABLE' | 'TWO' | 'STABLE' = 'UNSTABLE';
    mockAnalyzeFrame.mockImplementation(() => {
      if (frameState === 'NONE') {
        return { ok: false, faceCount: 0, centeredScore: 0, yawDeg: 0, eyeOpenScore: 1, guidance: 'No face detected' };
      }
      if (frameState === 'UNSTABLE') {
        return { ok: false, faceCount: 1, centeredScore: 0.35, yawDeg: 0, eyeOpenScore: 0.9, guidance: 'Center your face inside the alignment oval.' };
      }
      if (frameState === 'TWO') {
        return { ok: false, faceCount: 2, centeredScore: 0, yawDeg: 0, eyeOpenScore: 1, guidance: 'Multiple faces detected.' };
      }
      return {
        ok: true,
        faceCount: 1,
        centeredScore: 0.92,
        yawDeg: 0,
        eyeOpenScore: 0.9,
        guidance: 'Face aligned cleanly.',
        alignedCropBase64: `data:image/jpeg;base64,${'P'.repeat(96)}`,
        wideContextBase64: `data:image/jpeg;base64,${'W'.repeat(96)}`,
      };
    });

    let challengeCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/kiosk/heartbeat')) {
          return {
            ok: true,
            json: async () => ({
              device: { id: 'dev-1', name: 'Entrance Android', deviceCode: 'KIOSK-PERF-1', isActive: true },
              tenant: { name: 'Test5 Library', subdomainSlug: 'test5' },
              config: { gateFaceEnabled: true, livenessRequired: true, timezone: 'Asia/Kolkata', enrolledCount: 1, engineAvailable: true },
            }),
          };
        }
        if (url.includes('/kiosk/challenge')) {
          challengeCalls += 1;
          return {
            ok: true,
            json: async () => ({
              challengeId: '11111111-1111-4111-8111-111111111111',
              challengeNonce: 'nonce-perf-123456',
              sequence: ['BLINK'],
              expiresAt: new Date(Date.now() + 30_000).toISOString(),
            }),
          };
        }
        if (url.includes('/kiosk/verify-face')) {
          return {
            ok: true,
            json: async () => ({
              decision: 'ALLOW',
              reasonCode: 'ACCESS_ALLOWED',
              reasonMessage: 'Fast entry verified.',
              isVirtualGateOnly: true,
              simulatedDoorState: 'UNLOCKED_VIRTUAL',
              simulatedAttendanceStatus: null,
              attendanceMarked: true,
              isReentry: false,
              attendanceAction: 'MARKED_PRESENT',
              student: { id: 'stu-1', fullName: 'Fast Student' },
              matchConfidence: 0.9,
              livenessPassed: true,
            }),
          };
        }
        return { ok: true, json: async () => ({}) };
      }),
    );

    delete (window as any).__smartGateLastTiming;
    render(
      <MemoryRouter initialEntries={['/kiosk']}>
        <Routes>
          <Route path="/kiosk" element={<SmartGateKioskPage />} />
        </Routes>
      </MemoryRouter>,
    );

    // 1. Unstable / off-center / brief face + multi-face must NOT fire /kiosk/challenge prematurely
    await new Promise((r) => setTimeout(r, 320));
    expect(challengeCalls).toBe(0);

    frameState = 'STABLE';
    await new Promise((r) => setTimeout(r, 150));
    frameState = 'NONE'; // disappears before 500ms -> resets stability cleanly
    await new Promise((r) => setTimeout(r, 250));
    expect(challengeCalls).toBe(0);

    frameState = 'TWO';
    await new Promise((r) => setTimeout(r, 250));
    expect(challengeCalls).toBe(0);

    // 2. Stable centered single face initiates randomized liveness fast (<1s) with exactly 1 challenge call
    frameState = 'STABLE';
    expect(await screen.findByText('Fast Student', {}, { timeout: 2500 })).toBeInTheDocument();
    expect(challengeCalls).toBe(1);

    const timing = (window as any).__smartGateLastTiming;
    expect(timing).toBeDefined();
    expect(timing.totalPreLivenessMs).toBeLessThan(1000);
  });
});
