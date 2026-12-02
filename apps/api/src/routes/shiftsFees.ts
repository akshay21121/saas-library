import type { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import {
  createFeeStructureSchema,
  createShiftSchema,
  updateFeeStructureSchema,
  updateShiftSchema,
} from '@librarypilot/shared';
import { getPrismaClient } from '../db/prisma.js';
import { resolveEffectiveTenant } from '../middleware/auth.js';
import { ShiftsFeesService } from '../modules/shiftsFees/shiftsFees.service.js';

export function createShiftsFeesRouter(
  prisma: PrismaClient = getPrismaClient(),
): Router {
  const router = Router();
  const service = new ShiftsFeesService(prisma);

  router.get('/shifts', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const result = await service.listShifts(tenantId, readOnly);
    res.json(result);
  });

  router.post('/shifts', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = createShiftSchema.parse(req.body);
    const shift = await service.createShift(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json({ shift });
  });

  router.patch('/shifts/:shiftId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = updateShiftSchema.parse(req.body);
    const shift = await service.updateShift(tenantId, req.params.shiftId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ shift });
  });

  router.delete('/shifts/:shiftId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    await service.deleteShift(tenantId, req.params.shiftId, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  });

  router.get('/fees', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const result = await service.listFeeStructures(tenantId, readOnly);
    res.json(result);
  });

  router.post('/fees', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = createFeeStructureSchema.parse(req.body);
    const feeStructure = await service.createFeeStructure(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json({ feeStructure });
  });

  router.patch('/fees/:feeId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = updateFeeStructureSchema.parse(req.body);
    const feeStructure = await service.updateFeeStructure(
      tenantId,
      req.params.feeId,
      input,
      {
        userId: req.auth!.userId,
        role: req.auth!.role,
        ipAddress: req.ip,
      },
    );
    res.json({ feeStructure });
  });

  router.delete('/fees/:feeId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    await service.deleteFeeStructure(tenantId, req.params.feeId, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  });

  return router;
}
