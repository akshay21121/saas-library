import type { PrismaClient } from '@prisma/client';
import { Router, type Request } from 'express';
import {
  confirmBiometricEntrySchema,
  gatewayBiometricScanSchema,
} from '@librarypilot/shared';
import type { AppEnv } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import { BiometricAccessService } from '../modules/biometric/biometric.service.js';

export function createBiometricGatewayRouter(
  env: AppEnv,
  prisma: PrismaClient = getPrismaClient(),
): Router {
  const router = Router();
  const service = new BiometricAccessService(env, prisma);

  const authGateway = async (req: Request & { rawBody?: Buffer }) => {
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');
    const authHeader = req.header('authorization');
    const apiKey =
      req.header('x-biometric-key') ??
      (authHeader?.startsWith('Device ') ? authHeader.slice('Device '.length).trim() : undefined);

    return service.authenticateGateway({
      apiKey,
      timestampHeader: req.header('x-biometric-timestamp'),
      signatureHeader: req.header('x-biometric-signature'),
      rawBody,
    });
  };

  router.post('/scan', async (req: Request & { rawBody?: Buffer }, res) => {
    const gw = await authGateway(req);
    const input = gatewayBiometricScanSchema.parse(req.body);
    const result = await service.evaluateAndProcessScan({
      tenantId: gw.tenantId,
      deviceId: gw.deviceId,
      deviceUserId: input.deviceUserId,
      isSimulated: gw.mode === 'VIRTUAL_POC',
      scanIdempotencyKey: input.scanIdempotencyKey,
    });
    res.json(result);
  });

  router.post('/confirm-entry', async (req: Request & { rawBody?: Buffer }, res) => {
    const gw = await authGateway(req);
    const input = confirmBiometricEntrySchema.parse(req.body);
    const result = await service.confirmEntry({
      tenantId: gw.tenantId,
      commandId: input.commandId,
      outcome: input.outcome,
      deviceId: gw.deviceId,
      isSimulated: input.isSimulated ?? gw.mode === 'VIRTUAL_POC',
    });
    res.json(result);
  });

  return router;
}
