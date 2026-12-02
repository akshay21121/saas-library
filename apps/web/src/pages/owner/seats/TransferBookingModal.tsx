import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError } from '@/lib/api';
import { transferBookingApi, type SeatListItemDto } from '@/lib/seatBookingApi';
import type { ShiftDto } from '@/lib/floorPlanApi';

interface TransferBookingModalProps {
  bookingId: string;
  studentName: string;
  fromSeatNumber: number;
  fromShiftName: string;
  seats: SeatListItemDto[];
  shifts: ShiftDto[];
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function TransferBookingModal({
  bookingId,
  studentName,
  fromSeatNumber,
  fromShiftName,
  seats,
  shifts,
  onClose,
  onSuccess,
}: TransferBookingModalProps) {
  const queryClient = useQueryClient();
  const activeSeats = seats.filter((s) => s.status === 'ACTIVE');
  const [targetSeatId, setTargetSeatId] = useState(activeSeats[0]?.id ?? '');
  const [targetShiftId, setTargetShiftId] = useState(shifts[0]?.id ?? '');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      transferBookingApi(bookingId, {
        targetSeatId,
        targetShiftId,
        ...(notes ? { notes } : {}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['owner-seats'] });
      void queryClient.invalidateQueries({ queryKey: ['floor-plan-workspace'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
      onSuccess(`Transferred ${studentName} successfully.`);
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Transfer failed.');
    },
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md rounded-xl border bg-white shadow-xl">
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <div>
            <h2 className="text-base font-semibold">Transfer Student</h2>
            <p className="text-xs text-muted-foreground">
              Moving {studentName} from Seat #{fromSeatNumber} ({fromShiftName})
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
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

          <div className="space-y-1.5">
            <Label htmlFor="target-seat">Target Seat *</Label>
            <select
              id="target-seat"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={targetSeatId}
              onChange={(e) => setTargetSeatId(e.target.value)}
            >
              {activeSeats.map((s) => (
                <option key={s.id} value={s.id}>
                  Seat #{s.seatNumber} {s.floorName ? `(${s.floorName})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="target-shift">Target Shift *</Label>
            <select
              id="target-shift"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={targetShiftId}
              onChange={(e) => setTargetShiftId(e.target.value)}
            >
              {shifts.map((sh) => (
                <option key={sh.id} value={sh.id}>
                  {sh.name} ({sh.shortLabel})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="transfer-notes">Notes (optional)</Label>
            <Input id="transfer-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          <div className="flex justify-end gap-2 border-t pt-3">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Confirm Transfer
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
