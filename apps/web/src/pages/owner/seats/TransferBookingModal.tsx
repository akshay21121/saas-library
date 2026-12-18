import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { AlertBanner } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ModalBody, ModalFooter, ModalHeader, ModalShell } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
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
    <ModalShell size="md" ariaLabel="Transfer Student" onClose={onClose}>
      <ModalHeader
        title="Transfer Student"
        description={`Moving ${studentName} from Seat #${fromSeatNumber} (${fromShiftName})`}
        icon={<ArrowRightLeft className="h-4 w-4" />}
        onClose={onClose}
      />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          mutation.mutate();
        }}
        className="flex flex-1 flex-col overflow-hidden"
      >
        <ModalBody>
          {error && <AlertBanner tone="error">{error}</AlertBanner>}

          <div className="space-y-1.5">
            <Label htmlFor="target-seat">Target Seat *</Label>
            <Select
              id="target-seat"
              value={targetSeatId}
              onChange={(e) => setTargetSeatId(e.target.value)}
            >
              {activeSeats.map((s) => (
                <option key={s.id} value={s.id}>
                  Seat #{s.seatNumber} {s.floorName ? `(${s.floorName})` : ''}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="target-shift">Target Shift *</Label>
            <Select
              id="target-shift"
              value={targetShiftId}
              onChange={(e) => setTargetShiftId(e.target.value)}
            >
              {shifts.map((sh) => (
                <option key={sh.id} value={sh.id}>
                  {sh.name} ({sh.shortLabel})
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="transfer-notes">Notes (optional)</Label>
            <Input id="transfer-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </ModalBody>

        <ModalFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Confirm Transfer
          </Button>
        </ModalFooter>
      </form>
    </ModalShell>
  );
}
