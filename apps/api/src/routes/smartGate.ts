import type { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import {
  createScannerDeviceSchema,
  enrollStudentFaceSchema,
  ownerVirtualTestVerifyFaceSchema,
  updateOwnerKioskPinSchema,
  updateScannerStatusSchema,
  updateSmartGateSettingsSchema,
} from '@librarypilot/shared';
import type { AppEnv } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import { resolveEffectiveTenant } from '../middleware/auth.js';
import type { FaceEmbeddingEngine } from '../modules/gate/faceEngine.service.js';
import { KioskOwnerAccessService } from '../modules/gate/kioskOwnerAccess.service.js';
import type { FacePadEngine } from '../modules/gate/padEngine.service.js';
import { SmartGateService } from '../modules/gate/smartGate.service.js';

export function createOwnerSmartGateRouter(
  env: AppEnv,
  prisma: PrismaClient = getPrismaClient(),
  customFaceEngine?: FaceEmbeddingEngine,
  customPadEngine?: FacePadEngine,
): Router {
  const router = Router();
  const service = new SmartGateService(env, prisma, customFaceEngine, customPadEngine);
  const kioskOwnerAccess = new KioskOwnerAccessService(env, prisma, service);

  router.get('/gate/workspace', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const data = await service.getWorkspace(tenantId, readOnly);
    res.json(data);
  });

  router.patch('/gate/settings', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = updateSmartGateSettingsSchema.parse(req.body);
    const result = await service.updateSettings(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json(result);
  });

  router.patch('/gate/kiosk-pin', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = updateOwnerKioskPinSchema.parse(req.body);
    const result = await kioskOwnerAccess.setKioskPin(tenantId, input.pin, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json(result);
  });

  router.post('/gate/students/:studentId/face-enroll', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = enrollStudentFaceSchema.parse(req.body);
    const result = await service.enrollStudentFace(
      tenantId,
      String(req.params.studentId),
      input,
      {
        userId: req.auth!.userId,
        role: req.auth!.role,
        ipAddress: req.ip,
      },
    );
    res.status(201).json(result);
  });

  router.post('/gate/students/:studentId/face-revoke', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const result = await service.revokeOrDeleteStudentFace(
      tenantId,
      String(req.params.studentId),
      'REVOKE',
      {
        userId: req.auth!.userId,
        role: req.auth!.role,
        ipAddress: req.ip,
      },
    );
    res.json(result);
  });

  router.delete('/gate/students/:studentId/face-profile', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const result = await service.revokeOrDeleteStudentFace(
      tenantId,
      String(req.params.studentId),
      'DELETE',
      {
        userId: req.auth!.userId,
        role: req.auth!.role,
        ipAddress: req.ip,
      },
    );
    res.json(result);
  });

  router.post('/gate/scanners', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = createScannerDeviceSchema.parse(req.body);
    const result = await service.createScannerDevice(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json(result);
  });

  router.post('/gate/scanners/:deviceId/pairing-code', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const result = await service.regenerateScannerPairingCode(
      tenantId,
      String(req.params.deviceId),
      {
        userId: req.auth!.userId,
        role: req.auth!.role,
        ipAddress: req.ip,
      },
    );
    res.json(result);
  });

  router.patch('/gate/scanners/:deviceId/status', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = updateScannerStatusSchema.parse(req.body);
    const result = await service.updateScannerStatus(
      tenantId,
      String(req.params.deviceId),
      input.isActive,
      {
        userId: req.auth!.userId,
        role: req.auth!.role,
        ipAddress: req.ip,
      },
    );
    res.json(result);
  });

  router.post('/gate/virtual-test/:deviceId/challenge', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const result = await service.issueLivenessChallenge(
      tenantId,
      String(req.params.deviceId),
    );
    res.json(result);
  });

  router.post('/gate/virtual-test/:deviceId/verify-face', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = ownerVirtualTestVerifyFaceSchema.parse(req.body);
    const result = await service.verifyFaceVirtualGate({
      tenantId,
      deviceId: String(req.params.deviceId),
      input,
      allowTimeSimulation: true,
    });
    res.json(result);
  });

  return router;
}
