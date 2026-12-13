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
          feeStructures: [
            {
              id: 'fee-monthly-1',
              name: 'Monthly-M',
              durationType: 'MONTHLY',
              durationDays: null,
              baseAmount: 500,
              shiftId: 'sh-1',
              seatId: null,
            },
          ],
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

  it('automatically generates invoice on student admission and displays Admission Created Successfully with actions', async () => {
    const stuUuid = '44444444-4444-4444-8444-444444444401';
    const seatUuid = '66666666-6666-4666-8666-666666666601';
    const shiftUuid = '77777777-7777-4777-8777-777777777701';
    const feeUuid = '88888888-8888-4888-8888-888888888801';

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes(`/owner/students/${stuUuid}/admissions`) && init?.method === 'POST') {
        return {
          ok: true,
          json: async () => ({
            idempotent: false,
            isFutureScheduled: false,
            admission: {
              id: 'adm-created-1',
              admissionNo: 'ADM-2026-0099',
              status: 'ACTIVE',
              startDate: '2026-12-29T00:00:00.000Z',
              endDate: '2027-01-28T00:00:00.000Z',
              discountAmount: 0,
              feeStructure: {
                id: feeUuid,
                name: 'Monthly-M',
                durationType: 'MONTHLY',
                baseAmount: 500,
              },
            },
            booking: {
              id: 'bk-created-1',
              seatId: seatUuid,
              shiftId: shiftUuid,
              seat: { id: seatUuid, seatNumber: 1 },
              shift: { id: shiftUuid, name: 'Morning' },
            },
            invoice: {
              id: 'inv-created-1',
              invoiceNumber: 'INV-2026-0099',
              dueDate: '2026-12-29T00:00:00.000Z',
              subtotal: 500,
              discountTotal: 0,
              extraCharges: 0,
              totalAmount: 500,
              paidAmount: 200,
              status: 'PARTIAL',
            },
            payment: {
              id: 'pay-1',
              amount: 200,
              method: 'CASH',
              referenceNo: null,
              paidAt: '2026-12-29T10:00:00.000Z',
            },
            receipt: {
              id: 'rcp-1',
              receiptNumber: 'RCP-2026-0099',
              issuedAt: '2026-12-29T10:00:00.000Z',
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          students: [
            {
              id: stuUuid,
              tenantId: '22222222-2222-4222-8222-222222222222',
              fullName: 'Rahul Sharma',
              mobile: '9876543210',
              email: null,
              guardianName: null,
              guardianMobile: null,
              address: null,
              idProofType: null,
              idProofNumber: null,
              photoUrl: null,
              examPreparing: null,
              isActive: true,
              joinedAt: new Date().toISOString(),
              activeBookings: [],
              activeAdmission: null,
            },
          ],
          shifts: [{ id: shiftUuid, name: 'Morning', shortLabel: 'M' }],
          feeStructures: [
            {
              id: feeUuid,
              name: 'Monthly-M',
              durationType: 'MONTHLY',
              durationDays: null,
              baseAmount: 500,
              shiftId: shiftUuid,
              seatId: null,
            },
          ],
          seats: [{ id: seatUuid, seatNumber: 1, label: null }],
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

    fireEvent.click(await screen.findByRole('button', { name: /Admit Rahul Sharma/i }));
    expect(
      await screen.findByText(/An invoice will be generated automatically after successful admission/i),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Membership Start Date/i), {
      target: { value: '2026-12-29' },
    });
    expect(screen.getByLabelText(/Membership End Date/i)).toHaveValue('2027-01-28');

    fireEvent.change(screen.getByLabelText(/Assign Seat/i), {
      target: { value: seatUuid },
    });
    fireEvent.change(screen.getByLabelText(/Initial Payment \(INR\)/i), {
      target: { value: '200' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirm Admission/i }));

    expect(await screen.findByText('Admission Created Successfully')).toBeInTheDocument();
    expect(screen.getByText('INV-2026-0099')).toBeInTheDocument();
    expect(screen.getByText('PARTIAL')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View Invoice/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download Invoice PDF/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Collect Payment/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View Student/i })).toBeInTheDocument();

    const welcomeLink = screen.getByRole('link', { name: /Send Welcome WhatsApp/i });
    const decodedWelcome = decodeURIComponent(welcomeLink.getAttribute('href') || '');
    expect(welcomeLink).toHaveAttribute('href', expect.stringContaining('https://wa.me/919876543210'));
    expect(decodedWelcome).toContain('Rahul Sharma');
    expect(decodedWelcome).toContain('Seat #1');
    expect(decodedWelcome).toContain('Morning');
    expect(decodedWelcome).toContain('2026-12-29');
    expect(decodedWelcome).toContain('2027-01-28');

    const receiptLink = screen.getByRole('link', { name: /Send Receipt on WhatsApp/i });
    const decodedReceipt = decodeURIComponent(receiptLink.getAttribute('href') || '');
    expect(decodedReceipt).toContain('RCP-2026-0099');
    expect(decodedReceipt).toContain('Amount Paid: ₹200');
    expect(decodedReceipt).toContain('Remaining Balance: ₹300');
  });
});
