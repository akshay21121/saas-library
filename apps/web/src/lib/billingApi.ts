import type {
  CreateExpenseInput,
  CreateInvoiceInput,
  InvoiceStatusValue,
  MarkManualWhatsappOpenedInput,
  PaymentMethod,
  RecordPaymentInput,
  SendWhatsappReceiptInput,
  SendWhatsappReminderInput,
  SendWhatsappWelcomeInput,
  UpdateOwnerManualWhatsappInput,
  UpdateOwnerWhatsappTemplateInput,
  WhatsappMetaTemplateStatus,
  WhatsappReminderModeValue,
  WhatsappReminderSchedule,
} from '@librarypilot/shared';
import { apiRequest } from './api';

export interface InvoiceDto {
  id: string;
  invoiceNumber: string;
  studentId: string;
  student: { id: string; fullName: string; mobile: string; seatNumber?: string | null };
  admissionId: string | null;
  admissionNo?: string | null;
  membershipPlan?: string | null;
  billingPeriodStart?: string | null;
  billingPeriodEnd?: string | null;
  issueDate: string;
  dueDate: string;
  subtotal: number;
  discountTotal: number;
  lateFeeTotal: number;
  extraCharges: number;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  status: InvoiceStatusValue;
  notes: string | null;
  items: Array<{
    id: string;
    description: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
  }>;
  payments: Array<{
    id: string;
    amount: number;
    method: PaymentMethod;
    status: string;
    referenceNo: string | null;
    paidAt: string;
    receipt: { id: string; receiptNumber: string; issuedAt: string } | null;
  }>;
}

export interface LibraryBrandingPrintDto {
  currency: string;
  libraryDisplayName: string;
  logoUrl: string | null;
  signatureUrl: string | null;
  stampUrl: string | null;
  address: string | null;
  contactNumber: string | null;
  email: string | null;
  gstin: string | null;
  receiptHeader: string | null;
  receiptFooter: string | null;
}

export interface InvoicesListResponseDto {
  invoices: InvoiceDto[];
  students: Array<{ id: string; fullName: string; mobile: string }>;
  branding: LibraryBrandingPrintDto | null;
  whatsapp?: {
    whatsappReminderMode: WhatsappReminderModeValue;
    whatsappManualNumber: string;
    whatsappCustomMessage?: string;
    whatsappReceiptEnabled?: boolean;
    whatsappReceiptMessage?: string;
    whatsappReceiptAutoReady?: boolean;
  };
  summary: {
    totalBilled: number;
    totalCollected: number;
    totalOutstanding: number;
  };
}

export interface ExpenseDto {
  id: string;
  category: string;
  title: string;
  amount: number;
  expenseDate: string;
  method: PaymentMethod;
  notes: string | null;
}

export interface ExpensesListResponseDto {
  month: string;
  expenses: ExpenseDto[];
  summary: {
    monthlyCollections: number;
    totalExpenses: number;
    netSurplus: number;
  };
}

export interface WhatsappOverviewDto {
  config: {
    whatsappReminderMode?: WhatsappReminderModeValue;
    whatsappManualNumber?: string;
    contactNumber?: string;
    whatsappEnabled: boolean;
    whatsappPhoneId: string;
    whatsappTemplateName?: string;
    whatsappTemplateApproved?: boolean;
    whatsappCustomMessage?: string;
    whatsappPendingMetaTemplateName?: string;
    whatsappMetaTemplateStatus?: WhatsappMetaTemplateStatus;
    whatsappSchedule?: WhatsappReminderSchedule;
    whatsappWelcomeEnabled?: boolean;
    whatsappWelcomeMessage?: string;
    whatsappWelcomeAutoEnabled?: boolean;
    whatsappWelcomeTemplateName?: string;
    whatsappWelcomeTemplateApproved?: boolean;
    whatsappReceiptEnabled?: boolean;
    whatsappReceiptMessage?: string;
    whatsappReceiptAutoEnabled?: boolean;
    whatsappReceiptTemplateName?: string;
    whatsappReceiptTemplateApproved?: boolean;
    timezone?: string;
  };
  libraryName?: string;
  currency?: string;
  logs: Array<{
    id: string;
    recipient: string;
    templateName: string;
    eventType?: string | null;
    idempotencyKey: string;
    status: string;
    wamid: string | null;
    attempts: number;
    errorMessage: string | null;
    sentAt: string | null;
    createdAt: string;
    student: { id: string; fullName: string; mobile: string } | null;
  }>;
  unpaidTargets: Array<{
    invoiceId: string;
    invoiceNumber: string;
    dueDate: string;
    balanceDue: number;
    studentId: string;
    studentName: string;
    studentMobile: string;
    studentSeatNumber?: string | null;
    studentWhatsappOptIn?: boolean;
  }>;
}

