import type { FinderAvailabilityStatus, FinderSeatStatusFilter } from '@librarypilot/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  CalendarRange,
  CheckCircle2,
  Clock,
  Grid2x2,
  List,
  Search,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { ShiftDto } from '@/lib/floorPlanApi';
import {
  fetchSeatFinderApi,
  type SeatFeeStructureDto,
  type SeatFinderItemDto,
  type StudentSummaryDto,
} from '@/lib/seatBookingApi';

const STATUS_STYLE_MAP: Record<
  FinderAvailabilityStatus,
  {
    label: string;
    bg: string;
    border: string;
    text: string;
    dot: string;
    badge: 'success' | 'warning' | 'outline';
  }
> = {
  AVAILABLE: {
    label: 'Available',
    bg: 'bg-emerald-50',
    border: 'border-emerald-400',
    text: 'text-emerald-900',
    dot: '#10b981',
    badge: 'success',
  },
  PARTIAL: {
    label: 'Partially Available',
    bg: 'bg-orange-50',
    border: 'border-orange-400',
    text: 'text-orange-950',
    dot: '#f97316',
    badge: 'warning',
  },
  BOOKED: {
    label: 'Booked / Conflict',
    bg: 'bg-red-50',
    border: 'border-red-400',
    text: 'text-red-900',
    dot: '#ef4444',
    badge: 'outline',
  },
  INACTIVE: {
    label: 'Inactive / Maintenance',
    bg: 'bg-slate-100',
    border: 'border-slate-300',
    text: 'text-slate-600',
    dot: '#94a3b8',
    badge: 'outline',
  },
};

export interface FinderBookingRequest {
  seatId: string;
  seatNumber: number;
  floorName: string;
  shiftId: string;
  shiftName: string;
  preselectedShiftIds: string[];
  startDate: string;
  endDate: string;
  availableShifts: ShiftDto[];
  students: StudentSummaryDto[];
  feeStructures: SeatFeeStructureDto[];
  currency: string;
}

interface Props {
  isReadOnly: boolean;
  onSelectAndBook: (req: FinderBookingRequest) => void;
}

