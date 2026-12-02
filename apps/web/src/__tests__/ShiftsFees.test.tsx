import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ShiftsFeesPage } from '../pages/owner/ShiftsFeesPage';
import { useAuthStore } from '../store/authStore';

describe('Phase 8 Custom Shifts & Fees UI', () => {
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

  it('displays dynamic & overnight shifts, creates a new shift, and calculates fee quotes', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/owner/shifts') && init?.method === 'POST') {
        return {
          ok: true,
          json: async () => ({
            shift: {
              id: 'sh-night',
              tenantId: '22222222-2222-4222-8222-222222222222',
              name: 'Night Study',
              shortLabel: 'N',
              startTime: '22:00',
              endTime: '06:00',
              isOvernight: true,
              workingDays: [1, 2, 3, 4, 5, 6, 7],
              isActive: true,
              sortOrder: 1,
              activeBookingsCount: 0,
              totalBookingsCount: 0,
              feeStructuresCount: 0,
            },
          }),
        };
      }
      if (url.includes('/owner/shifts')) {
        return {
          ok: true,
          json: async () => ({
            shifts: [
              {
                id: 'sh-m',
                tenantId: '22222222-2222-4222-8222-222222222222',
                name: 'Morning',
                shortLabel: 'M',
                startTime: '06:00',
                endTime: '12:00',
                isOvernight: false,
                workingDays: [1, 2, 3, 4, 5, 6, 7],
                isActive: true,
                sortOrder: 0,
                activeBookingsCount: 2,
                totalBookingsCount: 2,
                feeStructuresCount: 1,
              },
            ],
          }),
        };
      }
      if (url.includes('/owner/fees')) {
        return {
          ok: true,
          json: async () => ({
            feeStructures: [
              {
                id: 'fee-1',
                tenantId: '22222222-2222-4222-8222-222222222222',
                name: 'Morning Monthly AC',
                shiftId: 'sh-m',
                seatId: null,
                durationType: 'MONTHLY',
                durationDays: null,
                baseAmount: 1500,
                admissionFee: 200,
                securityDeposit: 500,
                lateFeePerDay: 50,
                isActive: true,
                shift: { id: 'sh-m', name: 'Morning', shortLabel: 'M' },
                seat: null,
                admissionCount: 0,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({ seats: [], shifts: [], floors: [], students: [] }),
      };
    });

    vi.stubGlobal('fetch', fetchMock);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <ShiftsFeesPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Morning')).toBeInTheDocument();

    // Open Add Custom Shift modal and create an overnight shift
    fireEvent.click(screen.getByRole('button', { name: /add shift/i }));
    fireEvent.change(screen.getByLabelText(/shift name/i), {
      target: { value: 'Night Study' },
    });
    fireEvent.change(screen.getByLabelText(/short label/i), {
      target: { value: 'N' },
    });
    fireEvent.change(screen.getByLabelText(/start time/i), {
      target: { value: '22:00' },
    });
    fireEvent.change(screen.getByLabelText(/end time/i), {
      target: { value: '06:00' },
    });

    expect(screen.getByText(/overnight shift detected/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /create shift/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/owner/shifts'),
        expect.objectContaining({ method: 'POST' }),
      );
    });

    // Switch to Fee Structures tab and load plan into Fee Quote Calculator
    fireEvent.click(screen.getByRole('button', { name: /fee structures/i }));
    expect(await screen.findByText('Morning Monthly AC')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /quote/i }));
    // Base (1500) + Admission (200) + Deposit (500) = 2,200
    expect(screen.getByTestId('calc-net-total')).toHaveTextContent('₹2,200');

    // Add 2 late days (2 * 50 = 100) and ₹150 discount => 2,200 + 100 - 150 = ₹2,150
    fireEvent.change(screen.getByLabelText(/late days/i), {
      target: { value: '2' },
    });
    fireEvent.change(screen.getByLabelText(/^discount$/i), {
      target: { value: '150' },
    });
    expect(screen.getByTestId('calc-net-total')).toHaveTextContent('₹2,150');
  });
});
