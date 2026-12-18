import {
  EXPENSE_CATEGORIES,
  INVOICE_STATUSES,
  PAYMENT_METHODS,
  createExpenseSchema,
  createInvoiceSchema,
  recordPaymentSchema,
  type InvoiceStatusValue,
  type PaymentMethod,
  type UpdateOwnerWhatsappTemplateInput,
} from '@librarypilot/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CreditCard,
  ExternalLink,
  FileText,
  IndianRupee,
  MessageCircle,
  MessageSquare,
  Plus,
  Printer,
  Receipt,
  Trash2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { OwnerPageHeader } from '@/components/owner/OwnerPageHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError } from '@/lib/api';
import {
  createExpenseApi,
  createInvoiceApi,
  deleteExpenseApi,
  fetchExpensesApi,
  fetchInvoicesApi,
  fetchWhatsappOverviewApi,
  markManualWhatsappOpenedApi,
  recordPaymentApi,
  sendWhatsappReceiptApi,
  sendWhatsappReminderApi,
  updateWhatsappConfigApi,
  updateWhatsappScheduleApi,
  updateWhatsappTemplateApi,
  voidInvoiceApi,
  type InvoiceDto,
} from '@/lib/billingApi';
import {
  buildManualWhatsappReceiptUrl,
  buildManualWhatsappReminderUrl,
} from '@/lib/whatsappReminder';
import { useAuthStore } from '@/store/authStore';
import { WhatsappRemindersSection } from './billing/WhatsappRemindersSection';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';

function getErrorMsg(err: unknown, fallback: string): string {
  if (err instanceof ApiClientError) return err.message;
  if (err instanceof Error) return err.message;
  return fallback;
}

