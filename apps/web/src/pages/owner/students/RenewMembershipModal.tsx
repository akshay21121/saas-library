import { type RenewalDurationValue } from '@librarypilot/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, RefreshCw, X } from 'lucide-react';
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
        newStartDate: preview?.proposedPeriod.newStartDate,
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
  const canSubmit =
    !previewQuery.isLoading &&
    Boolean(preview) &&
    !hasConflict &&
    (!seatId || Boolean(shiftId)) &&
    !renewMutation.isPending;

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
            {/* Current summary & Calendar dates */}
            <div className="grid gap-3 rounded-lg border bg-slate-50 p-3.5 text-xs sm:grid-cols-2">
              <div>
                <p className="font-semibold text-slate-800">Current Membership</p>
                <p className="mt-1 text-slate-600">
                  Expiry Date:{' '}
                  <strong>{preview.currentMembership.endDate || 'No expiry set'}</strong>
                </p>
                {preview.currentBooking && (
                  <p className="text-slate-600">
                    Current Seat:{' '}
                    <strong>
                      Seat #{preview.currentBooking.seatNumber} • {preview.currentBooking.shiftName}
                    </strong>
                  </p>
                )}
              </div>
              <div>
                <p className="font-semibold text-slate-800">New Renewal Period</p>
                <p className="mt-1 text-slate-600">
                  Start: <strong>{preview.proposedPeriod.newStartDate}</strong> → End:{' '}
                  <strong>{preview.proposedPeriod.newEndDate}</strong>
                </p>
                <p className="text-slate-600">
                  Duration: <strong>{preview.proposedPeriod.inclusiveDays} day(s)</strong>
                </p>
              </div>
              {preview.proposedPeriod.isExpiredRenewal && (
                <div className="sm:col-span-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-950">
                  Previous membership expired {preview.proposedPeriod.expiredGapDays} day(s) ago.
                  New period starts today ({preview.proposedPeriod.newStartDate}); expired gap days
                  are not charged.
                </div>
              )}
            </div>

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

            {!hasConflict && seatId && shiftId && (
              <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>
                  Seat #{preview.selectedSeat?.seatNumber} is available for{' '}
                  <strong>{preview.selectedShift?.name}</strong> across {preview.proposedPeriod.newStartDate}{' '}
                  to {preview.proposedPeriod.newEndDate}.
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
