import { calculateFeeBreakdown } from '@librarypilot/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError } from '@/lib/api';
import type { ShiftDto } from '@/lib/floorPlanApi';
import {
  assignBookingApi,
  type SeatFeeStructureDto,
  type StudentSummaryDto,
} from '@/lib/seatBookingApi';

interface AssignBookingModalProps {
  seatId: string;
  seatNumber: number;
  shiftId: string;
  shiftName: string;
  students: StudentSummaryDto[];
  availableShifts?: ShiftDto[];
  preselectedShiftIds?: string[];
  initialStartDate?: string;
  initialEndDate?: string | null;
  feeStructures?: SeatFeeStructureDto[];
  floorName?: string | null;
  currency?: string;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function AssignBookingModal({
  seatId,
  seatNumber,
  shiftId,
  shiftName,
  students,
  availableShifts = [],
  preselectedShiftIds,
  initialStartDate,
  initialEndDate,
  feeStructures = [],
  floorName,
  currency = 'INR',
  onClose,
  onSuccess,
}: AssignBookingModalProps) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<'existing' | 'quick'>(
    students.length > 0 ? 'existing' : 'quick',
  );
  const [studentId, setStudentId] = useState(students[0]?.id ?? '');
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [bookingStatus, setBookingStatus] = useState<'BOOKED' | 'RESERVED'>('BOOKED');
  const [startDate, setStartDate] = useState(
    initialStartDate ?? new Date().toISOString().slice(0, 10),
  );
  const [endDate, setEndDate] = useState(initialEndDate ?? '');
  const [selectedShiftIds, setSelectedShiftIds] = useState<string[]>(() =>
    preselectedShiftIds && preselectedShiftIds.length > 0 ? preselectedShiftIds : [shiftId],
  );
  const [reservedMinutes, setReservedMinutes] = useState(120);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const effectiveShiftIds = selectedShiftIds.length > 0 ? selectedShiftIds : [shiftId];

