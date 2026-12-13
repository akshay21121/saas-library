import type { Prisma, PrismaClient } from '@prisma/client';
import {
  ERROR_CODES,
  doShiftsOverlap,
  type AppRole,
  type AssignSeatBookingInput,
  type BulkCreateSeatsInput,
  type CreateSeatInput,
  type FinderAvailabilityStatus,
  type ListSeatsQuery,
  type SeatShiftStatus,
  type SmartSeatFinderQuery,
  type TransferBookingInput,
  type UpdateSeatInput,
  type VacateBookingInput,
} from '@librarypilot/shared';
import { getPrismaClient } from '../../db/prisma.js';
import { withTenantContext } from '../../db/tenantContext.js';
import { AppError } from '../../utils/errors.js';
import {
  acquireSeatNumberLock,
  findAvailableCanvasCoordinates,
  findSeatByNumberOnFloor,
  getLowestAvailableSeatNumber,
  getNextAvailableSeatNumbers,
  isUniqueConstraintError,
  parseSavedSeatPlacement,
  resolveFloorIdForSeat,
} from './seatNumbering.js';

export interface ActorMeta {
  userId: string;
  role: AppRole;
  ipAddress?: string;
}

function isBookingCurrentlyActive(booking: {
  status: string;
  reservedUntil: Date | null;
}): boolean {
  if (booking.status === 'BOOKED') return true;
  if (booking.status === 'RESERVED') {
    if (!booking.reservedUntil) return true;
    return booking.reservedUntil > new Date();
  }
  return false;
}

