import { SEAT_SHIFT_STATUS_COLORS, type SeatStatusValue } from '@librarypilot/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRightLeft,
  CheckCircle2,
  Edit3,
  Grid2x2,
  History,
  Layers,
  List,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError } from '@/lib/api';
import {
  removeSeatFromFloorPlanApi,
  restoreSeatToFloorPlanApi,
} from '@/lib/floorPlanApi';
import {
  bulkCreateSeatsApi,
  createSeatApi,
  deleteSeatApi,
  fetchSeatDependenciesApi,
  fetchSeatsApi,
  updateSeatApi,
  vacateBookingApi,
  type SeatDependenciesDto,
  type SeatListItemDto,
  type SeatListResponseDto,
} from '@/lib/seatBookingApi';
import { useAuthStore } from '@/store/authStore';
import { AssignBookingModal } from './seats/AssignBookingModal';
import { SeatHistoryModal } from './seats/SeatHistoryModal';
import { SmartSeatFinderPanel } from './seats/SmartSeatFinderPanel';
import { TransferBookingModal } from './seats/TransferBookingModal';

export function SeatManagementPage() {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const isReadOnly = user?.inspection?.readOnly === true;
  const [searchParams] = useSearchParams();
  const [activeView, setActiveView] = useState<'manage' | 'finder'>(() =>
    searchParams.get('view') === 'finder' ? 'finder' : 'manage',
  );

  const [search, setSearch] = useState('');
  const [floorId, setFloorId] = useState('');
  const [shiftId, setShiftId] = useState('');
  const [availability, setAvailability] = useState<'ALL' | 'AVAILABLE' | 'BOOKED' | 'RESERVED'>('ALL');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [editingSeat, setEditingSeat] = useState<SeatListItemDto | null>(null);
  const [deleteTargetSeat, setDeleteTargetSeat] = useState<SeatListItemDto | null>(null);
  const [historySeat, setHistorySeat] = useState<{ id: string; seatNumber: number } | null>(null);
  const [assignTarget, setAssignTarget] = useState<{
    seatId: string;
    seatNumber: number;
    shiftId: string;
    shiftName: string;
    preselectedShiftIds?: string[];
    initialStartDate?: string;
    initialEndDate?: string;
    floorName?: string | null;
    availableShifts?: SeatListResponseDto['shifts'];
    studentsOverride?: SeatListResponseDto['students'];
    feeStructuresOverride?: SeatListResponseDto['feeStructures'];
    currency?: string;
  } | null>(null);
  const [transferTarget, setTransferTarget] = useState<{
    bookingId: string;
    studentName: string;
    fromSeatNumber: number;
    fromShiftName: string;
  } | null>(null);

  // Add / Bulk / Edit simple states
  const [newSeatNumber, setNewSeatNumber] = useState('');
  const [newSeatFloorId, setNewSeatFloorId] = useState('');
  const [bulkCount, setBulkCount] = useState(10);
  const [bulkStart, setBulkStart] = useState('');
  const [editNumber, setEditNumber] = useState(1);
  const [editStatus, setEditStatus] = useState<SeatStatusValue>('ACTIVE');
  const [editFloorId, setEditFloorId] = useState('');

  const seatsQuery = useQuery({
    queryKey: ['owner-seats', search, floorId, shiftId, availability],
    queryFn: () => fetchSeatsApi({ search, floorId, shiftId, availability }),
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['owner-seats'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-seat-finder'] });
    void queryClient.invalidateQueries({ queryKey: ['floor-plan-workspace'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-floors'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
  };

  useEffect(() => {
    const firstFloorId = seatsQuery.data?.floors?.[0]?.id ?? '';
    if (!newSeatFloorId && (floorId || firstFloorId)) {
      setNewSeatFloorId(floorId || firstFloorId);
    }
  }, [floorId, seatsQuery.data?.floors, newSeatFloorId]);

  const deleteDepsQuery = useQuery<SeatDependenciesDto>({
    queryKey: ['seat-dependencies', deleteTargetSeat?.id],
    queryFn: () => fetchSeatDependenciesApi(deleteTargetSeat!.id),
    enabled: Boolean(deleteTargetSeat?.id),
  });

  const createSeatMutation = useMutation({
    mutationFn: () =>
      createSeatApi({
        ...(newSeatNumber ? { seatNumber: Number(newSeatNumber) } : {}),
        floorId: newSeatFloorId || null,
        status: 'ACTIVE',
        placeOnFloorPlan: true,
      }),
    onSuccess: (res) => {
      setShowAddModal(false);
      setNewSeatNumber('');
      invalidateAll();
      setBanner({ type: 'success', text: `Seat #${res.seat.seatNumber} created.` });
    },
    onError: (err) => {
      setBanner({ type: 'error', text: err instanceof ApiClientError ? err.message : 'Unable to create seat.' });
    },
  });

  const bulkMutation = useMutation({
    mutationFn: () =>
      bulkCreateSeatsApi({
        count: bulkCount,
        ...(bulkStart ? { startNumber: Number(bulkStart) } : {}),
        floorId: newSeatFloorId || null,
        placeOnFloorPlan: true,
      }),
    onSuccess: (res) => {
      setShowBulkModal(false);
      setBulkStart('');
      invalidateAll();
      setBanner({ type: 'success', text: `Created ${res.count} seats.` });
    },
    onError: (err) => {
      setBanner({ type: 'error', text: err instanceof ApiClientError ? err.message : 'Bulk creation failed.' });
    },
  });

  const editMutation = useMutation({
    mutationFn: () =>
      updateSeatApi(editingSeat!.id, {
        seatNumber: editNumber,
        status: editStatus,
        floorId: editFloorId || null,
      }),
    onSuccess: () => {
      setEditingSeat(null);
      invalidateAll();
      setBanner({ type: 'success', text: 'Seat updated.' });
    },
    onError: (err) => {
      setBanner({ type: 'error', text: err instanceof ApiClientError ? err.message : 'Update failed.' });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteSeatApi(id),
    onSuccess: () => {
      setDeleteTargetSeat(null);
      invalidateAll();
      setBanner({ type: 'success', text: 'Seat permanently deleted.' });
    },
    onError: (err) => {
      setBanner({ type: 'error', text: err instanceof ApiClientError ? err.message : 'Delete failed.' });
    },
  });

  const removeFromFloorMutation = useMutation({
    mutationFn: ({ targetFloorId, seatId }: { targetFloorId: string; seatId: string }) =>
      removeSeatFromFloorPlanApi(targetFloorId, seatId),
    onSuccess: () => {
      setDeleteTargetSeat(null);
      invalidateAll();
      setBanner({
        type: 'success',
        text: 'Removed seat from Visual Floor Plan only. Seat record and bookings remain safe.',
      });
    },
    onError: (err) => {
      setBanner({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to remove from Floor Plan.',
      });
    },
  });

  const restoreToFloorMutation = useMutation({
    mutationFn: ({ targetFloorId, seatId }: { targetFloorId: string; seatId: string }) =>
      restoreSeatToFloorPlanApi(targetFloorId, { seatId }),
    onSuccess: (res) => {
      invalidateAll();
      setBanner({
        type: 'success',
        text: `Seat #${res.seat.seatNumber} restored onto the Visual Floor Plan.`,
      });
    },
    onError: (err) => {
      setBanner({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to restore seat to Floor Plan.',
      });
    },
  });

  const vacateMutation = useMutation({
    mutationFn: (bookingId: string) => vacateBookingApi(bookingId, { status: 'COMPLETED' }),
    onSuccess: () => {
      invalidateAll();
      setBanner({ type: 'success', text: 'Seat vacated and marked available.' });
    },
    onError: (err) => {
      setBanner({ type: 'error', text: err instanceof ApiClientError ? err.message : 'Vacate failed.' });
    },
  });

  const data = seatsQuery.data;
  const seats = data?.seats ?? [];
  const shifts = data?.shifts ?? [];
  const floors = data?.floors ?? [];
  const students = data?.students ?? [];
  const feeStructures = data?.feeStructures ?? [];
  const missingFromFloorPlanSeats = seats.filter((s) => !s.onFloorPlan);

  return (
    <div className="space-y-5">
      {/* Mode switcher header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border bg-white p-1">
          <Link to="/owner/floor-plan">
            <Button variant="ghost" size="sm">
              <Grid2x2 className="mr-1.5 h-4 w-4" />
              Visual Floor Plan
            </Button>
          </Link>
          <Button
            type="button"
            variant={activeView === 'manage' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setActiveView('manage')}
          >
            <List className="mr-1.5 h-4 w-4" />
            Normal Seat Management
          </Button>
          <Button
            type="button"
            variant={activeView === 'finder' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setActiveView('finder')}
          >
            <Search className="mr-1.5 h-4 w-4" />
            Find Available Seat
          </Button>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={isReadOnly}
            onClick={() => setShowBulkModal(true)}
          >
            <Layers className="mr-1.5 h-4 w-4" />
            Bulk Create Seats
          </Button>
          <Button size="sm" disabled={isReadOnly} onClick={() => setShowAddModal(true)}>
            <Plus className="mr-1.5 h-4 w-4" />
            Add Seat
          </Button>
        </div>
      </div>

      {banner && (
        <div
          role="status"
          className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-sm ${
            banner.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4" />
            {banner.text}
          </span>
          <button type="button" className="text-xs underline" onClick={() => setBanner(null)}>
            Dismiss
          </button>
        </div>
      )}

      {activeView === 'finder' ? (
        <SmartSeatFinderPanel
          isReadOnly={isReadOnly}
          onSelectAndBook={(req) =>
            setAssignTarget({
              seatId: req.seatId,
              seatNumber: req.seatNumber,
              shiftId: req.shiftId,
              shiftName: req.shiftName,
              preselectedShiftIds: req.preselectedShiftIds,
              initialStartDate: req.startDate,
              initialEndDate: req.endDate,
              floorName: req.floorName,
              availableShifts: req.availableShifts,
              studentsOverride: req.students,
              feeStructuresOverride: req.feeStructures,
              currency: req.currency,
            })
          }
        />
      ) : (
      <>
      {missingFromFloorPlanSeats.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <span>
            <strong>{missingFromFloorPlanSeats.length} seat(s)</strong> (
            {missingFromFloorPlanSeats.map((s) => `#${s.seatNumber}`).join(', ')}) exist in Seat
            Management but are missing from the Visual Floor Plan. Restore them in Floor Plan
            Builder without creating duplicates.
          </span>
          <Link to="/owner/floor-plan">
            <Button size="sm" variant="outline" className="h-7 bg-white text-xs">
              <RotateCcw className="mr-1 h-3 w-3" />
              Restore in Floor Plan
            </Button>
          </Link>
        </div>
      )}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <CardTitle>Seats & Shift Bookings</CardTitle>
              <CardDescription>
                Synchronized live with your Visual Floor Plan using the same seat and booking
                database.
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  aria-label="Search seats"
                  placeholder="Seat # or student..."
                  className="w-44 pl-8"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>

              <select
                aria-label="Filter by floor"
                className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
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

              <select
                aria-label="Filter by shift"
                className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                value={shiftId}
                onChange={(e) => setShiftId(e.target.value)}
              >
                <option value="">All Shifts</option>
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.shortLabel})
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by availability"
                className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                value={availability}
                onChange={(e) =>
                  setAvailability(e.target.value as 'ALL' | 'AVAILABLE' | 'BOOKED' | 'RESERVED')
                }
              >
                <option value="ALL">All Statuses</option>
                <option value="AVAILABLE">Available</option>
                <option value="BOOKED">Booked</option>
                <option value="RESERVED">Reserved</option>
              </select>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {seatsQuery.isLoading ? (
            <div className="py-10 text-center text-sm text-muted-foreground">Loading seats...</div>
          ) : seats.length === 0 ? (
            <div className="rounded-lg border border-dashed py-12 text-center">
              <p className="text-sm font-medium">No seats match the current filter</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Add seats here, bulk create seats, or place Bookable Seats in the Visual Floor Plan.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-3 pr-4">Seat</th>
                    <th className="py-3 pr-4">Floor & Status</th>
                    <th className="py-3 pr-4">Shift Availability & Assignments</th>
                    <th className="py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {seats.map((seat) => (
                    <tr key={seat.id} className="align-top">
                      <td className="py-3 pr-4">
                        <div className="text-base font-bold">#{seat.seatNumber}</div>
                        {seat.onFloorPlan ? (
                          <span className="text-[11px] text-muted-foreground">On Floor Plan</span>
                        ) : (
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                              Not on Floor Plan
                            </Badge>
                            {!isReadOnly && (seat.floorId || floors[0]?.id) && (
                              <button
                                type="button"
                                className="text-[11px] font-medium text-primary underline"
                                disabled={restoreToFloorMutation.isPending}
                                onClick={() =>
                                  restoreToFloorMutation.mutate({
                                    targetFloorId: seat.floorId ?? floors[0]!.id,
                                    seatId: seat.id,
                                  })
                                }
                              >
                                Restore
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="text-xs font-medium">{seat.floorName ?? 'Unassigned'}</div>
                        <Badge
                          variant={seat.status === 'ACTIVE' ? 'success' : 'outline'}
                          className="mt-1"
                        >
                          {seat.status}
                        </Badge>
                      </td>
                      <td className="py-3 pr-4">
                        {seat.shifts.length === 0 ? (
                          <span className="text-xs text-muted-foreground">
                            No active shifts configured.
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {seat.shifts.map((cell) => (
                              <div
                                key={cell.shiftId}
                                className="flex items-center gap-2 rounded-md border bg-slate-50 px-2.5 py-1.5 text-xs"
                              >
                                <span
                                  className="inline-flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold text-white"
                                  style={{ backgroundColor: SEAT_SHIFT_STATUS_COLORS[cell.status] }}
                                >
                                  {cell.shortLabel}
                                </span>
                                {cell.status === 'AVAILABLE' ? (
                                  <>
                                    <span className="text-emerald-700">Available</span>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-6 px-2 text-[11px]"
                                      disabled={isReadOnly}
                                      onClick={() =>
                                        setAssignTarget({
                                          seatId: seat.id,
                                          seatNumber: seat.seatNumber,
                                          shiftId: cell.shiftId,
                                          shiftName: cell.shiftName,
                                        })
                                      }
                                    >
                                      <UserPlus className="mr-1 h-3 w-3" />
                                      Assign
                                    </Button>
                                  </>
                                ) : cell.status === 'INACTIVE' ? (
                                  <span className="text-slate-500">Inactive</span>
                                ) : (
                                  <>
                                    <div>
                                      <span className="font-medium">{cell.studentName}</span>
                                      <span className="ml-1 text-[10px] text-muted-foreground">
                                        ({cell.status})
                                      </span>
                                    </div>
                                    {cell.bookingId && (
                                      <div className="flex items-center gap-1">
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          className="h-6 px-1.5 text-[11px]"
                                          disabled={isReadOnly}
                                          onClick={() =>
                                            setTransferTarget({
                                              bookingId: cell.bookingId!,
                                              studentName: cell.studentName ?? 'Student',
                                              fromSeatNumber: seat.seatNumber,
                                              fromShiftName: cell.shiftName,
                                            })
                                          }
                                          title="Transfer Student"
                                        >
                                          <ArrowRightLeft className="h-3 w-3" />
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          className="h-6 px-1.5 text-[11px] text-red-700"
                                          disabled={isReadOnly || vacateMutation.isPending}
                                          onClick={() => vacateMutation.mutate(cell.bookingId!)}
                                          title="Vacate Seat"
                                        >
                                          <UserMinus className="h-3 w-3" />
                                        </Button>
                                      </div>
                                    )}
                                  </>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setHistorySeat({ id: seat.id, seatNumber: seat.seatNumber })
                            }
                            title="Booking History"
                          >
                            <History className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isReadOnly}
                            onClick={() => {
                              setEditingSeat(seat);
                              setEditNumber(seat.seatNumber);
                              setEditStatus(seat.status);
                              setEditFloorId(seat.floorId ?? '');
                            }}
                            title="Edit Seat"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isReadOnly || deleteMutation.isPending}
                            onClick={() => setDeleteTargetSeat(seat)}
                            title="Remove or Delete Seat"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-red-600" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
      </>
      )}

      {/* Add Single Seat Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-xl border bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-semibold">Add Seat</h3>
              <Button variant="ghost" size="sm" onClick={() => setShowAddModal(false)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>Seat Number (leave blank for next sequential)</Label>
                <Input
                  type="number"
                  min={1}
                  placeholder="Auto (e.g. 1, 2, 3)"
                  value={newSeatNumber}
                  onChange={(e) => setNewSeatNumber(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Floor</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={newSeatFloorId}
                  onChange={(e) => setNewSeatFloorId(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {floors.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setShowAddModal(false)}>
                  Cancel
                </Button>
                <Button onClick={() => createSeatMutation.mutate()}>Create Seat</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Create Seats Modal */}
      {showBulkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-xl border bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-semibold">Bulk Create Seats</h3>
              <Button variant="ghost" size="sm" onClick={() => setShowBulkModal(false)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>Number of Seats to Create</Label>
                <Input
                  type="number"
                  min={1}
                  max={500}
                  value={bulkCount}
                  onChange={(e) => setBulkCount(Number(e.target.value) || 1)}
                />
              </div>
              <div className="space-y-1">
                <Label>Starting Seat Number (optional)</Label>
                <Input
                  type="number"
                  min={1}
                  placeholder="Auto next number"
                  value={bulkStart}
                  onChange={(e) => setBulkStart(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Floor</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={newSeatFloorId}
                  onChange={(e) => setNewSeatFloorId(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {floors.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setShowBulkModal(false)}>
                  Cancel
                </Button>
                <Button onClick={() => bulkMutation.mutate()}>Create {bulkCount} Seats</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Seat Modal */}
      {editingSeat && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-xl border bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-semibold">Edit Seat #{editingSeat.seatNumber}</h3>
              <Button variant="ghost" size="sm" onClick={() => setEditingSeat(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>Seat Number</Label>
                <Input
                  type="number"
                  min={1}
                  value={editNumber}
                  onChange={(e) => setEditNumber(Number(e.target.value) || 1)}
                />
              </div>
              <div className="space-y-1">
                <Label>Seat Status</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as SeatStatusValue)}
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="INACTIVE">INACTIVE</option>
                  <option value="MAINTENANCE">MAINTENANCE</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label>Floor</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={editFloorId}
                  onChange={(e) => setEditFloorId(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {floors.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setEditingSeat(null)}>
                  Cancel
                </Button>
                <Button onClick={() => editMutation.mutate()}>Save</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {assignTarget && (
        <AssignBookingModal
          seatId={assignTarget.seatId}
          seatNumber={assignTarget.seatNumber}
          shiftId={assignTarget.shiftId}
          shiftName={assignTarget.shiftName}
          students={assignTarget.studentsOverride ?? students}
          availableShifts={assignTarget.availableShifts ?? shifts}
          preselectedShiftIds={assignTarget.preselectedShiftIds}
          initialStartDate={assignTarget.initialStartDate}
          initialEndDate={assignTarget.initialEndDate}
          feeStructures={assignTarget.feeStructuresOverride ?? feeStructures}
          floorName={assignTarget.floorName}
          currency={assignTarget.currency}
          onClose={() => setAssignTarget(null)}
          onSuccess={(msg) => {
            setAssignTarget(null);
            setBanner({ type: 'success', text: msg });
          }}
        />
      )}

      {transferTarget && (
        <TransferBookingModal
          {...transferTarget}
          seats={seats}
          shifts={shifts}
          onClose={() => setTransferTarget(null)}
          onSuccess={(msg) => {
            setTransferTarget(null);
            setBanner({ type: 'success', text: msg });
          }}
        />
      )}

      {historySeat && (
        <SeatHistoryModal
          seatId={historySeat.id}
          seatNumber={historySeat.seatNumber}
          onClose={() => setHistorySeat(null)}
        />
      )}

      {deleteTargetSeat && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-semibold">
                Remove / Delete Seat #{deleteTargetSeat.seatNumber}
              </h3>
              <Button variant="ghost" size="sm" onClick={() => setDeleteTargetSeat(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Choose whether to hide only the Visual Floor Plan placement (keeping bookings and history safe) or permanently delete the seat record.
            </p>

            {deleteDepsQuery.isLoading ? (
              <p className="py-4 text-xs text-muted-foreground">Checking seat dependencies...</p>
            ) : deleteDepsQuery.data ? (
              <div className="mt-3 space-y-1.5 rounded-lg border bg-slate-50 p-3 text-xs">
                <p>
                  Active / Reserved Bookings:{' '}
                  <strong>{deleteDepsQuery.data.activeBookings}</strong>
                </p>
                <p>
                  Historical Bookings: <strong>{deleteDepsQuery.data.historicalBookings}</strong>
                </p>
                <p>
                  Linked Fee Structures: <strong>{deleteDepsQuery.data.feeStructureCount}</strong>
                </p>
                {!deleteDepsQuery.data.canDeletePermanently && (
                  <p className="pt-1 font-medium text-red-700">
                    Permanent deletion is blocked because bookings or fee links exist on this seat.
                  </p>
                )}
              </div>
            ) : null}

            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setDeleteTargetSeat(null)}>
                Cancel
              </Button>
              {deleteTargetSeat.onFloorPlan && deleteTargetSeat.floorId && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-amber-800"
                  disabled={removeFromFloorMutation.isPending}
                  onClick={() =>
                    removeFromFloorMutation.mutate({
                      targetFloorId: deleteTargetSeat.floorId!,
                      seatId: deleteTargetSeat.id,
                    })
                  }
                >
                  Remove from Floor Plan Only
                </Button>
              )}
              <Button
                size="sm"
                variant="destructive"
                disabled={
                  deleteMutation.isPending ||
                  deleteDepsQuery.isLoading ||
                  !deleteDepsQuery.data?.canDeletePermanently
                }
                onClick={() => deleteMutation.mutate(deleteTargetSeat.id)}
              >
                {deleteMutation.isPending ? 'Deleting...' : 'Delete Permanently'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
