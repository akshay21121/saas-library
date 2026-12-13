import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BillingWhatsappPage } from '../pages/owner/BillingWhatsappPage';
import { useAuthStore } from '../store/authStore';

describe('Phase 10 Billing, Expenses & WhatsApp UI', () => {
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

  it('displays invoices, records payment, opens print preview, and renders WhatsApp tab', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/owner/payments') && init?.method === 'POST') {
        return { ok: true, json: async () => ({ payment: { id: 'p1' } }) };
      }
      if (url.includes('/owner/whatsapp')) {
        return {
          ok: true,
          json: async () => ({
            config: {
              whatsappReminderMode: 'MANUAL',
              whatsappManualNumber: '+91 9988776655',
              whatsappEnabled: false,
              whatsappPhoneId: '',
              whatsappTemplateName: 'fee_due_reminder',
              whatsappSchedule: {
                beforeDueEnabled: true,
                beforeDueDays: 3,
                onDueEnabled: true,
                afterDueEnabled: true,
                afterDueDays: 3,
              },
            },
            libraryName: 'Apex Study Library',
            currency: 'INR',
            logs: [],
            unpaidTargets: [
              {
                invoiceId: '33333333-3333-4333-8333-333333333331',
                invoiceNumber: 'INV-2026-0001',
                dueDate: '2026-12-10',
                balanceDue: 1500,
                studentId: '44444444-4444-4444-8444-444444444441',
                studentName: 'Aman Verma',
                studentMobile: '9876543210',
                studentWhatsappOptIn: true,
              },
            ],
          }),
        };
      }
      if (url.includes('/owner/expenses')) {
        return {
          ok: true,
          json: async () => ({
            month: '2026-12',
            expenses: [],
            summary: { monthlyCollections: 1500, totalExpenses: 300, netSurplus: 1200 },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          invoices: [
            {
              id: '33333333-3333-4333-8333-333333333331',
              invoiceNumber: 'INV-2026-0001',
              studentId: '44444444-4444-4444-8444-444444444441',
              student: {
                id: '44444444-4444-4444-8444-444444444441',
                fullName: 'Aman Verma',
                mobile: '9876543210',
              },
              admissionId: 'adm-1',
              admissionNo: 'ADM-2026-0001',
              membershipPlan: 'Monthly-M',
              billingPeriodStart: '2026-12-29',
              billingPeriodEnd: '2027-01-28',
              issueDate: '2026-12-01',
              dueDate: '2026-12-10',
              subtotal: 1500,
              discountTotal: 0,
              lateFeeTotal: 0,
              extraCharges: 0,
              totalAmount: 1500,
              paidAmount: 0,
              balanceDue: 1500,
              status: 'UNPAID',
              notes: null,
              items: [
                {
                  id: '55555555-5555-4555-8555-555555555551',
                  description: 'Morning Shift',
                  quantity: 1,
                  unitPrice: 1500,
                  totalPrice: 1500,
                },
              ],
              payments: [],
            },
          ],
          students: [
            {
              id: '44444444-4444-4444-8444-444444444441',
              fullName: 'Aman Verma',
              mobile: '9876543210',
            },
          ],
          branding: {
            currency: 'INR',
            libraryDisplayName: 'Apex Study Library',
            logoUrl: null,
            signatureUrl: null,
            stampUrl: null,
            address: 'Jaipur',
            contactNumber: '9999999999',
            email: 'owner@apex.com',
            gstin: '08ABCDE1234F1Z5',
            receiptHeader: null,
            receiptFooter: null,
          },
          summary: { totalBilled: 1500, totalCollected: 0, totalOutstanding: 1500 },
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
          <BillingWhatsappPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('INV-2026-0001')).toBeInTheDocument();
    expect(screen.getByText('Monthly-M')).toBeInTheDocument();
    expect(screen.getByText(/Billing Period: 29 Dec 2026 – 28 Jan 2027/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /collect payment/i }));
    fireEvent.click(screen.getByRole('button', { name: /confirm & issue receipt/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/owner/payments'),
        expect.objectContaining({ method: 'POST' }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /whatsapp reminders/i }));
    expect(await screen.findByText(/Unpaid Dues Targets/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Your WhatsApp Mobile Number/i)).toHaveValue('+91 9988776655');
    expect(screen.queryByLabelText(/WhatsApp Phone Number ID/i)).not.toBeInTheDocument();

    const waLinks = screen.getAllByRole('link', { name: /Send WhatsApp Reminder/i });
    expect(waLinks.length).toBeGreaterThan(0);
    const decodedHref = decodeURIComponent(waLinks[0]!.getAttribute('href') || '');
    expect(waLinks[0]!).toHaveAttribute('href', expect.stringContaining('https://wa.me/919876543210'));
    expect(decodedHref).toContain('Aman Verma');
    expect(decodedHref).toContain('Apex Study Library');
    expect(decodedHref).toContain('INV-2026-0001');
    expect(decodedHref).toContain('2026-12-10');
  });

  it('allows Automatic Mode owner to edit and save schedule settings while keeping mode & Cloud API Super Admin controlled', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/owner/whatsapp/schedule') && init?.method === 'PATCH') {
        return {
          ok: true,
          json: async () => ({
            config: {
              whatsappReminderMode: 'AUTOMATIC',
              whatsappManualNumber: '',
              whatsappEnabled: true,
              whatsappPhoneId: '102938475610',
              whatsappTemplateName: 'fee_due_reminder',
              timezone: 'Asia/Kolkata',
              whatsappSchedule: {
                beforeDueEnabled: true,
                beforeDueDays: 5,
                onDueEnabled: true,
                afterDueEnabled: true,
                afterDueDays: 2,
                sendTime: '11:15',
              },
            },
          }),
        };
      }
      if (url.includes('/owner/whatsapp')) {
        return {
          ok: true,
          json: async () => ({
            config: {
              whatsappReminderMode: 'AUTOMATIC',
              whatsappManualNumber: '',
              whatsappEnabled: true,
              whatsappPhoneId: '102938475610',
              whatsappTemplateName: 'fee_due_reminder',
              timezone: 'Asia/Kolkata',
              whatsappSchedule: {
                beforeDueEnabled: true,
                beforeDueDays: 3,
                onDueEnabled: true,
                afterDueEnabled: false,
                afterDueDays: 3,
                sendTime: '09:30',
              },
            },
            libraryName: 'Apex Study Library',
            currency: 'INR',
            logs: [],
            unpaidTargets: [],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          invoices: [],
          students: [],
          branding: { currency: 'INR', libraryDisplayName: 'Apex Study Library' },
          whatsapp: { whatsappReminderMode: 'AUTOMATIC', whatsappManualNumber: '' },
          summary: { totalBilled: 0, totalCollected: 0, totalOutstanding: 0 },
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <BillingWhatsappPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /whatsapp reminders/i }));
    expect(await screen.findByText('Automatic Reminder Schedule')).toBeInTheDocument();
    expect(screen.getByText(/Timezone: Asia\/Kolkata/i)).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Meta Phone Number ID/i)).not.toBeInTheDocument();

    const beforeInput = screen.getByLabelText('Days Before Due Date') as HTMLInputElement;
    const afterInput = screen.getByLabelText('Days After Due Date') as HTMLInputElement;
    const sendTimeInput = screen.getByLabelText('Preferred Sending Time') as HTMLInputElement;
    const afterCheckbox = screen.getByLabelText('Enable Days After Due Date reminder');

    expect(beforeInput.value).toBe('3');
    expect(afterInput).toBeDisabled();
    expect(sendTimeInput.value).toBe('09:30');

    fireEvent.change(beforeInput, { target: { value: '5' } });
    fireEvent.click(afterCheckbox);
    fireEvent.change(afterInput, { target: { value: '2' } });
    fireEvent.change(sendTimeInput, { target: { value: '11:15' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/owner/whatsapp/schedule'),
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({
            beforeDueEnabled: true,
            beforeDueDays: 5,
            onDueEnabled: true,
            afterDueEnabled: true,
            afterDueDays: 2,
            sendTime: '11:15',
          }),
        }),
      );
    });
  });

  it('supports custom Message Template editing, placeholder insertion, validation, live preview, and manual WhatsApp link substitution', async () => {
    const customSavedMsg =
      'Dear {{student_name}}, Seat {{seat_number}} pending {{pending_amount}} due {{due_date}} at {{library_name}}. Contact {{owner_phone}}.';

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/owner/whatsapp/template') && init?.method === 'PATCH') {
        return {
          ok: true,
          json: async () => ({
            config: {
              whatsappReminderMode: 'MANUAL',
              whatsappManualNumber: '+91 9988776655',
              whatsappEnabled: false,
              whatsappPhoneId: '',
              whatsappCustomMessage: customSavedMsg,
            },
          }),
        };
      }
      if (url.includes('/owner/whatsapp')) {
        return {
          ok: true,
          json: async () => ({
            config: {
              whatsappReminderMode: 'MANUAL',
              whatsappManualNumber: '+91 9988776655',
              whatsappEnabled: false,
              whatsappPhoneId: '',
              whatsappTemplateName: 'fee_due_reminder',
              whatsappCustomMessage: customSavedMsg,
              whatsappSchedule: {
                beforeDueEnabled: true,
                beforeDueDays: 3,
                onDueEnabled: true,
                afterDueEnabled: true,
                afterDueDays: 3,
              },
            },
            libraryName: 'Apex Study Library',
            currency: 'INR',
            logs: [],
            unpaidTargets: [
              {
                invoiceId: '33333333-3333-4333-8333-333333333331',
                invoiceNumber: 'INV-2026-0001',
                dueDate: '2026-12-10',
                balanceDue: 1500,
                studentId: '44444444-4444-4444-8444-444444444441',
                studentName: 'Aman Verma',
                studentMobile: '9876543210',
                studentSeatNumber: 'Seat #14',
                studentWhatsappOptIn: true,
              },
            ],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          invoices: [],
          students: [],
          branding: { currency: 'INR', libraryDisplayName: 'Apex Study Library' },
          whatsapp: {
            whatsappReminderMode: 'MANUAL',
            whatsappManualNumber: '+91 9988776655',
            whatsappCustomMessage: customSavedMsg,
          },
          summary: { totalBilled: 0, totalCollected: 0, totalOutstanding: 0 },
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <BillingWhatsappPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /whatsapp reminders/i }));
    expect(await screen.findByText('Message Template')).toBeInTheDocument();

    // Check saved custom template substituted into Send WhatsApp Reminder link including Seat #14
    const waLink = await screen.findByRole('link', { name: /Send WhatsApp Reminder/i });
    const decodedHref = decodeURIComponent(waLink.getAttribute('href') || '');
    expect(decodedHref).toContain('Dear Aman Verma, Seat Seat #14 pending INR 1,500 due 2026-12-10 at Apex Study Library. Contact +91 9988776655.');

    // Check live sample preview
    const previewBox = screen.getByLabelText('WhatsApp template live preview');
    expect(previewBox.textContent).toContain('Aarav Sharma');
    expect(previewBox.textContent).toContain('Seat #12');

    // Validation blocks unsafe script tags and unknown placeholders
    const editor = screen.getByLabelText(/Fee Reminder Message Editor/i);
    fireEvent.change(editor, { target: { value: 'Hi <script>alert(1)</script>' } });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save Message Template/i })).toBeDisabled();

    // Reset to valid text and insert clickable placeholder
    fireEvent.change(editor, { target: { value: 'Reminder for ' } });
    fireEvent.click(screen.getByRole('button', { name: '{{student_name}}' }));
    expect((editor as HTMLTextAreaElement).value).toContain('{{student_name}}');

    fireEvent.click(screen.getByRole('button', { name: /Save Message Template/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/owner/whatsapp/template'),
        expect.objectContaining({ method: 'PATCH' }),
      );
    });
  });

  it('displays strictly 3 WhatsApp template tabs (no absence/attendance) and Send Receipt on WhatsApp for partial payments', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/owner/payments') && init?.method === 'POST') {
        return {
          ok: true,
          json: async () => ({
            payment: {
              id: 'pay-partial-1',
              amount: 200,
              method: 'UPI',
              referenceNo: 'UPI-123',
              paidAt: '2026-12-29T10:00:00.000Z',
            },
            receipt: {
              id: 'rcp-partial-1',
              receiptNumber: 'RCP-2026-0055',
              issuedAt: '2026-12-29T10:00:00.000Z',
            },
            invoice: {
              id: '33333333-3333-4333-8333-333333333331',
              totalAmount: 500,
              paidAmount: 200,
              status: 'PARTIAL',
            },
          }),
        };
      }
      if (url.includes('/owner/whatsapp/manual-opened')) {
        return { ok: true, json: async () => ({ channelStatus: 'MANUALLY_OPENED' }) };
      }
      if (url.includes('/owner/whatsapp/template') && init?.method === 'PATCH') {
        return {
          ok: true,
          json: async () => ({
            config: {
              whatsappReminderMode: 'MANUAL',
              whatsappManualNumber: '+91 9988776655',
              whatsappEnabled: false,
              whatsappPhoneId: '',
              whatsappWelcomeEnabled: true,
              whatsappWelcomeMessage: 'Welcome {{student_name}} to {{library_name}}!',
              whatsappReceiptEnabled: true,
              whatsappReceiptMessage: '',
            },
          }),
        };
      }
      if (url.includes('/owner/whatsapp')) {
        return {
          ok: true,
          json: async () => ({
            config: {
              whatsappReminderMode: 'MANUAL',
              whatsappManualNumber: '+91 9988776655',
              whatsappEnabled: false,
              whatsappPhoneId: '',
              whatsappTemplateName: 'fee_due_reminder',
              whatsappWelcomeEnabled: true,
              whatsappWelcomeMessage: '',
              whatsappWelcomeAutoEnabled: false,
              whatsappWelcomeTemplateApproved: false,
              whatsappReceiptEnabled: true,
              whatsappReceiptMessage: '',
              whatsappReceiptAutoEnabled: false,
              whatsappReceiptTemplateApproved: false,
            },
            libraryName: 'Apex Study Library',
            currency: 'INR',
            logs: [],
            unpaidTargets: [],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          invoices: [
            {
              id: '33333333-3333-4333-8333-333333333331',
              invoiceNumber: 'INV-2026-0009',
              studentId: '44444444-4444-4444-8444-444444444441',
              student: {
                id: '44444444-4444-4444-8444-444444444441',
                fullName: 'Rahul Sharma',
                mobile: '9876543210',
              },
              issueDate: '2026-12-29',
              dueDate: '2026-12-29',
              subtotal: 500,
              discountTotal: 0,
              lateFeeTotal: 0,
              extraCharges: 0,
              totalAmount: 500,
              paidAmount: 200,
              balanceDue: 300,
              status: 'PARTIAL',
              notes: null,
              items: [],
              payments: [
                {
                  id: 'pay-hist-1',
                  amount: 200,
                  method: 'UPI',
                  status: 'SUCCESS',
                  referenceNo: null,
                  paidAt: '2026-12-29T10:00:00.000Z',
                  receipt: {
                    id: 'rcp-hist-1',
                    receiptNumber: 'RCP-2026-0055',
                    issuedAt: '2026-12-29T10:00:00.000Z',
                  },
                },
              ],
            },
          ],
          students: [
            {
              id: '44444444-4444-4444-8444-444444444441',
              fullName: 'Rahul Sharma',
              mobile: '9876543210',
            },
          ],
          branding: { currency: 'INR', libraryDisplayName: 'Apex Study Library' },
          whatsapp: {
            whatsappReminderMode: 'MANUAL',
            whatsappManualNumber: '+91 9988776655',
            whatsappReceiptEnabled: true,
          },
          summary: { totalBilled: 500, totalCollected: 200, totalOutstanding: 300 },
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <BillingWhatsappPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    // Payment History shows Send Receipt on WhatsApp with correct partial payment & remaining balance
    const historyWaLink = await screen.findByRole('link', { name: /Send Receipt on WhatsApp/i });
    const historyHref = decodeURIComponent(historyWaLink.getAttribute('href') || '');
    expect(historyHref).toContain('RCP-2026-0055');
    expect(historyHref).toContain('Amount Paid: ₹200');
    expect(historyHref).toContain('Remaining Balance: ₹300');

    // Collect another partial payment -> confirmation banner appears with Send Receipt on WhatsApp
    fireEvent.click(screen.getByRole('button', { name: /collect payment/i }));
    fireEvent.click(screen.getByRole('button', { name: /confirm & issue receipt/i }));
    expect(await screen.findByText(/Receipt Issued:/i)).toBeInTheDocument();

    // Switch to WhatsApp Reminders tab and verify ONLY 3 template tabs exist (no absence/attendance)
    fireEvent.click(screen.getByRole('button', { name: /whatsapp reminders/i }));
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((t) => t.textContent?.trim())).toEqual([
      'Fee Reminder',
      'Welcome Message',
      'Payment Receipt',
    ]);
    expect(screen.queryByText(/Absence Alert|Attendance Notification/i)).not.toBeInTheDocument();

    // Switch to Welcome Message tab & save
    fireEvent.click(screen.getByRole('tab', { name: /Welcome Message/i }));
    expect(screen.getByLabelText(/Welcome Message Editor/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '{{shift_name}}' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Save Message Template/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/owner/whatsapp/template'),
        expect.objectContaining({
          method: 'PATCH',
          body: expect.stringContaining('"category":"ADMISSION_WELCOME"'),
        }),
      );
    });

    // Switch to Payment Receipt tab
    fireEvent.click(screen.getByRole('tab', { name: /Payment Receipt/i }));
    expect(screen.getByLabelText(/Payment Receipt Message Editor/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '{{receipt_number}}' })).toBeInTheDocument();
    expect(screen.getByLabelText('WhatsApp template live preview').textContent).toContain(
      'RCP-2026-0042',
    );
  });
});