function formatDateOnly(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function formatLocalTodayIso(timezone?: string | null): string {
  const tz = timezone?.trim() || 'Asia/Kolkata';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function doesDateRangeOverlap(
  reqStartIso: string,
  reqEndIso: string | null,
  bStartIso: string,
  bEndIso: string | null,
): boolean {
  const startsBeforeExistingEnds = bEndIso === null || reqStartIso <= bEndIso;
  const endsAfterExistingStarts = reqEndIso === null || bStartIso <= reqEndIso;
  return startsBeforeExistingEnds && endsAfterExistingStarts;
}

function resolveApplicableFeePlan<
  T extends {
    id: string;
    name: string;
    shiftId: string | null;
    seatId: string | null;
    durationType: string;
    durationDays?: number | null;
    baseAmount: any;
    admissionFee?: any;
    securityDeposit?: any;
  },
>(feeStructures: T[], seatId: string, shiftId: string | null): T | null {
  return (
    feeStructures.find((f) => f.seatId === seatId && f.shiftId === shiftId) ??
    feeStructures.find((f) => f.seatId === null && f.shiftId === shiftId) ??
    feeStructures.find((f) => f.seatId === seatId && f.shiftId === null) ??
    feeStructures.find((f) => f.seatId === null && f.shiftId === null) ??
    null
  );
}

interface ShiftTimingLike {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  workingDays?: number[];
}

async function assertNoSeatShiftConflict(params: {
  tx: Prisma.TransactionClient;
  tenantId: string;
  seatId: string;
  seatNumber: number;
  targetShift: ShiftTimingLike;
  excludeBookingId?: string;
  startDateIso?: string;
  endDateIso?: string | null;
}) {
  const {
    tx,
    tenantId,
    seatId,
    seatNumber,
    targetShift,
    excludeBookingId,
    startDateIso,
    endDateIso,
  } = params;
  const now = new Date();

  await tx.booking.updateMany({
    where: {
      tenantId,
      seatId,
      status: 'RESERVED',
      reservedUntil: { lte: now },
    },
    data: { status: 'CANCELLED' },
  });

  const [seatBookings, tenantShifts] = await Promise.all([
    tx.booking.findMany({
      where: {
        tenantId,
        seatId,
        status: { in: ['BOOKED', 'RESERVED'] },
      },
    }),
    tx.shift.findMany({
      where: { tenantId },
    }),
  ]);

  const shiftById = new Map<string, ShiftTimingLike>(
    tenantShifts.map((s) => [s.id, s]),
  );

  for (const existing of seatBookings) {
    if (excludeBookingId && existing.id === excludeBookingId) continue;
    if (!isBookingCurrentlyActive(existing)) continue;

    if (existing.shiftId === targetShift.id) {
      throw new AppError(
        409,
        ERROR_CODES.CONFLICT,
        `Seat #${seatNumber} is already ${existing.status.toLowerCase()} for ${targetShift.name}`,
      );
    }

    const existingShift = shiftById.get(existing.shiftId);
    if (existingShift && doShiftsOverlap(targetShift, existingShift)) {
      if (startDateIso) {
        const bStartIso = formatDateOnly(existing.startDate);
        const bEndIso = formatDateOnly(existing.endDate);
        if (bStartIso && !doesDateRangeOverlap(startDateIso, endDateIso ?? null, bStartIso, bEndIso)) {
          continue;
        }
      }
      throw new AppError(
        409,
        ERROR_CODES.CONFLICT,
        `Seat #${seatNumber} is already ${existing.status.toLowerCase()} for overlapping shift "${existingShift.name}" (${existingShift.startTime}–${existingShift.endTime})`,
      );
    }
  }
}

export class SeatBookingService {
  constructor(private readonly prisma: PrismaClient = getPrismaClient()) {}

  async listSeats(tenantId: string, query: ListSeatsQuery, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const [seats, shifts, floors, bookings, students, feeStructures] = await Promise.all([
          tx.seat.findMany({
            where: {
              tenantId,
              ...(query.floorId ? { floorId: query.floorId } : {}),
              ...(query.seatStatus ? { status: query.seatStatus } : {}),
            },
            orderBy: { seatNumber: 'asc' },
            include: {
              floor: { select: { id: true, name: true } },
              floorPlanObject: { select: { id: true, floorPlanId: true } },
            },
          }),
          tx.shift.findMany({
            where: { tenantId, isActive: true },
            orderBy: [{ sortOrder: 'asc' }, { startTime: 'asc' }],
          }),
          tx.floor.findMany({
            where: { tenantId },
            orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }],
            select: { id: true, name: true, level: true },
          }),
          tx.booking.findMany({
            where: { tenantId, status: { in: ['BOOKED', 'RESERVED'] } },
            include: {
              student: { select: { id: true, fullName: true, mobile: true } },
            },
          }),
          tx.student.findMany({
            where: { tenantId, isActive: true },
            orderBy: { fullName: 'asc' },
            select: { id: true, fullName: true, mobile: true },
          }),
          typeof tx.feeStructure?.findMany === 'function'
            ? tx.feeStructure.findMany({
                where: { tenantId, isActive: true },
                orderBy: { createdAt: 'desc' },
              })
            : Promise.resolve([]),
        ]);

        interface ActiveBookingCellInfo {
          id: string;
          shiftId: string;
          status: 'BOOKED' | 'RESERVED';
          studentId: string;
          studentName: string;
          studentMobile: string;
          startDate: Date;
          reservedUntil: Date | null;
        }

        const shiftById = new Map(shifts.map((s) => [s.id, s]));
        const bookingsBySeat = new Map<string, ActiveBookingCellInfo[]>();

        for (const b of bookings) {
          if (!isBookingCurrentlyActive(b)) continue;
          const list = bookingsBySeat.get(b.seatId) ?? [];
          list.push({
            id: b.id,
            shiftId: b.shiftId,
            status: b.status === 'RESERVED' ? 'RESERVED' : 'BOOKED',
            studentId: b.studentId,
            studentName: b.student.fullName,
            studentMobile: b.student.mobile,
            startDate: b.startDate,
            reservedUntil: b.reservedUntil,
          });
          bookingsBySeat.set(b.seatId, list);
        }

        const enriched = seats.map((seat) => {
          const seatActiveBookings = bookingsBySeat.get(seat.id) ?? [];
          const shiftCells = shifts.map((shift) => {
            if (seat.status !== 'ACTIVE') {
              return {
                shiftId: shift.id,
                shiftName: shift.name,
                shortLabel: shift.shortLabel,
                status: 'INACTIVE' as SeatShiftStatus,
                bookingId: null,
                studentId: null,
                studentName: null,
                studentMobile: null,
                startDate: null,
                reservedUntil: null,
              };
            }

            const exact = seatActiveBookings.find((b) => b.shiftId === shift.id);
            const overlapping = exact
              ? exact
              : seatActiveBookings.find((b) => {
                  const bookedShift = shiftById.get(b.shiftId);
                  return bookedShift ? doShiftsOverlap(shift, bookedShift) : false;
                });

            return {
              shiftId: shift.id,
              shiftName: shift.name,
              shortLabel: shift.shortLabel,
              status: (overlapping ? overlapping.status : 'AVAILABLE') as SeatShiftStatus,
              bookingId: overlapping?.id ?? null,
              studentId: overlapping?.studentId ?? null,
              studentName: overlapping?.studentName ?? null,
              studentMobile: overlapping?.studentMobile ?? null,
              startDate: overlapping?.startDate ?? null,
              reservedUntil: overlapping?.reservedUntil ?? null,
            };
          });

          return {
            id: seat.id,
            seatNumber: seat.seatNumber,
            label: seat.label,
            status: seat.status,
            notes: seat.notes,
            floorId: seat.floorId,
            floorName: seat.floor?.name ?? null,
            onFloorPlan: Boolean(seat.floorPlanObject),
            lastPlacement: parseSavedSeatPlacement(seat.lastPlacement),
            shifts: shiftCells,
          };
        });

        const filtered = enriched.filter((seat) => {
          if (query.search) {
            const q = query.search.toLowerCase();
            const matchNum = String(seat.seatNumber).includes(q);
            const matchLabel = seat.label?.toLowerCase().includes(q) ?? false;
            const matchStudent = seat.shifts.some((s) =>
              s.studentName?.toLowerCase().includes(q),
            );
            if (!matchNum && !matchLabel && !matchStudent) return false;
          }

          if (query.availability !== 'ALL') {
            const relevantShifts = query.shiftId
              ? seat.shifts.filter((s) => s.shiftId === query.shiftId)
              : seat.shifts;
            if (!relevantShifts.some((s) => s.status === query.availability)) {
              return false;
            }
          }

          return true;
        });

        return {
          seats: filtered,
          shifts,
          floors,
          students,
          feeStructures: feeStructures.map((f) => ({
            id: f.id,
            name: f.name,
            shiftId: f.shiftId,
            seatId: f.seatId,
            durationType: f.durationType,
            durationDays: f.durationDays,
            baseAmount: Number(f.baseAmount),
            admissionFee: Number(f.admissionFee),
            securityDeposit: Number(f.securityDeposit),
          })),
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  /**
   * Smart Seat Finder: Evaluates shift-wise & date-range availability across all tenant seats,
   * returns timeline data, optional visual floor-plan coordinates, applicable fees, and recommendations.
   */
  async findAvailableSeats(
    tenantId: string,
    query: SmartSeatFinderQuery,
    readOnly: boolean,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const [seats, shifts, floors, bookings, feeStructures, setting, students] =
          await Promise.all([
            tx.seat.findMany({
              where: {
                tenantId,
                ...(query.floorId ? { floorId: query.floorId } : {}),
                ...(query.seatStatus !== 'ALL' ? { status: query.seatStatus } : {}),
              },
              orderBy: { seatNumber: 'asc' },
              include: {
                floor: { select: { id: true, name: true, level: true } },
                floorPlanObject: { select: { id: true, floorPlanId: true } },
              },
            }),
            tx.shift.findMany({
              where: { tenantId, isActive: true },
              orderBy: [{ sortOrder: 'asc' }, { startTime: 'asc' }],
            }),
            tx.floor.findMany({
              where: { tenantId },
              orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }],
              select: { id: true, name: true, level: true },
            }),
            tx.booking.findMany({
              where: { tenantId, status: { in: ['BOOKED', 'RESERVED'] } },
              include: {
                student: { select: { id: true, fullName: true } },
              },
            }),
            typeof tx.feeStructure?.findMany === 'function'
              ? tx.feeStructure.findMany({
                  where: { tenantId, isActive: true },
                  orderBy: { createdAt: 'desc' },
                })
              : Promise.resolve([]),
            typeof (tx as any).librarySetting?.findFirst === 'function'
              ? (tx as any).librarySetting.findFirst({
                  where: { tenantId },
                  select: { timezone: true, currency: true },
                })
              : Promise.resolve(null),
            tx.student.findMany({
              where: { tenantId, isActive: true },
              orderBy: { fullName: 'asc' },
              select: { id: true, fullName: true, mobile: true },
            }),
          ]);

        const timezone = setting?.timezone?.trim() || 'Asia/Kolkata';
        const currency = setting?.currency?.trim() || 'INR';
        const todayIso = formatLocalTodayIso(timezone);
        const requestedStartIso = query.startDate ?? todayIso;
        const requestedEndIso = query.endDate ?? null;

        const targetFloorId = query.floorId ?? floors[0]?.id ?? null;
        let visualFloorPlan: {
          floorId: string;
          floorName: string;
          canvasWidth: number;
          canvasHeight: number;
          objects: Array<{
            id: string;
            seatId: string | null;
            type: string;
            name: string;
            x: number;
            y: number;
            width: number;
            height: number;
            rotation: number;
          }>;
        } | null = null;

        if (
          targetFloorId &&
          typeof tx.floorPlan?.findFirst === 'function' &&
          typeof tx.floorPlanObject?.findMany === 'function'
        ) {
          const fp = await tx.floorPlan.findFirst({
            where: { tenantId, floorId: targetFloorId },
            select: { id: true, canvasWidth: true, canvasHeight: true },
          });
          if (fp) {
            const objs = await tx.floorPlanObject.findMany({
              where: { tenantId, floorPlanId: fp.id },
              orderBy: { layerIndex: 'asc' },
            });
            const floorObj = floors.find((f) => f.id === targetFloorId);
            visualFloorPlan = {
              floorId: targetFloorId,
              floorName: floorObj?.name ?? 'Floor',
              canvasWidth: Number(fp.canvasWidth) || 1200,
              canvasHeight: Number(fp.canvasHeight) || 800,
              objects: objs.map((o: any) => ({
                id: o.id,
                seatId: o.seatId ?? null,
                type: o.type,
                name: o.name,
                x: Number(o.x),
                y: Number(o.y),
                width: Number(o.width),
                height: Number(o.height),
                rotation: Number(o.rotation ?? 0),
              })),
            };
          }
        }

        const shiftById = new Map(shifts.map((s) => [s.id, s]));
        const hasCustomTime = Boolean(query.customStartTime && query.customEndTime);
        const customWindow = hasCustomTime
          ? {
              startTime: query.customStartTime!,
              endTime: query.customEndTime!,
              workingDays: [1, 2, 3, 4, 5, 6, 7],
            }
          : null;

        const requestedShiftIdSet = new Set(query.shiftIds ?? []);
        const targetShifts =
          requestedShiftIdSet.size > 0
            ? shifts.filter((s) => requestedShiftIdSet.has(s.id))
            : customWindow
              ? shifts.filter((s) => doShiftsOverlap(s, customWindow))
              : shifts;

        const bookingsBySeat = new Map<string, typeof bookings>();
        for (const b of bookings) {
          if (!isBookingCurrentlyActive(b)) continue;
          const bStartIso = formatDateOnly(b.startDate);
          const bEndIso = formatDateOnly(b.endDate);
          if (
            bStartIso &&
            !doesDateRangeOverlap(requestedStartIso, requestedEndIso, bStartIso, bEndIso)
          ) {
            continue;
          }
          const list = bookingsBySeat.get(b.seatId) ?? [];
          list.push(b);
          bookingsBySeat.set(b.seatId, list);
        }

        const searchLower = query.search?.trim().toLowerCase() ?? '';
        const evaluatedSeats = seats
          .filter((seat) => {
            if (!searchLower) return true;
            const numMatch = String(seat.seatNumber).includes(searchLower);
            const labelMatch = seat.label?.toLowerCase().includes(searchLower) ?? false;
            return numMatch || labelMatch;
          })
          .map((seat) => {
            const overlappingBookings = bookingsBySeat.get(seat.id) ?? [];

            const timelineShifts = shifts.map((shift) => {
              if (seat.status !== 'ACTIVE') {
                return {
                  shiftId: shift.id,
                  shiftName: shift.name,
                  shortLabel: shift.shortLabel,
                  startTime: shift.startTime,
                  endTime: shift.endTime,
                  isOvernight: shift.isOvernight,
                  status: 'INACTIVE' as SeatShiftStatus,
                  conflictReason: `Seat is ${seat.status.toLowerCase()}`,
                  bookingSummary: null,
                };
              }

              const exact = overlappingBookings.find((b) => b.shiftId === shift.id);
              const conflicting =
                exact ??
                overlappingBookings.find((b) => {
                  const bookedShift = shiftById.get(b.shiftId);
                  return bookedShift ? doShiftsOverlap(shift, bookedShift) : false;
                });

              if (!conflicting) {
                return {
                  shiftId: shift.id,
                  shiftName: shift.name,
                  shortLabel: shift.shortLabel,
                  startTime: shift.startTime,
                  endTime: shift.endTime,
                  isOvernight: shift.isOvernight,
                  status: 'AVAILABLE' as SeatShiftStatus,
                  conflictReason: null,
                  bookingSummary: null,
                };
              }

              const bookedShift = shiftById.get(conflicting.shiftId);
              const bStartIso = formatDateOnly(conflicting.startDate);
              const bEndIso = formatDateOnly(conflicting.endDate);
              const bookedLabel = bookedShift
                ? `${bookedShift.name} (${bookedShift.startTime}–${bookedShift.endTime})`
                : 'Booked shift';

              return {
                shiftId: shift.id,
                shiftName: shift.name,
                shortLabel: shift.shortLabel,
                startTime: shift.startTime,
                endTime: shift.endTime,
                isOvernight: shift.isOvernight,
                status: (conflicting.status === 'RESERVED'
                  ? 'RESERVED'
                  : 'BOOKED') as SeatShiftStatus,
                conflictReason: `Conflicts with ${bookedLabel} (${bStartIso ?? '—'} to ${bEndIso ?? 'Ongoing'})`,
                bookingSummary: {
                  bookingId: conflicting.id,
                  shiftName: bookedShift?.name ?? shift.name,
                  status: conflicting.status,
                  studentName: conflicting.student?.fullName ?? null,
                  startDate: bStartIso,
                  endDate: bEndIso,
                },
              };
            });

            const customWindowConflicts = customWindow
              ? overlappingBookings.filter((b) => {
                  const bookedShift = shiftById.get(b.shiftId);
                  return bookedShift ? doShiftsOverlap(customWindow, bookedShift) : false;
                })
              : [];
            const customWindowAvailable =
              seat.status === 'ACTIVE' && customWindowConflicts.length === 0;

            const checkedShiftCells =
              targetShifts.length > 0
                ? timelineShifts.filter((ts) => targetShifts.some((reqS) => reqS.id === ts.shiftId))
                : timelineShifts;

            const availableRequestedShifts = checkedShiftCells.filter(
              (ts) => ts.status === 'AVAILABLE',
            );
            const conflictedRequestedShifts = checkedShiftCells.filter(
              (ts) => ts.status !== 'AVAILABLE' && ts.status !== 'INACTIVE',
            );

            let finderStatus: FinderAvailabilityStatus;
            if (seat.status !== 'ACTIVE') {
              finderStatus = 'INACTIVE';
            } else if (customWindow && !customWindowAvailable) {
              finderStatus =
                availableRequestedShifts.length > 0 ? 'PARTIAL' : 'BOOKED';
            } else if (checkedShiftCells.length === 0) {
              finderStatus = customWindowAvailable ? 'AVAILABLE' : 'BOOKED';
            } else if (conflictedRequestedShifts.length === 0) {
              finderStatus = 'AVAILABLE';
            } else if (availableRequestedShifts.length > 0) {
              finderStatus = 'PARTIAL';
            } else {
              finderStatus = 'BOOKED';
            }

            const feeShifts =
              availableRequestedShifts.length > 0
                ? availableRequestedShifts
                : checkedShiftCells;
            const applicableFees = feeShifts
              .map((sh) => {
                const plan = resolveApplicableFeePlan(feeStructures, seat.id, sh.shiftId);
                if (!plan) return null;
                return {
                  shiftId: sh.shiftId,
                  shiftName: sh.shiftName,
                  feeStructureId: plan.id,
                  feePlanName: plan.name,
                  durationType: plan.durationType,
                  baseAmount: Number(plan.baseAmount),
                  admissionFee: Number(plan.admissionFee ?? 0),
                  securityDeposit: Number(plan.securityDeposit ?? 0),
                };
              })
              .filter((x): x is NonNullable<typeof x> => Boolean(x));

            const estimatedMonthlyFee =
              applicableFees.length > 0
                ? Math.round(
                    applicableFees.reduce((sum, f) => sum + f.baseAmount, 0) * 100,
                  ) / 100
                : null;

            const nonOverlappingExistingCount = overlappingBookings.length;
            let recommendationScore = 0;
            let recommendationReason: string | null = null;
            if (finderStatus === 'AVAILABLE') {
              recommendationScore = 100;
              if (nonOverlappingExistingCount > 0) {
                recommendationScore += 15;
                recommendationReason =
                  'Best Shift Utilization — complements existing non-overlapping shift booking';
              } else {
                recommendationReason = 'All shifts open for requested period';
              }
              if (seat.floorPlanObject) {
                recommendationScore += 5;
              }
            }

            return {
              id: seat.id,
              seatNumber: seat.seatNumber,
              label: seat.label,
              status: seat.status,
              floorId: seat.floorId,
              floorName: seat.floor?.name ?? 'Unassigned',
              floorLevel: seat.floor?.level ?? 999,
              onFloorPlan: Boolean(seat.floorPlanObject),
              finderStatus,
              availableShiftIds: timelineShifts
                .filter((ts) => ts.status === 'AVAILABLE')
                .map((ts) => ts.shiftId),
              availableRequestedShiftIds: availableRequestedShifts.map((ts) => ts.shiftId),
              conflictedRequestedShifts: conflictedRequestedShifts.map((ts) => ({
                shiftId: ts.shiftId,
                shiftName: ts.shiftName,
                conflictReason: ts.conflictReason,
              })),
              shifts: timelineShifts,
              currentBookings: overlappingBookings.map((b) => {
                const bShift = shiftById.get(b.shiftId);
                return {
                  bookingId: b.id,
                  shiftId: b.shiftId,
                  shiftName: bShift?.name ?? 'Shift',
                  shortLabel: bShift?.shortLabel ?? '',
                  status: b.status,
                  studentName: b.student?.fullName ?? null,
                  startDate: formatDateOnly(b.startDate),
                  endDate: formatDateOnly(b.endDate),
                };
              }),
              applicableFees,
              estimatedMonthlyFee,
              recommendationScore,
              recommendationReason,
            };
          });

        const finalSeats = query.onlyAvailable
          ? evaluatedSeats.filter((s) => s.finderStatus === 'AVAILABLE')
          : evaluatedSeats;

        const recommendedSeats = evaluatedSeats
          .filter((s) => s.finderStatus === 'AVAILABLE')
          .sort((a, b) => {
            if (b.recommendationScore !== a.recommendationScore) {
              return b.recommendationScore - a.recommendationScore;
            }
            if (a.floorLevel !== b.floorLevel) return a.floorLevel - b.floorLevel;
            return a.seatNumber - b.seatNumber;
          })
          .slice(0, 6);

        const summary = {
          totalSeats: evaluatedSeats.length,
          availableCount: evaluatedSeats.filter((s) => s.finderStatus === 'AVAILABLE').length,
          partialCount: evaluatedSeats.filter((s) => s.finderStatus === 'PARTIAL').length,
          bookedCount: evaluatedSeats.filter((s) => s.finderStatus === 'BOOKED').length,
          inactiveCount: evaluatedSeats.filter((s) => s.finderStatus === 'INACTIVE').length,
        };

        return {
          currency,
          requestedPeriod: {
            startDate: requestedStartIso,
            endDate: requestedEndIso,
            shiftIds: targetShifts.map((s) => s.id),
            customStartTime: query.customStartTime ?? null,
            customEndTime: query.customEndTime ?? null,
          },
          summary,
          recommendedSeats,
          seats: finalSeats,
          shifts,
          floors,
          students,
          feeStructures: feeStructures.map((f) => ({
            id: f.id,
            name: f.name,
            shiftId: f.shiftId,
            seatId: f.seatId,
            durationType: f.durationType,
            durationDays: f.durationDays,
            baseAmount: Number(f.baseAmount),
            admissionFee: Number(f.admissionFee),
            securityDeposit: Number(f.securityDeposit),
          })),
          visualFloorPlan,
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async createSeat(tenantId: string, input: CreateSeatInput, actor: ActorMeta) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const floorId = await resolveFloorIdForSeat(tx, tenantId, input.floorId);
        await acquireSeatNumberLock(tx, tenantId, floorId);

        if (input.seatNumber !== undefined) {
          const duplicate = await findSeatByNumberOnFloor(tx, tenantId, floorId, input.seatNumber);
          if (duplicate) {
            const placed = await tx.floorPlanObject.findFirst({
              where: { tenantId, seatId: duplicate.id },
              select: { id: true },
            });
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              placed
                ? `Seat #${input.seatNumber} already exists on this floor`
                : `Seat #${input.seatNumber} already exists on this floor (missing from Floor Plan — use Restore Missing Seats)`,
            );
          }
        }

        const seatNumber =
          input.seatNumber ?? (await getLowestAvailableSeatNumber(tx, tenantId, floorId));

        let seat;
        try {
          seat = await tx.seat.create({
            data: {
              tenantId,
              floorId,
              seatNumber,
              label: input.label || null,
              status: input.status,
              notes: input.notes || null,
            },
          });
        } catch (err) {
          if (isUniqueConstraintError(err)) {
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              `Seat #${seatNumber} already exists on this floor`,
            );
          }
          throw err;
        }

        let placedObject = null;
        if (floorId && input.placeOnFloorPlan !== false) {
          const floorPlan = await tx.floorPlan.findFirst({
            where: { tenantId, floorId },
          });
          if (floorPlan) {
            const existingObjects = await tx.floorPlanObject.findMany({
              where: { tenantId, floorPlanId: floorPlan.id },
            });
            const pos = findAvailableCanvasCoordinates(
              existingObjects.map((o) => ({ x: o.x, y: o.y, width: o.width, height: o.height })),
              {
                canvasWidth: floorPlan.canvasWidth,
                canvasHeight: floorPlan.canvasHeight,
                gridSize: floorPlan.gridSize,
              },
            );
            const maxLayer = existingObjects.reduce((m, o) => Math.max(m, o.layerIndex), 0);
            placedObject = await tx.floorPlanObject.create({
              data: {
                tenantId,
                floorPlanId: floorPlan.id,
                seatId: seat.id,
                type: 'BOOKABLE_SEAT',
                name: String(seat.seatNumber),
                x: pos.x,
                y: pos.y,
                width: pos.width,
                height: pos.height,
                rotation: 0,
                layerIndex: maxLayer + 1,
                metadata: { seatNumber: seat.seatNumber } as Prisma.InputJsonValue,
              },
            });
          }
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'SEAT_CREATED',
            entityType: 'Seat',
            entityId: seat.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { seatNumber: seat.seatNumber, floorId, onFloorPlan: Boolean(placedObject) },
          },
        });

        return seat;
      },
      { client: this.prisma },
    );
  }

  async bulkCreateSeats(
    tenantId: string,
    input: BulkCreateSeatsInput,
    actor: ActorMeta,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const floorId = await resolveFloorIdForSeat(tx, tenantId, input.floorId);
        await acquireSeatNumberLock(tx, tenantId, floorId);

        let numbers: number[];
        if (input.startNumber !== undefined) {
          numbers = Array.from({ length: input.count }, (_, idx) => input.startNumber! + idx);
          const conflicts = await tx.seat.findMany({
            where: { tenantId, floorId, seatNumber: { in: numbers } },
            select: { seatNumber: true },
          });
          if (conflicts.length > 0) {
            const list = conflicts.map((c) => c.seatNumber).join(', ');
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              `Seat number(s) already exist on this floor: ${list}`,
            );
          }
        } else {
          numbers = await getNextAvailableSeatNumbers(tx, tenantId, floorId, input.count, 1);
        }

        const floorPlan =
          floorId && input.placeOnFloorPlan !== false
            ? await tx.floorPlan.findFirst({ where: { tenantId, floorId } })
            : null;
        const existingObjects = floorPlan
          ? await tx.floorPlanObject.findMany({
              where: { tenantId, floorPlanId: floorPlan.id },
            })
          : [];
        const boxes = existingObjects.map((o) => ({
          x: o.x,
          y: o.y,
          width: o.width,
          height: o.height,
        }));
        let nextLayer = existingObjects.reduce((m, o) => Math.max(m, o.layerIndex), 0);

        const created = [];
        for (const num of numbers) {
          let seat;
          try {
            seat = await tx.seat.create({
              data: {
                tenantId,
                floorId,
                seatNumber: num,
                status: 'ACTIVE',
              },
            });
          } catch (err) {
            if (isUniqueConstraintError(err)) {
              throw new AppError(
                409,
                ERROR_CODES.CONFLICT,
                `Seat #${num} already exists on this floor`,
              );
            }
            throw err;
          }

          if (floorPlan) {
            const pos = findAvailableCanvasCoordinates(boxes, {
              canvasWidth: floorPlan.canvasWidth,
              canvasHeight: floorPlan.canvasHeight,
              gridSize: floorPlan.gridSize,
            });
            boxes.push(pos);
            nextLayer += 1;
            await tx.floorPlanObject.create({
              data: {
                tenantId,
                floorPlanId: floorPlan.id,
                seatId: seat.id,
                type: 'BOOKABLE_SEAT',
                name: String(seat.seatNumber),
                x: pos.x,
                y: pos.y,
                width: pos.width,
                height: pos.height,
                rotation: 0,
                layerIndex: nextLayer,
                metadata: { seatNumber: seat.seatNumber } as Prisma.InputJsonValue,
              },
            });
          }

          created.push(seat);
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'SEATS_BULK_CREATED',
            entityType: 'Seat',
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { count: created.length, floorId, numbers },
          },
        });

        return created;
      },
      { client: this.prisma },
    );
  }

  async updateSeat(
    tenantId: string,
    seatId: string,
    input: UpdateSeatInput,
    actor: ActorMeta,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.seat.findFirst({
          where: { id: seatId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Seat not found');
        }

        const nextFloorId =
          input.floorId !== undefined ? input.floorId : existing.floorId;
        const nextSeatNumber =
          input.seatNumber !== undefined ? input.seatNumber : existing.seatNumber;

        if (nextFloorId) {
          const floor = await tx.floor.findFirst({
            where: { id: nextFloorId, tenantId },
            select: { id: true },
          });
          if (!floor) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Target floor not found');
          }
        }

        if (nextSeatNumber !== existing.seatNumber || nextFloorId !== existing.floorId) {
          await acquireSeatNumberLock(tx, tenantId, nextFloorId);
          const duplicate = await findSeatByNumberOnFloor(
            tx,
            tenantId,
            nextFloorId,
            nextSeatNumber,
            seatId,
          );
          if (duplicate) {
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              `Seat #${nextSeatNumber} already exists on the target floor`,
            );
          }
        }

        const updated = await tx.seat.update({
          where: { id: seatId },
          data: {
            ...(input.seatNumber !== undefined ? { seatNumber: input.seatNumber } : {}),
            ...(input.floorId !== undefined ? { floorId: input.floorId } : {}),
            ...(input.label !== undefined ? { label: input.label || null } : {}),
            ...(input.status !== undefined ? { status: input.status } : {}),
            ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
          },
        });

        // Keep linked Floor Plan object synced (number and floor association)
        if (nextFloorId !== existing.floorId) {
          const placed = await tx.floorPlanObject.findFirst({
            where: { tenantId, seatId },
          });
          if (placed) {
            const targetFloorPlan = nextFloorId
              ? await tx.floorPlan.findFirst({ where: { tenantId, floorId: nextFloorId } })
              : null;
            if (targetFloorPlan) {
              await tx.floorPlanObject.update({
                where: { id: placed.id },
                data: {
                  floorPlanId: targetFloorPlan.id,
                  name: String(nextSeatNumber),
                  metadata: { seatNumber: nextSeatNumber } as Prisma.InputJsonValue,
                },
              });
            } else {
              await tx.floorPlanObject.delete({ where: { id: placed.id } });
            }
          }
        } else if (nextSeatNumber !== existing.seatNumber) {
          await tx.floorPlanObject.updateMany({
            where: { tenantId, seatId },
            data: {
              name: String(nextSeatNumber),
              metadata: { seatNumber: nextSeatNumber } as Prisma.InputJsonValue,
            },
          });
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'SEAT_UPDATED',
            entityType: 'Seat',
            entityId: seatId,
            ipAddress: actor.ipAddress?.slice(0, 64),
          },
        });

        return updated;
      },
      { client: this.prisma },
    );
  }

  async getSeatDependencies(tenantId: string, seatId: string, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const seat = await tx.seat.findFirst({
          where: { id: seatId, tenantId },
          include: {
            floor: { select: { id: true, name: true } },
            floorPlanObject: { select: { id: true, floorPlanId: true } },
          },
        });
        if (!seat) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Seat not found');
        }

        const [bookings, feeStructureCount] = await Promise.all([
          tx.booking.findMany({
            where: { tenantId, seatId },
            select: { id: true, status: true, reservedUntil: true },
          }),
          typeof tx.feeStructure?.count === 'function'
            ? tx.feeStructure.count({ where: { tenantId, seatId } })
            : Promise.resolve(0),
        ]);

        const activeBookings = bookings.filter(isBookingCurrentlyActive).length;
        const historicalBookings = bookings.length - activeBookings;

        return {
          seatId: seat.id,
          seatNumber: seat.seatNumber,
          floorId: seat.floorId,
          floorName: seat.floor?.name ?? null,
          onFloorPlan: Boolean(seat.floorPlanObject),
          activeBookings,
          historicalBookings,
          feeStructureCount,
          canDeletePermanently:
            activeBookings === 0 && historicalBookings === 0 && feeStructureCount === 0,
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async deleteSeat(tenantId: string, seatId: string, actor: ActorMeta) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.seat.findFirst({ where: { id: seatId, tenantId } });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Seat not found');
        }

        const allBookings = await tx.booking.findMany({
          where: { tenantId, seatId },
        });
        if (allBookings.some(isBookingCurrentlyActive)) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            'Vacate active or reserved bookings before deleting this seat',
          );
        }
        if (allBookings.length > 0) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            `Cannot permanently delete Seat #${existing.seatNumber} because it has ${allBookings.length} booking history record(s). Remove it from Floor Plan or mark it Inactive instead.`,
          );
        }

        const linkedFees =
          typeof tx.feeStructure?.count === 'function'
            ? await tx.feeStructure.count({ where: { tenantId, seatId } })
            : 0;
        if (linkedFees > 0) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            `Cannot permanently delete Seat #${existing.seatNumber} because it is linked to ${linkedFees} fee plan(s).`,
          );
        }

        // Remove linked FloorPlanObject so Floor Plan and Seat List stay 100% synced
        await tx.floorPlanObject.deleteMany({ where: { tenantId, seatId } });
        await tx.seat.delete({ where: { id: seatId } });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'SEAT_DELETED',
            entityType: 'Seat',
            entityId: seatId,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { seatNumber: existing.seatNumber },
          },
        });
      },
      { client: this.prisma },
    );
  }

  async assignBooking(
    tenantId: string,
    input: AssignSeatBookingInput,
    actor: ActorMeta,
  ) {
    const startDate = new Date(input.startDate);
    if (Number.isNaN(startDate.getTime())) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid start date');
    }

    const endDate = input.endDate ? new Date(input.endDate) : null;
    if (endDate && Number.isNaN(endDate.getTime())) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid end date');
    }
    const startIso = startDate.toISOString().slice(0, 10);
    const endIso = endDate ? endDate.toISOString().slice(0, 10) : null;
    if (endIso && endIso < startIso) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'End date cannot be before start date');
    }

    const requestedShiftIds =
      input.shiftIds && input.shiftIds.length > 0
        ? Array.from(new Set(input.shiftIds))
        : [input.shiftId];

    return withTenantContext(
      tenantId,
      async (tx) => {
        const [seat, targetShifts] = await Promise.all([
          tx.seat.findFirst({ where: { id: input.seatId, tenantId } }),
          Promise.all(
            requestedShiftIds.map((sid) => tx.shift.findFirst({ where: { id: sid, tenantId } })),
          ),
        ]);

        if (!seat) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Seat not found');
        }
        if (seat.status !== 'ACTIVE') {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            `Seat #${seat.seatNumber} is ${seat.status.toLowerCase()} and cannot be booked`,
          );
        }

        const resolvedShifts: NonNullable<(typeof targetShifts)[number]>[] = [];
        for (const shift of targetShifts) {
          if (!shift || !shift.isActive) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Active shift not found');
          }
          resolvedShifts.push(shift);
        }

        // Reject pairwise overlap among requested shifts
        for (let i = 0; i < resolvedShifts.length; i += 1) {
          for (let j = i + 1; j < resolvedShifts.length; j += 1) {
            if (doShiftsOverlap(resolvedShifts[i]!, resolvedShifts[j]!)) {
              throw new AppError(
                409,
                ERROR_CODES.CONFLICT,
                `Selected shifts "${resolvedShifts[i]!.name}" and "${resolvedShifts[j]!.name}" overlap and cannot be booked together.`,
              );
            }
          }
        }

        const now = new Date();
        for (const shift of resolvedShifts) {
          await assertNoSeatShiftConflict({
            tx,
            tenantId,
            seatId: seat.id,
            seatNumber: seat.seatNumber,
            targetShift: shift,
            startDateIso: startIso,
            endDateIso: endIso,
          });
        }

        let resolvedStudentId = input.studentId;
        if (resolvedStudentId) {
          const student = await tx.student.findFirst({
            where: { id: resolvedStudentId, tenantId },
            select: { id: true },
          });
          if (!student) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Student not found');
          }
        } else if (input.quickStudent) {
          const createdStudent = await tx.student.create({
            data: {
              tenantId,
              fullName: input.quickStudent.fullName,
              mobile: input.quickStudent.mobile,
              email: input.quickStudent.email || null,
              isActive: true,
            },
          });
          resolvedStudentId = createdStudent.id;
        }

        const reservedUntil =
          input.bookingStatus === 'RESERVED'
            ? new Date(now.getTime() + (input.reservedMinutes ?? 120) * 60 * 1000)
            : null;

        const createdBookings = [];
        for (const shift of resolvedShifts) {
          let booking;
          try {
            booking = await tx.booking.create({
              data: {
                tenantId,
                seatId: seat.id,
                shiftId: shift.id,
                studentId: resolvedStudentId!,
                status: input.bookingStatus,
                startDate,
                endDate,
                reservedUntil,
                notes: input.notes || null,
              },
              include: {
                student: { select: { id: true, fullName: true, mobile: true } },
                seat: { select: { id: true, seatNumber: true } },
                shift: { select: { id: true, name: true, shortLabel: true } },
              },
            });
          } catch (err) {
            if (isUniqueConstraintError(err)) {
              throw new AppError(
                409,
                ERROR_CODES.CONFLICT,
                `Seat #${seat.seatNumber} is already booked for ${shift.name}.`,
              );
            }
            throw err;
          }
          createdBookings.push(booking);
        }

        const primaryBooking = createdBookings[0]!;

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: input.bookingStatus === 'RESERVED' ? 'SEAT_RESERVED' : 'SEAT_BOOKED',
            entityType: 'Booking',
            entityId: primaryBooking.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              seatNumber: seat.seatNumber,
              shiftNames: resolvedShifts.map((s) => s.name),
              studentId: resolvedStudentId,
              bookingCount: createdBookings.length,
            },
          },
        });

        return {
          ...primaryBooking,
          bookings: createdBookings,
        };
      },
      { client: this.prisma },
    );
  }

  async vacateBooking(
    tenantId: string,
    bookingId: string,
    input: VacateBookingInput,
    actor: ActorMeta,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const booking = await tx.booking.findFirst({
          where: { id: bookingId, tenantId },
        });
        if (!booking) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Booking not found');
        }
        if (booking.status !== 'BOOKED' && booking.status !== 'RESERVED') {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Only active or reserved bookings can be vacated',
          );
        }

        const updated = await tx.booking.update({
          where: { id: booking.id },
          data: {
            status: input.status,
            endDate: new Date(),
            notes: input.reason
              ? `${booking.notes ? `${booking.notes} | ` : ''}Vacated: ${input.reason}`
              : booking.notes,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'BOOKING_VACATED',
            entityType: 'Booking',
            entityId: booking.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { seatId: booking.seatId, shiftId: booking.shiftId },
          },
        });

        return updated;
      },
      { client: this.prisma },
    );
  }

  async transferBooking(
    tenantId: string,
    bookingId: string,
    input: TransferBookingInput,
    actor: ActorMeta,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const source = await tx.booking.findFirst({
          where: { id: bookingId, tenantId },
        });
        if (!source || (source.status !== 'BOOKED' && source.status !== 'RESERVED')) {
          throw new AppError(
            404,
            ERROR_CODES.NOT_FOUND,
            'Active booking to transfer not found',
          );
        }

        if (
          source.seatId === input.targetSeatId &&
          source.shiftId === input.targetShiftId
        ) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Target seat and shift must differ from the current booking',
          );
        }

        const [targetSeat, targetShift] = await Promise.all([
          tx.seat.findFirst({ where: { id: input.targetSeatId, tenantId } }),
          tx.shift.findFirst({ where: { id: input.targetShiftId, tenantId } }),
        ]);

        if (!targetSeat || targetSeat.status !== 'ACTIVE') {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            'Target seat is missing or inactive',
          );
        }
        if (!targetShift || !targetShift.isActive) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Target shift not found');
        }

        const now = new Date();
        await assertNoSeatShiftConflict({
          tx,
          tenantId,
          seatId: targetSeat.id,
          seatNumber: targetSeat.seatNumber,
          targetShift,
          excludeBookingId: source.id,
        });

        await tx.booking.update({
          where: { id: source.id },
          data: {
            status: 'COMPLETED',
            endDate: now,
            notes: `${source.notes ? `${source.notes} | ` : ''}Transferred to Seat #${targetSeat.seatNumber}`,
          },
        });

        const nextBooking = await tx.booking.create({
          data: {
            tenantId,
            seatId: targetSeat.id,
            shiftId: targetShift.id,
            studentId: source.studentId,
            admissionId: source.admissionId,
            status: source.status,
            startDate: source.startDate,
            endDate: source.endDate,
            reservedUntil: source.reservedUntil,
            notes: input.notes || source.notes,
          },
          include: {
            student: { select: { id: true, fullName: true, mobile: true } },
            seat: { select: { id: true, seatNumber: true } },
            shift: { select: { id: true, name: true, shortLabel: true } },
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'BOOKING_TRANSFERRED',
            entityType: 'Booking',
            entityId: nextBooking.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              fromBookingId: source.id,
              fromSeatId: source.seatId,
              toSeatId: targetSeat.id,
              toShiftId: targetShift.id,
            },
          },
        });

        return nextBooking;
      },
      { client: this.prisma },
    );
  }

  async getSeatHistory(tenantId: string, seatId: string, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const seat = await tx.seat.findFirst({
          where: { id: seatId, tenantId },
          include: { floor: { select: { name: true } } },
        });
        if (!seat) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Seat not found');
        }

        const history = await tx.booking.findMany({
          where: { tenantId, seatId },
          orderBy: [{ createdAt: 'desc' }],
          include: {
            student: { select: { id: true, fullName: true, mobile: true } },
            shift: { select: { id: true, name: true, shortLabel: true } },
          },
        });

        return { seat, history };
      },
      { readOnly, client: this.prisma },
    );
  }
}
