import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OwnerShellPage } from '../pages/OwnerShellPage';
import { useAuthStore } from '../store/authStore';

describe('WhatsApp Broadcast & Shift-Wise Announcements UI', () => {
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

  it('shows WhatsApp Broadcast in Owner sidebar & Send Announcement on Dashboard, handles shift targeting, preview/confirm, Manual wa.me links, Drafts & History', async () => {
    const shiftMorning = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
    const shiftNight = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
    const bcId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
    const recId = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
    let createdBroadcast: any = null;
    let savedDraft: any = null;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url.includes('/owner/overview')) {
        return {
          ok: true,
          json: async () => ({
            library: { id: 't1', name: 'Apex Study Library', currency: 'INR', logoUrl: null },
            subscription: { status: 'ACTIVE', planName: 'Starter', endsAt: '2027-01-01' },
            metrics: {
              activeSeats: 40,
              activeShifts: 2,
              activeBookings: 20,
              occupancyPercent: 25,
              activeStudents: 15,
              monthlyCollections: 20000,
              monthlyExpenses: 5000,
              pendingInvoicesCount: 2,
              pendingAmount: 1000,
              unreadNotifications: 0,
            },
            setupChecklist: {
              brandingConfigured: true,
              shiftsConfigured: true,
              floorPlanDesigned: true,
              seatsCreated: true,
              websitePublished: true,
            },
            theme: { primaryColor: '#0B3954', accentColor: '#FF8427' },
            analytics: {
              occupancyTrend: { daily: [], weekly: [], monthly: [] },
              monthlyRevenue: [],
              shiftOccupancy: [],
              paymentStatus: { paidCount: 5, pendingCount: 2, overdueCount: 0, paidAmount: 20000, pendingAmount: 1000, overdueAmount: 0 },
            },
            recentPayments: [],
            recentAdmissions: [],
            recentBookings: [],
          }),
        };
      }

      if (url.includes('/owner/notifications')) {
        return { ok: true, json: async () => ({ notifications: [], unreadCount: 0, subscriptionAlert: null }) };
      }

      if (url.includes('/owner/broadcasts/workspace')) {
        return {
          ok: true,
          json: async () => ({
            shifts: [
              { id: shiftMorning, name: 'Morning', shortLabel: 'M', startTime: '06:00', endTime: '12:00', isOvernight: false, isActive: true },
              { id: shiftNight, name: 'Night Study', shortLabel: 'N', startTime: '22:00', endTime: '05:00', isOvernight: true, isActive: true },
            ],
            whatsappMode: 'MANUAL',
            automaticBroadcastAuthorized: false,
            broadcastTemplateName: 'library_announcement',
            broadcastTemplateApproved: false,
            broadcastAutoEnabled: false,
            libraryName: 'Apex Study Library',
            libraryContact: '+91 9988776655',
            websitePublished: true,
            activeStudentsSummary: { totalMatched: 10, eligibleCount: 8, excludedCount: 2 },
          }),
        };
      }

      if (url.includes('/owner/broadcasts/preview') && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}'));
        const isMultiShift = body.audienceMode === 'SELECTED_SHIFTS';
        return {
          ok: true,
          json: async () => ({
            audienceMode: body.audienceMode,
            targetShiftIds: body.targetShiftIds ?? [],
            targetAudienceLabel: isMultiShift ? 'Morning (M), Night Study (N)' : 'All Active Students',
            whatsappMode: 'MANUAL',
            automaticBroadcastAuthorized: false,
            libraryName: 'Apex Study Library',
            libraryContact: '+91 9988776655',
            totalMatched: isMultiShift ? 3 : 10,
            eligibleCount: isMultiShift ? 2 : 8,
            excludedCount: isMultiShift ? 1 : 2,
            exclusionBreakdown: {
              INACTIVE_STUDENT: 0,
              INACTIVE_ADMISSION: 0,
              EXPIRED_MEMBERSHIP: 1,
              INVALID_PHONE: 0,
              OPTED_OUT: isMultiShift ? 0 : 1,
            },
            eligibleRecipients: [],
            excludedRecipients: [],
          }),
        };
      }

      if (url.includes('/owner/broadcasts/drafts') && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}'));
        savedDraft = {
          id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
          createdByName: 'Apex Owner',
          title: body.title,
          message: body.message,
          audienceMode: body.audienceMode,
          targetShiftIds: body.targetShiftIds ?? [],
          targetAudienceLabel: 'All Active Students',
          whatsappMode: 'MANUAL',
          status: 'DRAFT',
          totalMatched: 10,
          eligibleCount: 8,
          excludedCount: 2,
          sentCount: 0,
          deliveredCount: 0,
          readCount: 0,
          failedCount: 0,
          manualOpenedCount: 0,
          publishToWebsite: Boolean(body.publishToWebsite),
          websiteAnnouncementId: null,
          createdAt: '2026-12-13T10:00:00.000Z',
          updatedAt: '2026-12-13T10:00:00.000Z',
        };
        return { ok: true, json: async () => ({ broadcast: savedDraft }) };
      }

      if (url.includes('/owner/broadcasts/send') && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}'));
        createdBroadcast = {
          id: bcId,
          createdByName: 'Apex Owner',
          title: body.title,
          message: body.message,
          audienceMode: body.audienceMode,
          targetShiftIds: body.targetShiftIds ?? [],
          targetAudienceLabel: 'Morning (M), Night Study (N)',
          whatsappMode: 'MANUAL',
          status: 'PENDING',
          totalMatched: 3,
          eligibleCount: 1,
          excludedCount: 2,
          sentCount: 0,
          deliveredCount: 0,
          readCount: 0,
          failedCount: 0,
          manualOpenedCount: 0,
          publishToWebsite: Boolean(body.publishToWebsite),
          websiteAnnouncementId: body.publishToWebsite ? 'web-ann-1' : null,
          createdAt: '2026-12-13T10:05:00.000Z',
          updatedAt: '2026-12-13T10:05:00.000Z',
          recipients: [
            {
              id: recId,
              studentId: 'st-1',
              studentName: 'Aarav Verma',
              studentMobile: '9876543210',
              shiftSummary: 'Morning, Night Study',
              renderedMessage: 'Hello Aarav Verma, Maintenance tomorrow at Apex Study Library.',
              status: 'PENDING',
              wamid: null,
              attempts: 0,
              errorMessage: null,
              openedAt: null,
              sentAt: null,
              deliveredAt: null,
              readAt: null,
            },
          ],
        };
        savedDraft = null;
        return { ok: true, json: async () => ({ broadcast: createdBroadcast, idempotent: false }) };
      }

      if (url.includes('/manual-opened') && method === 'POST') {
        createdBroadcast = {
          ...createdBroadcast,
          status: 'COMPLETED',
          manualOpenedCount: 1,
          recipients: [{ ...createdBroadcast.recipients[0], status: 'MANUALLY_OPENED', openedAt: '2026-12-13T10:06:00.000Z' }],
        };
        return {
          ok: true,
          json: async () => ({ recipient: createdBroadcast.recipients[0], broadcast: createdBroadcast }),
        };
      }

      if (url.includes('/owner/broadcasts') && method === 'GET') {
        const list = [createdBroadcast, savedDraft].filter(Boolean);
        return { ok: true, json: async () => ({ broadcasts: list }) };
      }

      return { ok: true, json: async () => ({}) };
    });

    vi.stubGlobal('fetch', fetchMock);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/owner']}>
          <Routes>
            <Route path="/owner/*" element={<OwnerShellPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    // 1. Dashboard Quick Action "Send Announcement" & Sidebar "WhatsApp Broadcast" exist
    expect(await screen.findByText('Send Announcement')).toBeInTheDocument();
    const broadcastMenuLink = screen.getByRole('link', { name: 'WhatsApp Broadcast' });
    expect(broadcastMenuLink).toHaveAttribute('href', '/owner/broadcast');

    // Navigate via Send Announcement quick action
    fireEvent.click(screen.getByRole('link', { name: /Send Announcement/i }));
    expect(await screen.findByText(/WhatsApp Broadcast & Announcements/i)).toBeInTheDocument();

    // 2. Verify strictly 3 tabs
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent?.replace(/\(\d+\)/g, '').trim())).toEqual([
      'Create Broadcast',
      'Broadcast History',
      'Saved Drafts',
    ]);

    // 3. Save a Draft & view it in Saved Drafts
    fireEvent.click(screen.getByRole('button', { name: /Save Draft/i }));
    await waitFor(() => expect(screen.getByText(/Draft "Emergency Library Closure" saved/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('tab', { name: /Saved Drafts/i }));
    expect(await screen.findByText('Emergency Library Closure')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Edit Draft/i }));

    // 4. Target Morning + Overnight Night Shift + Hindi/English message + Website Announcement checkbox
    fireEvent.click(screen.getByRole('button', { name: /Select Specific Shifts/i }));
    fireEvent.click(await screen.findByLabelText(/Morning \(M\)/i));
    fireEvent.click(screen.getByLabelText(/Night Study \(N\)/i));

    fireEvent.change(screen.getByLabelText(/Announcement Title/i), {
      target: { value: 'Maintenance Notice' },
    });
    fireEvent.change(screen.getByLabelText(/Announcement Message/i), {
      target: { value: 'Hello {{student_name}}, Maintenance tomorrow at {{library_name}}.' },
    });
    expect(screen.getByLabelText('Broadcast message live preview').textContent).toContain(
      'Hello Rahul Sharma, Maintenance tomorrow at Apex Study Library.',
    );

    fireEvent.click(screen.getByLabelText(/Also Publish on Website/i));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Review & Send Broadcast \(2\)/i })).toBeEnabled(),
    );

    // 5. Preview & Confirmation modal
    fireEvent.click(screen.getByRole('button', { name: /Review & Send Broadcast/i }));
    expect(await screen.findByRole('dialog', { name: /Confirm WhatsApp Broadcast/i })).toBeInTheDocument();
    expect(screen.getByText(/Yes — Also Publish on Website/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Prepare WhatsApp Links/i }));

    // 6. Manual Mode queue opens wa.me link & tracks Manually Opened (never Delivered)
    const waLink = await screen.findByRole('link', { name: /Open WhatsApp/i });
    expect(waLink).toHaveAttribute('href', expect.stringContaining('https://wa.me/919876543210'));
    fireEvent.click(waLink);

    await waitFor(() => expect(screen.getByText('Manually Opened')).toBeInTheDocument());

    // 7. Broadcast History displays sent broadcast & website notice badge
    fireEvent.click(screen.getByRole('tab', { name: /Broadcast History/i }));
    expect(await screen.findByText('Maintenance Notice')).toBeInTheDocument();
    expect(screen.getByText('Published on Website')).toBeInTheDocument();
  });
});
