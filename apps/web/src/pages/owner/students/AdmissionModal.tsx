import {
  PAYMENT_METHODS,
  computeAdmissionEndDate,
  createAdmissionSchema,
  recordPaymentSchema,
  type FeeDurationTypeValue,
  type PaymentMethod,
} from '@librarypilot/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Eye,
  FileText,
  MessageCircle,
  Receipt,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AlertBanner } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ModalBody, ModalFooter, ModalHeader, ModalShell } from '@/components/ui/modal';
import { ApiClientError } from '@/lib/api';
import {
  fetchWhatsappOverviewApi,
  markManualWhatsappOpenedApi,
  recordPaymentApi,
  sendWhatsappReceiptApi,
  sendWhatsappWelcomeApi,
} from '@/lib/billingApi';
import type { ShiftDto } from '@/lib/floorPlanApi';
import {
  createAdmissionApi,
  type CreateAdmissionResponseDto,
  type ListStudentsResponseDto,
  type StudentListItemDto,
} from '@/lib/studentsAttendanceApi';
import {
  buildManualWhatsappReceiptUrl,
  buildManualWhatsappWelcomeUrl,
} from '@/lib/whatsappReminder';
import { useAuthStore } from '@/store/authStore';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';

function formatDisplayDate(iso: string | null | undefined): string {
  if (!iso) return 'Open-ended';
  const dt = new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

interface Props {
  student: StudentListItemDto;
  feeStructures: ListStudentsResponseDto['feeStructures'];
  seats: ListStudentsResponseDto['seats'];
  shifts: ShiftDto[];
  onClose: () => void;
  onSuccess: (message: string) => void;
  onViewStudent?: (studentId: string) => void;
}

export function AdmissionModal({
  student,
  feeStructures,
  seats,
  shifts,
  onClose,
  onSuccess,
  onViewStudent,
}: Props) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { user, accessToken } = useAuthStore();
  const isReadOnly = user?.inspection?.readOnly === true;

  const [idempotencyKey] = useState(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `adm-${crypto.randomUUID()}`
      : `adm-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );

  const [feeStructureId, setFeeStructureId] = useState(feeStructures[0]?.id ?? '');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [endDateManual, setEndDateManual] = useState(false);
  const [discountAmount, setDiscountAmount] = useState('0');
  const [extraCharges, setExtraCharges] = useState('0');
  const [initialPaymentAmount, setInitialPaymentAmount] = useState('0');
  const [initialPaymentMethod, setInitialPaymentMethod] = useState<PaymentMethod>('CASH');
  const [initialPaymentRef, setInitialPaymentRef] = useState('');
  const [seatId, setSeatId] = useState('');
  const [shiftId, setShiftId] = useState(feeStructures[0]?.shiftId ?? '');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [createdResult, setCreatedResult] = useState<CreateAdmissionResponseDto | null>(null);
  const [collectOpen, setCollectOpen] = useState(false);
  const [collectAmount, setCollectAmount] = useState('');
  const [collectMethod, setCollectMethod] = useState<PaymentMethod>('UPI');
  const [collectRef, setCollectRef] = useState('');
  const [collectError, setCollectError] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [waFeedback, setWaFeedback] = useState<string | null>(null);

  const whatsappQuery = useQuery({
    queryKey: ['owner-whatsapp'],
    queryFn: fetchWhatsappOverviewApi,
    enabled: Boolean(createdResult),
  });

  const waConfig = whatsappQuery.data?.config;
  const waMode = waConfig?.whatsappReminderMode ?? 'MANUAL';
  const waLibraryName = whatsappQuery.data?.libraryName || user?.tenantName || 'Study Library';
  const waCurrency = whatsappQuery.data?.currency || 'INR';
  const waContact = waConfig?.whatsappManualNumber || waConfig?.contactNumber || '';
  const waWelcomeEnabled = waConfig?.whatsappWelcomeEnabled ?? true;
  const waWelcomeMessage = waConfig?.whatsappWelcomeMessage ?? '';
  const waWelcomeAutoReady = Boolean(
    waMode === 'AUTOMATIC' &&
      waConfig?.whatsappEnabled &&
      waConfig?.whatsappPhoneId &&
      waConfig?.whatsappWelcomeAutoEnabled &&
      waConfig?.whatsappWelcomeTemplateApproved &&
      waWelcomeEnabled,
  );
  const waReceiptEnabled = waConfig?.whatsappReceiptEnabled ?? true;
  const waReceiptMessage = waConfig?.whatsappReceiptMessage ?? '';
  const waReceiptAutoReady = Boolean(
    waMode === 'AUTOMATIC' &&
      waConfig?.whatsappEnabled &&
      waConfig?.whatsappPhoneId &&
      waConfig?.whatsappReceiptAutoEnabled &&
      waConfig?.whatsappReceiptTemplateApproved &&
      waReceiptEnabled,
  );

  const sendWelcomeMutation = useMutation({
    mutationFn: (admissionId: string) =>
      sendWhatsappWelcomeApi({ studentId: student.id, admissionId }),
    onSuccess: (res) => {
      if (res.log.status === 'FAILED') {
        setPdfError(res.log.errorMessage ?? 'Welcome WhatsApp dispatch failed');
      } else {
        setWaFeedback(
          res.deduplicated
            ? 'Welcome WhatsApp already dispatched for this admission.'
            : 'Welcome WhatsApp sent via Cloud API.',
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['owner-whatsapp'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-notifications'] });
    },
    onError: (err) => {
      setPdfError(err instanceof ApiClientError ? err.message : 'Failed to send Welcome WhatsApp');
    },
  });

  const sendReceiptMutation = useMutation({
    mutationFn: (paymentId: string) => sendWhatsappReceiptApi({ paymentId }),
    onSuccess: (res) => {
      if (res.log.status === 'FAILED') {
        setPdfError(res.log.errorMessage ?? 'Payment receipt WhatsApp dispatch failed');
      } else {
        setWaFeedback(
          res.deduplicated
            ? 'Payment receipt already sent on WhatsApp.'
            : 'Payment receipt sent via Cloud API.',
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['owner-whatsapp'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-notifications'] });
    },
    onError: (err) => {
      setPdfError(err instanceof ApiClientError ? err.message : 'Failed to send WhatsApp receipt');
    },
  });

  const selectedFee = feeStructures.find((f) => f.id === feeStructureId) ?? null;

  useEffect(() => {
    if (endDateManual) return;
    if (!selectedFee || !startDate) {
      setEndDate('');
      return;
    }
    const calc = computeAdmissionEndDate(
      startDate,
      selectedFee.durationType as FeeDurationTypeValue,
      selectedFee.durationDays,
    );
    setEndDate(calc.endDate);
  }, [selectedFee, startDate, endDateManual]);

  const baseFee = selectedFee ? Number(selectedFee.baseAmount) : 0;
  const extraVal = Math.max(0, Number(extraCharges || 0));
  const rawDiscount = Math.max(0, Number(discountAmount || 0));
  const appliedDiscount = Math.min(baseFee + extraVal, rawDiscount);
  const expectedInvoiceTotal = Math.max(
    0,
    Math.round((baseFee + extraVal - appliedDiscount) * 100) / 100,
  );
  const willAutoInvoice = Boolean(selectedFee) || extraVal > 0;
  const initialPayVal = Math.max(0, Number(initialPaymentAmount || 0));
  const expectedPending = Math.max(
    0,
    Math.round((expectedInvoiceTotal - initialPayVal) * 100) / 100,
  );

  function invalidateAfterAdmission() {
    void queryClient.invalidateQueries({ queryKey: ['owner-students'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-renewals'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-invoices'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-expenses'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-whatsapp'] });
    void queryClient.invalidateQueries({ queryKey: ['student-profile', student.id] });
    void queryClient.invalidateQueries({ queryKey: ['owner-seats'] });
    void queryClient.invalidateQueries({ queryKey: ['floor-plan-workspace'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-notifications'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-notifications-drawer'] });
  }

  const mutation = useMutation({
    mutationFn: async () => {
      const parsed = createAdmissionSchema.safeParse({
        feeStructureId: feeStructureId || null,
        startDate,
        endDate: endDate || undefined,
        discountAmount: Number(discountAmount || 0),
        extraCharges: Number(extraCharges || 0),
        generateInvoice: true,
        initialPaymentAmount: Number(initialPaymentAmount || 0),
        initialPaymentMethod,
        initialPaymentReferenceNo: initialPaymentRef.trim() || undefined,
        idempotencyKey,
        notes: notes || undefined,
        seatId: seatId || undefined,
        shiftId: shiftId || undefined,
      });

      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Invalid admission details');
      }
      return createAdmissionApi(student.id, parsed.data);
    },
    onSuccess: (res) => {
      invalidateAfterAdmission();
      setCreatedResult(res);
      const invPart = res.invoice ? ` Invoice ${res.invoice.invoiceNumber} generated.` : '';
      onSuccess(`Admission created for ${student.fullName}.${invPart}`);
    },
    onError: (err) => {
      setError(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Failed to create admission',
      );
    },
  });

  const collectPaymentMutation = useMutation({
    mutationFn: async () => {
      if (!createdResult?.invoice) throw new Error('No invoice available');
      const parsed = recordPaymentSchema.safeParse({
        invoiceId: createdResult.invoice.id,
        amount: Number(collectAmount),
        method: collectMethod,
        referenceNo: collectRef.trim() || undefined,
      });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Invalid payment details');
      }
      return recordPaymentApi(parsed.data);
    },
    onSuccess: (res) => {
      invalidateAfterAdmission();
      setCollectOpen(false);
      setCollectError(null);
      setCollectRef('');
      setCreatedResult((prev) =>
        prev && prev.invoice
          ? {
              ...prev,
              invoice: {
                ...prev.invoice,
                paidAmount: res.invoice.paidAmount,
                status: res.invoice.status,
              },
              payment: {
                id: res.payment.id,
                amount: res.payment.amount,
                method: res.payment.method,
                referenceNo: res.payment.referenceNo,
                paidAt: res.payment.paidAt,
              },
              receipt: res.receipt,
            }
          : prev,
      );
    },
    onError: (err) => {
      setCollectError(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Could not record payment',
      );
    },
  });

  async function downloadInvoicePdf(invoiceId: string, invoiceNumber: string) {
    try {
      setPdfError(null);
      const res = await fetch(`${API_BASE}/owner/invoices/${invoiceId}/pdf`, {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      });
      if (!res.ok) throw new Error('Could not generate Invoice PDF');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${invoiceNumber}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'PDF download failed');
    }
  }

  const selectedSeatObj = seats.find((s) => s.id === seatId) ?? null;
  const selectedShiftObj = shifts.find((s) => s.id === shiftId) ?? null;

  return (
    <ModalShell
      size="xl"
      ariaLabel={createdResult ? 'Admission Created Successfully' : 'New Student Admission'}
      onClose={onClose}
    >
      <div className="max-h-[92vh] flex-1 overflow-y-auto p-5 sm:p-6">
        {createdResult ? (
          <div className="space-y-4">
            <div className="flex items-start justify-between border-b pb-3">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="h-6 w-6 text-emerald-600" />
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Admission Created Successfully
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {createdResult.admission.admissionNo}
                    {createdResult.isFutureScheduled ? ' • Scheduled Future Start' : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close admission success modal"
                onClick={onClose}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {pdfError && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {pdfError}
              </div>
            )}

            {waFeedback && (
              <div className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                {waFeedback}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3.5 text-xs space-y-1.5">
                <p className="font-semibold text-blue-950 border-b border-blue-200/70 pb-1">
                  Admission &amp; Seat Summary
                </p>
                <p>
                  Student: <strong>{student.fullName}</strong>
                </p>
                <p>
                  Membership:{' '}
                  <strong>
                    {createdResult.admission.feeStructure?.name || 'Standard Admission'}
                  </strong>
                </p>
                <p>
                  Start Date: <strong>{formatDisplayDate(createdResult.admission.startDate)}</strong>
                </p>
                <p>
                  End Date: <strong>{formatDisplayDate(createdResult.admission.endDate)}</strong>
                </p>
                <p>
                  Seat:{' '}
                  <strong>
                    {createdResult.booking?.seat?.seatNumber
                      ? `Seat #${createdResult.booking.seat.seatNumber}`
                      : 'Unassigned'}
                  </strong>
                </p>
                <p>
                  Shift:{' '}
                  <strong>{createdResult.booking?.shift?.name || 'Unassigned'}</strong>
                </p>
              </div>

              <div className="rounded-lg border border-orange-200 bg-orange-50/50 p-3.5 text-xs space-y-1.5">
                <p className="font-semibold text-orange-950 border-b border-orange-200/70 pb-1">
                  Generated Invoice &amp; Payment
                </p>
                {createdResult.invoice ? (
                  <>
                    <p>
                      Invoice:{' '}
                      <strong className="font-mono">{createdResult.invoice.invoiceNumber}</strong>
                    </p>
                    <p>
                      Invoice Amount:{' '}
                      <strong>
                        INR {createdResult.invoice.totalAmount.toLocaleString('en-IN')}
                      </strong>
                    </p>
                    <p>
                      Paid:{' '}
                      <strong className="text-emerald-700">
                        INR {createdResult.invoice.paidAmount.toLocaleString('en-IN')}
                      </strong>{' '}
                      • Pending:{' '}
                      <strong className="text-amber-800">
                        INR{' '}
                        {Math.max(
                          0,
                          createdResult.invoice.totalAmount - createdResult.invoice.paidAmount,
                        ).toLocaleString('en-IN')}
                      </strong>
                    </p>
                    <div className="flex items-center gap-1.5">
                      <span>Payment Status:</span>
                      <Badge
                        variant={
                          createdResult.invoice.status === 'PAID'
                            ? 'success'
                            : createdResult.invoice.status === 'PARTIAL'
                              ? 'warning'
                              : 'outline'
                        }
                      >
                        {createdResult.invoice.status}
                      </Badge>
                    </div>
                    {createdResult.receipt && (
                      <p className="text-[11px] text-emerald-800">
                        Receipt issued: <strong>{createdResult.receipt.receiptNumber}</strong>
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-muted-foreground">
                    No invoice generated (no membership fee plan or extra charge configured).
                  </p>
                )}
              </div>
            </div>

            {collectOpen && createdResult.invoice && (
              <form
                className="rounded-lg border bg-slate-50 p-3.5 text-xs space-y-2.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  setCollectError(null);
                  collectPaymentMutation.mutate();
                }}
              >
                <p className="font-semibold text-slate-900">
                  Collect Payment ({createdResult.invoice.invoiceNumber})
                </p>
                {collectError && (
                  <div className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-destructive">
                    {collectError}
                  </div>
                )}
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label htmlFor="adm-collect-amount">Amount (INR)</Label>
                    <Input
                      id="adm-collect-amount"
                      type="number"
                      min="1"
                      max={Math.max(
                        1,
                        createdResult.invoice.totalAmount - createdResult.invoice.paidAmount,
                      )}
                      value={collectAmount}
                      onChange={(e) => setCollectAmount(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="adm-collect-method">Method</Label>
                    <select
                      id="adm-collect-method"
                      className="h-9 w-full rounded-md border bg-background px-2.5 text-sm"
                      value={collectMethod}
                      onChange={(e) => setCollectMethod(e.target.value as PaymentMethod)}
                    >
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="adm-collect-ref">Ref / Txn ID</Label>
                    <Input
                      id="adm-collect-ref"
                      value={collectRef}
                      onChange={(e) => setCollectRef(e.target.value)}
                      placeholder="Optional"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => setCollectOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={collectPaymentMutation.isPending}>
                    {collectPaymentMutation.isPending ? 'Recording...' : 'Confirm & Issue Receipt'}
                  </Button>
                </div>
              </form>
            )}

            <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
              {waWelcomeEnabled && !isReadOnly && (
                waMode === 'MANUAL' ? (
                  <a
                    href={buildManualWhatsappWelcomeUrl({
                      studentName: student.fullName,
                      studentMobile: student.mobile,
                      libraryName: waLibraryName,
                      seatNumber: createdResult.booking?.seat?.seatNumber
                        ? `Seat #${createdResult.booking.seat.seatNumber}`
                        : 'To be assigned',
                      shiftName: createdResult.booking?.shift?.name || 'Standard Shift',
                      startDate: createdResult.admission.startDate,
                      endDate: createdResult.admission.endDate,
                      libraryContact: waContact,
                      customTemplate: waWelcomeMessage,
                      currency: waCurrency,
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      void markManualWhatsappOpenedApi({
                        studentId: student.id,
                        admissionId: createdResult.admission.id,
                        messageCategory: 'ADMISSION_WELCOME',
                      }).catch(() => undefined);
                    }}
                  >
                    <Button
                      type="button"
                      size="sm"
                      className="gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Send Welcome WhatsApp
                      <ExternalLink className="h-3 w-3 opacity-80" />
                    </Button>
                  </a>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={
                      !waWelcomeAutoReady ||
                      student.whatsappOptIn === false ||
                      sendWelcomeMutation.isPending
                    }
                    title={
                      waWelcomeAutoReady
                        ? 'Send approved Admission Welcome via WhatsApp Cloud API'
                        : 'Automatic Welcome message requires Super Admin approval'
                    }
                    onClick={() => sendWelcomeMutation.mutate(createdResult.admission.id)}
                  >
                    <MessageCircle className="mr-1.5 h-3.5 w-3.5" />
                    Send Welcome WhatsApp
                  </Button>
                )
              )}
              {createdResult.receipt &&
                createdResult.payment &&
                createdResult.invoice &&
                waReceiptEnabled &&
                !isReadOnly && (
                  waMode === 'MANUAL' ? (
                    <a
                      href={buildManualWhatsappReceiptUrl({
                        studentName: student.fullName,
                        studentMobile: student.mobile,
                        libraryName: waLibraryName,
                        receiptNumber: createdResult.receipt.receiptNumber,
                        amountPaid: createdResult.payment.amount,
                        paymentDate: createdResult.payment.paidAt,
                        paymentMode: createdResult.payment.method,
                        remainingBalance: Math.max(
                          0,
                          Math.round(
                            (createdResult.invoice.totalAmount - createdResult.invoice.paidAmount) *
                              100,
                          ) / 100,
                        ),
                        libraryContact: waContact,
                        customTemplate: waReceiptMessage,
                        currency: waCurrency,
                      })}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        void markManualWhatsappOpenedApi({
                          studentId: student.id,
                          invoiceId: createdResult.invoice!.id,
                          paymentId: createdResult.payment!.id,
                          messageCategory: 'PAYMENT_RECEIPT',
                        }).catch(() => undefined);
                      }}
                    >
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="gap-1.5 border-emerald-300 text-emerald-700 hover:bg-emerald-50"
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
                      variant="outline"
                      disabled={
                        !waReceiptAutoReady ||
                        student.whatsappOptIn === false ||
                        sendReceiptMutation.isPending
                      }
                      title={
                        waReceiptAutoReady
                          ? 'Send approved Payment Receipt via WhatsApp Cloud API'
                          : 'Automatic Payment Receipt requires Super Admin approval'
                      }
                      onClick={() => sendReceiptMutation.mutate(createdResult.payment!.id)}
                    >
                      <MessageCircle className="mr-1.5 h-3.5 w-3.5" />
                      Send Receipt on WhatsApp
                    </Button>
                  )
                )}
              {createdResult.invoice && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const invNo = createdResult.invoice!.invoiceNumber;
                      onClose();
                      navigate(`/owner/billing?search=${encodeURIComponent(invNo)}`);
                    }}
                  >
                    <Receipt className="mr-1.5 h-3.5 w-3.5" />
                    View Invoice
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void downloadInvoicePdf(
                        createdResult.invoice!.id,
                        createdResult.invoice!.invoiceNumber,
                      )
                    }
                  >
                    <FileText className="mr-1.5 h-3.5 w-3.5" />
                    Download Invoice PDF
                  </Button>
                  {createdResult.invoice.totalAmount - createdResult.invoice.paidAmount > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setCollectAmount(
                          String(
                            Math.max(
                              0,
                              createdResult.invoice!.totalAmount -
                                createdResult.invoice!.paidAmount,
                            ),
                          ),
                        );
                        setCollectOpen(true);
                      }}
                    >
                      <CreditCard className="mr-1.5 h-3.5 w-3.5" />
                      Collect Payment
                    </Button>
                  )}
                </>
              )}
              {onViewStudent && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    onClose();
                    onViewStudent(student.id);
                  }}
                >
                  <Eye className="mr-1.5 h-3.5 w-3.5" />
                  View Student
                </Button>
              )}
              <Button type="button" size="sm" variant="secondary" onClick={onClose}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="mb-4 flex items-center justify-between border-b pb-3">
              <div>
                <h2 className="text-lg font-semibold">New Student Admission</h2>
                <p className="text-xs text-muted-foreground">
                  {student.fullName} ({student.mobile})
                </p>
              </div>
              <button
                type="button"
                aria-label="Close admission modal"
                onClick={onClose}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {error && (
              <div className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </div>
            )}

            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                setError(null);
                mutation.mutate();
              }}
            >
              <div className="space-y-1">
                <Label htmlFor="adm-fee">Membership / Fee Plan</Label>
                <select
                  id="adm-fee"
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  value={feeStructureId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setFeeStructureId(nextId);
                    setEndDateManual(false);
                    const nextFee = feeStructures.find((f) => f.id === nextId);
                    if (nextFee?.shiftId && !shiftId) {
                      setShiftId(nextFee.shiftId);
                    }
                    if (nextFee?.seatId && !seatId) {
                      setSeatId(nextFee.seatId);
                    }
                  }}
                >
                  <option value="">No preset fee plan (zero fee)</option>
                  {feeStructures.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} (INR {f.baseAmount} / {f.durationType})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="adm-start">Membership Start Date</Label>
                  <Input
                    id="adm-start"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="adm-end">Membership End Date</Label>
                  <Input
                    id="adm-end"
                    type="date"
                    value={endDate}
                    onChange={(e) => {
                      setEndDate(e.target.value);
                      setEndDateManual(Boolean(e.target.value));
                    }}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="adm-seat">Assign Seat (Optional)</Label>
                  <select
                    id="adm-seat"
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    value={seatId}
                    onChange={(e) => setSeatId(e.target.value)}
                  >
                    <option value="">Assign later</option>
                    {seats.map((seat) => (
                      <option key={seat.id} value={seat.id}>
                        Seat #{seat.seatNumber}
                        {seat.label ? ` (${seat.label})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="adm-shift">Assign Shift (Optional)</Label>
                  <select
                    id="adm-shift"
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    value={shiftId}
                    onChange={(e) => setShiftId(e.target.value)}
                  >
                    <option value="">Select shift</option>
                    {shifts.map((shift) => (
                      <option key={shift.id} value={shift.id}>
                        {shift.shortLabel} — {shift.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="adm-discount">Discount (INR)</Label>
                  <Input
                    id="adm-discount"
                    type="number"
                    min="0"
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="adm-extra">Additional Charges / Deposit (INR)</Label>
                  <Input
                    id="adm-extra"
                    type="number"
                    min="0"
                    value={extraCharges}
                    onChange={(e) => setExtraCharges(e.target.value)}
                  />
                </div>
              </div>

              {/* Fee Breakdown & Expected Invoice Card (Blue + Orange Theme) */}
              <div className="rounded-xl border border-blue-200 bg-gradient-to-r from-blue-50/70 to-orange-50/60 p-3.5 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200/70 pb-1.5">
                  <span className="font-semibold text-blue-950">
                    Admission &amp; Invoice Breakdown
                  </span>
                  <Badge variant="outline" className="border-orange-300 bg-white text-orange-900">
                    {selectedFee ? selectedFee.name : 'No Fee Plan'}
                  </Badge>
                </div>
                <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2 text-slate-700">
                  <div>
                    Period:{' '}
                    <strong>
                      {formatDisplayDate(startDate)} – {endDate ? formatDisplayDate(endDate) : 'Open'}
                    </strong>
                  </div>
                  <div>
                    Seat &amp; Shift:{' '}
                    <strong>
                      {selectedSeatObj ? `Seat #${selectedSeatObj.seatNumber}` : 'Unassigned'}
                      {selectedShiftObj ? ` • ${selectedShiftObj.name}` : ''}
                    </strong>
                  </div>
                  <div>
                    Plan Fee: <strong>INR {baseFee.toLocaleString('en-IN')}</strong>
                  </div>
                  <div>
                    Discount: <strong>- INR {appliedDiscount.toLocaleString('en-IN')}</strong>
                  </div>
                  {extraVal > 0 && (
                    <div>
                      Additional Charges: <strong>+ INR {extraVal.toLocaleString('en-IN')}</strong>
                    </div>
                  )}
                  <div>
                    Expected Invoice Amount:{' '}
                    <strong className="text-orange-950">
                      INR {expectedInvoiceTotal.toLocaleString('en-IN')}
                    </strong>
                  </div>
                </div>
                {willAutoInvoice && (
                  <p className="rounded border border-blue-200 bg-white/80 px-2.5 py-1.5 text-[11px] font-medium text-blue-900">
                    An invoice will be generated automatically after successful admission.
                  </p>
                )}
              </div>

              {willAutoInvoice && expectedInvoiceTotal > 0 && (
                <div className="rounded-lg border bg-slate-50 p-3 text-xs space-y-2">
                  <p className="font-semibold text-slate-800">
                    Initial Payment During Admission (Optional — Leave 0 for UNPAID)
                  </p>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <div className="space-y-1">
                      <Label htmlFor="adm-init-pay">Initial Payment (INR)</Label>
                      <Input
                        id="adm-init-pay"
                        type="number"
                        min="0"
                        max={expectedInvoiceTotal}
                        value={initialPaymentAmount}
                        onChange={(e) => setInitialPaymentAmount(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="adm-init-method">Method</Label>
                      <select
                        id="adm-init-method"
                        className="h-9 w-full rounded-md border bg-background px-2.5 text-sm"
                        value={initialPaymentMethod}
                        onChange={(e) => setInitialPaymentMethod(e.target.value as PaymentMethod)}
                      >
                        {PAYMENT_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="adm-init-ref">Reference ID</Label>
                      <Input
                        id="adm-init-ref"
                        placeholder="Optional"
                        value={initialPaymentRef}
                        onChange={(e) => setInitialPaymentRef(e.target.value)}
                      />
                    </div>
                  </div>
                  {initialPayVal > 0 && (
                    <p className="text-[11px] text-slate-600">
                      Paid: <strong>INR {initialPayVal.toLocaleString('en-IN')}</strong> • Remaining
                      Pending: <strong>INR {expectedPending.toLocaleString('en-IN')}</strong> (
                      {expectedPending === 0 ? 'PAID' : 'PARTIAL'})
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-1">
                <Label htmlFor="adm-notes">Notes</Label>
                <Input
                  id="adm-notes"
                  placeholder="Optional admission notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" variant="orange" disabled={mutation.isPending}>
                  {mutation.isPending ? 'Saving...' : 'Confirm Admission'}
                </Button>
              </div>
            </form>
          </>
        )}
      </div>
    </ModalShell>
  );
}
