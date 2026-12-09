import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  ERROR_CODES,
  doShiftsOverlap,
  type AppRole,
  type ConvertChairToSeatInput,
  type CreateFloorInput,
  type CreateSeatObjectInput,
  type RestoreMissingSeatsInput,
  type RestoreSeatToFloorPlanInput,
  type SaveFloorPlanInput,
  type SeatShiftStatus,
  type UpdateFloorInput,
} from '@librarypilot/shared';
import { getPrismaClient } from '../../db/prisma.js';
import { withTenantContext } from '../../db/tenantContext.js';
import { AppError } from '../../utils/errors.js';
import type { TenantFileStorage } from '../../utils/uploads.js';
import {
  acquireSeatNumberLock,
  findAvailableCanvasCoordinates,
  findSeatByNumberOnFloor,
  getLowestAvailableSeatNumber,
  isUniqueConstraintError,
  parseSavedSeatPlacement,
  type SavedSeatPlacement,
} from '../seats/seatNumbering.js';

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

export interface UnplacedSeatDto {
  id: string;
  seatNumber: number;
  label: string | null;
  status: 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE';
  floorId: string | null;
  isUnassignedFloor: boolean;
  lastPlacement: SavedSeatPlacement | null;
  activeBookingsCount: number;
  bookedShifts: Array<{
    bookingId: string;
    shiftId: string;
    shiftName: string;
    shortLabel: string;
    status: 'BOOKED' | 'RESERVED';
    studentName: string | null;
  }>;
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

        const [shifts, seats, activeBookings, allPlacedSeatObjects] = await Promise.all([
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
          tx.floorPlanObject.findMany({
            where: { tenantId, seatId: { not: null } },
            select: { seatId: true, floorPlanId: true },
          }),
        ]);

        const placedSeatIds = new Set(
          allPlacedSeatObjects.map((o) => o.seatId).filter((id): id is string => Boolean(id)),
        );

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

        const unplacedSeats: UnplacedSeatDto[] = seats
          .filter(
            (seat) => !placedSeatIds.has(seat.id) && (seat.floorId === floorId || seat.floorId === null),
          )
          .map((seat) => {
            const seatBookings = bookingsBySeat.get(seat.id) ?? [];
            return {
              id: seat.id,
              seatNumber: seat.seatNumber,
              label: seat.label,
              status: seat.status,
              floorId: seat.floorId,
              isUnassignedFloor: seat.floorId === null,
              lastPlacement: parseSavedSeatPlacement(seat.lastPlacement),
              activeBookingsCount: seatBookings.length,
              bookedShifts: seatBookings.map((b) => ({
                bookingId: b.id,
                shiftId: b.shiftId,
                shiftName: shiftById.get(b.shiftId)?.name ?? '',
                shortLabel: shiftById.get(b.shiftId)?.shortLabel ?? '',
                status: b.status,
                studentName: b.studentName ?? null,
              })),
            };
          });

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
          unplacedSeats,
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

        await acquireSeatNumberLock(tx, tenantId, floorId);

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

