import type { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import {
  confirmBiometricEntrySchema,
  createBiometricDeviceSchema,
  listBiometricLogsQuerySchema,
  mapStudentBiometricSchema,
  updateBiometricDeviceSchema,
  updateBiometricSettingsSchema,
  virtualBiometricScanSchema,
} from '@librarypilot/shared';
import type { AppEnv } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import { resolveEffectiveTenant } from '../middleware/auth.js';
import { BiometricAccessService } from '../modules/biometric/biometric.service.js';

export function createOwnerBiometricRouter(
  env: AppEnv,
  prisma: PrismaClient = getPrismaClient(),
): Router {
  const router = Router();
  const service = new BiometricAccessService(env, prisma);

  router.get('/biometric/workspace', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const data = await service.getWorkspace(tenantId, readOnly);
    res.json(data);
  });

  router.patch('/biometric/settings', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = updateBiometricSettingsSchema.parse(req.body);
    const settings = await service.updateSettings(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ settings });
  });

  router.post('/biometric/devices', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = createBiometricDeviceSchema.parse(req.body);
    const result = await service.createDevice(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json(result);
  });

  router.patch('/biometric/devices/:deviceId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = updateBiometricDeviceSchema.parse(req.body);
    const result = await service.updateDevice(
      tenantId,
      String(req.params.deviceId),
      input,
      {
        userId: req.auth!.userId,
        role: req.auth!.role,
        ipAddress: req.ip,
      },
    );
    res.json(result);
  });

  router.post('/biometric/identities', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = mapStudentBiometricSchema.parse(req.body);
    const result = await service.mapStudentIdentity(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json(result);
  });

  router.delete('/biometric/identities/:identityId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    await service.deleteIdentity(tenantId, String(req.params.identityId), {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  });

  router.get('/biometric/logs', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const query = listBiometricLogsQuerySchema.parse(req.query);
    const result = await service.listLogs(tenantId, query, readOnly);
    res.json(result);
  });

  router.post('/biometric/virtual-test/scan', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = virtualBiometricScanSchema.parse(req.body);
    const result = await service.evaluateAndProcessScan({
      tenantId,
      deviceId: input.deviceId,
      deviceUserId: input.deviceUserId,
      simulatedDate: input.simulatedDate,
      simulatedTime: input.simulatedTime,
      isSimulated: true,
      scanIdempotencyKey: input.scanIdempotencyKey,
    });
    res.json(result);
  });

  router.post('/biometric/virtual-test/confirm-entry', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = confirmBiometricEntrySchema.parse(req.body);
    const result = await service.confirmEntry({
      tenantId,
      commandId: input.commandId,
      outcome: input.outcome,
      isSimulated: true,
      actor: {
        userId: req.auth!.userId,
        role: req.auth!.role,
        ipAddress: req.ip,
      },
    });
    res.json(result);
  });

  return router;
}
