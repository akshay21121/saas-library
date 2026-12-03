import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SubscriptionReportsPage } from '../pages/owner/SubscriptionReportsPage';
import { WebsiteDomainsPage } from '../pages/owner/WebsiteDomainsPage';
import { SaasMarketingSitePage } from '../pages/public/SaasMarketingSitePage';
import { useAuthStore } from '../store/authStore';

describe('Phases 11-14 Website Builder, SaaS Site, Directory & Reports UI', () => {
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

  it('renders Website Builder & Custom Domains tab cleanly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          setting: {
            id: 'ws-1',
            templateKey: 'modern',
            primaryColor: '#2563eb',
            accentColor: '#0f172a',
            tagline: 'Quiet Hall',
            aboutText: null,
            facilities: ['WiFi'],
            openingHours: null,
            googleMapsUrl: null,
            whatsappNumber: null,
            seoTitle: null,
            seoDescription: null,
            isPublished: true,
          },
          sections: [],
          sliders: [],
          offers: [],
          faqs: [],
          gallery: [],
          testimonials: [],
          tenantDomains: [{ id: 'td1', hostname: 'apex.library.masterdesk.in', isPrimary: true }],
          customDomains: [],
          mainDomain: 'library.masterdesk.in',
        }),
      })),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <WebsiteDomainsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByDisplayValue('Quiet Hall')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /custom domains/i }));
    expect(await screen.findByText('apex.library.masterdesk.in')).toBeInTheDocument();
  });

  it('renders Owner Reports & Plan Switcher and Public SaaS Demo Enquiry form', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/public/enquiries') && init?.method === 'POST') {
        return { ok: true, json: async () => ({ enquiry: { id: 'e1' } }) };
      }
      if (url.includes('/public/directory')) {
        return {
          ok: true,
          json: async () => ({
            libraries: [
              {
                id: 't1',
                name: 'Apex Study Library',
                subdomainSlug: 'apex',
                city: 'Jaipur',
                country: 'India',
                seatCount: 80,
                facilities: ['AC'],
                tagline: 'Best silent room',
                websiteUrl: 'https://apex.library.masterdesk.in',
              },
            ],
          }),
        };
      }
      if (url.includes('/public/saas/home')) {
        return { ok: true, json: async () => ({ pages: [], posts: [], plans: [] }) };
      }
      return {
        ok: true,
        json: async () => ({
          month: '2026-12',
          subscription: {
            id: 'sub1',
            planId: 'p1',
            planName: 'Growth',
            status: 'ACTIVE',
            billingCycle: 'MONTHLY',
            amount: 1999,
            maxSeats: 250,
            maxFloors: 4,
            customDomain: true,
            whatsappApi: true,
          },
          usage: { seatsUsed: 42, floorsUsed: 1 },
          availablePlans: [],
          reports: {
            totalCollections: 25000,
            totalExpenses: 5000,
            netSurplus: 20000,
            pendingDues: 2000,
            pendingInvoicesCount: 2,
            attendanceRate: 90,
            occupancyByShift: [],
          },
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <SubscriptionReportsPage />
          <SaasMarketingSitePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/Current Plan: Growth/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /libraries directory/i }));
    expect(await screen.findByText('Apex Study Library')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /book a demo/i }));
    fireEvent.change(screen.getByLabelText(/owner name/i), { target: { value: 'Rohan' } });
    fireEvent.change(screen.getByLabelText(/library name/i), { target: { value: 'Rohan Study' } });
    fireEvent.change(screen.getByLabelText(/mobile number/i), { target: { value: '9876543210' } });
    fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: 'rohan@test.com' } });
    fireEvent.change(screen.getByLabelText(/city/i), { target: { value: 'Delhi' } });
    fireEvent.click(screen.getByRole('button', { name: /request demo/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/public/enquiries'),
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });
});
