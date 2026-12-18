import {
  FEE_DURATION_TYPES,
  PAYMENT_METHODS,
  calculateFeeBreakdown,
  createFeeStructureSchema,
  createShiftSchema,
  isOvernightShiftTimes,
  type FeeDurationTypeValue,
  type PaymentMethod,
} from '@librarypilot/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calculator,
  CalendarClock,
  Clock,
  Edit3,
  IndianRupee,
  Moon,
  Plus,
  Power,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { OwnerPageHeader } from '@/components/owner/OwnerPageHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError } from '@/lib/api';
import { fetchSeatsApi } from '@/lib/seatBookingApi';
import {
  createFeeStructureApi,
  createShiftApi,
  deleteFeeStructureApi,
  deleteShiftApi,
  fetchFeeStructuresApi,
  fetchShiftsApi,
  updateFeeStructureApi,
  updateShiftApi,
  type FeeStructureItemDto,
  type ShiftItemDto,
} from '@/lib/shiftsFeesApi';
import { useAuthStore } from '@/store/authStore';

const WEEK_DAYS = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 7, label: 'Sun' },
] as const;

const DURATION_LABELS: Record<FeeDurationTypeValue, string> = {
  MONTHLY: 'Monthly',
  WEEKLY: 'Weekly',
  DAILY: 'Daily',
  CUSTOM: 'Custom Days',
};

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  CARD: 'Card',
  BANK_TRANSFER: 'Bank Transfer',
  OTHER: 'Other',
};

function formatCurrency(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiClientError) return error.message;
  if (error instanceof Error) return error.message;
  return fallback;
}

interface ShiftFormState {
  id: string | null;
  name: string;
  shortLabel: string;
  startTime: string;
  endTime: string;
  workingDays: number[];
  isActive: boolean;
  sortOrder: number;
}

const DEFAULT_SHIFT_FORM: ShiftFormState = {
  id: null,
  name: '',
  shortLabel: '',
  startTime: '06:00',
  endTime: '12:00',
  workingDays: [1, 2, 3, 4, 5, 6, 7],
  isActive: true,
  sortOrder: 0,
};

interface FeeFormState {
  id: string | null;
  name: string;
  shiftId: string;
  seatId: string;
  durationType: FeeDurationTypeValue;
  durationDays: string;
  baseAmount: string;
  admissionFee: string;
  securityDeposit: string;
  lateFeePerDay: string;
  isActive: boolean;
}

const DEFAULT_FEE_FORM: FeeFormState = {
  id: null,
  name: '',
  shiftId: '',
  seatId: '',
  durationType: 'MONTHLY',
  durationDays: '15',
  baseAmount: '1000',
  admissionFee: '0',
  securityDeposit: '0',
  lateFeePerDay: '0',
  isActive: true,
};