        // Preserve coordinates of any bookable seat removed from the visual layout
        const previousObjects = await tx.floorPlanObject.findMany({
          where: { floorPlanId: floorPlan.id, tenantId },
        });
        for (const prev of previousObjects) {
          if (prev.type === 'BOOKABLE_SEAT' && prev.seatId && !seenSeatIds.has(prev.seatId)) {
            await tx.seat.updateMany({
              where: { id: prev.seatId, tenantId },
              data: {
                lastPlacement: {
                  floorId,
                  x: prev.x,
                  y: prev.y,
                  width: prev.width,
                  height: prev.height,
                  rotation: prev.rotation,
                  layerIndex: prev.layerIndex,
                } as Prisma.InputJsonValue,
              },
            });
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
          let resolvedMetadata: Record<string, unknown> = { ...(obj.metadata ?? {}) };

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
              const targetNum =
                Number.isInteger(requestedNum) && requestedNum > 0
                  ? requestedNum
                  : seat.seatNumber;

              if (targetNum !== seat.seatNumber || seat.floorId !== floorId) {
                const conflict = await findSeatByNumberOnFloor(
                  tx,
                  tenantId,
                  floorId,
                  targetNum,
                  seat.id,
                );
                if (conflict) {
                  throw new AppError(
                    409,
                    ERROR_CODES.CONFLICT,
                    `Seat number ${targetNum} is already in use on this floor`,
                  );
                }
                await tx.seat.update({
                  where: { id: seat.id },
                  data: { seatNumber: targetNum, floorId },
                });
              }
              resolvedName = String(targetNum);
              resolvedMetadata = { ...resolvedMetadata, seatNumber: targetNum };
            } else {
              const nextNum = await getLowestAvailableSeatNumber(tx, tenantId, floorId);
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
              resolvedMetadata = { ...resolvedMetadata, seatNumber: createdSeat.seatNumber };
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
              metadata: resolvedMetadata as Prisma.InputJsonValue,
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

        await acquireSeatNumberLock(tx, tenantId, input.floorId);

        // If an explicit seat number was requested and that seat already exists on this floor
        // (or unassigned) without a visual floor placement, restore the existing seat record
        // instead of creating a duplicate or failing.
        if (input.seatNumber !== undefined) {
          const existingSeat =
            (await findSeatByNumberOnFloor(tx, tenantId, input.floorId, input.seatNumber)) ??
            (await findSeatByNumberOnFloor(tx, tenantId, null, input.seatNumber));

          if (existingSeat) {
            const existingObj = await tx.floorPlanObject.findFirst({
              where: { tenantId, seatId: existingSeat.id },
            });
            if (existingObj) {
              throw new AppError(
                409,
                ERROR_CODES.CONFLICT,
                `Seat #${input.seatNumber} is already placed on the Floor Plan`,
              );
            }

            const seat =
              existingSeat.floorId === input.floorId
                ? existingSeat
                : await tx.seat.update({
                    where: { id: existingSeat.id },
                    data: { floorId: input.floorId },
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
                action: 'SEAT_RESTORED_TO_FLOOR_PLAN',
                entityType: 'Seat',
                entityId: seat.id,
                ipAddress: actor.ipAddress?.slice(0, 64),
                metadata: { seatNumber: seat.seatNumber, floorId: input.floorId },
              },
            });

            return { seat, object, restored: true };
          }
        }

        const seatNumber =
          input.seatNumber ?? (await getLowestAvailableSeatNumber(tx, tenantId, input.floorId));

        let seat;
        try {
          seat = await tx.seat.create({
            data: {
              tenantId,
              floorId: input.floorId,
              seatNumber,
              status: 'ACTIVE',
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

        return { seat, object, restored: false };
      },
      { client: this.prisma },
    );
  }

  async restoreSeatToFloorPlan(
    tenantId: string,
    floorId: string,
    input: RestoreSeatToFloorPlanInput,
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

        await acquireSeatNumberLock(tx, tenantId, floorId);

        const seat = await tx.seat.findFirst({
          where: { id: input.seatId, tenantId },
        });
        if (!seat) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Seat not found');
        }

        const existingObj = await tx.floorPlanObject.findFirst({
          where: { tenantId, seatId: seat.id },
        });
        if (existingObj) {
          if (existingObj.floorPlanId === floorPlan.id) {
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              `Seat #${seat.seatNumber} is already placed on this Floor Plan`,
            );
          }
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            `Seat #${seat.seatNumber} is currently placed on another floor plan`,
          );
        }

