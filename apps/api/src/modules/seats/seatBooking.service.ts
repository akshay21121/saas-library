import type { Prisma, PrismaClient } from '@prisma/client';
import {
  ERROR_CODES,
  doShiftsOverlap,
  type AppRole,
  type AssignSeatBookingInput,
  type BulkCreateSeatsInput,
  type CreateSeatInput,
  type ListSeatsQuery,
  type SeatShiftStatus,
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
}) {
  const { tx, tenantId, seatId, seatNumber, targetShift, excludeBookingId } = params;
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
        const [seats, shifts, floors, bookings, students] = await Promise.all([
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

    return withTenantContext(
      tenantId,
      async (tx) => {
        const [seat, shift] = await Promise.all([
          tx.seat.findFirst({ where: { id: input.seatId, tenantId } }),
          tx.shift.findFirst({ where: { id: input.shiftId, tenantId } }),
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
        if (!shift || !shift.isActive) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Active shift not found');
        }

        const now = new Date();
        await assertNoSeatShiftConflict({
          tx,
          tenantId,
          seatId: seat.id,
          seatNumber: seat.seatNumber,
          targetShift: shift,
        });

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

        const booking = await tx.booking.create({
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

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: input.bookingStatus === 'RESERVED' ? 'SEAT_RESERVED' : 'SEAT_BOOKED',
            entityType: 'Booking',
            entityId: booking.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              seatNumber: seat.seatNumber,
              shiftName: shift.name,
              studentId: resolvedStudentId,
            },
          },
        });

        return booking;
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
