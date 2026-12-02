import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError } from '@/lib/api';
import { assignBookingApi, type StudentSummaryDto } from '@/lib/seatBookingApi';

interface AssignBookingModalProps {
  seatId: string;
  seatNumber: number;
  shiftId: string;
  shiftName: string;
  students: StudentSummaryDto[];
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function AssignBookingModal({
  seatId,
  seatNumber,
  shiftId,
  shiftName,
  students,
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
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [reservedMinutes, setReservedMinutes] = useState(120);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      assignBookingApi({
        seatId,
        shiftId,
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
        ...(bookingStatus === 'RESERVED' ? { reservedMinutes } : {}),
        ...(notes ? { notes } : {}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['owner-seats'] });
      void queryClient.invalidateQueries({ queryKey: ['floor-plan-workspace'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
      onSuccess(`Seat #${seatNumber} (${shiftName}) ${bookingStatus === 'RESERVED' ? 'reserved' : 'booked'} successfully.`);
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Unable to assign seat.');
    },
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md rounded-xl border bg-white shadow-xl">
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <div>
            <h2 className="text-base font-semibold">
              Assign Seat #{seatNumber} — {shiftName}
            </h2>
            <p className="text-xs text-muted-foreground">
              Updates both Seat Management and the Visual Floor Plan immediately.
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

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="booking-status">Booking Type</Label>
              <select
                id="booking-status"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={bookingStatus}
                onChange={(e) => setBookingStatus(e.target.value as 'BOOKED' | 'RESERVED')}
              >
                <option value="BOOKED">Booked (Confirmed)</option>
                <option value="RESERVED">Reserved (Pending)</option>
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
          </div>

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