function formatMoney(currency: string, val: number): string {
  return `${currency} ${val.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

function formatDateBadge(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function BillingWhatsappPage() {
  const queryClient = useQueryClient();
  const { user, accessToken } = useAuthStore();
  const isReadOnly = user?.inspection?.readOnly === true;
  const [searchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState<'invoices' | 'expenses' | 'whatsapp'>(
    'invoices',
  );
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);

  // Invoices filters & modals
  const [invSearch, setInvSearch] = useState(() => searchParams.get('search') ?? '');
  const [invStatus, setInvStatus] = useState<InvoiceStatusValue | ''>('');
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [invStudentId, setInvStudentId] = useState('');
  const [invDueDate, setInvDueDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [invDesc, setInvDesc] = useState('Monthly Reading Seat Fee');
  const [invUnitPrice, setInvUnitPrice] = useState('1200');
  const [invDiscount, setInvDiscount] = useState('0');
  const [invLateFee, setInvLateFee] = useState('0');
  const [invExtra, setInvExtra] = useState('0');

  const [paymentInvoice, setPaymentInvoice] = useState<InvoiceDto | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('UPI');
  const [payRef, setPayRef] = useState('');
  const [lastPaymentReceipt, setLastPaymentReceipt] = useState<{
    studentId: string;
    studentName: string;
    studentMobile: string;
    invoiceId: string;
    invoiceNumber: string;
    paymentId: string;
    receiptId: string;
    receiptNumber: string;
    amountPaid: number;
    paymentDate: string;
    paymentMode: string;
    remainingBalance: number;
  } | null>(null);

  const [printInvoice, setPrintInvoice] = useState<InvoiceDto | null>(null);

  // Expenses state
  const [expMonth, setExpMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [expCategory, setExpCategory] = useState('Electricity');
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expMethod, setExpMethod] = useState<PaymentMethod>('BANK_TRANSFER');

  // WhatsApp manual mobile number draft (Manual Mode only)
  const [waManualNumberDraft, setWaManualNumberDraft] = useState<string | null>(null);

  const invoicesQuery = useQuery({
    queryKey: ['owner-invoices', invSearch, invStatus],
    queryFn: () =>
      fetchInvoicesApi({
        search: invSearch || undefined,
        status: invStatus || undefined,
      }),
  });

  const expensesQuery = useQuery({
    queryKey: ['owner-expenses', expMonth],
    queryFn: () => fetchExpensesApi({ month: expMonth }),
    enabled: activeTab === 'expenses',
  });

  const whatsappQuery = useQuery({
    queryKey: ['owner-whatsapp'],
    queryFn: fetchWhatsappOverviewApi,
  });

  const invoices = invoicesQuery.data?.invoices ?? [];
  const students = invoicesQuery.data?.students ?? [];
  const branding = invoicesQuery.data?.branding;
  const currency = branding?.currency ?? whatsappQuery.data?.currency ?? 'INR';
  const libraryDisplayName =
    branding?.libraryDisplayName ?? whatsappQuery.data?.libraryName ?? user?.tenantName ?? 'Library';
  const waMode =
    whatsappQuery.data?.config.whatsappReminderMode ??
    invoicesQuery.data?.whatsapp?.whatsappReminderMode ??
    (whatsappQuery.data?.config.whatsappEnabled && whatsappQuery.data?.config.whatsappPhoneId
      ? 'AUTOMATIC'
      : 'MANUAL');
  const waManualNumber =
    waManualNumberDraft ??
    whatsappQuery.data?.config.whatsappManualNumber ??
    invoicesQuery.data?.whatsapp?.whatsappManualNumber ??
    '';
  const waCustomMessage =
    whatsappQuery.data?.config.whatsappCustomMessage ??
    invoicesQuery.data?.whatsapp?.whatsappCustomMessage ??
    '';
  const waReceiptEnabled =
    whatsappQuery.data?.config.whatsappReceiptEnabled ??
    invoicesQuery.data?.whatsapp?.whatsappReceiptEnabled ??
    true;
  const waReceiptMessage =
    whatsappQuery.data?.config.whatsappReceiptMessage ??
    invoicesQuery.data?.whatsapp?.whatsappReceiptMessage ??
    '';
  const waReceiptAutoReady = Boolean(
    waMode === 'AUTOMATIC' &&
      ((whatsappQuery.data?.config.whatsappEnabled &&
        whatsappQuery.data?.config.whatsappPhoneId &&
        whatsappQuery.data?.config.whatsappReceiptAutoEnabled &&
        whatsappQuery.data?.config.whatsappReceiptTemplateApproved &&
        waReceiptEnabled) ||
        invoicesQuery.data?.whatsapp?.whatsappReceiptAutoReady),
  );
  const libraryContactPhone =
    waManualNumber || whatsappQuery.data?.config.contactNumber || branding?.contactNumber || '';

  function invalidateBilling() {
    void queryClient.invalidateQueries({ queryKey: ['owner-invoices'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-expenses'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-whatsapp'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-renewals'] });
    void queryClient.invalidateQueries({ queryKey: ['renewal-preview'] });
    void queryClient.invalidateQueries({ queryKey: ['student-profile'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-students'] });
  }

  const createInvoiceMutation = useMutation({
    mutationFn: async () => {
      const parsed = createInvoiceSchema.safeParse({
        studentId: invStudentId,
        dueDate: invDueDate,
        discountTotal: Number(invDiscount || 0),
        lateFeeTotal: Number(invLateFee || 0),
        extraCharges: Number(invExtra || 0),
        items: [
          {
            description: invDesc,
            quantity: 1,
            unitPrice: Number(invUnitPrice || 0),
          },
        ],
      });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Invalid invoice details');
      }
      return createInvoiceApi(parsed.data);
    },
    onSuccess: () => {
      setInvoiceModalOpen(false);
      setFeedbackError(null);
      setFeedbackSuccess('Invoice generated successfully.');
      invalidateBilling();
    },
    onError: (err) => setFeedbackError(getErrorMsg(err, 'Failed to create invoice')),
  });

  const voidMutation = useMutation({
    mutationFn: (id: string) => voidInvoiceApi(id),
    onSuccess: () => {
      setFeedbackError(null);
      setFeedbackSuccess('Invoice voided.');
      invalidateBilling();
    },
    onError: (err) => setFeedbackError(getErrorMsg(err, 'Cannot void invoice')),
  });

  function trackManualWhatsappOpen(params: {
    studentId: string;
    invoiceId?: string;
    paymentId?: string;
    messageCategory: 'FEE_REMINDER' | 'ADMISSION_WELCOME' | 'PAYMENT_RECEIPT';
  }) {
    if (isReadOnly) return;
    void markManualWhatsappOpenedApi(params)
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: ['owner-notifications-drawer'] });
        void queryClient.invalidateQueries({ queryKey: ['owner-notifications'] });
        void queryClient.invalidateQueries({ queryKey: ['owner-notification-history'] });
      })
      .catch(() => undefined);
  }

  const paymentMutation = useMutation({
    mutationFn: async () => {
      if (!paymentInvoice) throw new Error('No invoice selected');
      const parsed = recordPaymentSchema.safeParse({
        invoiceId: paymentInvoice.id,
        amount: Number(payAmount),
        method: payMethod,
        referenceNo: payRef || undefined,
      });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Invalid payment details');
      }
      const res = await recordPaymentApi(parsed.data);
      return { res, sourceInvoice: paymentInvoice };
    },
    onSuccess: ({ res, sourceInvoice }) => {
      if (res?.receipt && res?.invoice) {
        const remainingBalance = Math.max(
          0,
          Math.round((res.invoice.totalAmount - res.invoice.paidAmount) * 100) / 100,
        );
        setLastPaymentReceipt({
          studentId: sourceInvoice.studentId,
          studentName: sourceInvoice.student.fullName,
          studentMobile: sourceInvoice.student.mobile,
          invoiceId: sourceInvoice.id,
          invoiceNumber: sourceInvoice.invoiceNumber,
          paymentId: res.payment.id,
          receiptId: res.receipt.id,
          receiptNumber: res.receipt.receiptNumber,
          amountPaid: res.payment.amount,
          paymentDate: res.payment.paidAt,
          paymentMode: res.payment.method,
          remainingBalance,
        });
      }
      setPaymentInvoice(null);
      setPayAmount('');
      setPayRef('');
      setFeedbackError(null);
      setFeedbackSuccess('Payment recorded and receipt issued.');
      invalidateBilling();
    },
    onError: (err) => setFeedbackError(getErrorMsg(err, 'Payment failed')),
  });

  const createExpenseMutation = useMutation({
    mutationFn: async () => {
      const parsed = createExpenseSchema.safeParse({
        category: expCategory,
        title: expTitle,
        amount: Number(expAmount),
        expenseDate: expDate,
        method: expMethod,
      });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Invalid expense details');
      }
      return createExpenseApi(parsed.data);
    },
    onSuccess: () => {
      setExpModalOpen(false);
      setExpTitle('');
      setExpAmount('');
      setFeedbackError(null);
      setFeedbackSuccess('Expense recorded.');
      invalidateBilling();
    },
    onError: (err) => setFeedbackError(getErrorMsg(err, 'Failed to record expense')),
  });

  const deleteExpenseMutation = useMutation({
    mutationFn: (id: string) => deleteExpenseApi(id),
    onSuccess: () => {
      setFeedbackError(null);
      setFeedbackSuccess('Expense removed.');
      invalidateBilling();
    },
    onError: (err) => setFeedbackError(getErrorMsg(err, 'Could not delete expense')),
  });

  const saveWhatsappConfigMutation = useMutation({
    mutationFn: () =>
      updateWhatsappConfigApi({
        whatsappManualNumber: waManualNumber.trim(),
      }),
    onSuccess: () => {
      setFeedbackError(null);
      setFeedbackSuccess('WhatsApp mobile number saved.');
      invalidateBilling();
    },
    onError: (err) => setFeedbackError(getErrorMsg(err, 'Failed to save WhatsApp number')),
  });

  const saveWhatsappTemplateMutation = useMutation({
    mutationFn: (payload: Partial<UpdateOwnerWhatsappTemplateInput>) =>
      updateWhatsappTemplateApi(payload as UpdateOwnerWhatsappTemplateInput),
    onSuccess: () => {
      setFeedbackError(null);
      setFeedbackSuccess('WhatsApp message template saved.');
      invalidateBilling();
    },
    onError: (err) => setFeedbackError(getErrorMsg(err, 'Failed to save message template')),
  });

  const saveWhatsappScheduleMutation = useMutation({
    mutationFn: updateWhatsappScheduleApi,
    onSuccess: () => {
      setFeedbackError(null);
      setFeedbackSuccess('Automatic WhatsApp reminder schedule saved.');
      invalidateBilling();
    },
    onError: (err) => setFeedbackError(getErrorMsg(err, 'Failed to save reminder schedule')),
  });

  const sendReminderMutation = useMutation({
    mutationFn: (params: { studentId: string; invoiceId: string }) =>
      sendWhatsappReminderApi({
        studentId: params.studentId,
        invoiceId: params.invoiceId,
        templateName: 'fee_due_reminder',
      }),
    onSuccess: (res) => {
      setFeedbackError(null);
      if (res.log.status === 'FAILED') {
        setFeedbackError(
          `WhatsApp reminder failed: ${res.log.errorMessage ?? 'Delivery failed'}`,
        );
      } else {
        setFeedbackSuccess(
          res.deduplicated
            ? 'Reminder already dispatched today (idempotency guard).'
            : 'WhatsApp fee reminder sent.',
        );
      }
      invalidateBilling();
    },
    onError: (err) => setFeedbackError(getErrorMsg(err, 'Failed to send reminder')),
  });

  const sendReceiptMutation = useMutation({
    mutationFn: (params: { paymentId: string }) =>
      sendWhatsappReceiptApi({ paymentId: params.paymentId }),
    onSuccess: (res) => {
      setFeedbackError(null);
      if (res.log.status === 'FAILED') {
        setFeedbackError(
          `Payment receipt WhatsApp failed: ${res.log.errorMessage ?? 'Delivery failed'}`,
        );
      } else {
        setFeedbackSuccess(
          res.deduplicated
            ? 'Payment receipt already sent via WhatsApp (duplicate blocked).'
            : 'Payment receipt sent via WhatsApp Cloud API.',
        );
      }
      invalidateBilling();
    },
    onError: (err) => setFeedbackError(getErrorMsg(err, 'Failed to send WhatsApp receipt')),
  });

  async function downloadPdf(path: string, filename: string) {
    try {
      const res = await fetch(`${API_BASE}${path}`, {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      });
      if (!res.ok) throw new Error('Could not generate PDF');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setFeedbackError(getErrorMsg(err, 'PDF download failed'));
    }
  }

  return (
    <div className="space-y-6">
      <OwnerPageHeader
        title="Invoices, Expenses & WhatsApp"
        description="Issue branded invoices & receipts, track expenses & P&L, and dispatch fee reminders via Meta WhatsApp Cloud API."
        icon={<Receipt className="h-5 w-5" />}
        actions={
          <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200/90 bg-slate-100/80 p-1">
            <Button
              type="button"
              size="sm"
              variant={activeTab === 'invoices' ? 'default' : 'ghost'}
              onClick={() => setActiveTab('invoices')}
              className={activeTab === 'invoices' ? 'rounded-lg font-semibold shadow-sm' : 'rounded-lg text-slate-600 hover:bg-white'}
            >
              <Receipt className="mr-2 h-4 w-4" />
              Invoices &amp; Receipts
            </Button>
            <Button
              type="button"
              size="sm"
              variant={activeTab === 'expenses' ? 'default' : 'ghost'}
              onClick={() => setActiveTab('expenses')}
              className={activeTab === 'expenses' ? 'rounded-lg font-semibold shadow-sm' : 'rounded-lg text-slate-600 hover:bg-white'}
            >
              <IndianRupee className="mr-2 h-4 w-4" />
              Expenses &amp; P&amp;L
            </Button>
            <Button
              type="button"
              size="sm"
              variant={activeTab === 'whatsapp' ? 'default' : 'ghost'}
              onClick={() => setActiveTab('whatsapp')}
              className={activeTab === 'whatsapp' ? 'rounded-lg font-semibold shadow-sm' : 'rounded-lg text-slate-600 hover:bg-white'}
            >
              <MessageSquare className="mr-2 h-4 w-4" />
              WhatsApp Reminders
            </Button>
          </div>
        }
      />

      {feedbackError && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {feedbackError}
        </div>
      )}
      {feedbackSuccess && (
        <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700">
          {feedbackSuccess}
        </div>
      )}

      {lastPaymentReceipt && (
        <Card className="border-blue-200 bg-gradient-to-r from-blue-50/80 via-white to-orange-50/70">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-3.5 text-xs">
            <div className="space-y-0.5">
              <p className="font-semibold text-blue-950">
                Receipt Issued: <span className="font-mono">{lastPaymentReceipt.receiptNumber}</span>{' '}
                — {lastPaymentReceipt.studentName}
              </p>
              <p className="text-slate-700">
                Paid: <strong>{formatMoney(currency, lastPaymentReceipt.amountPaid)}</strong> (
                {lastPaymentReceipt.paymentMode}) • Date:{' '}
                {formatDateBadge(lastPaymentReceipt.paymentDate)} • Remaining Balance:{' '}
                <strong>{formatMoney(currency, lastPaymentReceipt.remainingBalance)}</strong>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  void downloadPdf(
                    `/owner/receipts/${lastPaymentReceipt.receiptId}/pdf`,
                    `${lastPaymentReceipt.receiptNumber}.pdf`,
                  )
                }
              >
                <FileText className="mr-1.5 h-3.5 w-3.5" />
                Download Receipt PDF
              </Button>
              {waReceiptEnabled && !isReadOnly && (
                waMode === 'MANUAL' ? (
                  <a
                    href={buildManualWhatsappReceiptUrl({
                      studentName: lastPaymentReceipt.studentName,
                      studentMobile: lastPaymentReceipt.studentMobile,
                      libraryName: libraryDisplayName,
                      receiptNumber: lastPaymentReceipt.receiptNumber,
                      amountPaid: lastPaymentReceipt.amountPaid,
                      paymentDate: lastPaymentReceipt.paymentDate,
                      paymentMode: lastPaymentReceipt.paymentMode,
                      remainingBalance: lastPaymentReceipt.remainingBalance,
                      libraryContact: libraryContactPhone,
                      customTemplate: waReceiptMessage,
                      currency,
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      trackManualWhatsappOpen({
                        studentId: lastPaymentReceipt.studentId,
                        invoiceId: lastPaymentReceipt.invoiceId,
                        paymentId: lastPaymentReceipt.paymentId,
                        messageCategory: 'PAYMENT_RECEIPT',
                      })
                    }
                  >
                    <Button
                      type="button"
                      size="sm"
                      className="gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Send Receipt on WhatsApp
                      <ExternalLink className="h-3 w-3 opacity-80" />
                    </Button>
                  </a>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={!waReceiptAutoReady || sendReceiptMutation.isPending}
                    title={
                      waReceiptAutoReady
                        ? 'Send approved payment receipt via WhatsApp Cloud API'
                        : 'Automatic Payment Receipt requires Super Admin approval'
                    }
                    onClick={() =>
                      sendReceiptMutation.mutate({ paymentId: lastPaymentReceipt.paymentId })
                    }
                  >
                    <MessageCircle className="mr-1.5 h-3.5 w-3.5" />
                    Send Receipt on WhatsApp
                  </Button>
                )
              )}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label="Dismiss payment receipt prompt"
                onClick={() => setLastPaymentReceipt(null)}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {activeTab === 'invoices' && (
        <div className="space-y-4">
          {invoicesQuery.data && (
            <div className="grid gap-3 sm:grid-cols-3">
              <Card>
                <CardContent className="py-3">
                  <p className="text-xs text-muted-foreground">Total Billed</p>
                  <p className="text-xl font-bold">
                    {formatMoney(currency, invoicesQuery.data.summary.totalBilled)}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="py-3">
                  <p className="text-xs text-muted-foreground">Total Collected</p>
                  <p className="text-xl font-bold text-emerald-600">
                    {formatMoney(currency, invoicesQuery.data.summary.totalCollected)}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="py-3">
                  <p className="text-xs text-muted-foreground">Outstanding Dues</p>
                  <p className="text-xl font-bold text-rose-600">
                    {formatMoney(currency, invoicesQuery.data.summary.totalOutstanding)}
                  </p>
                </CardContent>
              </Card>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              <Input
                placeholder="Search invoice #, student..."
                className="w-60"
                value={invSearch}
                onChange={(e) => setInvSearch(e.target.value)}
              />
              <select
                aria-label="Filter invoice status"
                className="h-9 rounded-md border bg-background px-3 text-sm"
                value={invStatus}
                onChange={(e) => setInvStatus(e.target.value as InvoiceStatusValue | '')}
              >
                <option value="">All Statuses</option>
                {INVOICE_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <Button
              type="button"
              onClick={() => {
                setInvStudentId(students[0]?.id ?? '');
                setInvoiceModalOpen(true);
              }}
              disabled={isReadOnly || students.length === 0}
            >
              <Plus className="mr-2 h-4 w-4" />
              Create Invoice
            </Button>
          </div>

          {invoices.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                No invoices match your filter.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {invoices.map((inv) => (
                <Card key={inv.id}>
                  <CardContent className="space-y-3 pt-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold">
                            {inv.invoiceNumber}
                          </span>
                          <Badge
                            variant={
                              inv.status === 'PAID'
                                ? 'success'
                                : inv.status === 'OVERDUE'
                                  ? 'warning'
                                  : 'outline'
                            }
                          >
                            {inv.status}
                          </Badge>
                          {inv.membershipPlan && (
                            <Badge variant="secondary">{inv.membershipPlan}</Badge>
                          )}
                        </div>
                        <p className="text-sm font-medium">{inv.student.fullName}</p>
                        <p className="text-xs text-muted-foreground">
                          {inv.student.mobile} • Due: {formatDateBadge(inv.dueDate)}
                        </p>
                        {(inv.billingPeriodStart || inv.billingPeriodEnd) && (
                          <p className="mt-0.5 text-xs font-medium text-blue-900">
                            Billing Period:{' '}
                            {inv.billingPeriodStart ? formatDateBadge(inv.billingPeriodStart) : '—'} –{' '}
                            {inv.billingPeriodEnd ? formatDateBadge(inv.billingPeriodEnd) : '—'}
                          </p>
                        )}
                        {inv.items.length > 0 && (
                          <p className="text-[11px] text-muted-foreground">
                            {inv.items.map((item) => item.description).join(', ')}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {inv.balanceDue > 0 && inv.status !== 'VOID' && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={isReadOnly}
                            onClick={() => {
                              setPaymentInvoice(inv);
                              setPayAmount(String(inv.balanceDue));
                            }}
                          >
                            <CreditCard className="mr-1.5 h-3.5 w-3.5" />
                            Collect Payment
                          </Button>
                        )}
                        {inv.balanceDue > 0 && inv.status !== 'VOID' && waMode === 'MANUAL' && !isReadOnly && (
                          <a
                            href={buildManualWhatsappReminderUrl({
                              studentName: inv.student.fullName,
                              studentMobile: inv.student.mobile,
                              libraryName: libraryDisplayName,
                              currency,
                              balanceDue: inv.balanceDue,
                              dueDate: inv.dueDate,
                              seatNumber: inv.student.seatNumber,
                              invoiceNumber: inv.invoiceNumber,
                              ownerWhatsappNumber: waManualNumber || branding?.contactNumber || '',
                              customTemplate: waCustomMessage,
                            })}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() =>
                              trackManualWhatsappOpen({
                                studentId: inv.studentId,
                                invoiceId: inv.id,
                                messageCategory: 'FEE_REMINDER',
                              })
                            }
                          >
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="gap-1.5 border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              Send WhatsApp Reminder
                              <ExternalLink className="h-3 w-3 opacity-75" />
                            </Button>
                          </a>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setPrintInvoice(inv)}
                        >
                          <Printer className="mr-1.5 h-3.5 w-3.5" />
                          Print Preview
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            void downloadPdf(
                              `/owner/invoices/${inv.id}/pdf`,
                              `${inv.invoiceNumber}.pdf`,
                            )
                          }
                        >
                          <FileText className="mr-1.5 h-3.5 w-3.5" />
                          PDF
                        </Button>
                        {inv.paidAmount === 0 && inv.status !== 'VOID' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isReadOnly || voidMutation.isPending}
                            onClick={() => voidMutation.mutate(inv.id)}
                          >
                            Void
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3 rounded bg-muted/40 p-2.5 text-xs">
                      <div>
                        <span className="text-muted-foreground">Total:</span>{' '}
                        <strong>{formatMoney(currency, inv.totalAmount)}</strong>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Paid:</span>{' '}
                        <strong className="text-emerald-700">
                          {formatMoney(currency, inv.paidAmount)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Balance:</span>{' '}
                        <strong className="text-rose-700">
                          {formatMoney(currency, inv.balanceDue)}
                        </strong>
                      </div>
                    </div>

                    {inv.payments.length > 0 && (
                      <div className="flex flex-wrap gap-2 text-xs">
                        {inv.payments.map((p) => (
                          <div
                            key={p.id}
                            className="flex items-center gap-2 rounded border px-2 py-1"
                          >
                            <span>
                              {p.receipt?.receiptNumber ?? 'RCP'}:{' '}
                              {formatMoney(currency, p.amount)} ({p.method} • {formatDateBadge(p.paidAt)})
                            </span>
                            {p.receipt && (
                              <>
                                <button
                                  type="button"
                                  className="text-primary hover:underline"
                                  onClick={() =>
                                    void downloadPdf(
                                      `/owner/receipts/${p.receipt!.id}/pdf`,
                                      `${p.receipt!.receiptNumber}.pdf`,
                                    )
                                  }
                                >
                                  Receipt PDF
                                </button>
                                {waReceiptEnabled && !isReadOnly && (
                                  waMode === 'MANUAL' ? (
                                    <a
                                      href={buildManualWhatsappReceiptUrl({
                                        studentName: inv.student.fullName,
                                        studentMobile: inv.student.mobile,
                                        libraryName: libraryDisplayName,
                                        receiptNumber: p.receipt.receiptNumber,
                                        amountPaid: p.amount,
                                        paymentDate: p.paidAt,
                                        paymentMode: p.method,
                                        remainingBalance: inv.balanceDue,
                                        libraryContact: libraryContactPhone,
                                        customTemplate: waReceiptMessage,
                                        currency,
                                      })}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={() =>
                                        trackManualWhatsappOpen({
                                          studentId: inv.studentId,
                                          invoiceId: inv.id,
                                          paymentId: p.id,
                                          messageCategory: 'PAYMENT_RECEIPT',
                                        })
                                      }
                                      className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline"
                                    >
                                      <MessageCircle className="h-3 w-3" />
                                      Send Receipt on WhatsApp
                                    </a>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={!waReceiptAutoReady || sendReceiptMutation.isPending}
                                      title={
                                        waReceiptAutoReady
                                          ? 'Send payment receipt via WhatsApp Cloud API'
                                          : 'Automatic Payment Receipt requires Super Admin approval'
                                      }
                                      className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline disabled:opacity-50"
                                      onClick={() => sendReceiptMutation.mutate({ paymentId: p.id })}
                                    >
                                      <MessageCircle className="h-3 w-3" />
                                      Send Receipt on WhatsApp
                                    </button>
                                  )
                                )}
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'expenses' && (
        <div className="space-y-4">
          {expensesQuery.data && (
            <div className="grid gap-3 sm:grid-cols-3">
              <Card>
                <CardContent className="py-3">
                  <p className="text-xs text-muted-foreground">Monthly Collections</p>
                  <p className="text-xl font-bold text-emerald-600">
                    {formatMoney(currency, expensesQuery.data.summary.monthlyCollections)}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="py-3">
                  <p className="text-xs text-muted-foreground">Monthly Expenses</p>
                  <p className="text-xl font-bold text-rose-600">
                    {formatMoney(currency, expensesQuery.data.summary.totalExpenses)}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="py-3">
                  <p className="text-xs text-muted-foreground">Net Surplus</p>
                  <p className="text-xl font-bold">
                    {formatMoney(currency, expensesQuery.data.summary.netSurplus)}
                  </p>
                </CardContent>
              </Card>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Input
              type="month"
              aria-label="Expense month"
              className="w-44"
              value={expMonth}
              onChange={(e) => setExpMonth(e.target.value)}
            />
            <Button
              type="button"
              onClick={() => setExpModalOpen(true)}
              disabled={isReadOnly}
            >
              <Plus className="mr-2 h-4 w-4" />
              Add Expense
            </Button>
          </div>

          <Card>
            <CardContent className="divide-y p-0">
              {(expensesQuery.data?.expenses ?? []).length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No expenses logged for {expMonth}.
                </p>
              ) : (
                (expensesQuery.data?.expenses ?? []).map((exp) => (
                  <div
                    key={exp.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                  >
                    <div>
                      <span className="font-medium">{exp.title}</span>{' '}
                      <Badge variant="outline">{exp.category}</Badge>
                      <p className="text-xs text-muted-foreground">
                        {exp.expenseDate.slice(0, 10)} • {exp.method}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-semibold text-rose-600">
                        {formatMoney(currency, exp.amount)}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isReadOnly || deleteExpenseMutation.isPending}
                        onClick={() => deleteExpenseMutation.mutate(exp.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === 'whatsapp' && (
        <WhatsappRemindersSection
          overview={whatsappQuery.data}
          mode={waMode}
          manualNumber={waManualNumber}
          onManualNumberChange={setWaManualNumberDraft}
          onSaveManualNumber={() => saveWhatsappConfigMutation.mutate()}
          isSavingManualNumber={saveWhatsappConfigMutation.isPending}
          onSaveSchedule={(schedule) => saveWhatsappScheduleMutation.mutate(schedule)}
          isSavingSchedule={saveWhatsappScheduleMutation.isPending}
          onManualWhatsappOpen={(params) => {
            if (!isReadOnly) {
              void markManualWhatsappOpenedApi(params)
                .then(() => {
                  void queryClient.invalidateQueries({ queryKey: ['owner-notifications-drawer'] });
                  void queryClient.invalidateQueries({ queryKey: ['owner-notifications'] });
                  void queryClient.invalidateQueries({ queryKey: ['owner-notification-history'] });
                })
                .catch(() => undefined);
            }
          }}
          onSaveTemplate={(payload) => saveWhatsappTemplateMutation.mutate(payload)}
          isSavingTemplate={saveWhatsappTemplateMutation.isPending}
          onSendCloudReminder={(params) => sendReminderMutation.mutate(params)}
          isSendingCloudReminder={sendReminderMutation.isPending}
          libraryName={libraryDisplayName}
          currency={currency}
          isReadOnly={isReadOnly}
        />
      )}

      {invoiceModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-lg border bg-card p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Create Invoice</h2>
              <button
                type="button"
                onClick={() => setInvoiceModalOpen(false)}
                className="text-muted-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                createInvoiceMutation.mutate();
              }}
            >
              <div className="space-y-1">
                <Label htmlFor="inv-student">Student</Label>
                <select
                  id="inv-student"
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  value={invStudentId}
                  onChange={(e) => setInvStudentId(e.target.value)}
                  required
                >
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} ({s.mobile})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="inv-desc">Description</Label>
                <Input
                  id="inv-desc"
                  value={invDesc}
                  onChange={(e) => setInvDesc(e.target.value)}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="inv-amount">Amount</Label>
                  <Input
                    id="inv-amount"
                    type="number"
                    min="0"
                    value={invUnitPrice}
                    onChange={(e) => setInvUnitPrice(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="inv-due">Due Date</Label>
                  <Input
                    id="inv-due"
                    type="date"
                    value={invDueDate}
                    onChange={(e) => setInvDueDate(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="inv-discount">Discount</Label>
                  <Input
                    id="inv-discount"
                    type="number"
                    min="0"
                    value={invDiscount}
                    onChange={(e) => setInvDiscount(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="inv-late">Late Fee</Label>
                  <Input
                    id="inv-late"
                    type="number"
                    min="0"
                    value={invLateFee}
                    onChange={(e) => setInvLateFee(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="inv-extra">Extra Charges</Label>
                  <Input
                    id="inv-extra"
                    type="number"
                    min="0"
                    value={invExtra}
                    onChange={(e) => setInvExtra(e.target.value)}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setInvoiceModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={createInvoiceMutation.isPending}>
                  Generate Invoice
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {paymentInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-lg border bg-card p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold">
                Collect Payment ({paymentInvoice.invoiceNumber})
              </h2>
              <button
                type="button"
                onClick={() => setPaymentInvoice(null)}
                className="text-muted-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                paymentMutation.mutate();
              }}
            >
              <div className="space-y-1">
                <Label htmlFor="pay-amount">Amount</Label>
                <Input
                  id="pay-amount"
                  type="number"
                  min="1"
                  max={paymentInvoice.balanceDue}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="pay-method">Payment Method</Label>
                <select
                  id="pay-method"
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="pay-ref">Reference / Transaction ID</Label>
                <Input
                  id="pay-ref"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPaymentInvoice(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={paymentMutation.isPending}>
                  Confirm &amp; Issue Receipt
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {expModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-lg border bg-card p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Add Expense</h2>
              <button
                type="button"
                onClick={() => setExpModalOpen(false)}
                className="text-muted-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                createExpenseMutation.mutate();
              }}
            >
              <div className="space-y-1">
                <Label htmlFor="exp-cat">Category</Label>
                <select
                  id="exp-cat"
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value)}
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="exp-title">Title</Label>
                <Input
                  id="exp-title"
                  value={expTitle}
                  onChange={(e) => setExpTitle(e.target.value)}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="exp-amount">Amount</Label>
                  <Input
                    id="exp-amount"
                    type="number"
                    min="1"
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exp-date">Date</Label>
                  <Input
                    id="exp-date"
                    type="date"
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="exp-method">Payment Method</Label>
                <select
                  id="exp-method"
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  value={expMethod}
                  onChange={(e) => setExpMethod(e.target.value as PaymentMethod)}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setExpModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={createExpenseMutation.isPending}>
                  Save Expense
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {printInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-xl rounded-lg border bg-white p-6 text-slate-900 shadow-xl">
            <div className="mb-4 flex items-start justify-between border-b pb-4">
              <div className="flex items-center gap-3">
                {branding?.logoUrl && (
                  <img
                    src={branding.logoUrl}
                    alt="Library logo"
                    className="h-12 w-12 rounded object-contain"
                  />
                )}
                <div>
                  <h2 className="text-lg font-bold">
                    {branding?.libraryDisplayName ?? 'Library Receipt'}
                  </h2>
                  {branding?.address && (
                    <p className="text-xs text-slate-600">{branding.address}</p>
                  )}
                  {branding?.gstin && (
                    <p className="text-xs font-medium">GSTIN: {branding.gstin}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                aria-label="Close print preview"
                onClick={() => setPrintInvoice(null)}
                className="text-slate-500 hover:text-slate-800 print:hidden"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {branding?.receiptHeader && (
              <p className="mb-3 text-xs italic text-slate-600">{branding.receiptHeader}</p>
            )}
            <div className="mb-4 flex justify-between text-xs">
              <div>
                <p className="font-semibold">Billed To:</p>
                <p>{printInvoice.student.fullName}</p>
                <p>{printInvoice.student.mobile}</p>
              </div>
              <div className="text-right">
                <p className="font-mono font-semibold">{printInvoice.invoiceNumber}</p>
                {printInvoice.membershipPlan && <p>Plan: {printInvoice.membershipPlan}</p>}
                {(printInvoice.billingPeriodStart || printInvoice.billingPeriodEnd) && (
                  <p>
                    Period: {formatDateBadge(printInvoice.billingPeriodStart)} –{' '}
                    {formatDateBadge(printInvoice.billingPeriodEnd)}
                  </p>
                )}
                <p>Issue: {printInvoice.issueDate.slice(0, 10)}</p>
                <p>Due: {printInvoice.dueDate.slice(0, 10)}</p>
              </div>
            </div>
            <table className="mb-4 w-full border-t border-b text-xs">
              <thead>
                <tr className="border-b text-left">
                  <th className="py-2">Description</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {printInvoice.items.map((item) => (
                  <tr key={item.id} className="border-b last:border-0">
                    <td className="py-1.5">{item.description}</td>
                    <td className="py-1.5 text-right">{item.quantity}</td>
                    <td className="py-1.5 text-right">
                      {formatMoney(currency, item.totalPrice)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mb-4 space-y-1 text-right text-xs">
              <p>Total: {formatMoney(currency, printInvoice.totalAmount)}</p>
              <p>Paid: {formatMoney(currency, printInvoice.paidAmount)}</p>
              <p className="text-sm font-bold">
                Balance: {formatMoney(currency, printInvoice.balanceDue)}
              </p>
            </div>
            {(branding?.signatureUrl || branding?.stampUrl) && (
              <div className="mb-4 flex justify-end gap-6 pt-2">
                {branding.stampUrl && (
                  <img
                    src={branding.stampUrl}
                    alt="Stamp"
                    className="h-14 w-14 object-contain"
                  />
                )}
                {branding.signatureUrl && (
                  <img
                    src={branding.signatureUrl}
                    alt="Signature"
                    className="h-14 w-24 object-contain"
                  />
                )}
              </div>
            )}
            {branding?.receiptFooter && (
              <p className="border-t pt-2 text-center text-xs text-slate-600">
                {branding.receiptFooter}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2 print:hidden">
              <Button
                type="button"
                variant="outline"
                onClick={() => window.print()}
              >
                <Printer className="mr-1.5 h-4 w-4" />
                Print
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
