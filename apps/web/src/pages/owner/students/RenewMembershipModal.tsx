import { type ExpiredStartMode, type RenewalDurationValue } from '@librarypilot/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CalendarCheck2, CheckCircle2, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError } from '@/lib/api';
import {
  executeStudentRenewalApi,
  fetchRenewalPreviewApi,
} from '@/lib/studentsAttendanceApi';

interface Props {
  studentId: string;
  admissionId?: string | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

const DURATION_OPTIONS: Array<{ value: RenewalDurationValue; label: string }> = [
  { value: '1_MONTH', label: '1 Month' },
  { value: '2_MONTHS', label: '2 Months' },
  { value: '3_MONTHS', label: '3 Months' },
  { value: 'WEEKLY', label: '1 Week (7 Days)' },
  { value: 'DAILY', label: '1 Day' },
  { value: 'CUSTOM', label: 'Custom Duration (Days)' },
];

function formatDisplayDate(iso: string | null | undefined): string {
  if (!iso) return 'Not set';
  const dt = new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

function getValidityBadgeInfo(
  status: 'EXPIRED' | 'EXPIRING_TODAY' | 'EXPIRING_SOON' | 'ACTIVE' | 'MISSING_EXPIRY',
): {
  label: string;
  variant: 'default' | 'secondary' | 'outline' | 'success' | 'warning';
  className?: string;
} {
  switch (status) {
    case 'ACTIVE':
      return { label: 'Active', variant: 'success' };
    case 'EXPIRING_TODAY':
      return { label: 'Expires Today', variant: 'warning' };
    case 'EXPIRING_SOON':
      return { label: 'Expiring Soon', variant: 'warning' };
    case 'EXPIRED':
      return {
        label: 'Expired',
        variant: 'outline',
        className: 'border-red-300 bg-red-100 text-red-800',
      };
    case 'MISSING_EXPIRY':
      return {
        label: 'Expiry Missing',
        variant: 'outline',
        className: 'border-red-300 bg-red-100 text-red-800',
      };
  }
}

function getPaymentStatusLabel(status: 'PAID' | 'PARTIAL' | 'UNPAID' | 'NO_INVOICE'): string {
  switch (status) {
    case 'PAID':
      return 'Paid';
    case 'PARTIAL':
      return 'Partially Paid';
    case 'UNPAID':
      return 'Unpaid';
    case 'NO_INVOICE':
      return 'No Invoice';
  }
}

export function RenewMembershipModal({
  studentId,
  admissionId,
  onClose,
  onSuccess,
}: Props) {
  const queryClient = useQueryClient();
  const [idempotencyKey] = useState(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `ren-${crypto.randomUUID()}`
      : `ren-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );

  const [durationOption, setDurationOption] = useState<RenewalDurationValue>('1_MONTH');
  const [customDays, setCustomDays] = useState('30');
  const [seatId, setSeatId] = useState<string | undefined>(undefined);
  const [shiftId, setShiftId] = useState<string | undefined>(undefined);
  const [feeStructureId, setFeeStructureId] = useState<string | undefined>(undefined);
  const [discountAmount, setDiscountAmount] = useState<string>('0');
  const [discountInitialized, setDiscountInitialized] = useState(false);
  const [extraCharges, setExtraCharges] = useState<string>('0');
  const [generateInvoice, setGenerateInvoice] = useState(true);
  const [notes, setNotes] = useState('');
  const [expiredStartMode, setExpiredStartMode] = useState<ExpiredStartMode>('TODAY');
  const [resolvedCurrentEndDate, setResolvedCurrentEndDate] = useState('');
  const [confirmedReview, setConfirmedReview] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const previewQuery = useQuery({
    queryKey: [
      'renewal-preview',
      studentId,
      admissionId,
      durationOption,
      durationOption === 'CUSTOM' ? customDays : null,
      seatId ?? null,
      shiftId ?? null,
      feeStructureId ?? null,
      discountInitialized ? discountAmount : 'auto',
      extraCharges,
      expiredStartMode,
      resolvedCurrentEndDate || null,
    ],
    placeholderData: keepPreviousData,
    queryFn: () =>
      fetchRenewalPreviewApi(studentId, {
        admissionId: admissionId ?? undefined,
        durationOption,
        customDays: durationOption === 'CUSTOM' ? Math.max(1, Number(customDays) || 30) : undefined,
        seatId: seatId === undefined ? undefined : seatId || null,
        shiftId: shiftId === undefined ? undefined : shiftId || null,
        feeStructureId: feeStructureId === undefined ? undefined : feeStructureId || null,
        discountAmount: discountInitialized ? Number(discountAmount || 0) : undefined,
        extraCharges: Number(extraCharges || 0),
        expiredStartMode,
        resolvedCurrentEndDate: resolvedCurrentEndDate || undefined,
      }),
  });

  const preview = previewQuery.data;

  useEffect(() => {
    if (!preview) return;
    if (seatId === undefined) {
      setSeatId(preview.selectedSeat?.id ?? '');
    }
    if (shiftId === undefined) {
      setShiftId(preview.selectedShift?.id ?? '');
    }
    if (feeStructureId === undefined) {
      setFeeStructureId(preview.selectedFeeStructure?.id ?? '');
    }
    if (!discountInitialized) {
      setDiscountAmount(String(preview.feeBreakdown.discountAmount));
      setDiscountInitialized(true);
    }
  }, [preview, seatId, shiftId, feeStructureId, discountInitialized]);

  const renewMutation = useMutation({
    mutationFn: () =>
      executeStudentRenewalApi(studentId, {
        admissionId: preview?.currentMembership.admissionId ?? admissionId ?? null,
        bookingId: preview?.currentBooking?.bookingId ?? null,
        durationOption,
        customDays:
          durationOption === 'CUSTOM' ? Math.max(1, Number(customDays) || 30) : null,
        newStartDate: preview?.proposedPeriod.newStartDate ?? undefined,
        expiredStartMode,
        resolvedCurrentEndDate: resolvedCurrentEndDate || undefined,
        seatId: seatId ? seatId : null,
        shiftId: shiftId ? shiftId : null,
        feeStructureId: feeStructureId ? feeStructureId : null,
        discountAmount: Math.max(0, Number(discountAmount || 0)),
        extraCharges: Math.max(0, Number(extraCharges || 0)),
        generateInvoice,
        notes: notes.trim() || undefined,
        idempotencyKey,
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['owner-renewals'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-students'] });
      void queryClient.invalidateQueries({ queryKey: ['student-profile', studentId] });
      void queryClient.invalidateQueries({ queryKey: ['owner-seats'] });
      void queryClient.invalidateQueries({ queryKey: ['floor-plan-workspace'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-invoices'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-whatsapp'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-notifications-drawer'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });

      const invPart = res.invoice ? ` Invoice ${res.invoice.invoiceNumber} issued.` : '';
      onSuccess(
        `Membership renewed for ${preview?.student.fullName ?? 'student'} through ${res.admission.endDate?.slice(0, 10) ?? ''}.${invPart}`,
      );
      onClose();
    },
    onError: (err) => {
      setSubmitError(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Could not complete renewal',
      );
    },
  });

  const currency = preview?.currency ?? 'INR';
  const hasConflict = Boolean(preview?.seatConflict.hasConflict);
  const needsExpiryResolution = Boolean(
    preview && (preview.proposedPeriod.expiryMissing || !preview.proposedPeriod.newStartDate),
  );
  const canSubmit =
    !previewQuery.isLoading &&
    Boolean(preview) &&
    !hasConflict &&
    !needsExpiryResolution &&
    (!seatId || Boolean(shiftId)) &&
    confirmedReview &&
    !renewMutation.isPending;
  const selectedDurationLabel =
    DURATION_OPTIONS.find((d) => d.value === durationOption)?.label ?? durationOption;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        role="dialog"
        aria-label="Renew Student Membership"
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border bg-card p-6 shadow-xl"
      >
        <div className="mb-4 flex items-center justify-between border-b pb-3">
          <div className="flex items-center gap-2">
            <RefreshCw className="h-5 w-5 text-primary" />
            <div>
              <h2 className="text-lg font-semibold">Renew Student Membership</h2>
              {preview && (
                <p className="text-xs text-muted-foreground">
                  {preview.student.fullName} ({preview.student.mobile})
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            aria-label="Close renewal modal"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {submitError && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {submitError}
          </div>
        )}

        {previewQuery.isLoading || !preview ? (
          <div className="py-10 text-center text-sm text-muted-foreground">
            Calculating membership dates, seat availability, and fee breakdown...
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              setSubmitError(null);
              renewMutation.mutate();
            }}
          >
            {/* Missing Expiry Date Resolution Banner */}
            {preview.currentMembership.expiryMissing && (
              <div
                role="alert"
                className="rounded-lg border border-red-300 bg-red-50 p-3.5 text-xs text-red-900 space-y-2"
              >
                <div className="flex items-start gap-2">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <div>
                    <p className="font-semibold">
                      Current Membership Expiry Date Could Not Be Determined
                    </p>
                    <p className="mt-0.5 text-[11px]">
                      This admission has no saved end date in Admission, Booking, or Renewal records.
                      Enter the current membership&apos;s end date below before renewing so dates
                      are never guessed silently.
                    </p>
                  </div>
                </div>
                <div className="max-w-xs space-y-1">
                  <Label htmlFor="ren-resolve-end-date">
                    Current Membership End Date *
                  </Label>
                  <Input
                    id="ren-resolve-end-date"
                    type="date"
                    value={resolvedCurrentEndDate}
                    onChange={(e) => {
                      setResolvedCurrentEndDate(e.target.value);
                      setConfirmedReview(false);
                    }}
                  />
                </div>
              </div>
            )}

            {/* Existing Future Scheduled Renewals Banner */}
            {preview.scheduledRenewals.length > 0 && (
              <div className="rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-950">
                <p className="font-semibold">
                  Scheduled Future Renewal Already Exists ({preview.scheduledRenewals.length})
                </p>
                <ul className="mt-1 space-y-0.5 text-[11px]">
                  {preview.scheduledRenewals.map((sr) => (
                    <li key={sr.admissionId}>
                      {sr.admissionNo} ({sr.planName}):{' '}
                      <strong>
                        {formatDisplayDate(sr.startDate)} – {formatDisplayDate(sr.endDate)}
                      </strong>
                    </li>
                  ))}
                </ul>
                {preview.proposedPeriod.newStartDate && (
                  <p className="mt-1 text-[11px] text-blue-800">
                    Adding another consecutive renewal will begin immediately after your latest
                    scheduled period on{' '}
                    <strong>{formatDisplayDate(preview.proposedPeriod.newStartDate)}</strong>.
                  </p>
                )}
              </div>
            )}

            {/* Current Plan vs Upcoming Renewal Comparison (Blue + Orange Theme) */}
            <div className="grid gap-3 sm:grid-cols-2">
              {/* Current Membership Card */}
              <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3.5 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2 border-b border-blue-200/70 pb-2">
                  <span className="font-semibold text-blue-950">Current Membership</span>
                  <Badge
                    variant={getValidityBadgeInfo(preview.currentMembership.validityStatus).variant}
                    className={
                      getValidityBadgeInfo(preview.currentMembership.validityStatus).className
                    }
                  >
                    {getValidityBadgeInfo(preview.currentMembership.validityStatus).label}
                  </Badge>
                </div>

                <dl className="space-y-1 text-slate-700">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Plan Name</dt>
                    <dd className="font-medium text-right text-slate-900">
                      {preview.currentMembership.planName || 'Standard Membership'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Start Date</dt>
                    <dd className="font-medium text-slate-900">
                      {formatDisplayDate(preview.currentMembership.startDate)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Membership Valid Until</dt>
                    <dd className="font-semibold text-blue-950">
                      {preview.currentMembership.endDate
                        ? formatDisplayDate(preview.currentMembership.endDate)
                        : resolvedCurrentEndDate
                          ? formatDisplayDate(resolvedCurrentEndDate)
                          : 'Resolution Required'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Total Duration</dt>
                    <dd className="font-medium text-slate-900">
                      {preview.currentMembership.totalDurationDays
                        ? `${preview.currentMembership.totalDurationDays} day(s)`
                        : '—'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Current Seat &amp; Shift</dt>
                    <dd className="font-medium text-right text-slate-900">
                      {preview.currentBooking
                        ? `Seat #${preview.currentBooking.seatNumber ?? '—'} • ${preview.currentBooking.shiftName ?? '—'}`
                        : 'No active seat'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Remaining Days</dt>
                    <dd className="font-medium text-slate-900">
                      {preview.currentMembership.isExpired
                        ? `Expired ${preview.currentMembership.expiredGapDays} day(s) ago`
                        : preview.currentMembership.daysRemaining !== null
                          ? `${preview.currentMembership.daysRemaining} day(s)`
                          : '—'}
                    </dd>
                  </div>
                </dl>

                {/* Distinct Payment Coverage Sub-section */}
                <div className="rounded-lg border border-blue-200/80 bg-white/80 p-2.5 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">Payment Coverage</span>
                    <Badge
                      variant={
                        preview.currentMembership.paymentStatus === 'PAID'
                          ? 'success'
                          : preview.currentMembership.paymentStatus === 'PARTIAL'
                            ? 'warning'
                            : 'outline'
                      }
                    >
                      {getPaymentStatusLabel(preview.currentMembership.paymentStatus)}
                    </Badge>
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-600">
                    <span>Invoice Amount</span>
                    <span className="font-medium text-slate-900">
                      {currency} {preview.currentMembership.feeAmount.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-600">
                    <span>Paid</span>
                    <span className="font-medium text-emerald-700">
                      {currency} {preview.currentMembership.paidAmount.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-600">
                    <span>Pending</span>
                    <span
                      className={
                        preview.currentMembership.pendingAmount > 0
                          ? 'font-semibold text-amber-700'
                          : 'font-medium text-slate-900'
                      }
                    >
                      {currency} {preview.currentMembership.pendingAmount.toLocaleString('en-IN')}
                    </span>
                  </div>
                  {preview.currentMembership.paymentStatus === 'PAID' &&
                    preview.currentMembership.paidThroughDate && (
                      <div className="flex justify-between border-t pt-1 text-[11px] text-emerald-800">
                        <span>Paid Through</span>
                        <span className="font-semibold">
                          {formatDisplayDate(preview.currentMembership.paidThroughDate)}
                        </span>
                      </div>
                    )}
                </div>
              </div>

              {/* Upcoming Renewal Card */}
              <div className="rounded-xl border border-orange-200 bg-orange-50/50 p-3.5 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2 border-b border-orange-200/70 pb-2">
                  <span className="font-semibold text-orange-950">Upcoming Renewal</span>
                  <Badge variant="outline" className="border-orange-300 bg-white text-orange-900">
                    {preview.proposedPeriod.isExpiredRenewal
                      ? expiredStartMode === 'CONTINUOUS_FROM_EXPIRY'
                        ? 'Continuous Dates'
                        : 'Starts Today'
                      : 'Starts After Current Ends'}
                  </Badge>
                </div>

                <dl className="space-y-1 text-slate-700">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Selected Plan</dt>
                    <dd className="font-medium text-right text-slate-900">
                      {preview.selectedFeeStructure?.name || selectedDurationLabel}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">New Start Date</dt>
                    <dd className="font-semibold text-orange-950">
                      {formatDisplayDate(preview.proposedPeriod.newStartDate)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">New End Date</dt>
                    <dd className="font-semibold text-orange-950">
                      {formatDisplayDate(preview.proposedPeriod.newEndDate)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Renewal Duration</dt>
                    <dd className="font-medium text-slate-900">
                      {preview.proposedPeriod.inclusiveDays > 0
                        ? `${preview.proposedPeriod.inclusiveDays} day(s) (${selectedDurationLabel})`
                        : '—'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Selected Seat &amp; Shift</dt>
                    <dd className="font-medium text-right text-slate-900">
                      {preview.selectedSeat
                        ? `Seat #${preview.selectedSeat.seatNumber} • ${preview.selectedShift?.name ?? 'Select shift'}`
                        : 'No seat assignment'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 border-t border-orange-200/70 pt-1.5">
                    <dt className="text-slate-600">Renewal Fee</dt>
                    <dd className="font-semibold text-slate-900">
                      {currency} {preview.feeBreakdown.newRenewalAmount.toLocaleString('en-IN')}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-600">Existing Pending Dues</dt>
                    <dd className="font-medium text-amber-800">
                      {currency} {preview.feeBreakdown.existingPendingBalance.toLocaleString('en-IN')}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 border-t border-orange-200/70 pt-1 text-orange-950 font-bold">
                    <dt>Total Outstanding After Renewal</dt>
                    <dd>
                      {currency}{' '}
                      {preview.feeBreakdown.totalOutstandingAfterRenewal.toLocaleString('en-IN')}
                    </dd>
                  </div>
                </dl>

                {!preview.proposedPeriod.isExpiredRenewal &&
                  preview.currentMembership.endDate &&
                  preview.proposedPeriod.newStartDate && (
                    <div className="rounded-md border border-orange-200 bg-white/80 px-2.5 py-1.5 text-[11px] text-orange-900">
                      Your active membership ends on{' '}
                      <strong>{formatDisplayDate(preview.currentMembership.endDate)}</strong>; this
                      renewal automatically starts the next day on{' '}
                      <strong>{formatDisplayDate(preview.proposedPeriod.newStartDate)}</strong>.
                    </div>
                  )}
              </div>
            </div>

            {/* Expired Membership Explicit Start Date Choice */}
            {preview.proposedPeriod.isExpiredRenewal && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-2">
                <p className="font-semibold">
                  Previous membership expired {preview.proposedPeriod.expiredGapDays} day(s) ago (
                  {formatDisplayDate(
                    preview.currentMembership.endDate ?? (resolvedCurrentEndDate || null),
                  )}
                  ). Choose renewal start date:
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-start gap-2 rounded-md border border-amber-300 bg-white px-2.5 py-2">
                    <input
                      type="radio"
                      name="expired-start-mode"
                      checked={expiredStartMode === 'TODAY'}
                      onChange={() => {
                        setExpiredStartMode('TODAY');
                        setConfirmedReview(false);
                      }}
                    />
                    <div>
                      <div className="font-medium text-slate-900">
                        Start Fresh Today ({formatDisplayDate(preview.todayIso)})
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Recommended — expired gap days are not charged.
                      </div>
                    </div>
                  </label>
                  <label className="flex cursor-pointer items-start gap-2 rounded-md border border-amber-300 bg-white px-2.5 py-2">
                    <input
                      type="radio"
                      name="expired-start-mode"
                      checked={expiredStartMode === 'CONTINUOUS_FROM_EXPIRY'}
                      onChange={() => {
                        setExpiredStartMode('CONTINUOUS_FROM_EXPIRY');
                        setConfirmedReview(false);
                      }}
                    />
                    <div>
                      <div className="font-medium text-slate-900">Continue From Last Expiry</div>
                      <div className="text-[11px] text-slate-600">
                        Backdates new period to immediately follow previous end date.
                      </div>
                    </div>
                  </label>
                </div>
              </div>
            )}

            {/* Duration & Fee Structure */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="ren-duration">Renewal Duration</Label>
                <select
                  id="ren-duration"
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  value={durationOption}
                  onChange={(e) => setDurationOption(e.target.value as RenewalDurationValue)}
                >
                  {DURATION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {durationOption === 'CUSTOM' ? (
                <div className="space-y-1">
                  <Label htmlFor="ren-custom-days">Custom Duration (Days)</Label>
                  <Input
                    id="ren-custom-days"
                    type="number"
                    min={1}
                    max={730}
                    value={customDays}
                    onChange={(e) => setCustomDays(e.target.value)}
                  />
                </div>
              ) : (
                <div className="space-y-1">
                  <Label htmlFor="ren-fee-plan">Fee Structure</Label>
                  <select
                    id="ren-fee-plan"
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    value={feeStructureId ?? ''}
                    onChange={(e) => setFeeStructureId(e.target.value)}
                  >
                    <option value="">No fee plan (Zero fee)</option>
                    {preview.feeStructures.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({currency} {f.baseAmount} / {f.durationType})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Seat & Shift selection + Conflict indicator */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="ren-shift">Shift</Label>
                <select
                  id="ren-shift"
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  value={shiftId ?? ''}
                  onChange={(e) => setShiftId(e.target.value)}
                >
                  <option value="">No seat / shift assignment</option>
                  {preview.shifts.map((sh) => (
                    <option key={sh.id} value={sh.id}>
                      {sh.shortLabel} — {sh.name} ({sh.startTime}–{sh.endTime}
                      {sh.isOvernight ? ' Overnight' : ''})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="ren-seat">Seat Assignment</Label>
                <select
                  id="ren-seat"
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  value={seatId ?? ''}
                  onChange={(e) => setSeatId(e.target.value)}
                >
                  <option value="">No seat assignment</option>
                  {preview.availableSeats.map((s) => (
                    <option key={s.id} value={s.id} disabled={!s.isAvailable && s.id !== seatId}>
                      Seat #{s.seatNumber}
                      {s.label ? ` (${s.label})` : ''} —{' '}
                      {s.isAvailable ? 'Available' : 'Occupied / Conflict'}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {hasConflict && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-900"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <div>
                  <p className="font-semibold">Seat Conflict Detected</p>
                  <p className="mt-0.5">{preview.seatConflict.message}</p>
                  <p className="mt-1 text-[11px] text-red-800">
                    Choose an available seat above before confirming renewal.
                  </p>
                </div>
              </div>
            )}

            {!hasConflict && seatId && shiftId && preview.proposedPeriod.newStartDate && (
              <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>
                  Seat #{preview.selectedSeat?.seatNumber} is available for{' '}
                  <strong>{preview.selectedShift?.name}</strong> across{' '}
                  {formatDisplayDate(preview.proposedPeriod.newStartDate)} to{' '}
                  {formatDisplayDate(preview.proposedPeriod.newEndDate)}.
                </span>
              </div>
            )}

            {/* Fee Breakdown & Discounts */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="ren-discount">Discount ({currency})</Label>
                <Input
                  id="ren-discount"
                  type="number"
                  min={0}
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ren-extra">Additional Charges ({currency})</Label>
                <Input
                  id="ren-extra"
                  type="number"
                  min={0}
                  value={extraCharges}
                  onChange={(e) => setExtraCharges(e.target.value)}
                />
              </div>
            </div>

            <div className="rounded-lg border bg-white p-3.5 text-xs space-y-1.5">
              <div className="flex justify-between text-slate-600">
                <span>Renewal Fee ({preview.selectedFeeStructure?.name || 'Custom'})</span>
                <span className="font-medium text-slate-900">
                  {currency} {preview.feeBreakdown.renewalFee.toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Discount</span>
                <span className="text-emerald-700">
                  - {currency} {preview.feeBreakdown.discountAmount.toLocaleString('en-IN')}
                </span>
              </div>
              {preview.feeBreakdown.extraCharges > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Additional Charges</span>
                  <span>
                    + {currency} {preview.feeBreakdown.extraCharges.toLocaleString('en-IN')}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t pt-1.5 font-semibold text-slate-900">
                <span>New Renewal Invoice Amount</span>
                <span>
                  {currency} {preview.feeBreakdown.newRenewalAmount.toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Existing Pending Dues (Separate Prior Invoices)</span>
                <Badge variant={preview.feeBreakdown.existingPendingBalance > 0 ? 'warning' : 'outline'}>
                  {currency} {preview.feeBreakdown.existingPendingBalance.toLocaleString('en-IN')}
                </Badge>
              </div>
              <div className="flex justify-between border-t pt-1.5 text-sm font-bold text-slate-900">
                <span>Total Outstanding After Renewal</span>
                <span>
                  {currency}{' '}
                  {preview.feeBreakdown.totalOutstandingAfterRenewal.toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            <label className="flex items-center gap-2 rounded-md border bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800">
              <input
                type="checkbox"
                checked={generateInvoice}
                onChange={(e) => setGenerateInvoice(e.target.checked)}
              />
              <span>Generate Renewal Invoice (linked to student &amp; new period, marked Unpaid)</span>
            </label>

            <div className="space-y-1">
              <Label htmlFor="ren-notes">Notes (Optional)</Label>
              <Input
                id="ren-notes"
                placeholder="Renewal remarks..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            {/* Pre-submit Renewal Confirmation Summary */}
            <div className="rounded-xl border border-slate-300 bg-slate-50 p-3.5 text-xs space-y-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                <CalendarCheck2 className="h-4 w-4 text-primary" />
                <span>Renewal Confirmation Summary</span>
              </div>
              <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2 text-slate-700">
                <div>
                  Current Membership Period:{' '}
                  <strong>
                    {formatDisplayDate(preview.currentMembership.startDate)} –{' '}
                    {formatDisplayDate(
                      preview.currentMembership.endDate ?? (resolvedCurrentEndDate || null),
                    )}
                  </strong>
                </div>
                <div>
                  Current Membership Ends:{' '}
                  <strong>
                    {formatDisplayDate(
                      preview.currentMembership.endDate ?? (resolvedCurrentEndDate || null),
                    )}
                  </strong>
                </div>
                <div>
                  Current Invoice Status:{' '}
                  <strong>{getPaymentStatusLabel(preview.currentMembership.paymentStatus)}</strong>
                </div>
                <div>
                  Current Pending Dues:{' '}
                  <strong>
                    {currency} {preview.feeBreakdown.existingPendingBalance.toLocaleString('en-IN')}
                  </strong>
                </div>
                <div>
                  Renewal Plan:{' '}
                  <strong>{preview.selectedFeeStructure?.name || selectedDurationLabel}</strong>
                </div>
                <div>
                  New Renewal Start Date:{' '}
                  <strong>{formatDisplayDate(preview.proposedPeriod.newStartDate)}</strong>
                </div>
                <div>
                  New Renewal End Date:{' '}
                  <strong>{formatDisplayDate(preview.proposedPeriod.newEndDate)}</strong>
                </div>
                <div>
                  New Renewal Fee:{' '}
                  <strong>
                    {currency} {preview.feeBreakdown.renewalFee.toLocaleString('en-IN')}
                  </strong>
                </div>
                <div>
                  New Invoice Amount:{' '}
                  <strong>
                    {currency}{' '}
                    {(generateInvoice
                      ? preview.feeBreakdown.newRenewalAmount
                      : 0
                    ).toLocaleString('en-IN')}
                  </strong>
                </div>
                <div>
                  Total Outstanding After Renewal:{' '}
                  <strong>
                    {currency}{' '}
                    {(generateInvoice
                      ? preview.feeBreakdown.totalOutstandingAfterRenewal
                      : preview.feeBreakdown.existingPendingBalance
                    ).toLocaleString('en-IN')}
                  </strong>
                </div>
              </div>
              <label className="flex cursor-pointer items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-2 font-medium text-slate-900">
                <input
                  type="checkbox"
                  checked={confirmedReview}
                  onChange={(e) => setConfirmedReview(e.target.checked)}
                />
                <span>
                  I confirm the current expiry, new renewal start/end dates, and renewal fee above.
                </span>
              </label>
            </div>

            <div className="flex justify-end gap-2 border-t pt-3">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={!canSubmit}>
                <RefreshCw className="mr-1.5 h-4 w-4" />
                {renewMutation.isPending ? 'Renewing...' : 'Confirm Renewal'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
