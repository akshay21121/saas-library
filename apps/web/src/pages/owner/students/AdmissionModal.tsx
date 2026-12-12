import { createAdmissionSchema } from '@librarypilot/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError } from '@/lib/api';
import type { ShiftDto } from '@/lib/floorPlanApi';
import {
  createAdmissionApi,
  type ListStudentsResponseDto,
  type StudentListItemDto,
} from '@/lib/studentsAttendanceApi';

interface Props {
  student: StudentListItemDto;
  feeStructures: ListStudentsResponseDto['feeStructures'];
  seats: ListStudentsResponseDto['seats'];
  shifts: ShiftDto[];
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function AdmissionModal({
  student,
  feeStructures,
  seats,
  shifts,
  onClose,
  onSuccess,
}: Props) {
  const queryClient = useQueryClient();
  const [feeStructureId, setFeeStructureId] = useState(feeStructures[0]?.id ?? '');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [seatId, setSeatId] = useState('');
  const [shiftId, setShiftId] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async () => {
      const parsed = createAdmissionSchema.safeParse({
        feeStructureId: feeStructureId || null,
        startDate,
        endDate: endDate || undefined,
        discountAmount: Number(discountAmount || 0),
        notes: notes || undefined,
        seatId: seatId || undefined,
        shiftId: shiftId || undefined,
      });

      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Invalid admission details');
      }
      return createAdmissionApi(student.id, parsed.data);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['owner-students'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-renewals'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-invoices'] });
      void queryClient.invalidateQueries({ queryKey: ['student-profile', student.id] });
      void queryClient.invalidateQueries({ queryKey: ['owner-seats'] });
      void queryClient.invalidateQueries({ queryKey: ['floor-plan-workspace'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
      onSuccess(`Admission created for ${student.fullName}.`);
      onClose();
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-lg rounded-lg border bg-card p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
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
            <Label htmlFor="adm-fee">Fee Structure (Optional)</Label>
            <select
              id="adm-fee"
              className="h-9 w-full rounded-md border bg-background px-3 text-sm"
              value={feeStructureId}
              onChange={(e) => setFeeStructureId(e.target.value)}
            >
              <option value="">No preset fee plan</option>
              {feeStructures.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} (₹{f.baseAmount} / {f.durationType})
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="adm-start">Start Date</Label>
              <Input
                id="adm-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="adm-end">End Date</Label>
              <Input
                id="adm-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="adm-discount">Discount (₹)</Label>
              <Input
                id="adm-discount"
                type="number"
                min="0"
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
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
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Saving...' : 'Confirm Admission'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
