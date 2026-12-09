import type { Prisma, PrismaClient } from '@prisma/client';
import { withPlatformContext, withTenantContext } from '../../db/tenantContext.js';
import {
  acquireSeatNumberLock,
  findAvailableCanvasCoordinates,
  findSeatByNumberOnFloor,
  parseSavedSeatPlacement,
} from './seatNumbering.js';

export interface RepairOptions {
  dryRun: boolean;
  restoreMissingToFloorPlan?: boolean;
}

export interface TenantSeatRepairReport {
  tenantId: string;
  dryRun: boolean;
  orphanedObjectsFound: number;
  unassignedFloorSeatsFound: number;
  floorMismatchesFound: number;
  missingFromFloorPlanFound: number;
  reconnectedObjects: number;
  removedCorruptObjects: number;
  reassignedFloorSeats: number;
  fixedFloorMismatches: number;
  restoredMissingSeats: number;
  skippedConflicts: string[];
  details: string[];
}

export async function analyzeAndRepairTenantSeats(
  prisma: PrismaClient,
  tenantId: string,
  options: RepairOptions,
): Promise<TenantSeatRepairReport> {
  const dryRun = options.dryRun;
  const restoreMissing = options.restoreMissingToFloorPlan ?? true;

  const report: TenantSeatRepairReport = {
    tenantId,
    dryRun,
    orphanedObjectsFound: 0,
    unassignedFloorSeatsFound: 0,
    floorMismatchesFound: 0,
    missingFromFloorPlanFound: 0,
    reconnectedObjects: 0,
    removedCorruptObjects: 0,
    reassignedFloorSeats: 0,
    fixedFloorMismatches: 0,
    restoredMissingSeats: 0,
    skippedConflicts: [],
    details: [],
  };

  await withTenantContext(
    tenantId,
    async (tx) => {
      if (!dryRun) {
        await acquireSeatNumberLock(tx, tenantId, null);
      }

      const [floors, floorPlans, seats, objects] = await Promise.all([
        tx.floor.findMany({
          where: { tenantId },
          orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
        }),
        tx.floorPlan.findMany({
          where: { tenantId },
        }),
        tx.seat.findMany({
          where: { tenantId },
          orderBy: { seatNumber: 'asc' },
        }),
        tx.floorPlanObject.findMany({
          where: { tenantId },
          orderBy: [{ layerIndex: 'asc' }, { createdAt: 'asc' }],
        }),
      ]);

      const defaultFloor = floors[0] ?? null;
      const floorPlanById = new Map(floorPlans.map((fp) => [fp.id, fp]));
      const floorPlanByFloorId = new Map(floorPlans.map((fp) => [fp.floorId, fp]));
      const seatById = new Map(seats.map((s) => [s.id, s]));
      const placedSeatIds = new Set(
        objects.map((o) => o.seatId).filter((id): id is string => Boolean(id)),
      );

      // 1. Inspect BOOKABLE_SEAT objects for orphans and floor mismatches
      for (const obj of objects) {
        if (obj.type !== 'BOOKABLE_SEAT') continue;
        const fp = floorPlanById.get(obj.floorPlanId);
        if (!fp) continue;

        const linkedSeat = obj.seatId ? seatById.get(obj.seatId) : undefined;
        if (!obj.seatId || !linkedSeat) {
          report.orphanedObjectsFound += 1;
          const parsedNum = Number(
            (obj.metadata as Record<string, unknown> | null)?.seatNumber ?? obj.name,
          );
          const matchingUnplaced =
            Number.isInteger(parsedNum) && parsedNum > 0
              ? seats.find(
                  (s) =>
                    !placedSeatIds.has(s.id) &&
                    s.seatNumber === parsedNum &&
                    (s.floorId === fp.floorId || s.floorId === null),
                )
              : undefined;

          if (matchingUnplaced) {
            placedSeatIds.add(matchingUnplaced.id);
            report.reconnectedObjects += 1;
            report.details.push(
              `Reconnect orphaned visual object "${obj.name}" (${obj.id}) to existing Seat #${matchingUnplaced.seatNumber} (${matchingUnplaced.id}).`,
            );
            if (!dryRun) {
              if (matchingUnplaced.floorId !== fp.floorId) {
                const conflict = await findSeatByNumberOnFloor(
                  tx,
                  tenantId,
                  fp.floorId,
                  matchingUnplaced.seatNumber,
                  matchingUnplaced.id,
                );
                if (!conflict) {
                  await tx.seat.update({
                    where: { id: matchingUnplaced.id },
                    data: { floorId: fp.floorId },
                  });
                  matchingUnplaced.floorId = fp.floorId;
                }
              }
              await tx.floorPlanObject.update({
                where: { id: obj.id },
                data: {
                  seatId: matchingUnplaced.id,
                  name: String(matchingUnplaced.seatNumber),
                  metadata: { seatNumber: matchingUnplaced.seatNumber } as Prisma.InputJsonValue,
                },
              });
            }
          } else {
            report.removedCorruptObjects += 1;
            report.details.push(
              `Remove unrecoverable orphaned visual placement "${obj.name}" (${obj.id}) with missing seat reference.`,
            );
            if (!dryRun) {
              await tx.floorPlanObject.delete({ where: { id: obj.id } });
            }
          }
          continue;
        }

        // Floor mismatch between placed FloorPlanObject and Seat.floorId
        if (linkedSeat.floorId !== fp.floorId) {
          report.floorMismatchesFound += 1;
          const conflict = seats.find(
            (s) =>
              s.id !== linkedSeat.id &&
              s.floorId === fp.floorId &&
              s.seatNumber === linkedSeat.seatNumber,
          );
          if (conflict) {
            report.skippedConflicts.push(
              `Seat #${linkedSeat.seatNumber} (${linkedSeat.id}) is placed on floor ${fp.floorId} but collides with existing Seat ${conflict.id}. Manual review required (booked seats not renumbered).`,
            );
          } else {
            report.fixedFloorMismatches += 1;
            report.details.push(
              `Align Seat #${linkedSeat.seatNumber} (${linkedSeat.id}) floorId -> ${fp.floorId}.`,
            );
            if (!dryRun) {
              await tx.seat.update({
                where: { id: linkedSeat.id },
                data: { floorId: fp.floorId },
              });
            }
            linkedSeat.floorId = fp.floorId;
          }
        }
      }

      // 2. Reconnect unassigned-floor seats to primary floor if safe
      if (defaultFloor) {
        for (const seat of seats) {
          if (seat.floorId !== null) continue;
          report.unassignedFloorSeatsFound += 1;
          const conflict = seats.find(
            (s) =>
              s.id !== seat.id &&
              s.floorId === defaultFloor.id &&
              s.seatNumber === seat.seatNumber,
          );
          if (conflict) {
            report.skippedConflicts.push(
              `Unassigned Seat #${seat.seatNumber} (${seat.id}) conflicts with Seat #${conflict.seatNumber} on default floor "${defaultFloor.name}".`,
            );
            continue;
          }
          report.reassignedFloorSeats += 1;
          report.details.push(
            `Anchor unassigned Seat #${seat.seatNumber} (${seat.id}) to floor "${defaultFloor.name}".`,
          );
          if (!dryRun) {
            await tx.seat.update({
              where: { id: seat.id },
              data: { floorId: defaultFloor.id },
            });
          }
          seat.floorId = defaultFloor.id;
        }
      }

      // 3. Identify & restore missing seats onto their floor plans without creating duplicates
      const boxesByFloorPlan = new Map<string, Array<{ x: number; y: number; width: number; height: number }>>();
      const maxLayerByFloorPlan = new Map<string, number>();
      for (const obj of objects) {
        const list = boxesByFloorPlan.get(obj.floorPlanId) ?? [];
        list.push({ x: obj.x, y: obj.y, width: obj.width, height: obj.height });
        boxesByFloorPlan.set(obj.floorPlanId, list);
        maxLayerByFloorPlan.set(
          obj.floorPlanId,
          Math.max(maxLayerByFloorPlan.get(obj.floorPlanId) ?? 0, obj.layerIndex),
        );
      }

      for (const seat of seats) {
        if (placedSeatIds.has(seat.id)) continue;
        report.missingFromFloorPlanFound += 1;

        if (!restoreMissing) continue;

        const targetFloorId = seat.floorId ?? defaultFloor?.id ?? null;
        if (!targetFloorId) {
          report.skippedConflicts.push(
            `Seat #${seat.seatNumber} (${seat.id}) has no target floor for restoration.`,
          );
          continue;
        }

        let fp = floorPlanByFloorId.get(targetFloorId);
        if (!fp && !dryRun) {
          fp = await tx.floorPlan.create({
            data: { tenantId, floorId: targetFloorId },
          });
          floorPlanByFloorId.set(targetFloorId, fp);
        }
        if (!fp) {
          report.details.push(
            `Would create FloorPlan and restore missing Seat #${seat.seatNumber} (${seat.id}) onto floor ${targetFloorId}.`,
          );
          report.restoredMissingSeats += 1;
          continue;
        }

        const existingBoxes = boxesByFloorPlan.get(fp.id) ?? [];
        const savedPlacement = parseSavedSeatPlacement(seat.lastPlacement);
        const pos = findAvailableCanvasCoordinates(
          existingBoxes,
          {
            canvasWidth: fp.canvasWidth,
            canvasHeight: fp.canvasHeight,
            gridSize: fp.gridSize,
          },
          savedPlacement && savedPlacement.floorId === targetFloorId
            ? {
                x: savedPlacement.x,
                y: savedPlacement.y,
                width: savedPlacement.width,
                height: savedPlacement.height,
              }
            : undefined,
        );
        existingBoxes.push(pos);
        boxesByFloorPlan.set(fp.id, existingBoxes);

        const layerIndex = (maxLayerByFloorPlan.get(fp.id) ?? 0) + 1;
        maxLayerByFloorPlan.set(fp.id, layerIndex);

        report.restoredMissingSeats += 1;
        report.details.push(
          `Restore missing Seat #${seat.seatNumber} (${seat.id}) onto floor ${targetFloorId} at (${pos.x}, ${pos.y}).`,
        );

        if (!dryRun) {
          await tx.floorPlanObject.create({
            data: {
              tenantId,
              floorPlanId: fp.id,
              seatId: seat.id,
              type: 'BOOKABLE_SEAT',
              name: String(seat.seatNumber),
              x: pos.x,
              y: pos.y,
              width: pos.width,
              height: pos.height,
              rotation: savedPlacement?.rotation ?? 0,
              layerIndex,
              metadata: { seatNumber: seat.seatNumber } as Prisma.InputJsonValue,
            },
          });
        }
      }

      if (!dryRun) {
        await tx.auditLog.create({
          data: {
            tenantId,
            action: 'SEAT_FLOOR_SYNC_REPAIR',
            entityType: 'FloorPlan',
            metadata: {
              reconnectedObjects: report.reconnectedObjects,
              removedCorruptObjects: report.removedCorruptObjects,
              reassignedFloorSeats: report.reassignedFloorSeats,
              fixedFloorMismatches: report.fixedFloorMismatches,
              restoredMissingSeats: report.restoredMissingSeats,
            } as Prisma.InputJsonValue,
          },
        });
      }
    },
    { readOnly: dryRun, client: prisma },
  );

  return report;
}

export async function exportSeatRepairSnapshot(prisma: PrismaClient, tenantId?: string) {
  return withPlatformContext(async (tx) => {
    const where = tenantId ? { tenantId } : undefined;
    const [floors, floorPlans, floorPlanObjects, seats, bookings] = await Promise.all([
      tx.floor.findMany({ where }),
      tx.floorPlan.findMany({ where }),
      tx.floorPlanObject.findMany({ where }),
      tx.seat.findMany({ where }),
      tx.booking.findMany({ where }),
    ]);
    return {
      exportedAt: new Date().toISOString(),
      tenantFilter: tenantId ?? 'ALL',
      counts: {
        floors: floors.length,
        floorPlans: floorPlans.length,
        floorPlanObjects: floorPlanObjects.length,
        seats: seats.length,
        bookings: bookings.length,
      },
      floors,
      floorPlans,
      floorPlanObjects,
      seats,
      bookings,
    };
  }, prisma);
}
