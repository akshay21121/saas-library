import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminShellPage } from '../pages/AdminShellPage';
import { useAuthStore } from '../store/authStore';

describe('Phase 4 Supreme Admin Dashboard UI', () => {
  beforeEach(() => {
    useAuthStore.setState({
      accessToken: 'admin-jwt',
      isBootstrapping: false,
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'admin@library.masterdesk.in',
        name: 'Supreme Admin',
        role: 'SUPREME_ADMIN',
        tenantId: null,
        tenantName: null,
        subdomainSlug: null,
        inspection: null,
      },
    });
    vi.restoreAllMocks();
  });

  it('loads libraries, creates a new library, and displays non-silent email failure with resend option', async () => {
    const planId = '33333333-3333-4333-8333-333333333333';
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/admin/overview')) {
        return {
          ok: true,
          json: async () => ({
            totalLibraries: 0,
            activeLibraries: 0,
            trialLibraries: 0,
            suspendedLibraries: 0,
            estimatedMrr: 0,
            failedEmails: 0,
            recentLibraries: [],
          }),
        };
      }
      if (url.includes('/admin/plans')) {
        return {
          ok: true,
          json: async () => ({
            plans: [
              {
                id: planId,
                name: 'Growth',
                slug: 'growth',
                description: null,
                monthlyPrice: '1999.00',
                yearlyPrice: '19990.00',
                currency: 'INR',
                maxSeats: 250,
                maxFloors: 4,
              },
            ],
          }),
        };
      }
      if (url.includes('/admin/libraries') && init?.method === 'POST') {
        return {
          ok: true,
          json: async () => ({
            library: {
              id: '44444444-4444-4444-8444-444444444444',
              name: 'Apex Study Library',
              subdomainSlug: 'apex-study-library',
              domainHostname: 'apex-study-library.library.masterdesk.in',
              ownerEmail: 'rahul@apex.com',
              status: 'TRIAL',
            },
            emailDelivery: {
              logId: 'log-1',
              status: 'FAILED',
              errorMessage: 'SMTP is not configured',
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({ items: [], total: 0 }),
      };
    });

    vi.stubGlobal('fetch', fetchMock);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AdminShellPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('No libraries found')).toBeInTheDocument();

    const createButtons = screen.getAllByRole('button', { name: /create library/i });
    fireEvent.click(createButtons[0]!);

    expect(await screen.findByText('Create New Library Tenant')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/library name/i), {
      target: { value: 'Apex Study Library' },
    });
    fireEvent.change(screen.getByLabelText(/owner name/i), {
      target: { value: 'Rahul Sharma' },
    });
    fireEvent.change(screen.getByLabelText(/owner email/i), {
      target: { value: 'rahul@apex.com' },
    });
    fireEvent.change(screen.getByLabelText(/owner mobile/i), {
      target: { value: '9876543210' },
    });

    const modeSelect = screen.getByLabelText(/WhatsApp Fee Reminder Mode/i);
    expect(modeSelect).toHaveValue('MANUAL');
    fireEvent.change(modeSelect, { target: { value: 'AUTOMATIC' } });
    expect(screen.getByText(/Automatic Reminder Schedule/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /create library & send invite/i }));

    await waitFor(() => {
      expect(screen.getByText(/welcome email failed/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /resend invitation/i })).toBeInTheDocument();
    });
  });
});
