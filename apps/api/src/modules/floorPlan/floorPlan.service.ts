import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  ERROR_CODES,
  doShiftsOverlap,
  type AppRole,
  type ConvertChairToSeatInput,
  type CreateFloorInput,
  type CreateSeatObjectInput,
  type SaveFloorPlanInput,
  type SeatShiftStatus,
  type UpdateFloorInput,
} from '@librarypilot/shared';
import { getPrismaClient } from '../../db/prisma.js';
import { withTenantContext } from '../../db/tenantContext.js';
import { AppError } from '../../utils/errors.js';
import type { TenantFileStorage } from '../../utils/uploads.js';

export interface ActorMeta {
  userId: string;
  role: AppRole;
  ipAddress?: string;
}

export interface SeatShiftAvailability {
  shiftId: string;
  shortLabel: string;
  shiftName: string;
  status: SeatShiftStatus;
  bookingId?: string;
  studentName?: string;
}

export interface SeatLiveStatusDto {
  seatId: string;
  seatNumber: number;
  seatStatus: 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE';
  shifts: SeatShiftAvailability[];
}

async function getNextNumericSeatNumber(
  tx: Prisma.TransactionClient,
  tenantId: string,
): Promise<number> {
  const existing = await tx.seat.findMany({
    where: { tenantId },
    select: { seatNumber: true },
    orderBy: { seatNumber: 'desc' },
    take: 1,
  });
  return (existing[0]?.seatNumber ?? 0) + 1;
}

export class FloorPlanService {
  constructor(
    private readonly fileStorage: TenantFileStorage,
    private readonly prisma: PrismaClient = getPrismaClient(),
  ) {}

