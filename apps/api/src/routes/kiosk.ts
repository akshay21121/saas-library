import type { PrismaClient } from '@prisma/client';
import { Router, type Request } from 'express';
import rateLimit from 'express-rate-limit';
import { ERROR_CODES, kioskVerifyFaceSchema, pairKioskDeviceSchema } from '@librarypilot/shared';
import type { AppEnv } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import type { FaceEmbeddingEngine } from '../modules/gate/faceEngine.service.js';
import type { FacePadEngine } from '../modules/gate/padEngine.service.js';
import { SmartGateService } from '../modules/gate/smartGate.service.js';

export function createKioskRouter(
  env: AppEnv,
  prisma: PrismaClient = getPrismaClient(),
  customFaceEngine?: FaceEmbeddingEngine,
  customPadEngine?: FacePadEngine,
): Router {
  const router = Router();
  const service = new SmartGateService(env, prisma, customFaceEngine, customPadEngine);

  // Strict brute-force limiter specifically protecting 6-character kiosk pairing endpoint
  const pairLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: env.SMART_GATE_PAIRING_LIMIT_PER_10M,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      code: ERROR_CODES.RATE_LIMITED,
      message: 'Too many pairing attempts from this IP. Wait 10 minutes and generate a new pairing code.',
    },
  });

  const authKiosk = async (req: Request) => {
    const authHeader = req.header('authorization');
    const rawToken =
      req.header('x-kiosk-token') ??
      (authHeader?.startsWith('Kiosk ') ? authHeader.slice('Kiosk '.length).trim() : undefined);
    return service.authenticateKiosk(rawToken);
  };

  router.post('/pair', pairLimiter, async (req, res) => {
    const input = pairKioskDeviceSchema.parse(req.body);
    const result = await service.pairKioskDevice(input);
    res.json(result);
  });

  router.post('/heartbeat', async (req, res) => {
    const kiosk = await authKiosk(req);
    const result = await service.recordHeartbeat(kiosk);
    res.json(result);
  });

  router.post('/challenge', async (req, res) => {
    const kiosk = await authKiosk(req);
    const result = await service.issueLivenessChallenge(kiosk.tenantId, kiosk.deviceId);
    res.json(result);
  });

  router.post('/verify-face', async (req, res) => {
    const kiosk = await authKiosk(req);
    // Live kiosk endpoint strictly rejects simulatedDate/simulatedTime & sets allowTimeSimulation: false
    const input = kioskVerifyFaceSchema.parse(req.body);
    const result = await service.verifyFaceVirtualGate({
      tenantId: kiosk.tenantId,
      deviceId: kiosk.deviceId,
      input,
      allowTimeSimulation: false,
    });
    res.json(result);
  });

  return router;
}