export function SmartSeatFinderPanel({ isReadOnly, onSelectAndBook }: Props) {
  const todayIso = new Date().toISOString().slice(0, 10);

  const [floorId, setFloorId] = useState('');
  const [selectedShiftIds, setSelectedShiftIds] = useState<string[]>([]);
  const [startDate, setStartDate] = useState(todayIso);
  const [endDate, setEndDate] = useState('');
  const [customStartTime, setCustomStartTime] = useState('');
  const [customEndTime, setCustomEndTime] = useState('');
  const [seatStatus, setSeatStatus] = useState<FinderSeatStatusFilter>('ALL');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [search, setSearch] = useState('');
  const [displayMode, setDisplayMode] = useState<'timeline' | 'visual'>('timeline');
  const [inspectedSeatId, setInspectedSeatId] = useState<string | null>(null);

  const validCustomTime =
    Boolean(customStartTime && customEndTime && customStartTime !== customEndTime);

  const finderQuery = useQuery({
    queryKey: [
      'owner-seat-finder',
      floorId,
      selectedShiftIds.join(','),
      startDate,
      endDate,
      validCustomTime ? customStartTime : '',
      validCustomTime ? customEndTime : '',
      seatStatus,
      onlyAvailable,
      search,
    ],
    placeholderData: keepPreviousData,
    queryFn: () =>
      fetchSeatFinderApi({
        floorId: floorId || undefined,
        shiftIds: selectedShiftIds.length > 0 ? selectedShiftIds : undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        customStartTime: validCustomTime ? customStartTime : undefined,
        customEndTime: validCustomTime ? customEndTime : undefined,
        seatStatus,
        onlyAvailable,
        search: search || undefined,
      }),
  });

  const data = finderQuery.data;
  const seats = data?.seats ?? [];
  const recommended = data?.recommendedSeats ?? [];
  const shifts = data?.shifts ?? [];
  const floors = data?.floors ?? [];
  const students = data?.students ?? [];
  const feeStructures = data?.feeStructures ?? [];
  const currency = data?.currency ?? 'INR';
  const visualFloorPlan = data?.visualFloorPlan ?? null;

  const inspectedSeat =
    seats.find((s) => s.id === inspectedSeatId) ?? recommended[0] ?? seats[0] ?? null;

  function toggleShift(sid: string) {
    setSelectedShiftIds((prev) =>
      prev.includes(sid) ? prev.filter((id) => id !== sid) : [...prev, sid],
    );
  }

  function resetFilters() {
    setFloorId('');
    setSelectedShiftIds([]);
    setStartDate(todayIso);
    setEndDate('');
    setCustomStartTime('');
    setCustomEndTime('');
    setSeatStatus('ALL');
    setOnlyAvailable(false);
    setSearch('');
  }

  function handleBookSeat(seat: SeatFinderItemDto, explicitShiftId?: string) {
    const candidateIds = explicitShiftId
      ? [explicitShiftId]
      : seat.availableRequestedShiftIds.length > 0
        ? seat.availableRequestedShiftIds
        : seat.availableShiftIds;
    const primaryShiftId = candidateIds[0] ?? shifts[0]?.id ?? '';
    const primaryShift = shifts.find((s) => s.id === primaryShiftId);
    if (!primaryShiftId || !primaryShift) return;

    onSelectAndBook({
      seatId: seat.id,
      seatNumber: seat.seatNumber,
      floorName: seat.floorName,
      shiftId: primaryShift.id,
      shiftName: primaryShift.name,
      preselectedShiftIds: candidateIds.length > 0 ? candidateIds : [primaryShift.id],
      startDate: data?.requestedPeriod.startDate ?? startDate,
      endDate: data?.requestedPeriod.endDate ?? endDate,
      availableShifts: shifts.filter((sh) => seat.availableShiftIds.includes(sh.id)),
      students,
      feeStructures,
      currency,
    });
  }

  const dateRangeLabel = `${data?.requestedPeriod.startDate ?? startDate}${
    data?.requestedPeriod.endDate ? ` to ${data.requestedPeriod.endDate}` : ' (Ongoing)'
  }`;

  return (
    <div className="space-y-4">
      {/* Search & Filter Panel (Orange + Blue MasterDesk Theme) */}
      <Card className="border-blue-200">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-blue-950">
                <Search className="h-5 w-5 text-orange-500" />
                Smart Seat Finder &amp; Shift-Wise Availability
              </CardTitle>
              <CardDescription>
                Search available seats across dates, shifts, custom time ranges, and floors using
                live booking overlap detection.
              </CardDescription>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={resetFilters}>
              Reset Filters
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="finder-floor">Floor</Label>
              <select
                id="finder-floor"
                className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                value={floorId}
                onChange={(e) => setFloorId(e.target.value)}
              >
                <option value="">All Floors</option>
                {floors.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="finder-start-date">Booking Start Date</Label>
              <Input
                id="finder-start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="finder-end-date">Booking End Date (Optional)</Label>
              <Input
                id="finder-end-date"
                type="date"
                min={startDate}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="finder-seat-search">Seat Number Search</Label>
              <Input
                id="finder-seat-search"
                placeholder="e.g. 12 or A-12..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="finder-custom-start">Custom Time From (Opt.)</Label>
              <Input
                id="finder-custom-start"
                type="time"
                value={customStartTime}
                onChange={(e) => setCustomStartTime(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="finder-custom-end">Custom Time To (Opt.)</Label>
              <Input
                id="finder-custom-end"
                type="time"
                value={customEndTime}
                onChange={(e) => setCustomEndTime(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="finder-seat-status">Seat Status</Label>
              <select
                id="finder-seat-status"
                className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                value={seatStatus}
                onChange={(e) => setSeatStatus(e.target.value as FinderSeatStatusFilter)}
              >
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">Active Only</option>
                <option value="INACTIVE">Inactive</option>
                <option value="MAINTENANCE">Maintenance</option>
              </select>
            </div>

            <div className="flex items-end pb-1.5">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={onlyAvailable}
                  onChange={(e) => setOnlyAvailable(e.target.checked)}
                />
                <span>Show Available Seats Only</span>
              </label>
            </div>
          </div>

          {/* Multi-shift filter pills */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <Clock className="h-3.5 w-3.5 text-blue-700" />
              <span>Select Shift(s) (leave empty to inspect all active shifts):</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {shifts.map((sh) => {
                const selected = selectedShiftIds.includes(sh.id);
                return (
                  <button
                    key={sh.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleShift(sh.id)}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
                      selected
                        ? 'border-orange-500 bg-orange-50 text-orange-950 shadow-sm'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {sh.shortLabel} — {sh.name} ({sh.startTime}–{sh.endTime}
                    {sh.isOvernight ? ' Overnight' : ''})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Visual Legend & Counts */}
          {data && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-slate-50 px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="flex items-center gap-1.5 font-medium text-emerald-800">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                  Available ({data.summary.availableCount})
                </span>
                <span className="flex items-center gap-1.5 font-medium text-orange-900">
                  <span className="h-2.5 w-2.5 rounded-full bg-orange-500" />
                  Partially Available ({data.summary.partialCount})
                </span>
                <span className="flex items-center gap-1.5 font-medium text-red-800">
                  <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
                  Booked / Conflict ({data.summary.bookedCount})
                </span>
                <span className="flex items-center gap-1.5 font-medium text-slate-600">
                  <span className="h-2.5 w-2.5 rounded-full bg-slate-400" />
                  Inactive / Maintenance ({data.summary.inactiveCount})
                </span>
              </div>

              <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
                <CalendarRange className="h-3.5 w-3.5" />
                <span>Period: {dateRangeLabel}</span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recommended Available Seats */}
      <Card className="border-orange-200 bg-gradient-to-r from-blue-50/30 to-orange-50/40">
        <CardHeader className="pb-2.5">
          <CardTitle className="flex items-center gap-2 text-base text-slate-900">
            <Sparkles className="h-4 w-4 text-orange-500" />
            Recommended Available Seats ({recommended.length})
          </CardTitle>
          <CardDescription>
            Verified conflict-free across the entire requested date range and shift combination.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {finderQuery.isLoading ? (
            <p className="py-4 text-xs text-muted-foreground">Searching seat availability...</p>
          ) : recommended.length === 0 ? (
            <div className="rounded-lg border border-dashed bg-white/80 p-4 text-center text-xs text-muted-foreground">
              No seats are 100% conflict-free for every requested filter. Check Partially Available
              seats below or try another shift/floor.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {recommended.map((seat) => (
                <div
                  key={seat.id}
                  className="flex flex-col justify-between rounded-xl border border-emerald-200 bg-white p-3.5 text-xs shadow-sm"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        Seat #{seat.seatNumber}
                        {seat.label ? ` (${seat.label})` : ''}
                      </span>
                      <Badge variant="success">Available</Badge>
                    </div>
                    <p className="text-slate-600">
                      Floor: <strong>{seat.floorName}</strong>
                    </p>
                    <p className="text-slate-600">
                      Dates: <strong>{dateRangeLabel}</strong>
                    </p>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {seat.shifts
                        .filter((sh) => sh.status === 'AVAILABLE')
                        .map((sh) => (
                          <Badge key={sh.shiftId} variant="outline" className="text-[10px]">
                            {sh.shortLabel} • {sh.shiftName}
                          </Badge>
                        ))}
                    </div>
                    {seat.estimatedMonthlyFee !== null && (
                      <p className="text-blue-950 font-semibold">
                        Applicable Fee: {currency}{' '}
                        {seat.estimatedMonthlyFee.toLocaleString('en-IN')}
                      </p>
                    )}
                    {seat.recommendationReason && (
                      <p className="text-[11px] text-emerald-700">{seat.recommendationReason}</p>
                    )}
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    className="mt-3 w-full"
                    disabled={isReadOnly || seat.availableShiftIds.length === 0}
                    onClick={() => handleBookSeat(seat)}
                  >
                    <UserPlus className="mr-1.5 h-3.5 w-3.5" />
                    Select &amp; Book Seat
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Availability Timeline vs Visual Floor Plan Map */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">
                Availability Timeline &amp; Visual Seat Map ({seats.length})
              </CardTitle>
              <CardDescription>
                Real-time shift availability computed directly from active bookings and date ranges.
              </CardDescription>
            </div>
            <div className="inline-flex rounded-lg border bg-slate-50 p-1">
              <Button
                type="button"
                size="sm"
                variant={displayMode === 'timeline' ? 'default' : 'ghost'}
                onClick={() => setDisplayMode('timeline')}
              >
                <List className="mr-1.5 h-3.5 w-3.5" />
                Availability Timeline
              </Button>
              <Button
                type="button"
                size="sm"
                variant={displayMode === 'visual' ? 'default' : 'ghost'}
                onClick={() => setDisplayMode('visual')}
              >
                <Grid2x2 className="mr-1.5 h-3.5 w-3.5" />
                Visual Floor Plan Map
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {displayMode === 'timeline' ? (
            seats.length === 0 ? (
              <div className="rounded-lg border border-dashed py-10 text-center text-xs text-muted-foreground">
                No seats match your finder filters.
              </div>
            ) : (
              <div className="space-y-2.5">
                {seats.map((seat) => {
                  const style = STATUS_STYLE_MAP[seat.finderStatus];
                  const canBookAny =
                    !isReadOnly &&
                    seat.status === 'ACTIVE' &&
                    seat.availableShiftIds.length > 0 &&
                    (seat.finderStatus === 'AVAILABLE' || seat.finderStatus === 'PARTIAL');

                  return (
                    <div
                      key={seat.id}
                      className={`rounded-lg border p-3 text-xs ${style.bg} ${style.border}`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">
                              Seat #{seat.seatNumber}
                              {seat.label ? ` (${seat.label})` : ''}
                            </span>
                            <Badge variant="outline">{seat.floorName}</Badge>
                            <Badge variant={style.badge}>{style.label}</Badge>
                            {seat.estimatedMonthlyFee !== null && (
                              <span className="font-semibold text-blue-950">
                                Fee: {currency}{' '}
                                {seat.estimatedMonthlyFee.toLocaleString('en-IN')}
                              </span>
                            )}
                          </div>

                          {/* Shift-Wise Timeline Strip */}
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            {seat.shifts.map((sh) => (
                              <button
                                key={sh.shiftId}
                                type="button"
                                disabled={isReadOnly || sh.status !== 'AVAILABLE'}
                                title={
                                  sh.conflictReason
                                    ? sh.conflictReason
                                    : `Click to book ${sh.shiftName} (${sh.startTime}–${sh.endTime})`
                                }
                                onClick={() => handleBookSeat(seat, sh.shiftId)}
                                className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-medium transition ${
                                  sh.status === 'AVAILABLE'
                                    ? 'border-emerald-300 bg-white text-emerald-800 hover:border-emerald-600'
                                    : sh.status === 'INACTIVE'
                                      ? 'border-slate-300 bg-slate-200 text-slate-600'
                                      : 'border-red-300 bg-red-100 text-red-900'
                                }`}
                              >
                                <span>
                                  {sh.shiftName}:{' '}
                                  {sh.status === 'AVAILABLE'
                                    ? 'Available'
                                    : sh.status === 'RESERVED'
                                      ? 'Reserved'
                                      : sh.status === 'INACTIVE'
                                        ? 'Inactive'
                                        : 'Booked'}
                                </span>
                                {sh.bookingSummary?.studentName && (
                                  <span className="opacity-75">
                                    ({sh.bookingSummary.studentName})
                                  </span>
                                )}
                              </button>
                            ))}
                          </div>

                          {seat.conflictedRequestedShifts.length > 0 && (
                            <p className="text-[11px] text-red-800">
                              {seat.conflictedRequestedShifts
                                .map((c) => c.conflictReason)
                                .filter(Boolean)
                                .join(' • ')}
                            </p>
                          )}
                        </div>

                        <Button
                          type="button"
                          size="sm"
                          disabled={!canBookAny}
                          onClick={() => handleBookSeat(seat)}
                        >
                          <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                          Select &amp; Book Seat
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
              <div className="rounded-xl border bg-slate-50 p-3">
                {!visualFloorPlan || visualFloorPlan.objects.length === 0 ? (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6">
                    {seats.map((seat) => {
                      const st = STATUS_STYLE_MAP[seat.finderStatus];
                      const isSel = inspectedSeat?.id === seat.id;
                      return (
                        <button
                          key={seat.id}
                          type="button"
                          aria-label={`Seat #${seat.seatNumber} ${st.label}`}
                          onClick={() => setInspectedSeatId(seat.id)}
                          className={`rounded-lg border p-2.5 text-center text-xs transition ${st.bg} ${st.border} ${
                            isSel ? 'ring-2 ring-blue-600' : ''
                          }`}
                        >
                          <div className="font-bold text-slate-900">#{seat.seatNumber}</div>
                          <div className={`text-[10px] font-medium ${st.text}`}>{st.label}</div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="overflow-auto">
                    <p className="mb-2 text-[11px] text-muted-foreground">
                      Showing saved Visual Floor Plan for <strong>{visualFloorPlan.floorName}</strong>{' '}
                      (read-only live availability overlay — layout positions preserved).
                    </p>
                    <div
                      className="relative rounded-lg border bg-white"
                      style={{
                        width: `${Math.min(900, visualFloorPlan.canvasWidth)}px`,
                        height: `${Math.min(540, visualFloorPlan.canvasHeight)}px`,
                      }}
                    >
                      {visualFloorPlan.objects.map((obj) => {
                        const scaleX =
                          Math.min(900, visualFloorPlan.canvasWidth) / visualFloorPlan.canvasWidth;
                        const scaleY =
                          Math.min(540, visualFloorPlan.canvasHeight) / visualFloorPlan.canvasHeight;
                        const matchedSeat = obj.seatId
                          ? seats.find((s) => s.id === obj.seatId)
                          : null;

                        if (obj.type === 'BOOKABLE_SEAT' && matchedSeat) {
                          const st = STATUS_STYLE_MAP[matchedSeat.finderStatus];
                          const isSel = inspectedSeat?.id === matchedSeat.id;
                          return (
                            <button
                              key={obj.id}
                              type="button"
                              aria-label={`Seat #${matchedSeat.seatNumber} ${st.label}`}
                              onClick={() => setInspectedSeatId(matchedSeat.id)}
                              className={`absolute flex flex-col items-center justify-center rounded border text-[10px] font-bold shadow-sm transition ${st.bg} ${st.border} ${st.text} ${
                                isSel ? 'ring-2 ring-blue-600 z-10' : ''
                              }`}
                              style={{
                                left: `${obj.x * scaleX}px`,
                                top: `${obj.y * scaleY}px`,
                                width: `${Math.max(36, obj.width * scaleX)}px`,
                                height: `${Math.max(32, obj.height * scaleY)}px`,
                              }}
                            >
                              <span>#{matchedSeat.seatNumber}</span>
                            </button>
                          );
                        }

                        return (
                          <div
                            key={obj.id}
                            className="pointer-events-none absolute rounded border border-slate-200 bg-slate-100/70 text-[9px] text-slate-500 flex items-center justify-center"
                            style={{
                              left: `${obj.x * scaleX}px`,
                              top: `${obj.y * scaleY}px`,
                              width: `${Math.max(16, obj.width * scaleX)}px`,
                              height: `${Math.max(16, obj.height * scaleY)}px`,
                            }}
                          >
                            {obj.name}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Inspected Seat Details Side Card */}
              <div className="rounded-xl border bg-white p-4 text-xs space-y-3">
                {inspectedSeat ? (
                  <>
                    <div className="flex items-center justify-between border-b pb-2">
                      <span className="text-sm font-bold text-slate-900">
                        Seat #{inspectedSeat.seatNumber}
                      </span>
                      <Badge variant={STATUS_STYLE_MAP[inspectedSeat.finderStatus].badge}>
                        {STATUS_STYLE_MAP[inspectedSeat.finderStatus].label}
                      </Badge>
                    </div>
                    <p>
                      Floor: <strong>{inspectedSeat.floorName}</strong>
                    </p>
                    <p>
                      Date Range: <strong>{dateRangeLabel}</strong>
                    </p>
                    {inspectedSeat.estimatedMonthlyFee !== null && (
                      <p className="font-semibold text-blue-950">
                        Applicable Fee: {currency}{' '}
                        {inspectedSeat.estimatedMonthlyFee.toLocaleString('en-IN')}
                      </p>
                    )}
                    <div className="space-y-1">
                      <p className="font-semibold text-slate-800">Shift Availability:</p>
                      {inspectedSeat.shifts.map((sh) => (
                        <div
                          key={sh.shiftId}
                          className="flex items-center justify-between rounded border px-2 py-1"
                        >
                          <span>
                            {sh.shiftName} ({sh.startTime}–{sh.endTime})
                          </span>
                          <span
                            className={
                              sh.status === 'AVAILABLE'
                                ? 'font-semibold text-emerald-700'
                                : 'text-red-700'
                            }
                          >
                            {sh.status}
                          </span>
                        </div>
                      ))}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="w-full"
                      disabled={
                        isReadOnly ||
                        inspectedSeat.status !== 'ACTIVE' ||
                        inspectedSeat.availableShiftIds.length === 0 ||
                        (inspectedSeat.finderStatus !== 'AVAILABLE' &&
                          inspectedSeat.finderStatus !== 'PARTIAL')
                      }
                      onClick={() => handleBookSeat(inspectedSeat)}
                    >
                      <UserPlus className="mr-1.5 h-3.5 w-3.5" />
                      Select &amp; Book Seat
                    </Button>
                  </>
                ) : (
                  <p className="text-muted-foreground">Select a seat on the map to inspect details.</p>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
