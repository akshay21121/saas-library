import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OwnerShellPage } from '../pages/OwnerShellPage';
import { useAuthStore } from '../store/authStore';

describe('Biometric Fingerprint Gate POC Owner Panel UI', () => {
  beforeEach(() => {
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
  });

  it('displays Biometric Gate in sidebar, manages timing settings/devices/mappings, and runs virtual scan -> entry confirm flow', async () => {
    const devId = 'dddddddd-1111-4111-8111-000000000001';
    const cmdId = 'cccccccc-1111-4111-8111-000000000001';
    const studentAId = 'aaaaaaaa-1111-4111-8111-000000000001';

    let enabled = false;
    const devices: any[] = [];
    const identities: any[] = [];
    const logs: any[] = [];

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
                gateFaceEnabled: false,
                gateFaceThreshold: 0.42,
                gateFaceMarginGap: 0.08,
                gateFaceLivenessRequired: true,
                gateFaceRetentionDays: 30,
                biometricAccessEnabled: enabled,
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
                totalEnrolledStudents: 0,
                activeScanners: 0,
                onlineScanners: 0,
                recentFaceAttempts: 0,
                faceAllowedCount: 0,
                faceDeniedCount: 0,
                studentsWithoutFaceEnrollment: 0,
              },
              devices: [],
              students: [],
              logs: [],
            }),
          };
        }

        if (url.includes('/owner/biometric/workspace')) {
          return {
            ok: true,
            json: async () => ({
              settings: {
                timezone: 'Asia/Kolkata',
                biometricAccessEnabled: enabled,
                biometricEarlyEntryMinutes: 15,
                biometricEntryCutoffMode: 'SHIFT_END',
                biometricEntryCutoffMinutes: null,
                biometricDuplicateCooldownSeconds: 60,
              },
              devices,
              identities,
              students: [
                {
                  id: studentAId,
                  fullName: 'Student A',
                  mobile: '9876543210',
                  isActive: true,
                  activeShifts: [{ shiftId: 's1', shiftName: 'Afternoon', shiftShortLabel: 'A', startTime: '12:00', endTime: '18:00', seatNumber: 1 }],
                },
              ],
              logs,
              pendingCommands: [],
              emergencyExitNote: 'Emergency exit must cut power in hardware.',
            }),
          };
        }

        if (url.includes('/owner/biometric/settings') && method === 'PATCH') {
          const body = JSON.parse(String(init?.body ?? '{}'));
          enabled = body.biometricAccessEnabled;
          return { ok: true, json: async () => ({ settings: body }) };
        }

        if (url.includes('/owner/biometric/devices') && method === 'POST') {
          const body = JSON.parse(String(init?.body ?? '{}'));
          const device = { id: devId, tenantId: '222', ...body, apiKeyPrefix: 'lp_bio_test123', isActive: true, lastHeartbeatAt: null, createdAt: '2026-12-17T00:00:00Z' };
          devices.push(device);
          return { ok: true, json: async () => ({ device, credentials: { apiKey: 'lp_bio_secret_key', hmacSecret: 'hmac_secret_val' } }) };
        }

        if (url.includes('/owner/biometric/identities') && method === 'POST') {
          const body = JSON.parse(String(init?.body ?? '{}'));
          const ident = {
            id: 'id-1',
            ...body,
            createdAt: '2026-12-17T00:00:00Z',
            student: { id: studentAId, fullName: 'Student A', mobile: '9876543210', isActive: true },
            device: null,
            activeShifts: [{ shiftId: 's1', shiftName: 'Afternoon', shiftShortLabel: 'A', startTime: '12:00', endTime: '18:00', seatNumber: 1 }],
          };
          identities.push(ident);
          return { ok: true, json: async () => ({ identity: ident }) };
        }

        if (url.includes('/owner/biometric/virtual-test/scan') && method === 'POST') {
          const body = JSON.parse(String(init?.body ?? '{}'));
          const isDeny = body.simulatedTime === '11:30';
          const evt = {
            id: `evt-${logs.length + 1}`,
            deviceId: devId,
            studentId: studentAId,
            deviceUserId: body.deviceUserId,
            shiftId: isDeny ? null : 's1',
            commandId: isDeny ? null : cmdId,
            attendanceId: null,
            direction: 'ENTRY',
            decision: isDeny ? 'DENY' : 'ALLOW',
            reasonCode: isDeny ? 'OUTSIDE_SHIFT_WINDOW' : 'AUTHORIZED',
            reasonMessage: isDeny ? 'Entry at 11:30 is outside allowed window.' : 'Authorized entry at 11:45.',
            localDate: body.simulatedDate ?? '2026-12-17',
            localTime: body.simulatedTime ?? '11:45',
            entryConfirmed: false,
            entryConfirmedAt: null,
            isSimulated: true,
            createdAt: '2026-12-17T06:00:00Z',
            student: { id: studentAId, fullName: 'Student A', mobile: '9876543210' },
            device: devices[0] ?? null,
          };
          logs.unshift(evt);
          return {
            ok: true,
            json: async () => ({
              decision: evt.decision,
              reasonCode: evt.reasonCode,
              reasonMessage: evt.reasonMessage,
              event: evt,
              doorCommand: isDeny
                ? null
                : { id: cmdId, deviceId: devId, studentId: studentAId, shiftId: 's1', commandType: 'UNLOCK_DOOR', unlockDurationMs: 4000, status: 'ISSUED', isSimulated: true, confirmedAt: null, attendanceId: null },
              matchedShift: null,
              student: { id: studentAId, fullName: 'Student A' },
            }),
          };
        }

        if (url.includes('/owner/biometric/virtual-test/confirm-entry') && method === 'POST') {
          if (logs[0]) {
            logs[0].entryConfirmed = true;
            logs[0].attendanceId = 'att-12345678';
          }
          return {
            ok: true,
            json: async () => ({
              alreadyConfirmed: false,
              command: { id: cmdId, deviceId: devId, studentId: studentAId, shiftId: 's1', commandType: 'UNLOCK_DOOR', unlockDurationMs: 4000, status: 'CONFIRMED', isSimulated: true, confirmedAt: '2026-12-17T06:00:01Z', attendanceId: 'att-12345678' },
              attendance: { id: 'att-12345678', status: 'PRESENT', checkInAt: '2026-12-17T06:00:01Z' },
              attendanceCreated: true,
              attendancePreserved: false,
            }),
          };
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

    // Navigate via Smart Gate Access sidebar link -> Legacy Fingerprint POC tab
    const gateLink = await screen.findByRole('link', { name: 'Smart Gate Access' });
    expect(gateLink).toHaveAttribute('href', '/owner/gate');
    fireEvent.click(gateLink);

    expect(await screen.findByRole('heading', { name: /Smart Gate Access/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Legacy Fingerprint POC/i }));

    expect(await screen.findByText(/Access Timing Settings/i)).toBeInTheDocument();

    // Register virtual device
    fireEvent.change(screen.getByLabelText(/Device Name/i), { target: { value: 'Main Gate POC' } });
    fireEvent.change(screen.getByLabelText(/Device Code/i), { target: { value: 'POC-1' } });
    fireEvent.click(screen.getByRole('button', { name: /Register Biometric Device/i }));
    expect(await screen.findByText(/lp_bio_secret_key/)).toBeInTheDocument();

    // Map Student A -> FP-101
    fireEvent.change(screen.getByLabelText(/^Student$/i), { target: { value: studentAId } });
    fireEvent.change(screen.getByLabelText(/^Device User ID$/i), { target: { value: 'FP-101' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Fingerprint ID Mapping/i }));
    await waitFor(() => expect(screen.getByText(/Mapped "FP-101" to Student A/i)).toBeInTheDocument());

    // Simulate 11:30 DENY
    fireEvent.click(screen.getByRole('button', { name: '11:30' }));
    fireEvent.click(screen.getByRole('button', { name: /Simulate Fingerprint Scan/i }));
    expect(await screen.findByText(/DENY — OUTSIDE_SHIFT_WINDOW/i)).toBeInTheDocument();

    // Simulate 11:45 ALLOW + Confirm Entry -> Attendance marked
    fireEvent.click(screen.getByRole('button', { name: '11:45' }));
    fireEvent.click(screen.getByRole('button', { name: /Simulate Fingerprint Scan/i }));
    expect(await screen.findByText(/ALLOW — AUTHORIZED/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Confirm Entry Passed/i }));
    expect(await screen.findByText(/Entry confirmed! Attendance marked PRESENT/i)).toBeInTheDocument();
  });
});