  async listFloors(tenantId: string, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const floors = await tx.floor.findMany({
          where: { tenantId },
          orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
          include: {
            floorPlans: {
              select: {
                id: true,
                publishedAt: true,
                publishedVersionId: true,
                _count: { select: { objects: true } },
              },
              take: 1,
            },
            _count: { select: { seats: true } },
          },
        });

        return floors.map((f) => ({
          id: f.id,
          name: f.name,
          level: f.level,
          sortOrder: f.sortOrder,
          seatCount: f._count.seats,
          objectCount: f.floorPlans[0]?._count.objects ?? 0,
          publishedAt: f.floorPlans[0]?.publishedAt ?? null,
        }));
      },
      { readOnly, client: this.prisma },
    );
  }

  async createFloor(tenantId: string, input: CreateFloorInput, actor: ActorMeta) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const branch = await tx.branch.findFirst({
          where: { tenantId, isDefault: true },
        });
        if (!branch) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Default library branch not found');
        }

        const duplicate = await tx.floor.findFirst({
          where: { tenantId, branchId: branch.id, name: input.name },
          select: { id: true },
        });
        if (duplicate) {
          throw new AppError(409, ERROR_CODES.CONFLICT, `Floor "${input.name}" already exists`);
        }

        const count = await tx.floor.count({ where: { tenantId } });
        const floor = await tx.floor.create({
          data: {
            tenantId,
            branchId: branch.id,
            name: input.name,
            level: input.level,
            sortOrder: count,
          },
        });

        await tx.floorPlan.create({
          data: {
            tenantId,
            floorId: floor.id,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'FLOOR_CREATED',
            entityType: 'Floor',
            entityId: floor.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { name: floor.name },
          },
        });

        return floor;
      },
      { client: this.prisma },
    );
  }

  async updateFloor(
    tenantId: string,
    floorId: string,
    input: UpdateFloorInput,
    actor: ActorMeta,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const floor = await tx.floor.findFirst({ where: { id: floorId, tenantId } });
        if (!floor) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Floor not found');
        }

        const updated = await tx.floor.update({
          where: { id: floorId },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.level !== undefined ? { level: input.level } : {}),
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'FLOOR_UPDATED',
            entityType: 'Floor',
            entityId: floorId,
            ipAddress: actor.ipAddress?.slice(0, 64),
          },
        });

        return updated;
      },
      { client: this.prisma },
    );
  }

  async deleteFloor(tenantId: string, floorId: string, actor: ActorMeta) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const totalFloors = await tx.floor.count({ where: { tenantId } });
        if (totalFloors <= 1) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'At least one floor must remain in the library',
          );
        }

        const activeBookings = await tx.booking.count({
          where: {
            tenantId,
            status: { in: ['BOOKED', 'RESERVED'] },
            seat: { floorId },
          },
        });
        if (activeBookings > 0) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            'Cannot delete a floor that has active or reserved seat bookings',
          );
        }

        await tx.floor.delete({ where: { id: floorId } });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'FLOOR_DELETED',
            entityType: 'Floor',
            entityId: floorId,
            ipAddress: actor.ipAddress?.slice(0, 64),
          },
        });
      },
      { client: this.prisma },
    );
  }

  async getFloorPlanWorkspace(tenantId: string, floorId: string, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const floor = await tx.floor.findFirst({ where: { id: floorId, tenantId } });
        if (!floor) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Floor not found');
        }

        let floorPlan = await tx.floorPlan.findFirst({
          where: { tenantId, floorId },
          include: {
            objects: { orderBy: [{ layerIndex: 'asc' }, { createdAt: 'asc' }] },
            versions: { orderBy: { versionNumber: 'desc' }, take: 1 },
          },
        });

        if (!floorPlan && !readOnly) {
          floorPlan = await tx.floorPlan.create({
            data: { tenantId, floorId },
            include: {
              objects: { orderBy: [{ layerIndex: 'asc' }, { createdAt: 'asc' }] },
              versions: { orderBy: { versionNumber: 'desc' }, take: 1 },
            },
          });
        }

        if (!floorPlan) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Floor plan workspace not initialized');
        }

        const [shifts, seats, activeBookings] = await Promise.all([
          tx.shift.findMany({
            where: { tenantId, isActive: true },
            orderBy: [{ sortOrder: 'asc' }, { startTime: 'asc' }],
          }),
          tx.seat.findMany({
            where: { tenantId },
            orderBy: { seatNumber: 'asc' },
          }),
          tx.booking.findMany({
            where: { tenantId, status: { in: ['BOOKED', 'RESERVED'] } },
            include: { student: { select: { fullName: true } } },
          }),
        ]);

        const shiftById = new Map(shifts.map((s) => [s.id, s]));
        const bookingsBySeat = new Map<
          string,
          Array<{ id: string; shiftId: string; status: 'BOOKED' | 'RESERVED'; studentName?: string }>
        >();
        const now = new Date();
        for (const b of activeBookings) {
          if (b.status === 'RESERVED' && b.reservedUntil && b.reservedUntil <= now) {
            continue;
          }
          const list = bookingsBySeat.get(b.seatId) ?? [];
          list.push({
            id: b.id,
            shiftId: b.shiftId,
            status: b.status === 'RESERVED' ? 'RESERVED' : 'BOOKED',
            studentName: b.student?.fullName,
          });
          bookingsBySeat.set(b.seatId, list);
        }

        const seatStatuses: Record<string, SeatLiveStatusDto> = {};
        for (const seat of seats) {
          const seatBookings = bookingsBySeat.get(seat.id) ?? [];
          seatStatuses[seat.id] = {
            seatId: seat.id,
            seatNumber: seat.seatNumber,
            seatStatus: seat.status,
            shifts: shifts.map((shift) => {
              if (seat.status !== 'ACTIVE') {
                return {
                  shiftId: shift.id,
                  shortLabel: shift.shortLabel,
                  shiftName: shift.name,
                  status: 'INACTIVE',
                };
              }
              const exact = seatBookings.find((b) => b.shiftId === shift.id);
              const booking = exact
                ? exact
                : seatBookings.find((b) => {
                    const bs = shiftById.get(b.shiftId);
                    return bs ? doShiftsOverlap(shift, bs) : false;
                  });
              return {
                shiftId: shift.id,
                shortLabel: shift.shortLabel,
                shiftName: shift.name,
                status: booking ? booking.status : 'AVAILABLE',
                ...(booking ? { bookingId: booking.id } : {}),
                ...(booking?.studentName ? { studentName: booking.studentName } : {}),
              };
            }),
          };
        }

        return {
          floor,
          floorPlan: {
            id: floorPlan.id,
            floorId: floorPlan.floorId,
            canvasWidth: floorPlan.canvasWidth,
            canvasHeight: floorPlan.canvasHeight,
            gridSize: floorPlan.gridSize,
            snapToGrid: floorPlan.snapToGrid,
            backgroundImageUrl: floorPlan.backgroundImageUrl,
            backgroundOpacity: floorPlan.backgroundOpacity,
            publishedVersionId: floorPlan.publishedVersionId,
            publishedAt: floorPlan.publishedAt,
          },
          objects: floorPlan.objects,
          shifts,
          seatStatuses,
          latestVersionNumber: floorPlan.versions[0]?.versionNumber ?? 0,
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async saveFloorPlan(
    tenantId: string,
    floorId: string,
    input: SaveFloorPlanInput,
    actor: ActorMeta,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const floorPlan = await tx.floorPlan.findFirst({ where: { tenantId, floorId } });
        if (!floorPlan) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Floor plan not found');
        }

        // Prevent duplicate seatId references across objects
        const seenSeatIds = new Set<string>();
        for (const obj of input.objects) {
          if (obj.seatId) {
            if (seenSeatIds.has(obj.seatId)) {
              throw new AppError(
                409,
                ERROR_CODES.CONFLICT,
                'Duplicate seat reference detected on floor plan',
              );
            }
            seenSeatIds.add(obj.seatId);
          }
        }

        await tx.floorPlan.update({
          where: { id: floorPlan.id },
          data: {
            canvasWidth: input.canvasWidth,
            canvasHeight: input.canvasHeight,
            gridSize: input.gridSize,
            snapToGrid: input.snapToGrid,
            backgroundOpacity: input.backgroundOpacity,
            ...(input.backgroundImageUrl !== undefined
              ? { backgroundImageUrl: input.backgroundImageUrl }
              : {}),
          },
        });

        await tx.floorPlanObject.deleteMany({ where: { floorPlanId: floorPlan.id, tenantId } });

        const savedObjects = [];
        for (const obj of input.objects) {
          let resolvedSeatId = obj.seatId ?? null;
          let resolvedName = obj.name;

          if (obj.type === 'BOOKABLE_SEAT') {
            if (resolvedSeatId) {
              const seat = await tx.seat.findFirst({
                where: { id: resolvedSeatId, tenantId },
              });
              if (!seat) {
                throw new AppError(
                  404,
                  ERROR_CODES.NOT_FOUND,
                  `Referenced seat ${resolvedSeatId} not found`,
                );
              }
              const requestedNum = Number(obj.metadata?.seatNumber ?? obj.name);
              if (Number.isInteger(requestedNum) && requestedNum > 0 && requestedNum !== seat.seatNumber) {
                const conflict = await tx.seat.findFirst({
                  where: { tenantId, seatNumber: requestedNum, id: { not: seat.id } },
                  select: { id: true },
                });
                if (conflict) {
                  throw new AppError(
                    409,
                    ERROR_CODES.CONFLICT,
                    `Seat number ${requestedNum} is already in use`,
                  );
                }
                await tx.seat.update({
                  where: { id: seat.id },
                  data: { seatNumber: requestedNum, floorId },
                });
                resolvedName = String(requestedNum);
              }
            } else {
              const nextNum = await getNextNumericSeatNumber(tx, tenantId);
              const createdSeat = await tx.seat.create({
                data: {
                  tenantId,
                  floorId,
                  seatNumber: nextNum,
                  status: 'ACTIVE',
                },
              });
              resolvedSeatId = createdSeat.id;
              resolvedName = String(createdSeat.seatNumber);
            }
          }

          const createdObj = await tx.floorPlanObject.create({
            data: {
              id: obj.id ?? randomUUID(),
              tenantId,
              floorPlanId: floorPlan.id,
              seatId: obj.type === 'BOOKABLE_SEAT' ? resolvedSeatId : null,
              type: obj.type,
              name: resolvedName,
              x: obj.x,
              y: obj.y,
              width: obj.width,
              height: obj.height,
              rotation: obj.rotation,
              color: obj.color ?? null,
              borderColor: obj.borderColor ?? null,
              layerIndex: obj.layerIndex,
              isLocked: obj.isLocked,
              groupId: obj.groupId ?? null,
              metadata: (obj.metadata ?? {}) as Prisma.InputJsonValue,
            },
          });
          savedObjects.push(createdObj);
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'FLOOR_PLAN_SAVED',
            entityType: 'FloorPlan',
            entityId: floorPlan.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { objectCount: savedObjects.length },
          },
        });

        return { floorPlanId: floorPlan.id, objects: savedObjects };
      },
      { client: this.prisma },
    );
  }

  async publishFloorPlan(tenantId: string, floorId: string, actor: ActorMeta) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const floorPlan = await tx.floorPlan.findFirst({
          where: { tenantId, floorId },
          include: {
            objects: { orderBy: [{ layerIndex: 'asc' }, { createdAt: 'asc' }] },
            versions: { orderBy: { versionNumber: 'desc' }, take: 1 },
          },
        });
        if (!floorPlan) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Floor plan not found');
        }

        const nextVersion = (floorPlan.versions[0]?.versionNumber ?? 0) + 1;
        const version = await tx.floorPlanVersion.create({
          data: {
            tenantId,
            floorPlanId: floorPlan.id,
            versionNumber: nextVersion,
            snapshot: {
              canvasWidth: floorPlan.canvasWidth,
              canvasHeight: floorPlan.canvasHeight,
              gridSize: floorPlan.gridSize,
              backgroundImageUrl: floorPlan.backgroundImageUrl,
              backgroundOpacity: floorPlan.backgroundOpacity,
              objects: floorPlan.objects,
            } as unknown as Prisma.InputJsonValue,
          },
        });

        const publishedAt = new Date();
        await tx.floorPlan.update({
          where: { id: floorPlan.id },
          data: { publishedVersionId: version.id, publishedAt },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'FLOOR_PLAN_PUBLISHED',
            entityType: 'FloorPlanVersion',
            entityId: version.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { versionNumber: nextVersion },
          },
        });

        return { version, publishedAt };
      },
      { client: this.prisma },
    );
  }

  async createBookableSeatObject(
    tenantId: string,
    input: CreateSeatObjectInput,
    actor: ActorMeta,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const floorPlan = await tx.floorPlan.findFirst({
          where: { tenantId, floorId: input.floorId },
        });
        if (!floorPlan) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Floor plan not found');
        }

        const seatNumber = input.seatNumber ?? (await getNextNumericSeatNumber(tx, tenantId));
        const duplicate = await tx.seat.findFirst({
          where: { tenantId, seatNumber },
          select: { id: true },
        });
        if (duplicate) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            `Seat number ${seatNumber} already exists`,
          );
        }

        const seat = await tx.seat.create({
          data: {
            tenantId,
            floorId: input.floorId,
            seatNumber,
            status: 'ACTIVE',
          },
        });

        const object = await tx.floorPlanObject.create({
          data: {
            tenantId,
            floorPlanId: floorPlan.id,
            seatId: seat.id,
            type: 'BOOKABLE_SEAT',
            name: String(seat.seatNumber),
            x: input.x,
            y: input.y,
            width: input.width,
            height: input.height,
            rotation: input.rotation,
            layerIndex: input.layerIndex,
            metadata: { seatNumber: seat.seatNumber } as Prisma.InputJsonValue,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'BOOKABLE_SEAT_CREATED',
            entityType: 'Seat',
            entityId: seat.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { seatNumber: seat.seatNumber },
          },
        });

        return { seat, object };
      },
      { client: this.prisma },
    );
  }

  async convertChairToSeat(
    tenantId: string,
    floorId: string,
    input: ConvertChairToSeatInput,
    actor: ActorMeta,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const floorPlan = await tx.floorPlan.findFirst({
          where: { tenantId, floorId },
        });
        if (!floorPlan) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Floor plan not found');
        }

        const obj = await tx.floorPlanObject.findFirst({
          where: { id: input.objectId, tenantId, floorPlanId: floorPlan.id },
        });
        if (!obj) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Floor plan object not found');
        }
        if (obj.type !== 'NORMAL_CHAIR') {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Only a Normal Chair can be converted into a Bookable Seat',
          );
        }
        if (obj.seatId) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            'This object is already linked to a seat record',
          );
        }

        const seatNumber = input.seatNumber ?? (await getNextNumericSeatNumber(tx, tenantId));
        const duplicate = await tx.seat.findFirst({
          where: { tenantId, seatNumber },
          select: { id: true },
        });
        if (duplicate) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            `Seat number ${seatNumber} already exists`,
          );
        }

        const seat = await tx.seat.create({
          data: {
            tenantId,
            floorId,
            seatNumber,
            status: 'ACTIVE',
          },
        });

        const updatedObject = await tx.floorPlanObject.update({
          where: { id: obj.id },
          data: {
            type: 'BOOKABLE_SEAT',
            seatId: seat.id,
            name: String(seat.seatNumber),
            width: Math.max(obj.width, 76),
            height: Math.max(obj.height, 64),
            metadata: { seatNumber: seat.seatNumber } as Prisma.InputJsonValue,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'CHAIR_CONVERTED_TO_SEAT',
            entityType: 'Seat',
            entityId: seat.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { objectId: obj.id, seatNumber: seat.seatNumber },
          },
        });

        return { seat, object: updatedObject };
      },
      { client: this.prisma },
    );
  }

  async uploadFloorBackground(
    tenantId: string,
    floorId: string,
    buffer: Buffer,
    actor: ActorMeta,
  ) {
    const stored = await this.fileStorage.saveTenantImage({
      tenantId,
      category: 'floor-bg',
      buffer,
    });

    const floorPlan = await withTenantContext(
      tenantId,
      async (tx) => {
        const fp = await tx.floorPlan.findFirst({ where: { tenantId, floorId } });
        if (!fp) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Floor plan not found');
        }
        const updated = await tx.floorPlan.update({
          where: { id: fp.id },
          data: { backgroundImageUrl: stored.publicUrl },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'FLOOR_BACKGROUND_UPLOADED',
            entityType: 'FloorPlan',
            entityId: fp.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
          },
        });

        return updated;
      },
      { client: this.prisma },
    );

    return { floorPlan, asset: stored };
  }

  async initDefaultShifts(tenantId: string, actor: ActorMeta) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existingCount = await tx.shift.count({ where: { tenantId } });
        if (existingCount > 0) {
          return tx.shift.findMany({
            where: { tenantId, isActive: true },
            orderBy: [{ sortOrder: 'asc' }, { startTime: 'asc' }],
          });
        }

        const defaults = [
          { name: 'Morning', shortLabel: 'M', startTime: '06:00', endTime: '12:00', sortOrder: 0 },
          { name: 'Afternoon', shortLabel: 'A', startTime: '12:00', endTime: '18:00', sortOrder: 1 },
          { name: 'Evening', shortLabel: 'E', startTime: '18:00', endTime: '23:00', sortOrder: 2 },
        ];

        const created = [];
        for (const s of defaults) {
          created.push(
            await tx.shift.create({
              data: {
                tenantId,
                name: s.name,
                shortLabel: s.shortLabel,
                startTime: s.startTime,
                endTime: s.endTime,
                isOvernight: false,
                workingDays: [1, 2, 3, 4, 5, 6, 7],
                isActive: true,
                sortOrder: s.sortOrder,
              },
            }),
          );
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'DEFAULT_SHIFTS_INITIALIZED',
            entityType: 'Shift',
            ipAddress: actor.ipAddress?.slice(0, 64),
          },
        });

        return created;
      },
      { client: this.prisma },
    );
  }
}
