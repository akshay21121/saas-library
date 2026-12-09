import type { Prisma } from '@prisma/client';
import { ERROR_CODES } from '@librarypilot/shared';
import { AppError } from '../../utils/errors.js';

export interface SavedSeatPlacement {
  floorId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  layerIndex?: number;
}

export interface CanvasBounds {
  canvasWidth: number;
  canvasHeight: number;
  gridSize: number;
}

export interface CanvasBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Acquires a PostgreSQL transaction-scoped advisory lock per (tenantId, floorId)
 * so concurrent seat creations never pick the same seat number before insert.
 */
export async function acquireSeatNumberLock(
  tx: Prisma.TransactionClient,
  tenantId: string,
  floorId: string | null,
): Promise<void> {
  if (typeof tx.$executeRaw !== 'function') return;
  const lockKey = `seat_num:${tenantId}:${floorId ?? 'unassigned'}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
}

/**
 * Resolves a seat's floor: validates an explicit floorId, or selects the tenant's
 * primary floor (level/sortOrder asc) when floorId is omitted so every seat stays anchored.
 */
export async function resolveFloorIdForSeat(
  tx: Prisma.TransactionClient,
  tenantId: string,
  requestedFloorId?: string | null,
): Promise<string | null> {
  if (requestedFloorId) {
    const floor = await tx.floor.findFirst({
      where: { id: requestedFloorId, tenantId },
      select: { id: true },
    });
    if (!floor) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Floor not found');
    }
    return floor.id;
  }

  const defaultFloor = await tx.floor.findFirst({
    where: { tenantId },
    orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: { id: true },
  });
  return defaultFloor?.id ?? null;
}

/**
 * Checks whether a seat number is already taken on the target floor (within the same tenant).
 */
export async function findSeatByNumberOnFloor(
  tx: Prisma.TransactionClient,
  tenantId: string,
  floorId: string | null,
  seatNumber: number,
  excludeSeatId?: string,
) {
  return tx.seat.findFirst({
    where: {
      tenantId,
      floorId,
      seatNumber,
      ...(excludeSeatId ? { id: { not: excludeSeatId } } : {}),
    },
  });
}

/**
 * Finds the lowest unused positive integer seat number on a given floor.
 * Includes ALL existing seats (active, inactive, placed, or missing from floor plan)
 * so genuinely new seats fill gaps without overwriting or duplicating unplaced seats.
 */
export async function getLowestAvailableSeatNumber(
  tx: Prisma.TransactionClient,
  tenantId: string,
  floorId: string | null,
): Promise<number> {
  const existing = await tx.seat.findMany({
    where: { tenantId, floorId },
    select: { seatNumber: true },
    orderBy: { seatNumber: 'asc' },
  });

  const used = new Set(existing.map((s) => s.seatNumber));
  let candidate = 1;
  while (used.has(candidate)) {
    candidate += 1;
  }
  return candidate;
}

/**
 * Allocates `count` available seat numbers on the target floor starting from `startFrom`
 * (default 1), skipping numbers already in use so existing gaps are reused safely.
 */
export async function getNextAvailableSeatNumbers(
  tx: Prisma.TransactionClient,
  tenantId: string,
  floorId: string | null,
  count: number,
  startFrom = 1,
): Promise<number[]> {
  const existing = await tx.seat.findMany({
    where: { tenantId, floorId },
    select: { seatNumber: true },
    orderBy: { seatNumber: 'asc' },
  });

  const used = new Set(existing.map((s) => s.seatNumber));
  const result: number[] = [];
  let candidate = Math.max(1, startFrom);
  while (result.length < count) {
    if (!used.has(candidate)) {
      result.push(candidate);
      used.add(candidate);
    }
    candidate += 1;
  }
  return result;
}

export function parseSavedSeatPlacement(raw: unknown): SavedSeatPlacement | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (
    typeof rec.floorId !== 'string' ||
    typeof rec.x !== 'number' ||
    !Number.isFinite(rec.x) ||
    typeof rec.y !== 'number' ||
    !Number.isFinite(rec.y)
  ) {
    return null;
  }
  return {
    floorId: rec.floorId,
    x: rec.x,
    y: rec.y,
    width: typeof rec.width === 'number' && Number.isFinite(rec.width) ? rec.width : 76,
    height: typeof rec.height === 'number' && Number.isFinite(rec.height) ? rec.height : 64,
    rotation: typeof rec.rotation === 'number' && Number.isFinite(rec.rotation) ? rec.rotation : 0,
    ...(typeof rec.layerIndex === 'number' && Number.isFinite(rec.layerIndex)
      ? { layerIndex: rec.layerIndex }
      : {}),
  };
}

function boxesOverlap(a: CanvasBox, b: CanvasBox, padding = 8): boolean {
  return (
    a.x < b.x + b.width + padding &&
    a.x + a.width + padding > b.x &&
    a.y < b.y + b.height + padding &&
    a.y + a.height + padding > b.y
  );
}

/**
 * Finds non-overlapping grid coordinates for placing or restoring a seat onto a canvas.
 */
export function findAvailableCanvasCoordinates(
  existingBoxes: CanvasBox[],
  bounds: CanvasBounds,
  preferred?: { x: number; y: number; width?: number; height?: number },
): { x: number; y: number; width: number; height: number } {
  const width = preferred?.width ?? 76;
  const height = preferred?.height ?? 64;
  const grid = Math.max(10, bounds.gridSize || 20);

  if (preferred) {
    const prefBox: CanvasBox = { x: preferred.x, y: preferred.y, width, height };
    if (!existingBoxes.some((b) => boxesOverlap(prefBox, b, 4))) {
      return prefBox;
    }
  }

  const snap = (val: number) => Math.round(val / grid) * grid;
  const stepX = snap(width + 24) || width + 20;
  const stepY = snap(height + 24) || height + 20;
  const maxX = Math.max(width + 40, bounds.canvasWidth - width - 20);
  const maxY = Math.max(height + 40, bounds.canvasHeight - height - 20);

  for (let y = 40; y <= maxY; y += stepY) {
    for (let x = 40; x <= maxX; x += stepX) {
      const candidate: CanvasBox = { x, y, width, height };
      if (!existingBoxes.some((b) => boxesOverlap(candidate, b, 8))) {
        return candidate;
      }
    }
  }

  // Fallback cascaded coordinate if canvas grid is dense
  const offset = (existingBoxes.length % 12) * 20;
  return { x: 60 + offset, y: 60 + offset, width, height };
}

export function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === 'P2002'
  );
}
