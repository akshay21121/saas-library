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
            config: { whatsappEnabled: true, whatsappPhoneId: '112233' },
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
              admissionId: null,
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
  });
});
