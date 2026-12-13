import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SeatManagementPage } from '../pages/owner/SeatManagementPage';
import { useAuthStore } from '../store/authStore';

describe('Phase 7 Seat Management UI', () => {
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

  it('renders seats with per-shift availability, mode switcher, and opens Assign modal', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/owner/bookings') && init?.method === 'POST') {
          return {
            ok: true,
            json: async () => ({ booking: { id: 'b1' } }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            seats: [
              {
                id: 'seat-1',
                seatNumber: 1,
                label: null,
                status: 'ACTIVE',
                notes: null,
                floorId: 'f1',
                floorName: 'Ground Floor',
                onFloorPlan: true,
                shifts: [
                  {
                    shiftId: 'sh1',
                    shiftName: 'Morning',
                    shortLabel: 'M',
                    status: 'AVAILABLE',
                    bookingId: null,
                    studentId: null,
                    studentName: null,
                    studentMobile: null,
                    startDate: null,
                    reservedUntil: null,
                  },
                ],
              },
            ],
            shifts: [
              {
                id: 'sh1',
                name: 'Morning',
                shortLabel: 'M',
                startTime: '06:00',
                endTime: '12:00',
                isOvernight: false,
                isActive: true,
                sortOrder: 0,
              },
            ],
            floors: [{ id: 'f1', name: 'Ground Floor', level: 0 }],
            students: [{ id: 'st1', fullName: 'Aman Verma', mobile: '9876543210' }],
          }),
        };
      }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SeatManagementPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('#1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /visual floor plan/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /assign/i }));
    expect(await screen.findByText(/assign seat #1 — morning/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }));
    await waitFor(() => {
      expect(screen.getByText(/seat #1 \(morning\) booked successfully/i)).toBeInTheDocument();
    });
  });

  it('shows Not on Floor Plan status and opens Safe Delete modal distinguishing visual removal vs permanent deletion', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/dependencies')) {
          return {
            ok: true,
            json: async () => ({
              seatId: 'seat-2',
              seatNumber: 2,
              floorId: 'f1',
              floorName: 'Ground Floor',
              onFloorPlan: false,
              activeBookings: 1,
              historicalBookings: 0,
              feeStructureCount: 0,
              canDeletePermanently: false,
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            seats: [
              {
                id: 'seat-2',
                seatNumber: 2,
                label: null,
                status: 'ACTIVE',
                notes: null,
                floorId: 'f1',
                floorName: 'Ground Floor',
                onFloorPlan: false,
                shifts: [],
              },
            ],
            shifts: [],
            floors: [{ id: 'f1', name: 'Ground Floor', level: 0 }],
            students: [],
          }),
        };
      }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SeatManagementPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Not on Floor Plan')).toBeInTheDocument();
    fireEvent.click(screen.getByTitle(/remove or delete seat/i));
    expect(await screen.findByText(/remove \/ delete seat #2/i)).toBeInTheDocument();
    expect(await screen.findByText(/permanent deletion is blocked/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /delete permanently/i })).toBeDisabled();
  });

  it('opens Find Available Seat, displays Recommended Seats, Timeline & Visual Map colors, and pre-fills Select & Book Seat modal with Applicable Fee', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/owner/bookings') && init?.method === 'POST') {
        return { ok: true, json: async () => ({ booking: { id: 'b-finder-1' } }) };
      }
      if (url.includes('/owner/seats/finder')) {
        return {
          ok: true,
          json: async () => ({
            currency: 'INR',
            requestedPeriod: {
              startDate: '2026-12-13',
              endDate: '2027-01-12',
              shiftIds: ['sh-aft'],
              customStartTime: null,
              customEndTime: null,
            },
            summary: {
              totalSeats: 2,
              availableCount: 1,
              partialCount: 0,
              bookedCount: 1,
              inactiveCount: 0,
            },
            recommendedSeats: [
              {
                id: 'seat-12',
                seatNumber: 12,
                label: 'A-12',
                status: 'ACTIVE',
                floorId: 'f1',
                floorName: 'Ground Floor',
                floorLevel: 0,
                onFloorPlan: true,
                finderStatus: 'AVAILABLE',
                availableShiftIds: ['sh-aft'],
                availableRequestedShiftIds: ['sh-aft'],
                conflictedRequestedShifts: [],
                shifts: [
                  {
                    shiftId: 'sh-morn',
                    shiftName: 'Morning',
                    shortLabel: 'M',
                    startTime: '06:00',
                    endTime: '12:00',
                    isOvernight: false,
                    status: 'BOOKED',
                    conflictReason: 'Booked',
                    bookingSummary: {
                      bookingId: 'b1',
                      shiftName: 'Morning',
                      status: 'BOOKED',
                      studentName: 'Morning Holder',
                      startDate: '2026-12-01',
                      endDate: null,
                    },
                  },
                  {
                    shiftId: 'sh-aft',
                    shiftName: 'Afternoon',
                    shortLabel: 'A',
                    startTime: '12:00',
                    endTime: '18:00',
                    isOvernight: false,
                    status: 'AVAILABLE',
                    conflictReason: null,
                    bookingSummary: null,
                  },
                ],
                currentBookings: [],
                applicableFees: [
                  {
                    shiftId: 'sh-aft',
                    shiftName: 'Afternoon',
                    feeStructureId: 'fee-aft',
                    feePlanName: 'Afternoon Monthly',
                    durationType: 'MONTHLY',
                    baseAmount: 600,
                    admissionFee: 0,
                    securityDeposit: 0,
                  },
                ],
                estimatedMonthlyFee: 600,
                recommendationScore: 120,
                recommendationReason: 'Best Shift Utilization',
              },
            ],
            seats: [
              {
                id: 'seat-12',
                seatNumber: 12,
                label: 'A-12',
                status: 'ACTIVE',
                floorId: 'f1',
                floorName: 'Ground Floor',
                floorLevel: 0,
                onFloorPlan: true,
                finderStatus: 'AVAILABLE',
                availableShiftIds: ['sh-aft'],
                availableRequestedShiftIds: ['sh-aft'],
                conflictedRequestedShifts: [],
                shifts: [
                  {
                    shiftId: 'sh-morn',
                    shiftName: 'Morning',
                    shortLabel: 'M',
                    startTime: '06:00',
                    endTime: '12:00',
                    isOvernight: false,
                    status: 'BOOKED',
                    conflictReason: 'Booked',
                    bookingSummary: {
                      bookingId: 'b1',
                      shiftName: 'Morning',
                      status: 'BOOKED',
                      studentName: 'Morning Holder',
                      startDate: '2026-12-01',
                      endDate: null,
                    },
                  },
                  {
                    shiftId: 'sh-aft',
                    shiftName: 'Afternoon',
                    shortLabel: 'A',
                    startTime: '12:00',
                    endTime: '18:00',
                    isOvernight: false,
                    status: 'AVAILABLE',
                    conflictReason: null,
                    bookingSummary: null,
                  },
                ],
                currentBookings: [],
                applicableFees: [],
                estimatedMonthlyFee: 600,
                recommendationScore: 120,
                recommendationReason: 'Best Shift Utilization',
              },
            ],
            shifts: [
              {
                id: 'sh-morn',
                name: 'Morning',
                shortLabel: 'M',
                startTime: '06:00',
                endTime: '12:00',
                isOvernight: false,
                isActive: true,
                sortOrder: 0,
              },
              {
                id: 'sh-aft',
                name: 'Afternoon',
                shortLabel: 'A',
                startTime: '12:00',
                endTime: '18:00',
                isOvernight: false,
                isActive: true,
                sortOrder: 1,
              },
            ],
            floors: [{ id: 'f1', name: 'Ground Floor', level: 0 }],
            students: [{ id: 'st1', fullName: 'Aman Verma', mobile: '9876543210' }],
            feeStructures: [
              {
                id: 'fee-aft',
                name: 'Afternoon Monthly',
                shiftId: 'sh-aft',
                seatId: null,
                durationType: 'MONTHLY',
                durationDays: null,
                baseAmount: 600,
                admissionFee: 0,
                securityDeposit: 0,
              },
            ],
            visualFloorPlan: {
              floorId: 'f1',
              floorName: 'Ground Floor',
              canvasWidth: 800,
              canvasHeight: 500,
              objects: [
                {
                  id: 'obj-12',
                  seatId: 'seat-12',
                  type: 'BOOKABLE_SEAT',
                  name: '12',
                  x: 100,
                  y: 100,
                  width: 50,
                  height: 50,
                  rotation: 0,
                },
              ],
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          seats: [],
          shifts: [],
          floors: [{ id: 'f1', name: 'Ground Floor', level: 0 }],
          students: [{ id: 'st1', fullName: 'Aman Verma', mobile: '9876543210' }],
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
          <SeatManagementPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Find Available Seat/i }));
    expect(await screen.findByText(/Recommended Available Seats/i)).toBeInTheDocument();
    expect((await screen.findAllByText(/Seat #12/i)).length).toBeGreaterThan(0);
    expect(screen.getByText(/Morning: Booked/i)).toBeInTheDocument();
    expect(screen.getByText(/Afternoon: Available/i)).toBeInTheDocument();

    // Switch to Visual Floor Plan Map
    fireEvent.click(screen.getByRole('button', { name: /Visual Floor Plan Map/i }));
    expect(await screen.findByRole('button', { name: /Seat #12 Available/i })).toBeInTheDocument();

    // Click Select & Book Seat -> opens pre-filled AssignBookingModal with Applicable Fee Estimate!
    const bookBtns = screen.getAllByRole('button', { name: /Select & Book Seat/i });
    fireEvent.click(bookBtns[0]!);
    expect(await screen.findByText(/Assign Seat #12 — Afternoon/i)).toBeInTheDocument();
    expect(screen.getByText(/Applicable Fee Estimate/i)).toBeInTheDocument();
    expect(screen.getByText(/Afternoon Monthly/i)).toBeInTheDocument();
  });
});
