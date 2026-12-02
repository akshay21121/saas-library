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

export interface ActorMeta {
  userId: string;
  role: AppRole;
  ipAddress?: string;
}

async function getMaxSeatNumber(
  tx: Prisma.TransactionClient,
  tenantId: string,
): Promise<number> {
  const top = await tx.seat.findMany({
    where: { tenantId },
    select: { seatNumber: true },
    orderBy: { seatNumber: 'desc' },
    take: 1,
  });
  return top[0]?.seatNumber ?? 0;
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
        if (input.floorId) {
          const floor = await tx.floor.findFirst({
            where: { id: input.floorId, tenantId },
            select: { id: true },
          });
          if (!floor) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Floor not found');
          }
        }

        const seatNumber = input.seatNumber ?? (await getMaxSeatNumber(tx, tenantId)) + 1;
        const duplicate = await tx.seat.findFirst({
          where: { tenantId, seatNumber },
          select: { id: true },
        });
        if (duplicate) {
          throw new AppError(409, ERROR_CODES.CONFLICT, `Seat #${seatNumber} already exists`);
        }

        const seat = await tx.seat.create({
          data: {
            tenantId,
            floorId: input.floorId ?? null,
            seatNumber,
            label: input.label || null,
            status: input.status,
            notes: input.notes || null,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'SEAT_CREATED',
            entityType: 'Seat',
            entityId: seat.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { seatNumber: seat.seatNumber },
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
        if (input.floorId) {
          const floor = await tx.floor.findFirst({
            where: { id: input.floorId, tenantId },
            select: { id: true },
          });
          if (!floor) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Floor not found');
          }
        }

        const startNumber = input.startNumber ?? (await getMaxSeatNumber(tx, tenantId)) + 1;
        const numbers = Array.from({ length: input.count }, (_, idx) => startNumber + idx);

        const conflicts = await tx.seat.findMany({
          where: { tenantId, seatNumber: { in: numbers } },
          select: { seatNumber: true },
        });
        if (conflicts.length > 0) {
          const list = conflicts.map((c) => c.seatNumber).join(', ');
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            `Seat number(s) already exist: ${list}`,
          );
        }

        const created = [];
        for (const num of numbers) {
          created.push(
            await tx.seat.create({
              data: {
                tenantId,
                floorId: input.floorId ?? null,
                seatNumber: num,
                status: 'ACTIVE',
              },
            }),
          );
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'SEATS_BULK_CREATED',
            entityType: 'Seat',
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { count: created.length, startNumber },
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

        if (input.seatNumber !== undefined && input.seatNumber !== existing.seatNumber) {
          const duplicate = await tx.seat.findFirst({
            where: { tenantId, seatNumber: input.seatNumber, id: { not: seatId } },
            select: { id: true },
          });
          if (duplicate) {
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              `Seat #${input.seatNumber} already exists`,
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

        // Keep linked Floor Plan object synced
        if (input.seatNumber !== undefined && input.seatNumber !== existing.seatNumber) {
          await tx.floorPlanObject.updateMany({
            where: { tenantId, seatId },
            data: {
              name: String(input.seatNumber),
              metadata: { seatNumber: input.seatNumber } as Prisma.InputJsonValue,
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

  async deleteSeat(tenantId: string, seatId: string, actor: ActorMeta) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.seat.findFirst({ where: { id: seatId, tenantId } });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Seat not found');
        }

        const activeBookings = await tx.booking.findMany({
          where: { tenantId, seatId, status: { in: ['BOOKED', 'RESERVED'] } },
        });
        if (activeBookings.some(isBookingCurrentlyActive)) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            'Vacate active or reserved bookings before deleting this seat',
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