        if (seat.floorId !== floorId) {
          const conflict = await findSeatByNumberOnFloor(
            tx,
            tenantId,
            floorId,
            seat.seatNumber,
            seat.id,
          );
          if (conflict) {
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              `Cannot restore Seat #${seat.seatNumber} onto this floor because Seat #${seat.seatNumber} already exists here`,
            );
          }
        }

        const existingObjects = await tx.floorPlanObject.findMany({
          where: { floorPlanId: floorPlan.id, tenantId },
        });
        const existingBoxes = existingObjects.map((o) => ({
          x: o.x,
          y: o.y,
          width: o.width,
          height: o.height,
        }));
        const maxLayer = existingObjects.reduce((m, o) => Math.max(m, o.layerIndex), 0);

        const savedPlacement = parseSavedSeatPlacement(seat.lastPlacement);
        const targetPos =
          input.x !== undefined && input.y !== undefined
            ? {
                x: input.x,
                y: input.y,
                width: input.width ?? savedPlacement?.width ?? 76,
                height: input.height ?? savedPlacement?.height ?? 64,
              }
            : findAvailableCanvasCoordinates(
                existingBoxes,
                {
                  canvasWidth: floorPlan.canvasWidth,
                  canvasHeight: floorPlan.canvasHeight,
                  gridSize: floorPlan.gridSize,
                },
                savedPlacement && savedPlacement.floorId === floorId
                  ? {
                      x: savedPlacement.x,
                      y: savedPlacement.y,
                      width: input.width ?? savedPlacement.width,
                      height: input.height ?? savedPlacement.height,
                    }
                  : undefined,
              );

        const updatedSeat =
          seat.floorId === floorId
            ? seat
            : await tx.seat.update({
                where: { id: seat.id },
                data: { floorId },
              });

        const object = await tx.floorPlanObject.create({
          data: {
            tenantId,
            floorPlanId: floorPlan.id,
            seatId: updatedSeat.id,
            type: 'BOOKABLE_SEAT',
            name: String(updatedSeat.seatNumber),
            x: targetPos.x,
            y: targetPos.y,
            width: targetPos.width,
            height: targetPos.height,
            rotation: input.rotation ?? savedPlacement?.rotation ?? 0,
            layerIndex: input.layerIndex ?? maxLayer + 1,
            metadata: { seatNumber: updatedSeat.seatNumber } as Prisma.InputJsonValue,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'SEAT_RESTORED_TO_FLOOR_PLAN',
            entityType: 'Seat',
            entityId: updatedSeat.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { seatNumber: updatedSeat.seatNumber, floorId },
          },
        });

        return { seat: updatedSeat, object };
      },
      { client: this.prisma },
    );
  }

  async restoreMissingSeats(
    tenantId: string,
    floorId: string,
    input: RestoreMissingSeatsInput,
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

        await acquireSeatNumberLock(tx, tenantId, floorId);

        const [seats, placedObjects] = await Promise.all([
          tx.seat.findMany({
            where: {
              tenantId,
              OR: [{ floorId }, { floorId: null }],
              ...(input.seatIds && input.seatIds.length > 0 ? { id: { in: input.seatIds } } : {}),
            },
            orderBy: { seatNumber: 'asc' },
          }),
          tx.floorPlanObject.findMany({
            where: { tenantId, floorPlanId: floorPlan.id },
          }),
        ]);

        const allTenantPlaced = await tx.floorPlanObject.findMany({
          where: { tenantId, seatId: { not: null } },
          select: { seatId: true },
        });
        const placedIds = new Set(
          allTenantPlaced.map((o) => o.seatId).filter((id): id is string => Boolean(id)),
        );

        const existingBoxes = placedObjects.map((o) => ({
          x: o.x,
          y: o.y,
          width: o.width,
          height: o.height,
        }));
        let nextLayer = placedObjects.reduce((m, o) => Math.max(m, o.layerIndex), 0);

        const restored: Array<{ seat: unknown; object: unknown }> = [];
        for (const seat of seats) {
          if (placedIds.has(seat.id)) continue;

          if (seat.floorId !== floorId) {
            const conflict = await findSeatByNumberOnFloor(
              tx,
              tenantId,
              floorId,
              seat.seatNumber,
              seat.id,
            );
            if (conflict) continue;
          }

          const savedPlacement = parseSavedSeatPlacement(seat.lastPlacement);
          const pos = findAvailableCanvasCoordinates(
            existingBoxes,
            {
              canvasWidth: floorPlan.canvasWidth,
              canvasHeight: floorPlan.canvasHeight,
              gridSize: floorPlan.gridSize,
            },
            savedPlacement && savedPlacement.floorId === floorId
              ? {
                  x: savedPlacement.x,
                  y: savedPlacement.y,
                  width: savedPlacement.width,
                  height: savedPlacement.height,
                }
              : undefined,
          );
          existingBoxes.push(pos);
          nextLayer += 1;

          const updatedSeat =
            seat.floorId === floorId
              ? seat
              : await tx.seat.update({ where: { id: seat.id }, data: { floorId } });

          const createdObj = await tx.floorPlanObject.create({
            data: {
              tenantId,
              floorPlanId: floorPlan.id,
              seatId: updatedSeat.id,
              type: 'BOOKABLE_SEAT',
              name: String(updatedSeat.seatNumber),
              x: pos.x,
              y: pos.y,
              width: pos.width,
              height: pos.height,
              rotation: savedPlacement?.rotation ?? 0,
              layerIndex: nextLayer,
              metadata: { seatNumber: updatedSeat.seatNumber } as Prisma.InputJsonValue,
            },
          });

          restored.push({ seat: updatedSeat, object: createdObj });
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'MISSING_SEATS_RESTORED',
            entityType: 'FloorPlan',
            entityId: floorPlan.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { restoredCount: restored.length, floorId },
          },
        });

        return { restoredCount: restored.length, items: restored };
      },
      { client: this.prisma },
    );
  }

  async removeSeatFromFloorPlan(
    tenantId: string,
    floorId: string,
    seatId: string,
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
          where: { tenantId, floorPlanId: floorPlan.id, seatId },
        });
        if (!obj) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Seat placement not found on this floor plan');
        }

        await tx.seat.updateMany({
          where: { id: seatId, tenantId },
          data: {
            lastPlacement: {
              floorId,
              x: obj.x,
              y: obj.y,
              width: obj.width,
              height: obj.height,
              rotation: obj.rotation,
              layerIndex: obj.layerIndex,
            } as Prisma.InputJsonValue,
          },
        });

        await tx.floorPlanObject.delete({ where: { id: obj.id } });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'SEAT_REMOVED_FROM_FLOOR_PLAN',
            entityType: 'Seat',
            entityId: seatId,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { floorId },
          },
        });

        return { ok: true, seatId };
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

        await acquireSeatNumberLock(tx, tenantId, floorId);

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

        const seatNumber =
          input.seatNumber ?? (await getLowestAvailableSeatNumber(tx, tenantId, floorId));
        const duplicate = await findSeatByNumberOnFloor(tx, tenantId, floorId, seatNumber);
        if (duplicate) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            `Seat number ${seatNumber} already exists on this floor`,
          );
        }

        let seat;
        try {
          seat = await tx.seat.create({
            data: {
              tenantId,
              floorId,
              seatNumber,
              status: 'ACTIVE',
            },
          });
        } catch (err) {
          if (isUniqueConstraintError(err)) {
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              `Seat number ${seatNumber} already exists on this floor`,
            );
          }
          throw err;
        }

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
