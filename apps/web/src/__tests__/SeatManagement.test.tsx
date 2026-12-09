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
});
