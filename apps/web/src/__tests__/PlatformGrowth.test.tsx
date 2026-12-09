import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveSliderCtaLink } from '@/lib/sliderLinks';
import { SubscriptionReportsPage } from '../pages/owner/SubscriptionReportsPage';
import { WebsiteDomainsPage } from '../pages/owner/WebsiteDomainsPage';
import { SaasMarketingSitePage } from '../pages/public/SaasMarketingSitePage';
import { TenantPublicWebsitePage } from '../pages/public/TenantPublicWebsitePage';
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
    vi.unstubAllGlobals();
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
    expect(screen.queryByPlaceholderText('Image URL')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Photo URL')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /custom domains/i }));
    expect(await screen.findByText('apex.library.masterdesk.in')).toBeInTheDocument();
  });

  it('supports direct Hero Slider upload preview and multi-file Gallery upload without URLs', async () => {
    const NativeURL = globalThis.URL;
    class MockURL extends NativeURL {
      static override createObjectURL = vi.fn(() => 'blob:mock-preview');
      static override revokeObjectURL = vi.fn();
    }
    vi.stubGlobal('URL', MockURL);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/owner/website/media') && init?.method === 'POST') {
        return {
          ok: true,
          json: async () => ({
            imageUrl: '/api/v1/uploads/tenants/t1/gallery/slide.png',
          }),
        };
      }
      if (url.includes('/owner/website/sliders') && init?.method === 'POST') {
        return {
          ok: true,
          json: async () => ({
            slider: {
              id: 'sl-1',
              title: 'Quiet AC Cabins',
              subtitle: null,
              imageUrl: '/api/v1/uploads/tenants/t1/gallery/slide.png',
            },
          }),
        };
      }
      if (url.includes('/owner/website/gallery') && init?.method === 'POST') {
        return {
          ok: true,
          json: async () => ({
            item: {
              id: 'gal-1',
              title: 'Study Photo',
              imageUrl: '/api/v1/uploads/tenants/t1/gallery/gal.jpg',
            },
          }),
        };
      }
      return {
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
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <WebsiteDomainsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/Hero Sliders/i)).toBeInTheDocument();

    // Direct slider image selection & preview
    fireEvent.change(screen.getByLabelText(/Slider Headline/i), {
      target: { value: 'Quiet AC Cabins' },
    });
    const sliderFile = new File(['png-bytes'], 'hero.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText(/Upload slider image/i), {
      target: { files: [sliderFile] },
    });
    expect(screen.getByAltText('Quiet AC Cabins')).toHaveAttribute('src', 'blob:mock-preview');

    fireEvent.click(screen.getByRole('button', { name: /Save Hero Slide/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/owner/website/media'),
        expect.objectContaining({ method: 'POST' }),
      );
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/owner/website/sliders'),
        expect.objectContaining({ method: 'POST' }),
      );
    });

    // Multi-file Gallery upload
    const gFile1 = new File(['jpg1'], 'hall1.jpg', { type: 'image/jpeg' });
    const gFile2 = new File(['webp2'], 'hall2.webp', { type: 'image/webp' });
    fireEvent.change(screen.getByLabelText(/Upload gallery photos/i), {
      target: { files: [gFile1, gFile2] },
    });

    await waitFor(() => {
      const galleryPosts = fetchMock.mock.calls.filter(
        ([u, i]) =>
          String(u).includes('/owner/website/gallery') &&
          (i as RequestInit | undefined)?.method === 'POST',
      );
      expect(galleryPosts).toHaveLength(2);
    });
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

  it('renders TenantPublicWebsitePage without Owner Login in navbar while preserving dynamic content & preview badge', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          library: {
            id: 't1',
            name: 'Apex Study Library',
            subdomainSlug: 'apex',
            logoUrl: null,
            city: 'Jaipur',
            country: 'India',
            address: '123 Study Lane',
            contactNumber: '9876543210',
            email: 'hello@apex.com',
            currency: 'INR',
          },
          website: {
            templateKey: 'modern',
            primaryColor: '#2563eb',
            accentColor: '#1e293b',
            tagline: 'Quiet 24/7 reading space',
            aboutText: 'Dedicated cabins and high-speed Wi-Fi.',
            openingHours: '06:00 - 23:00',
            facilities: ['AC', 'Wi-Fi'],
            whatsappNumber: '919876543210',
          },
          sliders: [
            {
              id: 'sl1',
              title: 'Welcome to Apex Study Hall',
              subtitle: 'Reserve your quiet seat today',
              imageUrl: '/uploads/t1/slider1.jpg',
              ctaLabel: 'Explore Plans',
              ctaUrl: '#plans',
              sortOrder: 0,
            },
          ],
          announcements: [
            { id: 'an1', title: 'Exam Batch Open', body: 'New batch from Monday', badgeText: 'New' },
          ],
          offers: [],
          faqs: [{ id: 'f1', question: 'Is Wi-Fi free?', answer: 'Yes, 200 Mbps.' }],
          gallery: [{ id: 'g1', title: 'Reading Hall', imageUrl: '/uploads/t1/g1.jpg' }],
          testimonials: [],
          stats: {
            totalSeats: 60,
            totalShifts: 3,
            activeMembersCount: 45,
            openSlotsAcrossShifts: 35,
          },
          pricing: [
            { id: 'p1', name: 'Morning Plan', shiftName: 'Morning', baseAmount: 900, admissionFee: 100 },
          ],
          seatAvailability: [
            { shiftId: 'sh1', name: 'Morning', startTime: '06:00', endTime: '12:00', totalSeats: 60, availableSeats: 15 },
          ],
          sections: [],
        }),
      })),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/site/apex?preview=true']}>
          <TenantPublicWebsitePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Welcome to Apex Study Hall')).toBeInTheDocument();
    expect(screen.getByText('Owner Preview Mode')).toBeInTheDocument();
    expect(screen.getByText('Book a Seat on WhatsApp')).toBeInTheDocument();
    expect(screen.getByText('Notice Board & Announcements')).toBeInTheDocument();
    expect(screen.queryByText(/Owner Login/i)).not.toBeInTheDocument();

    // Verify wide global container class and 50/50 hero split
    const main = screen.getByRole('main');
    expect(main.className).toContain('max-w-[1680px]');
    expect(main.className).toContain('xl:px-8');

    // Open mobile navigation menu and verify Owner Login is absent there too
    fireEvent.click(screen.getByRole('button', { name: /toggle navigation menu/i }));
    expect(screen.getByRole('navigation', { name: /mobile library navigation/i })).toBeInTheDocument();
    expect(screen.queryByText(/Owner Login/i)).not.toBeInTheDocument();
  });

  it('supports uploading, previewing, removing, and dynamically applying custom Website Favicon', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/owner/website/favicon')) {
        return {
          ok: true,
          json: async () => ({
            faviconUrl: '/api/v1/uploads/tenants/t1/favicon/fav-1.png',
            mime: 'image/png',
            sizeBytes: 256,
          }),
        };
      }
      if (url.includes('/owner/website/settings') && init?.method === 'PATCH') {
        return {
          ok: true,
          json: async () => ({ setting: { id: 'w1', faviconUrl: '/api/v1/uploads/tenants/t1/favicon/fav-1.png' } }),
        };
      }
      if (url.includes('/public/site')) {
        return {
          ok: true,
          json: async () => ({
            library: {
              id: 't1',
              name: 'Apex Study Library',
              subdomainSlug: 'apex',
              logoUrl: null,
              city: 'Jaipur',
              country: 'India',
              address: null,
              contactNumber: null,
              email: null,
              currency: 'INR',
            },
            website: {
              templateKey: 'modern',
              primaryColor: '#0b3954',
              accentColor: '#ff8427',
              tagline: null,
              aboutText: null,
              facilities: [],
              openingHours: null,
              googleMapsUrl: null,
              whatsappNumber: null,
              seoTitle: 'Apex Study',
              seoDescription: null,
              faviconUrl: '/api/v1/uploads/tenants/t1/favicon/fav-1.png',
              updatedAt: '2026-12-10T00:00:00.000Z',
              isPublished: true,
            },
            sections: [],
            sliders: [],
            offers: [],
            faqs: [],
            gallery: [],
            testimonials: [],
            pricing: [],
            seatAvailability: [],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          setting: {
            id: 'w1',
            templateKey: 'modern',
            primaryColor: '#0b3954',
            accentColor: '#ff8427',
            tagline: 'Quiet study',
            aboutText: '',
            facilities: [],
            openingHours: '',
            googleMapsUrl: '',
            whatsappNumber: '',
            seoTitle: 'Apex Study',
            seoDescription: '',
            socialImageUrl: '',
            faviconUrl: null,
            isPublished: true,
          },
          sections: [],
          sliders: [],
          offers: [],
          faqs: [],
          gallery: [],
          testimonials: [],
          announcements: [],
          tenantDomains: [],
          customDomains: [],
          mainDomain: 'library.masterdesk.in',
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    // Mock XMLHttpRequest used by uploadFormDataWithProgress
    class MockXhr {
      status = 201;
      responseText = JSON.stringify({
        faviconUrl: '/api/v1/uploads/tenants/t1/favicon/fav-1.png',
        mime: 'image/png',
        sizeBytes: 256,
      });
      upload: { onprogress: ((ev: any) => void) | null } = { onprogress: null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      open() {}
      setRequestHeader() {}
      send() {
        this.onload?.();
      }
    }
    vi.stubGlobal('XMLHttpRequest', MockXhr as any);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/site/apex']}>
          <WebsiteDomainsPage />
          <TenantPublicWebsitePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Website Favicon')).toBeInTheDocument();
    expect(screen.getByText(/512 × 512 px/i)).toBeInTheDocument();

    // Public site sets versioned custom favicon link in document.head
    await waitFor(() => {
      const iconLink = document.head.querySelector<HTMLLinkElement>('link[rel="icon"]');
      expect(iconLink?.href).toContain('/api/v1/uploads/tenants/t1/favicon/fav-1.png?v=');
    });

    // Upload a new favicon from Website Builder
    const favInput = screen.getByLabelText(/upload website favicon/i);
    const pngFile = new File(['png-bytes'], 'my-fav.png', { type: 'image/png' });
    fireEvent.change(favInput, { target: { files: [pngFile] } });

    expect(await screen.findByText(/favicon uploaded/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /remove favicon/i })).toBeInTheDocument();

    unmount();
    // Cleanup resets to default app favicon
    const resetIcon = document.head.querySelector<HTMLLinkElement>('link[rel="icon"]');
    expect(resetIcon?.getAttribute('href')).toBe('/favicon.svg');
  });

  it('applies dynamic Website Builder theme colors, facilities grid, pricing CTA, and gallery lightbox', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          library: {
            id: 't2',
            name: 'Horizon Reading Room',
            subdomainSlug: 'horizon',
            logoUrl: null,
            city: 'Pune',
            country: 'India',
            address: '45 FC Road',
            contactNumber: '9988776655',
            email: 'care@horizon.in',
            currency: 'INR',
          },
          website: {
            templateKey: 'classic',
            primaryColor: '#0b3954',
            accentColor: '#ff8427',
            tagline: 'Focused silence & smart comfort',
            aboutText: 'Ergonomic study desks and ultra-fast WiFi.',
            openingHours: '06:00 - 23:00',
            facilities: ['AC Hall', 'High-Speed WiFi', 'Personal Locker'],
            whatsappNumber: '919988776655',
            isPublished: true,
          },
          sliders: [],
          announcements: [],
          offers: [{ id: 'o1', title: 'Early Bird 15% Off', description: 'Limited seats', badgeText: 'Save 15%' }],
          faqs: [{ id: 'f1', question: 'Are lockers included?', answer: 'Available on Full Day plans.' }],
          gallery: [{ id: 'g1', title: 'Main AC Hall', imageUrl: '/uploads/t2/hall.jpg' }],
          testimonials: [{ id: 'tm1', author: 'Aarav', role: 'UPSC Aspirant', quote: 'Very peaceful.', rating: 5 }],
          stats: {
            totalSeats: 120,
            totalShifts: 4,
            activeMembersCount: 95,
            openSlotsAcrossShifts: 40,
          },
          pricing: [
            {
              id: 'pr1',
              name: 'Full Day Pass',
              durationType: 'MONTHLY',
              baseAmount: 1800,
              admissionFee: 200,
              securityDeposit: 500,
              shiftName: 'Full Day',
            },
          ],
          seatAvailability: [
            {
              shiftId: 's1',
              name: 'Full Day',
              shortLabel: 'F',
              startTime: '06:00',
              endTime: '23:00',
              totalSeats: 120,
              availableSeats: 18,
            },
          ],
          sections: [],
        }),
      })),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/site/horizon']}>
          <TenantPublicWebsitePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Horizon Reading Room', level: 1 })).toBeInTheDocument();
    const themedRoot = container.firstElementChild as HTMLElement;
    expect(themedRoot.style.getPropertyValue('--tenant-primary')).toBe('#0b3954');
    expect(themedRoot.style.getPropertyValue('--tenant-accent')).toBe('#ff8427');

    // Dynamic facilities, offers, testimonials, pricing, and gallery lightbox
    expect(screen.getByText('High-Speed WiFi')).toBeInTheDocument();
    expect(screen.getByText('Early Bird 15% Off')).toBeInTheDocument();
    expect(screen.getByText(/Very peaceful/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Choose Plan/i })).toBeInTheDocument();

    fireEvent.click(screen.getByAltText('Main AC Hall'));
    expect(screen.getByRole('button', { name: /Close image preview/i })).toBeInTheDocument();
  });

  it('resolves all Hero Slider Button Link types accurately, switches multi-slide CTAs, and ignores broken template expressions', async () => {
    expect(
      resolveSliderCtaLink('#contact', {
        origin: 'https://test5.library.masterdesk.in',
        pathname: '/',
        subdomainSlug: 'test5',
      }),
    ).toEqual({ kind: 'hash', sectionId: 'contact', href: '#contact' });

    expect(
      resolveSliderCtaLink('#fees', {
        origin: 'https://test5.library.masterdesk.in',
        pathname: '/',
        subdomainSlug: 'test5',
      }),
    ).toEqual({ kind: 'hash', sectionId: 'plans', href: '#plans' });

    expect(
      resolveSliderCtaLink('#seats', {
        origin: 'https://test5.library.masterdesk.in',
        pathname: '/',
        subdomainSlug: 'test5',
      }),
    ).toEqual({ kind: 'hash', sectionId: 'availability', href: '#availability' });

    expect(
      resolveSliderCtaLink('https://test5.library.masterdesk.in/#contact', {
        origin: 'https://test5.library.masterdesk.in',
        pathname: '/',
        subdomainSlug: 'test5',
      }),
    ).toEqual({ kind: 'hash', sectionId: 'contact', href: '#contact' });

    expect(
      resolveSliderCtaLink('/site/test5', {
        origin: 'https://library.masterdesk.in',
        pathname: '/site/test5',
        subdomainSlug: 'test5',
      }),
    ).toEqual({ kind: 'internal', to: '/site/test5', href: '/site/test5' });

    expect(
      resolveSliderCtaLink('https://google.com', {
        origin: 'https://test5.library.masterdesk.in',
        pathname: '/',
        subdomainSlug: 'test5',
      }),
    ).toEqual({ kind: 'external', href: 'https://google.com/' });

    expect(resolveSliderCtaLink('{slides[2].link}')).toEqual({ kind: 'invalid' });
    expect(resolveSliderCtaLink('%7Bslides[2].link%7D')).toEqual({ kind: 'invalid' });

    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          library: {
            id: 't5',
            name: 'Test 5 Library',
            subdomainSlug: 'test5',
            logoUrl: null,
            city: 'Delhi',
            country: 'India',
            address: 'Connaught Place',
            contactNumber: '9876543210',
            email: 'hi@test5.in',
            currency: 'INR',
          },
          website: {
            templateKey: 'modern',
            primaryColor: '#0b3954',
            accentColor: '#ff8427',
            isPublished: true,
            facilities: ['WiFi'],
          },
          sliders: [
            {
              id: 's1',
              title: 'Slide One',
              subtitle: 'Reach out anytime',
              imageUrl: '/uploads/s1.jpg',
              ctaLabel: 'Contact Us Today',
              ctaUrl: 'https://test5.library.masterdesk.in/#contact',
            },
            {
              id: 's2',
              title: 'Slide Two',
              subtitle: 'See seat plans',
              imageUrl: '/uploads/s2.jpg',
              ctaLabel: 'View Fee Plans',
              ctaUrl: '#fees',
            },
            {
              id: 's3',
              title: 'Slide Three',
              subtitle: 'Partner portal',
              imageUrl: '/uploads/s3.jpg',
              ctaLabel: 'Visit Google',
              ctaUrl: 'https://google.com',
            },
            {
              id: 's4',
              title: 'Slide Four',
              subtitle: 'Legacy corrupted placeholder',
              imageUrl: '/uploads/s4.jpg',
              ctaLabel: 'Broken Placeholder',
              ctaUrl: '{slides[2].link}',
            },
          ],
          announcements: [],
          offers: [],
          faqs: [],
          gallery: [],
          testimonials: [],
          stats: { totalSeats: 50, totalShifts: 2, activeMembersCount: 20, openSlotsAcrossShifts: 30 },
          pricing: [
            { id: 'p1', name: 'Monthly Pass', durationType: 'MONTHLY', baseAmount: 1000, admissionFee: 0, securityDeposit: 0, shiftName: 'Morning' },
          ],
          seatAvailability: [
            { shiftId: 'sh1', name: 'Morning', shortLabel: 'M', startTime: '06:00', endTime: '12:00', totalSeats: 50, availableSeats: 15 },
          ],
          sections: [],
        }),
      })),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/site/test5?preview=true']}>
          <TenantPublicWebsitePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const slide1Link = await screen.findByRole('link', { name: /Contact Us Today/i });
    expect(slide1Link).toHaveAttribute('href', '#contact');
    expect(slide1Link).not.toHaveAttribute('target', '_blank');
    fireEvent.click(slide1Link);
    expect(scrollSpy).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Next slide/i }));
    const slide2Link = screen.getByRole('link', { name: /View Fee Plans/i });
    expect(slide2Link).toHaveAttribute('href', '#plans');

    fireEvent.click(screen.getByRole('button', { name: /Next slide/i }));
    const slide3Link = screen.getByRole('link', { name: /Visit Google/i });
    expect(slide3Link).toHaveAttribute('href', 'https://google.com/');
    expect(slide3Link).toHaveAttribute('target', '_blank');

    fireEvent.click(screen.getByRole('button', { name: /Next slide/i }));
    expect(screen.getByText('Slide Four')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Broken Placeholder/i })).not.toBeInTheDocument();
  });
});
