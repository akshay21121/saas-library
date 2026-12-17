import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SmartGateKioskPage } from '../pages/kiosk/SmartGateKioskPage';
import { OwnerShellPage } from '../pages/OwnerShellPage';
import { useAuthStore } from '../store/authStore';

const mockAnalyzeFrame = vi.fn();

vi.mock('../lib/faceCapture', () => ({
  createMediaPipeFaceLandmarker: vi.fn(async () => ({
    analyzeFrame: mockAnalyzeFrame,
    dispose: vi.fn(),
  })),
  executeLivenessChallenge: vi.fn(async ({ sequence }: any) =>
    sequence.map((action: any, idx: number) => ({
      action,
      imageBase64: `data:image/jpeg;base64,${String.fromCharCode(65 + idx).repeat(96)}`,
      observedDelta: action === 'BLINK' ? 0.5 : 14,
      capturedAtMs: Date.now() + idx * 300,
    })),
  ),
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

    // 4. Security Settings -> toggle Enable Face Gate + Phase 2A Automatic Face Attendance (off by default)
    fireEvent.click(screen.getByRole('tab', { name: /Security Settings/i }));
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

    render(<SmartGateKioskPage />);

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
    expect(screen.getByText(/First Entry — Attendance Marked PRESENT/i)).toBeInTheDocument();

    // Valid re-entry shows ACCESS GRANTED + Re-entry badge cleanly
    await waitFor(() => expect(scanBtn).not.toBeDisabled());
    fireEvent.click(scanBtn);
    expect(await screen.findByText(/Valid Re-Entry — Already Checked In/i)).toBeInTheDocument();

    // Offline outage fails closed -> disables Scan Face button
    fireEvent(window, new Event('offline'));
    await waitFor(() => expect(screen.getByRole('button', { name: /Scan Face to Enter/i })).toBeDisabled());
  });
});
