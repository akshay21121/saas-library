import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StudentsAttendancePage } from '../pages/owner/StudentsAttendancePage';
import { useAuthStore } from '../store/authStore';

describe('One-Click Membership Renewal & Renewal History UI', () => {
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

  it('displays Upcoming Renewals, handles seat conflict detection + alternative seat switch, renews membership, and displays Renewal History in profile', async () => {
    const stuId = '44444444-4444-4444-8444-444444444401';
    const admId = '55555555-5555-4555-8555-555555555501';
    const seat1Id = '66666666-6666-4666-8666-666666666601';
    const seat2Id = '66666666-6666-4666-8666-666666666602';
    const shiftId = '77777777-7777-4777-8777-777777777701';
    const feeId = '88888888-8888-4888-8888-888888888801';

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes(`/owner/students/${stuId}/renewal-preview`)) {
        const usingSeat2 = url.includes(`seatId=${seat2Id}`);
        return {
          ok: true,
          json: async () => ({
            todayIso: '2026-12-12',
            timezone: 'Asia/Kolkata',
            currency: 'INR',
            student: { id: stuId, fullName: 'Rahul Sharma', mobile: '9876543210', email: null, isActive: true },
            currentMembership: {
              admissionId: admId,
              admissionNo: 'ADM-2026-0001',
              status: 'ACTIVE',
              validityStatus: 'EXPIRING_SOON',
              planName: 'Morning Monthly',
              startDate: '2026-11-15',
              endDate: '2026-12-14',
              totalDurationDays: 30,
              daysRemaining: 2,
              isExpired: false,
              expiredGapDays: 0,
              expiryMissing: false,
              feeAmount: 1200,
              paidAmount: 900,
              pendingAmount: 300,
              paymentStatus: 'PARTIAL',
              paidThroughDate: null,
            },
            scheduledRenewals: [],
            currentBooking: { bookingId: 'bk-1', seatId: seat1Id, seatNumber: 1, shiftId, shiftName: 'Morning', status: 'BOOKED' },
            proposedPeriod: {
              durationOption: '1_MONTH',
              inclusiveDays: 31,
              newStartDate: '2026-12-15',
              newEndDate: '2027-01-14',
              isExpiredRenewal: false,
              expiredGapDays: 0,
              expiryMissing: false,
              expiredStartMode: 'TODAY',
            },
            selectedSeat: { id: usingSeat2 ? seat2Id : seat1Id, seatNumber: usingSeat2 ? 2 : 1, label: null },
            selectedShift: { id: shiftId, name: 'Morning', shortLabel: 'M', isOvernight: false },
            selectedFeeStructure: { id: feeId, name: 'Morning Monthly', durationType: 'MONTHLY', durationDays: null, baseAmount: 1200 },
            feeBreakdown: {
              renewalFee: 1200,
              discountAmount: 0,
              extraCharges: 0,
              newRenewalAmount: 1200,
              existingPendingBalance: 300,
              totalOutstandingAfterRenewal: 1500,
            },
            seatConflict: usingSeat2
              ? { hasConflict: false, message: null, holderStudentName: null, holderShiftName: null, conflictingRange: null }
              : {
                  hasConflict: true,
                  message: 'Seat #1 has an active booking for Blocker Student on Morning.',
                  holderStudentName: 'Blocker Student',
                  holderShiftName: 'Morning',
                  conflictingRange: '2026-12-01 to Ongoing',
                },
            availableSeats: [
              { id: seat1Id, seatNumber: 1, label: null, status: 'ACTIVE', isAvailable: false, conflictReason: 'Occupied' },
              { id: seat2Id, seatNumber: 2, label: null, status: 'ACTIVE', isAvailable: true, conflictReason: null },
            ],
            shifts: [{ id: shiftId, name: 'Morning', shortLabel: 'M', startTime: '06:00', endTime: '12:00', isOvernight: false }],
            feeStructures: [{ id: feeId, name: 'Morning Monthly', durationType: 'MONTHLY', durationDays: null, baseAmount: 1200, shiftId, seatId: null }],
          }),
        };
      }
      if (url.includes(`/owner/students/${stuId}/renew`) && init?.method === 'POST') {
        return {
          ok: true,
          json: async () => ({
            idempotent: false,
            renewal: { id: 'ren-1', invoiceNumber: 'INV-2026-0010' },
            admission: { id: 'adm-new', admissionNo: 'ADM-2026-0002', endDate: '2027-01-14T00:00:00.000Z' },
            booking: { id: 'bk-new', seatId: seat2Id, shiftId },
            invoice: { id: 'inv-new', invoiceNumber: 'INV-2026-0010', totalAmount: 1200 },
          }),
        };
      }
      if (url.includes(`/owner/students/${stuId}`)) {
        return {
          ok: true,
          json: async () => ({
            student: { id: stuId, tenantId: 't1', fullName: 'Rahul Sharma', mobile: '9876543210', email: null, isActive: true, joinedAt: '2026-01-01', guardianName: null, guardianMobile: null, address: null, idProofType: null, idProofNumber: null, photoUrl: null, examPreparing: null },
            admissions: [],
            bookings: [],
            attendanceRecords: [],
            attendanceSummary: { present: 0, absent: 0, late: 0 },
            invoices: [],
            payments: [],
            renewals: [
              {
                id: 'ren-1',
                durationOption: '1_MONTH',
                durationDays: 31,
                previousStartDate: '2026-11-15',
                previousEndDate: '2026-12-14',
                newStartDate: '2026-12-15',
                newEndDate: '2027-01-14',
                renewalFee: 1200,
                discountAmount: 0,
                extraCharges: 0,
                totalAmount: 1200,
                seatNumber: 2,
                shiftName: 'Morning',
                invoiceNumber: 'INV-2026-0010',
                performedByName: 'Apex Owner',
                createdAt: '2026-12-12T10:00:00.000Z',
              },
            ],
          }),
        };
      }
      if (url.includes('/owner/renewals')) {
        return {
          ok: true,
          json: async () => ({
            todayIso: '2026-12-12',
            timezone: 'Asia/Kolkata',
            currency: 'INR',
            counts: { expiring7Days: 1, expiring3Days: 1, expiringTomorrow: 0, expiringToday: 0, expired: 0, renewed: 0 },
            shifts: [{ id: shiftId, name: 'Morning', shortLabel: 'M' }],
            items: [
              {
                studentId: stuId,
                studentName: 'Rahul Sharma',
                studentMobile: '9876543210',
                admissionId: admId,
                admissionNo: 'ADM-2026-0001',
                admissionStatus: 'ACTIVE',
                bookingId: 'bk-1',
                seatId: seat1Id,
                seatNumber: 1,
                seatLabel: null,
                shiftId,
                shiftName: 'Morning',
                shiftShortLabel: 'M',
                feeStructureId: feeId,
                feePlanName: 'Morning Monthly',
                currentMonthlyFee: 1200,
                startDate: '2026-11-15',
                endDate: '2026-12-14',
                daysRemaining: 2,
                pendingBalance: 300,
                membershipBucket: 'EXPIRING_SOON',
                latestRenewal: null,
              },
            ],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          students: [{ id: stuId, tenantId: 't1', fullName: 'Rahul Sharma', mobile: '9876543210', email: null, isActive: true, joinedAt: '2026-01-01', activeBookings: [], activeAdmission: null }],
          shifts: [],
          feeStructures: [],
          seats: [],
        }),
      };
    });

    vi.stubGlobal('fetch', fetchMock);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <StudentsAttendancePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    // Switch to Upcoming Renewals tab
    fireEvent.click(screen.getByRole('button', { name: /Upcoming Renewals/i }));
    expect(await screen.findByText('Rahul Sharma')).toBeInTheDocument();
    expect(screen.getByText('In 2d')).toBeInTheDocument();

    // Open Renew Membership Modal -> shows Current vs Upcoming comparison, Payment Coverage & Seat Conflict
    fireEvent.click(screen.getByRole('button', { name: /Renew Membership/i }));
    expect((await screen.findAllByText(/Seat Conflict Detected/i)).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Partially Paid').length).toBeGreaterThan(0);
    expect(screen.queryByText('Paid Through')).not.toBeInTheDocument();
    expect(screen.getByText(/Current Membership Ends:/i)).toBeInTheDocument();
    const confirmBtn = screen.getByRole('button', { name: /Confirm Renewal/i });
    expect(confirmBtn).toBeDisabled();

    // Switch to available Seat #2 -> conflict clears -> check confirmation box -> Confirm succeeds
    const seatSelect = screen.getByLabelText(/Seat Assignment/i);
    fireEvent.change(seatSelect, { target: { value: seat2Id } });
    expect(await screen.findByText(/Seat #2 is available/i)).toBeInTheDocument();
    // Still requires explicit confirmation checkbox!
    expect(screen.getByRole('button', { name: /Confirm Renewal/i })).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/I confirm the current expiry/i));
    expect(screen.getByRole('button', { name: /Confirm Renewal/i })).not.toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /Confirm Renewal/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining(`/owner/students/${stuId}/renew`),
        expect.objectContaining({ method: 'POST' }),
      );
    });
    expect(await screen.findByText(/INV-2026-0010 issued/i)).toBeInTheDocument();

    // Open Student Profile Modal -> verify Renewal History section renders
    fireEvent.click(screen.getByRole('button', { name: /View profile for Rahul Sharma/i }));
    expect(await screen.findByText(/Renewal History/i)).toBeInTheDocument();
    expect(await screen.findByText(/2026-12-15 → 2027-01-14/)).toBeInTheDocument();
    expect(screen.getByText(/By Apex Owner/)).toBeInTheDocument();
  });

  it('warns and blocks renewal when current expiry date is missing until owner resolves it, and displays Paid Through only when PAID', async () => {
    const stuId = '44444444-4444-4444-8444-444444444499';
    const admId = '55555555-5555-4555-8555-555555555599';
    const seat1Id = '66666666-6666-4666-8666-666666666691';
    const shiftId = '77777777-7777-4777-8777-777777777791';
    const feeId = '88888888-8888-4888-8888-888888888891';

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(`/owner/students/${stuId}/renewal-preview`)) {
        const resolved = url.includes('resolvedCurrentEndDate=2026-12-31');
        return {
          ok: true,
          json: async () => ({
            todayIso: '2026-12-13',
            timezone: 'Asia/Kolkata',
            currency: 'INR',
            student: { id: stuId, fullName: 'Asha Verma', mobile: '9876543299', email: null, isActive: true },
            currentMembership: {
              admissionId: admId,
              admissionNo: 'ADM-2026-0099',
              status: 'ACTIVE',
              validityStatus: resolved ? 'ACTIVE' : 'MISSING_EXPIRY',
              planName: 'Morning Monthly',
              startDate: '2026-12-01',
              endDate: resolved ? '2026-12-31' : null,
              totalDurationDays: resolved ? 31 : null,
              daysRemaining: resolved ? 18 : null,
              isExpired: false,
              expiredGapDays: 0,
              expiryMissing: !resolved,
              feeAmount: 500,
              paidAmount: 500,
              pendingAmount: 0,
              paymentStatus: 'PAID',
              paidThroughDate: resolved ? '2026-12-31' : null,
            },
            scheduledRenewals: [],
            currentBooking: { bookingId: 'bk-99', seatId: seat1Id, seatNumber: 1, shiftId, shiftName: 'Morning', status: 'BOOKED' },
            proposedPeriod: {
              durationOption: '1_MONTH',
              inclusiveDays: resolved ? 31 : 0,
              newStartDate: resolved ? '2027-01-01' : null,
              newEndDate: resolved ? '2027-01-31' : null,
              isExpiredRenewal: false,
              expiredGapDays: 0,
              expiryMissing: !resolved,
              expiredStartMode: 'TODAY',
            },
            selectedSeat: { id: seat1Id, seatNumber: 1, label: null },
            selectedShift: { id: shiftId, name: 'Morning', shortLabel: 'M', isOvernight: false },
            selectedFeeStructure: { id: feeId, name: 'Morning Monthly', durationType: 'MONTHLY', durationDays: null, baseAmount: 500 },
            feeBreakdown: {
              renewalFee: 500,
              discountAmount: 0,
              extraCharges: 0,
              newRenewalAmount: 500,
              existingPendingBalance: 0,
              totalOutstandingAfterRenewal: 500,
            },
            seatConflict: { hasConflict: false, message: null, holderStudentName: null, holderShiftName: null, conflictingRange: null },
            availableSeats: [{ id: seat1Id, seatNumber: 1, label: null, status: 'ACTIVE', isAvailable: true, conflictReason: null }],
            shifts: [{ id: shiftId, name: 'Morning', shortLabel: 'M', startTime: '06:00', endTime: '12:00', isOvernight: false }],
            feeStructures: [{ id: feeId, name: 'Morning Monthly', durationType: 'MONTHLY', durationDays: null, baseAmount: 500, shiftId, seatId: null }],
          }),
        };
      }
      if (url.includes('/owner/renewals')) {
        return {
          ok: true,
          json: async () => ({
            todayIso: '2026-12-13',
            timezone: 'Asia/Kolkata',
            currency: 'INR',
            counts: { expiring7Days: 0, expiring3Days: 0, expiringTomorrow: 0, expiringToday: 0, expired: 0, renewed: 0 },
            shifts: [{ id: shiftId, name: 'Morning', shortLabel: 'M' }],
            items: [
              {
                studentId: stuId,
                studentName: 'Asha Verma',
                studentMobile: '9876543299',
                admissionId: admId,
                admissionNo: 'ADM-2026-0099',
                admissionStatus: 'ACTIVE',
                bookingId: 'bk-99',
                seatId: seat1Id,
                seatNumber: 1,
                seatLabel: null,
                shiftId,
                shiftName: 'Morning',
                shiftShortLabel: 'M',
                feeStructureId: feeId,
                feePlanName: 'Morning Monthly',
                currentMonthlyFee: 500,
                startDate: '2026-12-01',
                endDate: null,
                daysRemaining: null,
                pendingBalance: 0,
                membershipBucket: 'ACTIVE',
                latestRenewal: null,
              },
            ],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({ students: [], shifts: [], feeStructures: [], seats: [] }),
      };
    });

    vi.stubGlobal('fetch', fetchMock);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <StudentsAttendancePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Upcoming Renewals/i }));
    expect(await screen.findByText('Asha Verma')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Renew Membership/i }));

    expect(
      await screen.findByText(/Current Membership Expiry Date Could Not Be Determined/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Confirm Renewal/i })).toBeDisabled();

    // Resolving current end date reveals exact next-day start (01 Jan 2027) and Paid Through date
    fireEvent.change(screen.getByLabelText(/Current Membership End Date/i), {
      target: { value: '2026-12-31' },
    });
    expect((await screen.findAllByText('01 Jan 2027')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('31 Jan 2027').length).toBeGreaterThan(0);
    expect(screen.getByText('Paid Through')).toBeInTheDocument();
  });
});
