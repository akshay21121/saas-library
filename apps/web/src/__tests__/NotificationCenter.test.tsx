import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OwnerShellPage } from '../pages/OwnerShellPage';
import { useAuthStore } from '../store/authStore';

describe('Advanced Notification Center & Delivery History UI', () => {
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

  it('opens Notification Bell drawer, displays combined alert + honest WhatsApp/Email statuses, marks read, and filters Delivery History', async () => {
    let markReadCalled = false;

    const notificationsPayload = [
      {
        id: 'notif-combined-1',
        category: 'COMBINED_STUDENT',
        eventType: 'STUDENT_COMBINED_ALERT',
        studentId: 'stu-1',
        invoiceId: 'inv-1',
        title: 'Student Alert: Rahul Sharma — Fee & Membership',
        body: 'Fee Due: INR 1,200 • Due Date: 2026-12-15\nMembership Expires in 3 day(s)',
        actionPath: '/owner/students',
        whatsappStatus: 'MANUALLY_OPENED',
        emailStatus: 'PROVIDER_ACCEPTED',
        metadata: {
          studentName: 'Rahul Sharma',
          currency: 'INR',
          feeAmount: 1200,
          feeDueDate: '2026-12-15',
          membershipExpiryDate: '2026-12-15',
          membershipDaysRemaining: 3,
        },
        isRead: false,
        createdAt: '2026-12-12T06:00:00.000Z',
      },
      {
        id: 'notif-sub-1',
        category: 'SUBSCRIPTION',
        eventType: 'OWNER_SUBSCRIPTION_EXPIRING_SOON',
        title: 'MasterDesk Subscription Expires in 3 Days',
        body: 'Your MasterDesk Library SaaS subscription will expire in 3 days.',
        actionPath: '/owner/reports',
        emailStatus: 'FAILED',
        metadata: {
          planName: 'Growth Plan',
          expiryDate: '2026-12-15',
          daysRemaining: 3,
        },
        isRead: false,
        createdAt: '2026-12-12T05:30:00.000Z',
      },
    ];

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
              planName: 'Growth Plan',
              status: 'ACTIVE',
              trialEndsAt: null,
              maxSeats: 250,
              maxFloors: 4,
            },
            metrics: {
              totalSeats: 20,
              activeSeats: 20,
              activeShifts: 3,
              activeBookings: 10,
              occupancyPercent: 50,
              activeStudents: 10,
              monthlyCollections: 10000,
              pendingInvoicesCount: 1,
              pendingAmount: 1200,
              monthlyExpenses: 2000,
              unreadNotifications: markReadCalled ? 1 : 2,
            },
            setupChecklist: {
              brandingConfigured: true,
              shiftsConfigured: true,
              floorPlanDesigned: true,
              seatsCreated: true,
              websitePublished: true,
            },
            recentPayments: [],
            recentAdmissions: [],
          }),
        };
      }
      if (url.includes('/owner/notifications/notif-combined-1/read') && init?.method === 'PATCH') {
        markReadCalled = true;
        return {
          ok: true,
          json: async () => ({
            notification: { ...notificationsPayload[0], isRead: true },
          }),
        };
      }
      if (url.includes('/owner/notifications/history')) {
        return {
          ok: true,
          json: async () => ({
            items: [
              {
                id: 'email:1',
                source: 'EMAIL',
                category: 'COMBINED_STUDENT',
                eventType: 'STUDENT_COMBINED_ALERT',
                title: 'Apex Study Library — Fee & Membership Reminder for Rahul Sharma',
                subjectName: 'Rahul Sharma',
                recipient: 'rahul@example.com',
                relatedLabel: 'STUDENT_COMBINED_ALERT',
                amount: null,
                dueOrExpiryDate: null,
                channel: 'EMAIL',
                status: 'PROVIDER_ACCEPTED',
                failureReason: null,
                isRead: null,
                notificationId: 'notif-combined-1',
                actionPath: '/owner/students',
                createdAt: '2026-12-12T06:00:00.000Z',
                updatedAt: '2026-12-12T06:00:00.000Z',
              },
              {
                id: 'wa:1',
                source: 'WHATSAPP',
                category: 'WHATSAPP',
                eventType: 'MANUAL_WHATSAPP_OPENED',
                title: 'WhatsApp: manual_whatsapp_default',
                subjectName: 'Rahul Sharma',
                recipient: '9876543210',
                relatedLabel: 'manual_whatsapp_default',
                amount: null,
                dueOrExpiryDate: null,
                channel: 'WHATSAPP',
                status: 'MANUALLY_OPENED',
                failureReason: null,
                isRead: null,
                notificationId: 'notif-combined-1',
                actionPath: '/owner/billing',
                createdAt: '2026-12-12T06:05:00.000Z',
                updatedAt: '2026-12-12T06:05:00.000Z',
              },
            ],
            total: 2,
          }),
        };
      }
      if (url.includes('/owner/notifications')) {
        const list = markReadCalled
          ? [{ ...notificationsPayload[0], isRead: true }, notificationsPayload[1]]
          : notificationsPayload;
        return {
          ok: true,
          json: async () => ({
            notifications: list,
            unreadCount: markReadCalled ? 1 : 2,
            subscriptionAlert: {
              planName: 'Growth Plan',
              status: 'ACTIVE',
              expiryDate: '2026-12-15',
              daysRemaining: 3,
              isExpired: false,
            },
            preferences: {
              studentEmailNotificationsEnabled: true,
              membershipExpirySchedule: {
                before7Enabled: true,
                before3Enabled: true,
                before1Enabled: true,
                onExpiryEnabled: true,
                afterExpiryEnabled: true,
                afterExpiryDays: 3,
              },
              whatsappReminderMode: 'MANUAL',
              whatsappConfigured: false,
            },
          }),
        };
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

    // Subscription Expiry Warning banner displays
    expect(await screen.findByText(/MasterDesk Subscription Expires in 3 Day/i)).toBeInTheDocument();

    // Open Notification Bell drawer
    const bellBtn = screen.getByRole('button', { name: /2 unread notifications/i });
    fireEvent.click(bellBtn);

    const dialog = await screen.findByRole('dialog', { name: 'Notification Center' });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText(/Student Alert: Rahul Sharma/i)).toBeInTheDocument();
    expect(screen.getByText(/WhatsApp: Manually Opened/i)).toBeInTheDocument();
    expect(screen.getByText(/Email: Sent \(Accepted\)/i)).toBeInTheDocument();

    // Mark combined alert as read
    const markReadBtns = screen.getAllByRole('button', { name: /Mark as Read/i });
    fireEvent.click(markReadBtns[0]!);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/owner/notifications/notif-combined-1/read'),
        expect.objectContaining({ method: 'PATCH' }),
      );
    });

    // Navigate to full Notifications & Delivery History page
    fireEvent.click(screen.getByRole('button', { name: /View All Notifications/i }));
    expect(
      await screen.findByText(/Notification Center & Delivery History/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fee Alerts' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Membership Alerts' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Subscription Alerts' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Failed Notifications' })).toBeInTheDocument();

    // Switch to Delivery History tab
    fireEvent.click(screen.getByRole('button', { name: /Delivery History/i }));
    expect(
      await screen.findByText(/Multi-Channel Notification Delivery History/i),
    ).toBeInTheDocument();
    expect(await screen.findByText('Manually Opened')).toBeInTheDocument();
    expect(await screen.findByText('Sent (Accepted)')).toBeInTheDocument();
  });
});