export async function fetchInvoicesApi(params: {
  status?: InvoiceStatusValue;
  search?: string;
}): Promise<InvoicesListResponseDto> {
  const qs = new URLSearchParams();
  if (params.status) qs.set('status', params.status);
  if (params.search) qs.set('search', params.search);
  const query = qs.toString();
  return apiRequest<InvoicesListResponseDto>(
    `/owner/invoices${query ? `?${query}` : ''}`,
  );
}

export async function createInvoiceApi(input: CreateInvoiceInput) {
  return apiRequest('/owner/invoices', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function voidInvoiceApi(invoiceId: string) {
  return apiRequest(`/owner/invoices/${invoiceId}/void`, {
    method: 'POST',
  });
}

export interface RecordPaymentResponseDto {
  payment: {
    id: string;
    amount: number;
    method: string;
    referenceNo: string | null;
    paidAt: string;
  };
  receipt: {
    id: string;
    receiptNumber: string;
    issuedAt: string;
  };
  invoice: {
    id: string;
    totalAmount: number;
    paidAmount: number;
    status: string;
  };
}

export async function recordPaymentApi(
  input: RecordPaymentInput,
): Promise<RecordPaymentResponseDto> {
  return apiRequest<RecordPaymentResponseDto>('/owner/payments', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchExpensesApi(params: {
  month?: string;
  category?: string;
}): Promise<ExpensesListResponseDto> {
  const qs = new URLSearchParams();
  if (params.month) qs.set('month', params.month);
  if (params.category) qs.set('category', params.category);
  const query = qs.toString();
  return apiRequest<ExpensesListResponseDto>(
    `/owner/expenses${query ? `?${query}` : ''}`,
  );
}

export async function createExpenseApi(input: CreateExpenseInput) {
  return apiRequest('/owner/expenses', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function deleteExpenseApi(expenseId: string) {
  return apiRequest(`/owner/expenses/${expenseId}`, {
    method: 'DELETE',
  });
}

export async function fetchWhatsappOverviewApi(): Promise<WhatsappOverviewDto> {
  return apiRequest<WhatsappOverviewDto>('/owner/whatsapp');
}

export async function updateWhatsappConfigApi(input: UpdateOwnerManualWhatsappInput) {
  return apiRequest('/owner/whatsapp/config', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function updateWhatsappTemplateApi(input: UpdateOwnerWhatsappTemplateInput) {
  return apiRequest<{ config: WhatsappOverviewDto['config'] }>('/owner/whatsapp/template', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function updateWhatsappScheduleApi(input: WhatsappReminderSchedule) {
  return apiRequest<{ config: WhatsappOverviewDto['config'] }>('/owner/whatsapp/schedule', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function sendWhatsappReminderApi(input: SendWhatsappReminderInput) {
  return apiRequest<{
    log: WhatsappOverviewDto['logs'][number];
    deduplicated: boolean;
  }>('/owner/whatsapp/send-reminder', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function sendWhatsappWelcomeApi(input: SendWhatsappWelcomeInput) {
  return apiRequest<{
    log: WhatsappOverviewDto['logs'][number];
    deduplicated: boolean;
  }>('/owner/whatsapp/send-welcome', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function sendWhatsappReceiptApi(input: SendWhatsappReceiptInput) {
  return apiRequest<{
    log: WhatsappOverviewDto['logs'][number];
    deduplicated: boolean;
  }>('/owner/whatsapp/send-receipt', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function markManualWhatsappOpenedApi(input: MarkManualWhatsappOpenedInput) {
  return apiRequest<{ channelStatus: 'MANUALLY_OPENED' }>('/owner/whatsapp/manual-opened', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
