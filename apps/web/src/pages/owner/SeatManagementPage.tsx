import { SEAT_SHIFT_STATUS_COLORS, type SeatStatusValue } from '@librarypilot/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Armchair,
  ArrowRightLeft,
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
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { OwnerPageHeader } from '@/components/owner/OwnerPageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AlertBanner, EmptyState, LoadingState } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ModalBody, ModalFooter, ModalHeader, ModalShell } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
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
      <OwnerPageHeader
        title="Seats & Shift Bookings"
        description="Manage seat inventory, assign shifts, inspect availability with Smart Seat Finder, or launch the Visual Floor Plan."
        icon={<Armchair className="h-5 w-5" />}
        badgeText={`${seats.length} Seats`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200/90 bg-slate-100/90 p-1">
              <Link to="/owner/floor-plan">
                <Button variant="ghost" size="sm" className="rounded-lg text-slate-600 hover:bg-white">
                  <Grid2x2 className="mr-1.5 h-4 w-4" />
                  Visual Floor Plan
                </Button>
              </Link>
              <Button
                type="button"
                variant={activeView === 'manage' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setActiveView('manage')}
                className="rounded-lg"
              >
                <List className="mr-1.5 h-4 w-4" />
                Normal Seat Management
              </Button>
              <Button
                type="button"
                variant={activeView === 'finder' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setActiveView('finder')}
                className="rounded-lg"
              >
                <Search className="mr-1.5 h-4 w-4" />
                Find Available Seat
              </Button>
            </div>

            <Button
              size="sm"
              variant="outline"
              disabled={isReadOnly}
              onClick={() => setShowBulkModal(true)}
            >
              <Layers className="mr-1.5 h-4 w-4" />
              Bulk Create Seats
            </Button>
            <Button size="sm" variant="orange" disabled={isReadOnly} onClick={() => setShowAddModal(true)}>
              <Plus className="mr-1.5 h-4 w-4" />
              Add Seat
            </Button>
          </div>
        }
      />

      {banner && (
        <AlertBanner
          tone={banner.type === 'success' ? 'success' : 'error'}
          onDismiss={() => setBanner(null)}
        >
          {banner.text}
        </AlertBanner>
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
            <LoadingState message="Loading seats & shift allocations..." />
          ) : seats.length === 0 ? (
            <EmptyState
              icon={<Armchair className="h-5 w-5" />}
              title="No seats match the current filter"
              description="Add seats here, bulk create seats, or place Bookable Seats in the Visual Floor Plan."
            />
          ) : (
            <div className="md-table-wrap">
              <table className="md-table">
                <thead>
                  <tr>
                    <th>Seat</th>
                    <th>Floor &amp; Status</th>
                    <th>Shift Availability &amp; Assignments</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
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
        <ModalShell size="sm" ariaLabel="Add Seat" onClose={() => setShowAddModal(false)}>
          <ModalHeader
            title="Add Seat"
            description="Create a single reading room seat and assign its floor."
            icon={<Armchair className="h-4 w-4" />}
            onClose={() => setShowAddModal(false)}
          />
          <ModalBody>
            <div className="space-y-1.5">
              <Label>Seat Number (leave blank for next sequential)</Label>
              <Input
                type="number"
                min={1}
                placeholder="Auto (e.g. 1, 2, 3)"
                value={newSeatNumber}
                onChange={(e) => setNewSeatNumber(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Floor</Label>
              <Select
                value={newSeatFloorId}
                onChange={(e) => setNewSeatFloorId(e.target.value)}
              >
                <option value="">Unassigned</option>
                {floors.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </Select>
            </div>
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" onClick={() => setShowAddModal(false)}>
              Cancel
            </Button>
            <Button onClick={() => createSeatMutation.mutate()}>Create Seat</Button>
          </ModalFooter>
        </ModalShell>
      )}

      {/* Bulk Create Seats Modal */}
      {showBulkModal && (
        <ModalShell size="sm" ariaLabel="Bulk Create Seats" onClose={() => setShowBulkModal(false)}>
          <ModalHeader
            title="Bulk Create Seats"
            description="Generate sequential reading room seats across a floor."
            icon={<Layers className="h-4 w-4" />}
            onClose={() => setShowBulkModal(false)}
          />
          <ModalBody>
            <div className="space-y-1.5">
              <Label>Number of Seats to Create</Label>
              <Input
                type="number"
                min={1}
                max={500}
                value={bulkCount}
                onChange={(e) => setBulkCount(Number(e.target.value) || 1)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Starting Seat Number (optional)</Label>
              <Input
                type="number"
                min={1}
                placeholder="Auto next number"
                value={bulkStart}
                onChange={(e) => setBulkStart(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Floor</Label>
              <Select
                value={newSeatFloorId}
                onChange={(e) => setNewSeatFloorId(e.target.value)}
              >
                <option value="">Unassigned</option>
                {floors.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </Select>
            </div>
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" onClick={() => setShowBulkModal(false)}>
              Cancel
            </Button>
            <Button variant="orange" onClick={() => bulkMutation.mutate()}>
              Create {bulkCount} Seats
            </Button>
          </ModalFooter>
        </ModalShell>
      )}

      {/* Edit Seat Modal */}
      {editingSeat && (
        <ModalShell
          size="sm"
          ariaLabel={`Edit Seat #${editingSeat.seatNumber}`}
          onClose={() => setEditingSeat(null)}
        >
          <ModalHeader
            title={`Edit Seat #${editingSeat.seatNumber}`}
            description="Update seat number, availability status, or floor assignment."
            icon={<Edit3 className="h-4 w-4" />}
            onClose={() => setEditingSeat(null)}
          />
          <ModalBody>
            <div className="space-y-1.5">
              <Label>Seat Number</Label>
              <Input
                type="number"
                min={1}
                value={editNumber}
                onChange={(e) => setEditNumber(Number(e.target.value) || 1)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Seat Status</Label>
              <Select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as SeatStatusValue)}
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="INACTIVE">INACTIVE</option>
                <option value="MAINTENANCE">MAINTENANCE</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Floor</Label>
              <Select
                value={editFloorId}
                onChange={(e) => setEditFloorId(e.target.value)}
              >
                <option value="">Unassigned</option>
                {floors.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </Select>
            </div>
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" onClick={() => setEditingSeat(null)}>
              Cancel
            </Button>
            <Button onClick={() => editMutation.mutate()}>Save</Button>
          </ModalFooter>
        </ModalShell>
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
        <ModalShell
          size="md"
          ariaLabel={`Remove or Delete Seat #${deleteTargetSeat.seatNumber}`}
          onClose={() => setDeleteTargetSeat(null)}
        >
          <ModalHeader
            title={`Remove / Delete Seat #${deleteTargetSeat.seatNumber}`}
            description="Hide only its Visual Floor Plan placement (keeping bookings safe) or permanently delete the seat record."
            icon={<Trash2 className="h-4 w-4" />}
            onClose={() => setDeleteTargetSeat(null)}
          />
          <ModalBody>
            {deleteDepsQuery.isLoading ? (
              <p className="py-2 text-xs text-slate-500">Checking seat dependencies...</p>
            ) : deleteDepsQuery.data ? (
              <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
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
                  <p className="pt-1 font-semibold text-rose-700">
                    Permanent deletion is blocked because bookings or fee links exist on this seat.
                  </p>
                )}
              </div>
            ) : null}
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" size="sm" onClick={() => setDeleteTargetSeat(null)}>
              Cancel
            </Button>
            {deleteTargetSeat.onFloorPlan && deleteTargetSeat.floorId && (
              <Button
                size="sm"
                variant="outline"
                className="border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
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
          </ModalFooter>
        </ModalShell>
      )}
    </div>
  );
}
