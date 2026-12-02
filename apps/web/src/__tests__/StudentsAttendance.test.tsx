import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StudentsAttendancePage } from '../pages/owner/StudentsAttendancePage';
import { useAuthStore } from '../store/authStore';

describe('Phase 9 Students & Attendance UI', () => {
  beforeEach(() => {
    useAuthStore.setState({
      accessToken: 'owner-jwt',
      isBootstrapping: false,
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'owner@apex.com',
        name: 'Apex Owner',
        role: 'LIBRARY_OWNER',
        tenantId: '22222222-2222-4222-8222-222222222222',
        tenantName: 'Apex Study Library',
        subdomainSlug: 'apex',
        inspection: null,
      },
    });
    vi.restoreAllMocks();
  });

  it('lists students, creates a new student, marks daily attendance, and shows monthly summary', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url.includes('/owner/students') && init?.method === 'POST') {
        return {
          ok: true,
          json: async () => ({
            student: {
              id: 'st-2',
              fullName: 'Priya Nair',
              mobile: '9888888888',
              isActive: true,
            },
          }),
        };
      }

      if (url.includes('/owner/attendance/mark') && init?.method === 'POST') {
        return {
          ok: true,
          json: async () => ({ count: 1, records: [] }),
        };
      }

      if (url.includes('/owner/attendance/summary')) {
        return {
          ok: true,
          json: async () => ({
            month: '2026-12',
            shiftId: null,
            students: [
              {
                studentId: 'st-1',
                fullName: 'Aman Verma',
                mobile: '9876543210',
                present: 10,
                absent: 1,
                late: 1,
                totalMarked: 12,
                attendancePercent: 92,
              },
            ],
          }),
        };
      }

      if (url.includes('/owner/attendance')) {
        return {
          ok: true,
          json: async () => ({
            date: '2026-12-03',
            shiftId: null,
            shifts: [{ id: 'sh-1', name: 'Morning', shortLabel: 'M' }],
            rows: [
              {
                studentId: 'st-1',
                fullName: 'Aman Verma',
                mobile: '9876543210',
                photoUrl: null,
                activeBookings: [{ seatNumber: 1, shiftId: 'sh-1', shiftShortLabel: 'M' }],
                assignedOnShift: true,
                attendance: null,
              },
            ],
            stats: { present: 0, absent: 0, late: 0, unmarked: 1, total: 1 },
          }),
        };
      }

      return {
        ok: true,
        json: async () => ({
          students: [
            {
              id: 'st-1',
              tenantId: '22222222-2222-4222-8222-222222222222',
              fullName: 'Aman Verma',
              mobile: '9876543210',
              email: null,
              guardianName: null,
              guardianMobile: null,
              address: null,
              idProofType: 'Aadhaar',
              idProofNumber: '1234',
              photoUrl: null,
              examPreparing: 'UPSC',
              isActive: true,
              joinedAt: new Date().toISOString(),
              activeBookings: [],
              activeAdmission: {
                id: 'adm-1',
                admissionNo: 'ADM-2026-0001',
                status: 'ACTIVE',
                startDate: '2026-12-01',
                endDate: null,
                discountAmount: 0,
                feeStructureName: 'Morning Monthly',
              },
            },
          ],
          shifts: [{ id: 'sh-1', name: 'Morning', shortLabel: 'M' }],
          feeStructures: [],
          seats: [{ id: 'seat-1', seatNumber: 1, label: null }],
        }),
      };
    });

    vi.stubGlobal('fetch', fetchMock);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <StudentsAttendancePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Aman Verma')).toBeInTheDocument();
    expect(screen.getByText(/ADM-2026-0001/)).toBeInTheDocument();

    // Create student modal
    fireEvent.click(screen.getByRole('button', { name: /add student/i }));
    fireEvent.change(screen.getByLabelText(/full name/i), {
      target: { value: 'Priya Nair' },
    });
    fireEvent.change(screen.getByLabelText(/^mobile number$/i), {
      target: { value: '9888888888' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create student/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/owner/students'),
        expect.objectContaining({ method: 'POST' }),
      );
    });

    // Switch to Daily Attendance tab & mark PRESENT
    fireEvent.click(screen.getByRole('button', { name: /daily attendance/i }));
    const presentBtn = await screen.findByRole('button', { name: 'PRESENT' });
    fireEvent.click(presentBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/owner/attendance/mark'),
        expect.objectContaining({ method: 'POST' }),
      );
    });

    // Switch to Monthly Summary tab
    fireEvent.click(screen.getByRole('button', { name: /monthly summary/i }));
    expect(await screen.findByText('92%')).toBeInTheDocument();
  });
});
