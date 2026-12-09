import type { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import multer from 'multer';
import {
  convertChairToSeatSchema,
  createFloorSchema,
  createSeatObjectSchema,
  ERROR_CODES,
  restoreMissingSeatsSchema,
  restoreSeatToFloorPlanSchema,
  saveFloorPlanSchema,
  updateFloorSchema,
} from '@librarypilot/shared';
import { getPrismaClient } from '../db/prisma.js';
import { resolveEffectiveTenant } from '../middleware/auth.js';
import { FloorPlanService } from '../modules/floorPlan/floorPlan.service.js';
import { AppError } from '../utils/errors.js';
import type { TenantFileStorage } from '../utils/uploads.js';

const floorBgUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

export function createFloorPlanRouter(
  prisma: PrismaClient = getPrismaClient(),
  fileStorage: TenantFileStorage,
): Router {
  const router = Router();
  const service = new FloorPlanService(fileStorage, prisma);

  // Floors CRUD
  router.get('/floors', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const floors = await service.listFloors(tenantId, readOnly);
    res.json({ floors });
  });

  router.post('/floors', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = createFloorSchema.parse(req.body);
    const floor = await service.createFloor(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json({ floor });
  });

  router.patch('/floors/:floorId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = updateFloorSchema.parse(req.body);
    const floor = await service.updateFloor(tenantId, req.params.floorId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ floor });
  });

  router.delete('/floors/:floorId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    await service.deleteFloor(tenantId, req.params.floorId, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  });

  // Floor Plan Workspace & Persistence
  router.get('/floor-plans/:floorId', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const workspace = await service.getFloorPlanWorkspace(tenantId, req.params.floorId, readOnly);
    res.json(workspace);
  });

  router.put('/floor-plans/:floorId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = saveFloorPlanSchema.parse(req.body);
    const result = await service.saveFloorPlan(tenantId, req.params.floorId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json(result);
  });

  router.post('/floor-plans/:floorId/publish', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const result = await service.publishFloorPlan(tenantId, req.params.floorId, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json(result);
  });

  router.post('/floor-plans/:floorId/seats', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = createSeatObjectSchema.parse({
      ...req.body,
      floorId: req.params.floorId,
    });
    const result = await service.createBookableSeatObject(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json(result);
  });

  router.post('/floor-plans/:floorId/convert-chair', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = convertChairToSeatSchema.parse(req.body);
    const result = await service.convertChairToSeat(tenantId, req.params.floorId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json(result);
  });

  router.post('/floor-plans/:floorId/seats/restore', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = restoreSeatToFloorPlanSchema.parse(req.body);
    const result = await service.restoreSeatToFloorPlan(tenantId, req.params.floorId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json(result);
  });

  router.post('/floor-plans/:floorId/restore-missing', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = restoreMissingSeatsSchema.parse(req.body ?? {});
    const result = await service.restoreMissingSeats(tenantId, req.params.floorId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json(result);
  });

  router.delete('/floor-plans/:floorId/seats/:seatId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const result = await service.removeSeatFromFloorPlan(
      tenantId,
      req.params.floorId,
      req.params.seatId,
      {
        userId: req.auth!.userId,
        role: req.auth!.role,
        ipAddress: req.ip,
      },
    );
    res.json(result);
  });

  router.post(
    '/floor-plans/:floorId/background',
    floorBgUpload.single('file'),
    async (req, res) => {
      const { tenantId } = resolveEffectiveTenant(req);
      if (!req.file) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Background image file is required');
      }
      const result = await service.uploadFloorBackground(
        tenantId,
        String(req.params.floorId),
        req.file.buffer,
        {
          userId: req.auth!.userId,
          role: req.auth!.role,
          ipAddress: req.ip,
        },
      );
      res.status(201).json(result);
    },
  );

  router.post('/floor-plans/upload-image', floorBgUpload.single('file'), async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    if (!req.file) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Image file is required');
    }
    const stored = await fileStorage.saveTenantImage({
      tenantId,
      category: 'gallery',
      buffer: req.file.buffer,
    });
    res.status(201).json({ asset: stored });
  });

  router.post('/floor-plans/init-default-shifts', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const shifts = await service.initDefaultShifts(tenantId, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json({ shifts });
  });

  return router;
}
