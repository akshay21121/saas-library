import { useQuery } from '@tanstack/react-query';
import { History, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState, LoadingState } from '@/components/ui/feedback';
import { ModalBody, ModalFooter, ModalHeader, ModalShell } from '@/components/ui/modal';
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
    <ModalShell size="xl" ariaLabel={`Booking History Seat #${seatNumber}`} onClose={onClose}>
      <ModalHeader
        title={`Booking History — Seat #${seatNumber}`}
        description="Chronological log of all student seat assignments and releases."
        icon={<History className="h-4 w-4" />}
        onClose={onClose}
      />
      <ModalBody>
        {historyQuery.isLoading ? (
          <LoadingState message="Loading seat booking history..." />
        ) : (historyQuery.data?.history.length ?? 0) === 0 ? (
          <EmptyState
            icon={<History className="h-5 w-5" />}
            title="No booking records yet"
            description={`No booking records for Seat #${seatNumber} yet.`}
          />
        ) : (
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 bg-slate-50/40 text-sm">
            {historyQuery.data!.history.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-4 px-4 py-3">
                <div>
                  <p className="font-semibold text-slate-900">
                    {item.student.fullName} ({item.student.mobile})
                  </p>
                  <p className="text-xs text-slate-500">
                    {item.shift.name} ({item.shift.shortLabel}) •{' '}
                    {new Date(item.startDate).toLocaleDateString()}
                    {item.endDate ? ` → ${new Date(item.endDate).toLocaleDateString()}` : ''}
                  </p>
                  {item.notes && <p className="mt-1 text-xs text-slate-600">{item.notes}</p>}
                </div>
                <Badge variant={item.status === 'BOOKED' ? 'success' : 'outline'}>
                  {item.status}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </ModalBody>
      <ModalFooter>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Close
        </Button>
      </ModalFooter>
    </ModalShell>
  );
}