  // Match applicable fee plans per selected shift using existing precedence
  const matchedFeePlans = effectiveShiftIds
    .map((sid) => {
      const plan =
        feeStructures.find((f) => f.seatId === seatId && f.shiftId === sid) ??
        feeStructures.find((f) => f.seatId === null && f.shiftId === sid) ??
        feeStructures.find((f) => f.seatId === seatId && f.shiftId === null) ??
        feeStructures.find((f) => f.seatId === null && f.shiftId === null) ??
        null;
      return plan
        ? {
            shiftId: sid,
            plan,
            breakdown: calculateFeeBreakdown({
              baseAmount: Number(plan.baseAmount),
              admissionFee: Number(plan.admissionFee ?? 0),
              securityDeposit: Number(plan.securityDeposit ?? 0),
            }),
          }
        : null;
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const primaryFeePlan = matchedFeePlans[0]?.plan ?? null;
  const totalEstimatedBase = matchedFeePlans.reduce(
    (sum, item) => sum + item.breakdown.baseAmount,
    0,
  );
  const totalEstimatedFirstBill = matchedFeePlans.reduce(
    (sum, item) => sum + item.breakdown.totalAmount,
    0,
  );

  const selectedShiftLabel =
    availableShifts.length > 0 && effectiveShiftIds.length > 1
      ? availableShifts
          .filter((s) => effectiveShiftIds.includes(s.id))
          .map((s) => s.name)
          .join(' + ')
      : availableShifts.find((s) => s.id === effectiveShiftIds[0])?.name ?? shiftName;

  const mutation = useMutation({
    mutationFn: () =>
      assignBookingApi({
        seatId,
        shiftId: effectiveShiftIds[0] ?? shiftId,
        ...(effectiveShiftIds.length > 1 ? { shiftIds: effectiveShiftIds } : {}),
        ...(primaryFeePlan ? { feeStructureId: primaryFeePlan.id } : {}),
        ...(mode === 'existing'
          ? { studentId }
          : {
              quickStudent: {
                fullName,
                mobile,
                ...(email ? { email } : {}),
              },
            }),
        bookingStatus,
        startDate,
        ...(endDate ? { endDate } : {}),
        ...(bookingStatus === 'RESERVED' ? { reservedMinutes } : {}),
        ...(notes ? { notes } : {}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['owner-seats'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-seat-finder'] });
      void queryClient.invalidateQueries({ queryKey: ['floor-plan-workspace'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
      onSuccess(
        `Seat #${seatNumber} (${selectedShiftLabel}) ${bookingStatus === 'RESERVED' ? 'reserved' : 'booked'} successfully.`,
      );
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Unable to assign seat.');
    },
  });

  function toggleShiftSelection(sid: string) {
    setSelectedShiftIds((prev) => {
      if (prev.includes(sid)) {
        return prev.length > 1 ? prev.filter((id) => id !== sid) : prev;
      }
      return [...prev, sid];
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-xl border bg-white shadow-xl">
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <div>
            <h2 className="text-base font-semibold">
              Assign Seat #{seatNumber} — {selectedShiftLabel}
            </h2>
            <p className="text-xs text-muted-foreground">
              {floorName ? `${floorName} • ` : ''}Updates both Seat Management and the Visual Floor Plan immediately.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close assign modal">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            mutation.mutate();
          }}
          className="space-y-4 p-5"
        >
          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          {availableShifts.length > 1 && (
            <div className="space-y-1.5">
              <Label>Selected Shift(s)</Label>
              <div className="flex flex-wrap gap-1.5">
                {availableShifts.map((sh) => {
                  const active = effectiveShiftIds.includes(sh.id);
                  return (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => toggleShiftSelection(sh.id)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                        active
                          ? 'border-blue-600 bg-blue-50 text-blue-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {sh.shortLabel} — {sh.name} ({sh.startTime}–{sh.endTime})
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant={mode === 'existing' ? 'default' : 'outline'}
              disabled={students.length === 0}
              onClick={() => setMode('existing')}
            >
              Existing Student ({students.length})
            </Button>
            <Button
              type="button"
              size="sm"
              variant={mode === 'quick' ? 'default' : 'outline'}
              onClick={() => setMode('quick')}
            >
              Quick Add Student
            </Button>
          </div>

          {mode === 'existing' ? (
            <div className="space-y-1.5">
              <Label htmlFor="assign-student">Select Student *</Label>
              <select
                id="assign-student"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
              >
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.mobile})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="quick-name">Student Full Name *</Label>
                <Input
                  id="quick-name"
                  placeholder="Aman Verma"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="quick-mobile">Mobile Number *</Label>
                <Input
                  id="quick-mobile"
                  placeholder="9876543210"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="quick-email">Email (optional)</Label>
                <Input
                  id="quick-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="booking-status">Booking Type</Label>
              <select
                id="booking-status"
                className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                value={bookingStatus}
                onChange={(e) => setBookingStatus(e.target.value as 'BOOKED' | 'RESERVED')}
              >
                <option value="BOOKED">Booked</option>
                <option value="RESERVED">Reserved</option>
              </select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="booking-start">Start Date</Label>
              <Input
                id="booking-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="booking-end">End Date (Opt.)</Label>
              <Input
                id="booking-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
          </div>

          {matchedFeePlans.length > 0 && (
            <div className="rounded-lg border border-blue-200 bg-gradient-to-r from-blue-50/60 to-orange-50/50 p-3 text-xs space-y-1">
              <p className="font-semibold text-blue-950">Applicable Fee Estimate</p>
              {matchedFeePlans.map((item) => (
                <div key={item.shiftId} className="flex justify-between text-slate-700">
                  <span>
                    {item.plan.name} ({item.plan.durationType})
                  </span>
                  <strong>
                    {currency} {item.breakdown.baseAmount.toLocaleString('en-IN')}
                  </strong>
                </div>
              ))}
              {totalEstimatedFirstBill !== totalEstimatedBase && (
                <div className="flex justify-between text-[11px] text-slate-600">
                  <span>Includes admission / security deposit</span>
                  <span>
                    {currency} {totalEstimatedFirstBill.toLocaleString('en-IN')}
                  </span>
                </div>
              )}
            </div>
          )}

          {bookingStatus === 'RESERVED' && (
            <div className="space-y-1">
              <Label htmlFor="reserve-mins">Hold Duration (minutes)</Label>
              <Input
                id="reserve-mins"
                type="number"
                min={5}
                max={10080}
                value={reservedMinutes}
                onChange={(e) => setReservedMinutes(Number(e.target.value) || 120)}
              />
            </div>
          )}

          <div className="space-y-1">
            <Label htmlFor="booking-notes">Notes (optional)</Label>
            <Input id="booking-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          <div className="flex justify-end gap-2 border-t pt-3">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {bookingStatus === 'RESERVED' ? 'Reserve Seat' : 'Confirm Booking'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