export function ShiftsFeesPage() {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const isReadOnly = user?.inspection?.readOnly === true;

  const [activeTab, setActiveTab] = useState<'shifts' | 'fees'>('shifts');
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);

  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [shiftForm, setShiftForm] = useState<ShiftFormState>(DEFAULT_SHIFT_FORM);
  const [shiftFormError, setShiftFormError] = useState<string | null>(null);

  const [feeModalOpen, setFeeModalOpen] = useState(false);
  const [feeForm, setFeeForm] = useState<FeeFormState>(DEFAULT_FEE_FORM);
  const [feeFormError, setFeeFormError] = useState<string | null>(null);

  // Fee Quote Calculator state
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [calcBase, setCalcBase] = useState('1000');
  const [calcAdmission, setCalcAdmission] = useState('0');
  const [calcDeposit, setCalcDeposit] = useState('0');
  const [calcLatePerDay, setCalcLatePerDay] = useState('0');
  const [calcLateDays, setCalcLateDays] = useState('0');
  const [calcExtra, setCalcExtra] = useState('0');
  const [calcDiscount, setCalcDiscount] = useState('0');
  const [calcMethod, setCalcMethod] = useState<PaymentMethod>('UPI');

  const shiftsQuery = useQuery({
    queryKey: ['owner-shifts'],
    queryFn: fetchShiftsApi,
  });

  const feesQuery = useQuery({
    queryKey: ['owner-fees'],
    queryFn: fetchFeeStructuresApi,
  });

  const seatsQuery = useQuery({
    queryKey: ['owner-seats', 'all-for-fees'],
    queryFn: () => fetchSeatsApi({}),
  });

  const shifts = shiftsQuery.data?.shifts ?? [];
  const feeStructures = feesQuery.data?.feeStructures ?? [];
  const seats = seatsQuery.data?.seats ?? [];

  const activeShiftsCount = shifts.filter((s) => s.isActive).length;
  const activeFeesCount = feeStructures.filter((f) => f.isActive).length;

  function invalidateShiftDependents() {
    void queryClient.invalidateQueries({ queryKey: ['owner-shifts'] });
    void queryClient.invalidateQueries({ queryKey: ['floor-plan-workspace'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-seats'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
  }

  function invalidateFeeDependents() {
    void queryClient.invalidateQueries({ queryKey: ['owner-fees'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-shifts'] });
  }

  const saveShiftMutation = useMutation({
    mutationFn: async (form: ShiftFormState) => {
      const parsed = createShiftSchema.safeParse({
        name: form.name,
        shortLabel: form.shortLabel,
        startTime: form.startTime,
        endTime: form.endTime,
        workingDays: form.workingDays,
        isActive: form.isActive,
        sortOrder: form.sortOrder,
      });

      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Invalid shift details');
      }

      if (form.id) {
        return updateShiftApi(form.id, parsed.data);
      }
      return createShiftApi(parsed.data);
    },
    onSuccess: (res) => {
      setShiftModalOpen(false);
      setShiftFormError(null);
      setFeedbackError(null);
      setFeedbackSuccess(`Saved shift "${res.shift.name}".`);
      invalidateShiftDependents();
    },
    onError: (err) => {
      setShiftFormError(getErrorMessage(err, 'Could not save shift'));
    },
  });

  const toggleShiftMutation = useMutation({
    mutationFn: ({ shiftId, isActive }: { shiftId: string; isActive: boolean }) =>
      updateShiftApi(shiftId, { isActive }),
    onSuccess: (res) => {
      setFeedbackError(null);
      setFeedbackSuccess(
        `${res.shift.name} is now ${res.shift.isActive ? 'active' : 'inactive'}.`,
      );
      invalidateShiftDependents();
    },
    onError: (err) => {
      setFeedbackSuccess(null);
      setFeedbackError(getErrorMessage(err, 'Could not update shift status'));
    },
  });

  const deleteShiftMutation = useMutation({
    mutationFn: (shiftId: string) => deleteShiftApi(shiftId),
    onSuccess: () => {
      setFeedbackError(null);
      setFeedbackSuccess('Shift deleted.');
      invalidateShiftDependents();
    },
    onError: (err) => {
      setFeedbackSuccess(null);
      setFeedbackError(getErrorMessage(err, 'Could not delete shift'));
    },
  });

  const saveFeeMutation = useMutation({
    mutationFn: async (form: FeeFormState) => {
      const parsed = createFeeStructureSchema.safeParse({
        name: form.name,
        shiftId: form.shiftId ? form.shiftId : null,
        seatId: form.seatId ? form.seatId : null,
        durationType: form.durationType,
        durationDays:
          form.durationType === 'CUSTOM' ? Number(form.durationDays) : null,
        baseAmount: Number(form.baseAmount),
        admissionFee: Number(form.admissionFee || 0),
        securityDeposit: Number(form.securityDeposit || 0),
        lateFeePerDay: Number(form.lateFeePerDay || 0),
        isActive: form.isActive,
      });

      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Invalid fee structure');
      }

      if (form.id) {
        return updateFeeStructureApi(form.id, parsed.data);
      }
      return createFeeStructureApi(parsed.data);
    },
    onSuccess: (res) => {
      setFeeModalOpen(false);
      setFeeFormError(null);
      setFeedbackError(null);
      setFeedbackSuccess(`Saved fee plan "${res.feeStructure.name}".`);
      invalidateFeeDependents();
    },
    onError: (err) => {
      setFeeFormError(getErrorMessage(err, 'Could not save fee structure'));
    },
  });

  const toggleFeeMutation = useMutation({
    mutationFn: ({ feeId, isActive }: { feeId: string; isActive: boolean }) =>
      updateFeeStructureApi(feeId, { isActive }),
    onSuccess: (res) => {
      setFeedbackError(null);
      setFeedbackSuccess(
        `Fee plan "${res.feeStructure.name}" is now ${res.feeStructure.isActive ? 'active' : 'inactive'}.`,
      );
      invalidateFeeDependents();
    },
    onError: (err) => {
      setFeedbackSuccess(null);
      setFeedbackError(getErrorMessage(err, 'Could not update fee plan'));
    },
  });

  const deleteFeeMutation = useMutation({
    mutationFn: (feeId: string) => deleteFeeStructureApi(feeId),
    onSuccess: () => {
      setFeedbackError(null);
      setFeedbackSuccess('Fee plan deleted.');
      invalidateFeeDependents();
    },
    onError: (err) => {
      setFeedbackSuccess(null);
      setFeedbackError(getErrorMessage(err, 'Could not delete fee plan'));
    },
  });

  function openCreateShiftModal() {
    setShiftFormError(null);
    setShiftForm({
      ...DEFAULT_SHIFT_FORM,
      sortOrder: shifts.length,
    });
    setShiftModalOpen(true);
  }

  function openEditShiftModal(shift: ShiftItemDto) {
    setShiftFormError(null);
    setShiftForm({
      id: shift.id,
      name: shift.name,
      shortLabel: shift.shortLabel,
      startTime: shift.startTime,
      endTime: shift.endTime,
      workingDays: [...shift.workingDays],
      isActive: shift.isActive,
      sortOrder: shift.sortOrder,
    });
    setShiftModalOpen(true);
  }

  function toggleWorkingDay(day: number) {
    setShiftForm((prev) => {
      const exists = prev.workingDays.includes(day);
      const nextDays = exists
        ? prev.workingDays.filter((d) => d !== day)
        : [...prev.workingDays, day].sort((a, b) => a - b);
      return { ...prev, workingDays: nextDays };
    });
  }

  function openCreateFeeModal() {
    setFeeFormError(null);
    setFeeForm(DEFAULT_FEE_FORM);
    setFeeModalOpen(true);
  }

  function openEditFeeModal(fee: FeeStructureItemDto) {
    setFeeFormError(null);
    setFeeForm({
      id: fee.id,
      name: fee.name,
      shiftId: fee.shiftId ?? '',
      seatId: fee.seatId ?? '',
      durationType: fee.durationType,
      durationDays: fee.durationDays ? String(fee.durationDays) : '15',
      baseAmount: String(fee.baseAmount),
      admissionFee: String(fee.admissionFee),
      securityDeposit: String(fee.securityDeposit),
      lateFeePerDay: String(fee.lateFeePerDay),
      isActive: fee.isActive,
    });
    setFeeModalOpen(true);
  }

  function loadPlanIntoCalculator(fee: FeeStructureItemDto) {
    setSelectedPlanId(fee.id);
    setCalcBase(String(fee.baseAmount));
    setCalcAdmission(String(fee.admissionFee));
    setCalcDeposit(String(fee.securityDeposit));
    setCalcLatePerDay(String(fee.lateFeePerDay));
    setActiveTab('fees');
  }

  const calcBreakdown = useMemo(
    () =>
      calculateFeeBreakdown({
        baseAmount: Number(calcBase || 0),
        admissionFee: Number(calcAdmission || 0),
        securityDeposit: Number(calcDeposit || 0),
        lateFeePerDay: Number(calcLatePerDay || 0),
        lateDays: Number(calcLateDays || 0),
        extraCharges: Number(calcExtra || 0),
        discountAmount: Number(calcDiscount || 0),
      }),
    [
      calcBase,
      calcAdmission,
      calcDeposit,
      calcLatePerDay,
      calcLateDays,
      calcExtra,
      calcDiscount,
    ],
  );

  const shiftPreviewOvernight =
    shiftForm.startTime &&
    shiftForm.endTime &&
    shiftForm.startTime !== shiftForm.endTime &&
    isOvernightShiftTimes(shiftForm.startTime, shiftForm.endTime);

  return (
    <div className="space-y-6">
      <OwnerPageHeader
        title="Custom Shifts & Fees"
        description="Configure any number of reading shifts (including overnight) and flexible fee structures per shift, seat, or duration."
        icon={<Clock className="h-5 w-5" />}
        actions={
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200/90 bg-slate-100/80 p-1">
            <Button
              type="button"
              size="sm"
              variant={activeTab === 'shifts' ? 'default' : 'ghost'}
              onClick={() => setActiveTab('shifts')}
              className={activeTab === 'shifts' ? 'rounded-lg font-semibold shadow-sm' : 'rounded-lg text-slate-600 hover:bg-white'}
            >
              <Clock className="mr-2 h-4 w-4" />
              Shifts ({activeShiftsCount} active)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={activeTab === 'fees' ? 'default' : 'ghost'}
              onClick={() => setActiveTab('fees')}
              className={activeTab === 'fees' ? 'rounded-lg font-semibold shadow-sm' : 'rounded-lg text-slate-600 hover:bg-white'}
            >
              <IndianRupee className="mr-2 h-4 w-4" />
              Fee Structures ({activeFeesCount} active)
            </Button>
          </div>
        }
      />

      {feedbackError && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {feedbackError}
        </div>
      )}

      {feedbackSuccess && (
        <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700">
          {feedbackSuccess}
        </div>
      )}

      {activeTab === 'shifts' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-muted-foreground">
              {shifts.length} total shift{shifts.length === 1 ? '' : 's'} configured. Changes
              sync live to Floor Plan and Seat Booking columns.
            </div>
            <Button
              type="button"
              onClick={openCreateShiftModal}
              disabled={isReadOnly}
            >
              <Plus className="mr-2 h-4 w-4" />
              Add Shift
            </Button>
          </div>

          {shiftsQuery.isLoading ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                Loading library shifts...
              </CardContent>
            </Card>
          ) : shifts.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                No shifts configured yet. Add your first shift to open seat bookings.
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {shifts.map((shift) => {
                const hasAnyBookings = shift.totalBookingsCount > 0;
                const hasActiveBookings = shift.activeBookingsCount > 0;

                return (
                  <Card key={shift.id}>
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline" className="font-mono">
                              {shift.shortLabel}
                            </Badge>
                            <CardTitle className="text-lg">{shift.name}</CardTitle>
                            <Badge variant={shift.isActive ? 'default' : 'secondary'}>
                              {shift.isActive ? 'Active' : 'Inactive'}
                            </Badge>
                            {shift.isOvernight && (
                              <Badge variant="outline" className="border-indigo-400 text-indigo-600">
                                <Moon className="mr-1 h-3 w-3" />
                                Overnight
                              </Badge>
                            )}
                          </div>
                          <CardDescription className="flex items-center gap-2 pt-1">
                            <CalendarClock className="h-3.5 w-3.5" />
                            <span>
                              {shift.startTime} – {shift.endTime}
                            </span>
                            <span>•</span>
                            <span>Order #{shift.sortOrder}</span>
                          </CardDescription>
                        </div>

                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            aria-label={`Edit ${shift.name}`}
                            onClick={() => openEditShiftModal(shift)}
                            disabled={isReadOnly}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            aria-label={
                              shift.isActive
                                ? `Deactivate ${shift.name}`
                                : `Activate ${shift.name}`
                            }
                            onClick={() =>
                              toggleShiftMutation.mutate({
                                shiftId: shift.id,
                                isActive: !shift.isActive,
                              })
                            }
                            disabled={
                              isReadOnly ||
                              toggleShiftMutation.isPending ||
                              (shift.isActive && hasActiveBookings)
                            }
                            title={
                              shift.isActive && hasActiveBookings
                                ? 'Cannot deactivate while active bookings exist'
                                : undefined
                            }
                          >
                            <Power className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            aria-label={`Delete ${shift.name}`}
                            onClick={() => deleteShiftMutation.mutate(shift.id)}
                            disabled={
                              isReadOnly ||
                              deleteShiftMutation.isPending ||
                              hasAnyBookings
                            }
                            title={
                              hasAnyBookings
                                ? 'Cannot delete a shift that has recorded bookings'
                                : undefined
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm">
                      <div className="flex flex-wrap gap-1.5">
                        {WEEK_DAYS.map((day) => {
                          const enabled = shift.workingDays.includes(day.value);
                          return (
                            <span
                              key={day.value}
                              className={`rounded px-2 py-0.5 text-xs font-medium ${
                                enabled
                                  ? 'bg-primary/10 text-primary'
                                  : 'bg-muted text-muted-foreground line-through'
                              }`}
                            >
                              {day.label}
                            </span>
                          );
                        })}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs text-muted-foreground">
                        <span>
                          Active bookings:{' '}
                          <strong className="text-foreground">
                            {shift.activeBookingsCount}
                          </strong>{' '}
                          (Total history: {shift.totalBookingsCount})
                        </span>
                        <span>
                          Linked fee plans:{' '}
                          <strong className="text-foreground">
                            {shift.feeStructuresCount}
                          </strong>
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'fees' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm text-muted-foreground">
                Configure monthly, weekly, daily, or custom-day fee structures scoped by
                shift and/or seat.
              </div>
              <Button
                type="button"
                onClick={openCreateFeeModal}
                disabled={isReadOnly}
              >
                <Plus className="mr-2 h-4 w-4" />
                Add Fee Plan
              </Button>
            </div>

            {feesQuery.isLoading ? (
              <Card>
                <CardContent className="py-10 text-center text-sm text-muted-foreground">
                  Loading fee structures...
                </CardContent>
              </Card>
            ) : feeStructures.length === 0 ? (
              <Card>
                <CardContent className="py-10 text-center text-sm text-muted-foreground">
                  No fee structures configured yet. Create a plan to standardize admissions and
                  billing.
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-3">
                {feeStructures.map((fee) => (
                  <Card key={fee.id}>
                    <CardContent className="space-y-3 pt-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-semibold">{fee.name}</h3>
                            <Badge variant={fee.isActive ? 'default' : 'secondary'}>
                              {fee.isActive ? 'Active' : 'Inactive'}
                            </Badge>
                            <Badge variant="outline">
                              {DURATION_LABELS[fee.durationType]}
                              {fee.durationType === 'CUSTOM' && fee.durationDays
                                ? ` (${fee.durationDays}d)`
                                : ''}
                            </Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            <span>
                              Shift:{' '}
                              <strong className="text-foreground">
                                {fee.shift
                                  ? `${fee.shift.shortLabel} (${fee.shift.name})`
                                  : 'All Shifts'}
                              </strong>
                            </span>
                            <span>•</span>
                            <span>
                              Seat:{' '}
                              <strong className="text-foreground">
                                {fee.seat
                                  ? `Seat #${fee.seat.seatNumber}${fee.seat.label ? ` (${fee.seat.label})` : ''}`
                                  : 'All Seats'}
                              </strong>
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => loadPlanIntoCalculator(fee)}
                            title="Load into Fee Quote Calculator"
                          >
                            <Calculator className="mr-1 h-3.5 w-3.5" />
                            Quote
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            aria-label={`Edit ${fee.name}`}
                            onClick={() => openEditFeeModal(fee)}
                            disabled={isReadOnly}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            aria-label={
                              fee.isActive
                                ? `Deactivate ${fee.name}`
                                : `Activate ${fee.name}`
                            }
                            onClick={() =>
                              toggleFeeMutation.mutate({
                                feeId: fee.id,
                                isActive: !fee.isActive,
                              })
                            }
                            disabled={isReadOnly || toggleFeeMutation.isPending}
                          >
                            <Power className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            aria-label={`Delete ${fee.name}`}
                            onClick={() => deleteFeeMutation.mutate(fee.id)}
                            disabled={
                              isReadOnly ||
                              deleteFeeMutation.isPending ||
                              fee.admissionCount > 0
                            }
                            title={
                              fee.admissionCount > 0
                                ? 'Cannot delete fee plan linked to admissions'
                                : undefined
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 rounded-md bg-muted/40 p-3 text-xs sm:grid-cols-4">
                        <div>
                          <p className="text-muted-foreground">Base Fee</p>
                          <p className="font-semibold text-foreground">
                            {formatCurrency(fee.baseAmount)}
                          </p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">Admission Fee</p>
                          <p className="font-semibold text-foreground">
                            {formatCurrency(fee.admissionFee)}
                          </p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">Security Deposit</p>
                          <p className="font-semibold text-foreground">
                            {formatCurrency(fee.securityDeposit)}
                          </p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">Late Fee / Day</p>
                          <p className="font-semibold text-foreground">
                            {formatCurrency(fee.lateFeePerDay)}
                          </p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </div>

          <Card className="h-fit">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Calculator className="h-4 w-4" />
                Fee Quote Calculator
              </CardTitle>
              <CardDescription>
                Preview admission total with deposits, late fees, extra charges, discounts, and
                manual payment methods.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {feeStructures.length > 0 && (
                <div className="space-y-1.5">
                  <Label htmlFor="calc-plan">Preset Fee Plan</Label>
                  <select
                    id="calc-plan"
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    value={selectedPlanId}
                    onChange={(e) => {
                      const plan = feeStructures.find((f) => f.id === e.target.value);
                      if (plan) {
                        loadPlanIntoCalculator(plan);
                      } else {
                        setSelectedPlanId('');
                      }
                    }}
                  >
                    <option value="">Custom quote</option>
                    {feeStructures.map((plan) => (
                      <option key={plan.id} value={plan.id}>
                        {plan.name} ({formatCurrency(plan.baseAmount)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="calc-base">Base Amount</Label>
                  <Input
                    id="calc-base"
                    type="number"
                    min="0"
                    value={calcBase}
                    onChange={(e) => setCalcBase(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="calc-admission">Admission Fee</Label>
                  <Input
                    id="calc-admission"
                    type="number"
                    min="0"
                    value={calcAdmission}
                    onChange={(e) => setCalcAdmission(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="calc-deposit">Security Deposit</Label>
                  <Input
                    id="calc-deposit"
                    type="number"
                    min="0"
                    value={calcDeposit}
                    onChange={(e) => setCalcDeposit(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="calc-late-rate">Late Fee / Day</Label>
                  <Input
                    id="calc-late-rate"
                    type="number"
                    min="0"
                    value={calcLatePerDay}
                    onChange={(e) => setCalcLatePerDay(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="calc-late-days">Late Days</Label>
                  <Input
                    id="calc-late-days"
                    type="number"
                    min="0"
                    value={calcLateDays}
                    onChange={(e) => setCalcLateDays(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="calc-extra">Additional Charges</Label>
                  <Input
                    id="calc-extra"
                    type="number"
                    min="0"
                    value={calcExtra}
                    onChange={(e) => setCalcExtra(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="calc-discount">Discount</Label>
                  <Input
                    id="calc-discount"
                    type="number"
                    min="0"
                    value={calcDiscount}
                    onChange={(e) => setCalcDiscount(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="calc-method">Payment Mode</Label>
                  <select
                    id="calc-method"
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    value={calcMethod}
                    onChange={(e) => setCalcMethod(e.target.value as PaymentMethod)}
                  >
                    {PAYMENT_METHODS.map((method) => (
                      <option key={method} value={method}>
                        {PAYMENT_METHOD_LABELS[method]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5 rounded-md border bg-muted/30 p-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal (Base + Admission + Deposit)</span>
                  <span>{formatCurrency(calcBreakdown.subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Late Fees</span>
                  <span>{formatCurrency(calcBreakdown.lateFeeTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Additional Charges</span>
                  <span>{formatCurrency(calcBreakdown.extraCharges)}</span>
                </div>
                <div className="flex justify-between text-emerald-700">
                  <span>Discount Applied</span>
                  <span>-{formatCurrency(calcBreakdown.discountTotal)}</span>
                </div>
                <div className="flex items-center justify-between border-t pt-2 text-base font-bold">
                  <span>Net Payable ({PAYMENT_METHOD_LABELS[calcMethod]})</span>
                  <span data-testid="calc-net-total">
                    {formatCurrency(calcBreakdown.totalAmount)}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {shiftModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-lg border bg-card p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold">
                {shiftForm.id ? 'Edit Shift' : 'Add Custom Shift'}
              </h2>
              <button
                type="button"
                aria-label="Close shift modal"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => setShiftModalOpen(false)}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {shiftFormError && (
              <div className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {shiftFormError}
              </div>
            )}

            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                setShiftFormError(null);
                saveShiftMutation.mutate(shiftForm);
              }}
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="shift-name">Shift Name</Label>
                  <Input
                    id="shift-name"
                    placeholder="e.g. Night Owl"
                    value={shiftForm.name}
                    onChange={(e) =>
                      setShiftForm((prev) => ({ ...prev, name: e.target.value }))
                    }
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="shift-short">Short Label</Label>
                  <Input
                    id="shift-short"
                    maxLength={8}
                    placeholder="e.g. N"
                    value={shiftForm.shortLabel}
                    onChange={(e) =>
                      setShiftForm((prev) => ({ ...prev, shortLabel: e.target.value }))
                    }
                    required
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="shift-start">Start Time (24h)</Label>
                  <Input
                    id="shift-start"
                    type="time"
                    value={shiftForm.startTime}
                    onChange={(e) =>
                      setShiftForm((prev) => ({ ...prev, startTime: e.target.value }))
                    }
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="shift-end">End Time (24h)</Label>
                  <Input
                    id="shift-end"
                    type="time"
                    value={shiftForm.endTime}
                    onChange={(e) =>
                      setShiftForm((prev) => ({ ...prev, endTime: e.target.value }))
                    }
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="shift-order">Sort Order</Label>
                  <Input
                    id="shift-order"
                    type="number"
                    min="0"
                    max="100"
                    value={shiftForm.sortOrder}
                    onChange={(e) =>
                      setShiftForm((prev) => ({
                        ...prev,
                        sortOrder: Number(e.target.value || 0),
                      }))
                    }
                  />
                </div>
              </div>

              {shiftPreviewOvernight && (
                <div className="flex items-center gap-2 rounded-md border border-indigo-400/50 bg-indigo-500/10 px-3 py-2 text-xs text-indigo-700">
                  <Moon className="h-3.5 w-3.5" />
                  <span>
                    Overnight shift detected ({shiftForm.startTime} to next day{' '}
                    {shiftForm.endTime}).
                  </span>
                </div>
              )}

              <div className="space-y-1.5">
                <Label>Working Days</Label>
                <div className="flex flex-wrap gap-1.5">
                  {WEEK_DAYS.map((day) => {
                    const selected = shiftForm.workingDays.includes(day.value);
                    return (
                      <button
                        key={day.value}
                        type="button"
                        onClick={() => toggleWorkingDay(day.value)}
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-background text-muted-foreground hover:bg-muted'
                        }`}
                      >
                        {day.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={shiftForm.isActive}
                  onChange={(e) =>
                    setShiftForm((prev) => ({ ...prev, isActive: e.target.checked }))
                  }
                />
                Shift is active and available for seat bookings
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShiftModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={saveShiftMutation.isPending}>
                  {saveShiftMutation.isPending
                    ? 'Saving...'
                    : shiftForm.id
                      ? 'Save Changes'
                      : 'Create Shift'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {feeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-lg border bg-card p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold">
                {feeForm.id ? 'Edit Fee Plan' : 'Create Fee Plan'}
              </h2>
              <button
                type="button"
                aria-label="Close fee modal"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => setFeeModalOpen(false)}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {feeFormError && (
              <div className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {feeFormError}
              </div>
            )}

            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                setFeeFormError(null);
                saveFeeMutation.mutate(feeForm);
              }}
            >
              <div className="space-y-1">
                <Label htmlFor="fee-name">Plan Name</Label>
                <Input
                  id="fee-name"
                  placeholder="e.g. Morning AC Monthly"
                  value={feeForm.name}
                  onChange={(e) =>
                    setFeeForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  required
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="fee-duration">Billing Duration</Label>
                  <select
                    id="fee-duration"
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    value={feeForm.durationType}
                    onChange={(e) =>
                      setFeeForm((prev) => ({
                        ...prev,
                        durationType: e.target.value as FeeDurationTypeValue,
                      }))
                    }
                  >
                    {FEE_DURATION_TYPES.map((dt) => (
                      <option key={dt} value={dt}>
                        {DURATION_LABELS[dt]}
                      </option>
                    ))}
                  </select>
                </div>

                {feeForm.durationType === 'CUSTOM' && (
                  <div className="space-y-1">
                    <Label htmlFor="fee-days">Custom Days</Label>
                    <Input
                      id="fee-days"
                      type="number"
                      min="1"
                      max="3650"
                      value={feeForm.durationDays}
                      onChange={(e) =>
                        setFeeForm((prev) => ({ ...prev, durationDays: e.target.value }))
                      }
                      required
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <Label htmlFor="fee-shift">Shift Scope (Optional)</Label>
                  <select
                    id="fee-shift"
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    value={feeForm.shiftId}
                    onChange={(e) =>
                      setFeeForm((prev) => ({ ...prev, shiftId: e.target.value }))
                    }
                  >
                    <option value="">All Shifts</option>
                    {shifts.map((shift) => (
                      <option key={shift.id} value={shift.id}>
                        {shift.shortLabel} — {shift.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="fee-seat">Seat Scope (Optional)</Label>
                  <select
                    id="fee-seat"
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    value={feeForm.seatId}
                    onChange={(e) =>
                      setFeeForm((prev) => ({ ...prev, seatId: e.target.value }))
                    }
                  >
                    <option value="">All Seats</option>
                    {seats.map((seat) => (
                      <option key={seat.id} value={seat.id}>
                        Seat #{seat.seatNumber}
                        {seat.label ? ` (${seat.label})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="fee-base">Base Amount (₹)</Label>
                  <Input
                    id="fee-base"
                    type="number"
                    min="0"
                    value={feeForm.baseAmount}
                    onChange={(e) =>
                      setFeeForm((prev) => ({ ...prev, baseAmount: e.target.value }))
                    }
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="fee-admission">Admission Fee (₹)</Label>
                  <Input
                    id="fee-admission"
                    type="number"
                    min="0"
                    value={feeForm.admissionFee}
                    onChange={(e) =>
                      setFeeForm((prev) => ({ ...prev, admissionFee: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="fee-deposit">Security Deposit (₹)</Label>
                  <Input
                    id="fee-deposit"
                    type="number"
                    min="0"
                    value={feeForm.securityDeposit}
                    onChange={(e) =>
                      setFeeForm((prev) => ({
                        ...prev,
                        securityDeposit: e.target.value,
                      }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="fee-late">Late Fee Per Day (₹)</Label>
                  <Input
                    id="fee-late"
                    type="number"
                    min="0"
                    value={feeForm.lateFeePerDay}
                    onChange={(e) =>
                      setFeeForm((prev) => ({ ...prev, lateFeePerDay: e.target.value }))
                    }
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={feeForm.isActive}
                  onChange={(e) =>
                    setFeeForm((prev) => ({ ...prev, isActive: e.target.checked }))
                  }
                />
                Fee plan is active
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setFeeModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={saveFeeMutation.isPending}>
                  {saveFeeMutation.isPending
                    ? 'Saving...'
                    : feeForm.id
                      ? 'Save Plan'
                      : 'Create Plan'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
