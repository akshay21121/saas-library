import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { fetchSeatHistoryApi } from '@/lib/seatBookingApi';

interface SeatHistoryModalProps {
  seatId: string;
  seatNumber: number;
  onClose: () => void;
}

export function SeatHistoryModal({ seatId, seatNumber, onClose }: SeatHistoryModalProps) {
  const historyQuery = useQuery({
    queryKey: ['seat-history', seatId],
    queryFn: () => fetchSeatHistoryApi(seatId),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-xl rounded-xl border bg-white shadow-xl">
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <h2 className="text-base font-semibold">Booking History — Seat #{seatNumber}</h2>
          <Button variant="ghost" size="sm" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto p-5">
          {historyQuery.isLoading ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Loading history...</p>
          ) : (historyQuery.data?.history.length ?? 0) === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No booking records for Seat #{seatNumber} yet.
            </p>
          ) : (
            <div className="divide-y text-sm">
              {historyQuery.data!.history.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-4 py-3">
                  <div>
                    <p className="font-medium">
                      {item.student.fullName} ({item.student.mobile})
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {item.shift.name} ({item.shift.shortLabel}) •{' '}
                      {new Date(item.startDate).toLocaleDateString()}
                      {item.endDate ? ` → ${new Date(item.endDate).toLocaleDateString()}` : ''}
                    </p>
                    {item.notes && (
                      <p className="mt-0.5 text-xs text-slate-600">{item.notes}</p>
                    )}
                  </div>
                  <Badge variant={item.status === 'BOOKED' ? 'success' : 'outline'}>
                    {item.status}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
