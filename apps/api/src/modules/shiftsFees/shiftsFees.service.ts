import type { PrismaClient } from '@prisma/client';
import {
  ERROR_CODES,
  doShiftsOverlap,
  isOvernightShiftTimes,
  type AppRole,
  type CreateFeeStructureInput,
  type CreateShiftInput,
  type UpdateFeeStructureInput,
  type UpdateShiftInput,
} from '@librarypilot/shared';
import { getPrismaClient } from '../../db/prisma.js';
import { withTenantContext } from '../../db/tenantContext.js';
import { AppError } from '../../utils/errors.js';

export interface ShiftsFeesActor {
  userId: string;
  role: AppRole;
  ipAddress?: string;
}

function normalizeDays(days: number[]): number[] {
  return Array.from(new Set(days)).sort((a, b) => a - b);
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

function serializeFeeStructure(fee: {
  id: string;
  tenantId: string;
  name: string;
  shiftId: string | null;
  seatId: string | null;
  durationType: string;
  durationDays: number | null;
  baseAmount: unknown;
  admissionFee: unknown;
  securityDeposit: unknown;
  lateFeePerDay: unknown;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  shift?: { id: string; name: string; shortLabel: string } | null;
  seat?: { id: string; seatNumber: number; label: string | null } | null;
}, admissionCount = 0) {
  return {
    id: fee.id,
    tenantId: fee.tenantId,
    name: fee.name,
    shiftId: fee.shiftId,
    seatId: fee.seatId,
    durationType: fee.durationType,
    durationDays: fee.durationDays,
    baseAmount: Number(fee.baseAmount),
    admissionFee: Number(fee.admissionFee),
    securityDeposit: Number(fee.securityDeposit),
    lateFeePerDay: Number(fee.lateFeePerDay),
    isActive: fee.isActive,
    shift: fee.shift ?? null,
    seat: fee.seat ?? null,
    admissionCount,
    createdAt: fee.createdAt,
    updatedAt: fee.updatedAt,
  };
}

export class ShiftsFeesService {
  constructor(private readonly prisma: PrismaClient = getPrismaClient()) {}

  async listShifts(tenantId: string, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const [shifts, bookings, feeStructures] = await Promise.all([
          tx.shift.findMany({
            where: { tenantId },
            orderBy: [{ sortOrder: 'asc' }, { startTime: 'asc' }],
          }),
          tx.booking.findMany({
            where: { tenantId },
            select: { id: true, shiftId: true, status: true, reservedUntil: true },
          }),
          tx.feeStructure.findMany({
            where: { tenantId },
            select: { id: true, shiftId: true },
          }),
        ]);

        const activeCounts = new Map<string, number>();
        const totalCounts = new Map<string, number>();
        for (const booking of bookings) {
          totalCounts.set(booking.shiftId, (totalCounts.get(booking.shiftId) ?? 0) + 1);
          if (isBookingCurrentlyActive(booking)) {
            activeCounts.set(booking.shiftId, (activeCounts.get(booking.shiftId) ?? 0) + 1);
          }
        }

        const feeCounts = new Map<string, number>();
        for (const fee of feeStructures) {
          if (fee.shiftId) {
            feeCounts.set(fee.shiftId, (feeCounts.get(fee.shiftId) ?? 0) + 1);
          }
        }

        return {
          shifts: shifts.map((shift) => ({
            ...shift,
            activeBookingsCount: activeCounts.get(shift.id) ?? 0,
            totalBookingsCount: totalCounts.get(shift.id) ?? 0,
            feeStructuresCount: feeCounts.get(shift.id) ?? 0,
          })),
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async createShift(
    tenantId: string,
    input: CreateShiftInput,
    actor: ShiftsFeesActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existingShifts = await tx.shift.findMany({
          where: { tenantId },
        });

        const normalizedName = input.name.trim().toLowerCase();
        if (existingShifts.some((s) => s.name.trim().toLowerCase() === normalizedName)) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            `A shift named "${input.name.trim()}" already exists.`,
          );
        }

        const workingDays = normalizeDays(input.workingDays);
        const isOvernight = isOvernightShiftTimes(input.startTime, input.endTime);

        if (input.isActive) {
          const conflicting = existingShifts.find(
            (s) =>
              s.isActive &&
              doShiftsOverlap(
                {
                  startTime: input.startTime,
                  endTime: input.endTime,
                  workingDays,
                },
                {
                  startTime: s.startTime,
                  endTime: s.endTime,
                  workingDays: s.workingDays,
                },
              ),
          );

          if (conflicting) {
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              `Shift overlaps with active shift "${conflicting.name}" (${conflicting.startTime}–${conflicting.endTime}).`,
            );
          }
        }

        const shift = await tx.shift.create({
          data: {
            tenantId,
            name: input.name.trim(),
            shortLabel: input.shortLabel.trim(),
            startTime: input.startTime,
            endTime: input.endTime,
            isOvernight,
            workingDays,
            isActive: input.isActive,
            sortOrder: input.sortOrder,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'SHIFT_CREATED',
            entityType: 'Shift',
            entityId: shift.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              name: shift.name,
              startTime: shift.startTime,
              endTime: shift.endTime,
              isOvernight: shift.isOvernight,
            },
          },
        });

        return {
          ...shift,
          activeBookingsCount: 0,
          totalBookingsCount: 0,
          feeStructuresCount: 0,
        };
      },
      { client: this.prisma },
    );
  }

  async updateShift(
    tenantId: string,
    shiftId: string,
    input: UpdateShiftInput,
    actor: ShiftsFeesActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.shift.findFirst({
          where: { id: shiftId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Shift not found');
        }

        const nextName = input.name !== undefined ? input.name.trim() : existing.name;
        const nextShortLabel =
          input.shortLabel !== undefined ? input.shortLabel.trim() : existing.shortLabel;
        const nextStartTime = input.startTime ?? existing.startTime;
        const nextEndTime = input.endTime ?? existing.endTime;
        const nextDays =
          input.workingDays !== undefined
            ? normalizeDays(input.workingDays)
            : normalizeDays(existing.workingDays);
        const nextActive = input.isActive ?? existing.isActive;
        const nextSortOrder = input.sortOrder ?? existing.sortOrder;

        if (nextStartTime === nextEndTime) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'End time must differ from start time',
          );
        }

        const [bookings, feeStructures, allShifts] = await Promise.all([
          tx.booking.findMany({
            where: { tenantId, shiftId },
            select: { id: true, status: true, reservedUntil: true },
          }),
          tx.feeStructure.findMany({
            where: { tenantId, shiftId },
            select: { id: true },
          }),
          tx.shift.findMany({
            where: { tenantId },
          }),
        ]);

        const activeBookingsCount = bookings.filter(isBookingCurrentlyActive).length;
        const timingChanged =
          nextStartTime !== existing.startTime ||
          nextEndTime !== existing.endTime ||
          JSON.stringify(nextDays) !== JSON.stringify(normalizeDays(existing.workingDays));

        if (activeBookingsCount > 0) {
          if (existing.isActive && !nextActive) {
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              `Cannot deactivate shift "${existing.name}" because it has ${activeBookingsCount} active booking(s). Vacate or transfer those seats first.`,
            );
          }
          if (timingChanged) {
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              `Cannot change timing or working days for "${existing.name}" while ${activeBookingsCount} active booking(s) exist.`,
            );
          }
        }

        if (
          allShifts.some(
            (s) => s.id !== shiftId && s.name.trim().toLowerCase() === nextName.toLowerCase(),
          )
        ) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            `Another shift named "${nextName}" already exists.`,
          );
        }

        if (nextActive) {
          const conflicting = allShifts.find(
            (s) =>
              s.id !== shiftId &&
              s.isActive &&
              doShiftsOverlap(
                {
                  startTime: nextStartTime,
                  endTime: nextEndTime,
                  workingDays: nextDays,
                },
                {
                  startTime: s.startTime,
                  endTime: s.endTime,
                  workingDays: s.workingDays,
                },
              ),
          );

          if (conflicting) {
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              `Shift overlaps with active shift "${conflicting.name}" (${conflicting.startTime}–${conflicting.endTime}).`,
            );
          }
        }

        const isOvernight = isOvernightShiftTimes(nextStartTime, nextEndTime);
        const updated = await tx.shift.update({
          where: { id: shiftId },
          data: {
            name: nextName,
            shortLabel: nextShortLabel,
            startTime: nextStartTime,
            endTime: nextEndTime,
            isOvernight,
            workingDays: nextDays,
            isActive: nextActive,
            sortOrder: nextSortOrder,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'SHIFT_UPDATED',
            entityType: 'Shift',
            entityId: shiftId,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              name: updated.name,
              isActive: updated.isActive,
              isOvernight: updated.isOvernight,
            },
          },
        });

        return {
          ...updated,
          activeBookingsCount,
          totalBookingsCount: bookings.length,
          feeStructuresCount: feeStructures.length,
        };
      },
      { client: this.prisma },
    );
  }

  async deleteShift(tenantId: string, shiftId: string, actor: ShiftsFeesActor) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.shift.findFirst({
          where: { id: shiftId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Shift not found');
        }

        const bookings = await tx.booking.findMany({
          where: { tenantId, shiftId },
          select: { id: true, status: true },
        });

        if (bookings.length > 0) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            `Cannot delete shift "${existing.name}" because it has ${bookings.length} recorded booking(s). Deactivate it after active seats are vacated instead.`,
          );
        }

        await tx.feeStructure.updateMany({
          where: { tenantId, shiftId },
          data: { shiftId: null },
        });

        await tx.shift.delete({
          where: { id: shiftId },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'SHIFT_DELETED',
            entityType: 'Shift',
            entityId: shiftId,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { name: existing.name },
          },
        });
      },
      { client: this.prisma },
    );
  }

  async listFeeStructures(tenantId: string, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const [fees, admissions] = await Promise.all([
          tx.feeStructure.findMany({
            where: { tenantId },
            orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
            include: {
              shift: { select: { id: true, name: true, shortLabel: true } },
              seat: { select: { id: true, seatNumber: true, label: true } },
            },
          }),
          tx.admission.findMany({
            where: { tenantId },
            select: { id: true, feeStructureId: true },
          }),
        ]);

        const admissionCounts = new Map<string, number>();
        for (const adm of admissions) {
          if (adm.feeStructureId) {
            admissionCounts.set(
              adm.feeStructureId,
              (admissionCounts.get(adm.feeStructureId) ?? 0) + 1,
            );
          }
        }

        return {
          feeStructures: fees.map((f) =>
            serializeFeeStructure(f, admissionCounts.get(f.id) ?? 0),
          ),
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async createFeeStructure(
    tenantId: string,
    input: CreateFeeStructureInput,
    actor: ShiftsFeesActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        if (input.shiftId) {
          const shift = await tx.shift.findFirst({
            where: { id: input.shiftId, tenantId },
            select: { id: true },
          });
          if (!shift) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Target shift not found');
          }
        }

        if (input.seatId) {
          const seat = await tx.seat.findFirst({
            where: { id: input.seatId, tenantId },
            select: { id: true },
          });
          if (!seat) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Target seat not found');
          }
        }

        const fee = await tx.feeStructure.create({
          data: {
            tenantId,
            name: input.name.trim(),
            shiftId: input.shiftId ?? null,
            seatId: input.seatId ?? null,
            durationType: input.durationType,
            durationDays:
              input.durationType === 'CUSTOM'
                ? (input.durationDays ?? 1)
                : (input.durationDays ?? null),
            baseAmount: input.baseAmount,
            admissionFee: input.admissionFee,
            securityDeposit: input.securityDeposit,
            lateFeePerDay: input.lateFeePerDay,
            isActive: input.isActive,
          },
          include: {
            shift: { select: { id: true, name: true, shortLabel: true } },
            seat: { select: { id: true, seatNumber: true, label: true } },
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'FEE_STRUCTURE_CREATED',
            entityType: 'FeeStructure',
            entityId: fee.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              name: fee.name,
              durationType: fee.durationType,
              baseAmount: Number(fee.baseAmount),
            },
          },
        });

        return serializeFeeStructure(fee, 0);
      },
      { client: this.prisma },
    );
  }

  async updateFeeStructure(
    tenantId: string,
    feeId: string,
    input: UpdateFeeStructureInput,
    actor: ShiftsFeesActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.feeStructure.findFirst({
          where: { id: feeId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Fee structure not found');
        }

        if (input.shiftId) {
          const shift = await tx.shift.findFirst({
            where: { id: input.shiftId, tenantId },
            select: { id: true },
          });
          if (!shift) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Target shift not found');
          }
        }

        if (input.seatId) {
          const seat = await tx.seat.findFirst({
            where: { id: input.seatId, tenantId },
            select: { id: true },
          });
          if (!seat) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Target seat not found');
          }
        }

        const nextDurationType = input.durationType ?? existing.durationType;
        const nextDurationDays =
          input.durationDays !== undefined ? input.durationDays : existing.durationDays;

        if (
          nextDurationType === 'CUSTOM' &&
          (nextDurationDays === null || nextDurationDays === undefined || nextDurationDays < 1)
        ) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Custom duration requires at least 1 day.',
          );
        }

        const [updated, admissions] = await Promise.all([
          tx.feeStructure.update({
            where: { id: feeId },
            data: {
              ...(input.name !== undefined ? { name: input.name.trim() } : {}),
              ...(input.shiftId !== undefined ? { shiftId: input.shiftId } : {}),
              ...(input.seatId !== undefined ? { seatId: input.seatId } : {}),
              ...(input.durationType !== undefined ? { durationType: input.durationType } : {}),
              ...(input.durationDays !== undefined ? { durationDays: input.durationDays } : {}),
              ...(input.baseAmount !== undefined ? { baseAmount: input.baseAmount } : {}),
              ...(input.admissionFee !== undefined ? { admissionFee: input.admissionFee } : {}),
              ...(input.securityDeposit !== undefined
                ? { securityDeposit: input.securityDeposit }
                : {}),
              ...(input.lateFeePerDay !== undefined ? { lateFeePerDay: input.lateFeePerDay } : {}),
              ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
            },
            include: {
              shift: { select: { id: true, name: true, shortLabel: true } },
              seat: { select: { id: true, seatNumber: true, label: true } },
            },
          }),
          tx.admission.findMany({
            where: { tenantId, feeStructureId: feeId },
            select: { id: true },
          }),
        ]);

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'FEE_STRUCTURE_UPDATED',
            entityType: 'FeeStructure',
            entityId: feeId,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              name: updated.name,
              isActive: updated.isActive,
            },
          },
        });

        return serializeFeeStructure(updated, admissions.length);
      },
      { client: this.prisma },
    );
  }

  async deleteFeeStructure(tenantId: string, feeId: string, actor: ShiftsFeesActor) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.feeStructure.findFirst({
          where: { id: feeId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Fee structure not found');
        }

        const admissions = await tx.admission.findMany({
          where: { tenantId, feeStructureId: feeId },
          select: { id: true },
        });
        if (admissions.length > 0) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            `Cannot delete fee plan "${existing.name}" because ${admissions.length} admission(s) reference it. Deactivate it instead.`,
          );
        }

        await tx.feeStructure.delete({
          where: { id: feeId },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'FEE_STRUCTURE_DELETED',
            entityType: 'FeeStructure',
            entityId: feeId,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { name: existing.name },
          },
        });
      },
      { client: this.prisma },
    );
  }
}
