import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OwnerShellPage } from '../pages/OwnerShellPage';
import { useAuthStore } from '../store/authStore';

describe('Phase 5 Library Owner Dashboard UI', () => {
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

  it('renders live owner overview metrics and navigates to Branding & Profile to save settings', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/owner/overview')) {
        return {
          ok: true,
          json: async () => ({
            library: {
              id: '22222222-2222-4222-8222-222222222222',
              name: 'Apex Study Library',
              subdomainSlug: 'apex',
              domainHostname: 'apex.library.masterdesk.in',
              status: 'ACTIVE',
              currency: 'INR',
              logoUrl: null,
            },
            subscription: {
              planName: 'Growth',
              status: 'ACTIVE',
              trialEndsAt: null,
              maxSeats: 250,
              maxFloors: 4,
            },
            metrics: {
              totalSeats: 20,
              activeSeats: 20,
              activeShifts: 3,
              activeBookings: 30,
              occupancyPercent: 50,
              activeStudents: 25,
              monthlyCollections: 25000,
              pendingInvoicesCount: 2,
              pendingAmount: 3000,
              monthlyExpenses: 4000,
              unreadNotifications: 1,
            },
            setupChecklist: {
              brandingConfigured: false,
              shiftsConfigured: true,
              floorPlanDesigned: false,
              seatsCreated: true,
              websitePublished: false,
            },
            theme: {
              primaryColor: '#0B3954',
              accentColor: '#FF8427',
            },
            analytics: {
              occupancyTrend: {
                daily: [
                  { label: 'Mon', occupied: 20, capacity: 60, rate: 33 },
                  { label: 'Tue', occupied: 30, capacity: 60, rate: 50 },
                ],
                weekly: [{ label: 'This Wk', occupied: 30, capacity: 60, rate: 50 }],
                monthly: [{ label: 'Dec', occupied: 30, capacity: 60, rate: 50 }],
              },
              monthlyRevenue: [
                { key: '2026-11', label: 'Nov', collected: 18000, expenses: 3000 },
                { key: '2026-12', label: 'Dec', collected: 25000, expenses: 4000 },
              ],
              shiftOccupancy: [
                { shiftId: 'sh1', shiftName: 'Morning', shortLabel: 'M', bookedCount: 18, capacity: 20, occupancyPercent: 90 },
                { shiftId: 'sh2', shiftName: 'Evening', shortLabel: 'E', bookedCount: 12, capacity: 20, occupancyPercent: 60 },
              ],
              paymentStatus: {
                paidCount: 10,
                pendingCount: 2,
                overdueCount: 1,
                paidAmount: 25000,
                pendingAmount: 2000,
                overdueAmount: 1000,
              },
            },
            recentBookings: [
              {
                id: 'bk1',
                studentName: 'Aman Verma',
                seatNumber: 4,
                shiftName: 'Morning',
                shortLabel: 'M',
                status: 'BOOKED',
                startDate: '2026-12-01',
              },
            ],
            recentPayments: [],
            recentAdmissions: [],
          }),
        };
      }
      if (url.includes('/owner/settings') && init?.method === 'PATCH') {
        return {
          ok: true,
          json: async () => ({
            setting: {
              id: 's1',
              tenantId: '22222222-2222-4222-8222-222222222222',
              libraryDisplayName: 'Apex Elite Library',
              logoUrl: null,
              signatureUrl: null,
              stampUrl: null,
              address: 'Pune',
              contactNumber: '9999999999',
              email: 'hello@apex.com',
              gstin: '27AAAA',
              receiptHeader: null,
              receiptFooter: null,
              currency: 'INR',
              timezone: 'Asia/Kolkata',
              directoryListed: true,
              adminDirectoryAllow: true,
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          setting: {
            id: 's1',
            tenantId: '22222222-2222-4222-8222-222222222222',
            libraryDisplayName: 'Apex Study Library',
            logoUrl: null,
            signatureUrl: null,
            stampUrl: null,
            address: 'Pune',
            contactNumber: '9999999999',
            email: 'hello@apex.com',
            gstin: '',
            receiptHeader: '',
            receiptFooter: '',
            currency: 'INR',
            timezone: 'Asia/Kolkata',
            directoryListed: false,
            adminDirectoryAllow: true,
          },
          domains: [],
          customDomains: [],
        }),
      };
    });

    vi.stubGlobal('fetch', fetchMock);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/owner']}>
          <Routes>
            <Route path="/owner/*" element={<OwnerShellPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('30 / 20')).toBeInTheDocument();
    expect(screen.getByText('No fee payments recorded yet.')).toBeInTheDocument();
    expect(screen.getByText('Seat Occupancy Trend')).toBeInTheDocument();
    expect(screen.getByText('Monthly Fee Collections')).toBeInTheDocument();
    expect(screen.getByText('Shift-Wise Occupancy')).toBeInTheDocument();
    expect(screen.getByText('Invoice & Payment Status')).toBeInTheDocument();
    expect(screen.getByText('2 / 5 (40%)')).toBeInTheDocument();
    expect(screen.getByText('Aman Verma')).toBeInTheDocument();

    // Verify dynamic tenant theme CSS variables derived from Website Builder colors
    const shell = screen.getByRole('main').closest('[style]');
    expect(shell).toHaveStyle({ '--tenant-primary': '#0b3954', '--tenant-accent': '#ff8427' });

    // Switch Seat Occupancy Trend filter to Week / Month
    fireEvent.click(screen.getByRole('button', { name: 'Week' }));
    expect(screen.getByText('This Wk')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: /branding & profile/i }));

    expect(await screen.findByText('Library Profile, GSTIN & Receipt Settings')).toBeInTheDocument();

    const nameInput = screen.getByLabelText(/library display name/i);
    fireEvent.change(nameInput, { target: { value: 'Apex Elite Library' } });
    fireEvent.click(screen.getByRole('button', { name: /save branding & settings/i }));

    await waitFor(() => {
      expect(screen.getByText(/library branding and profile settings saved/i)).toBeInTheDocument();
    });

    // Verify independent scroll shell structure and collapsible mobile sidebar toggle
    const sidebar = screen.getByLabelText(/owner sidebar navigation/i);
    const main = screen.getByRole('main');
    expect(sidebar.className).toContain('lg:overflow-y-auto');
    expect(main.className).toContain('lg:overflow-y-auto');

    const toggleBtn = screen.getByRole('button', { name: /toggle sidebar navigation/i });
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
  });
});
