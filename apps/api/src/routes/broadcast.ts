import type { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import {
  ERROR_CODES,
  broadcastAudienceSchema,
  listBroadcastsQuerySchema,
  saveBroadcastDraftSchema,
  sendBroadcastSchema,
} from '@librarypilot/shared';
import type { AppEnv } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import { resolveEffectiveTenant } from '../middleware/auth.js';
import { BroadcastService } from '../modules/broadcast/broadcast.service.js';
import type { WhatsappService } from '../modules/whatsapp/whatsapp.service.js';
import { AppError } from '../utils/errors.js';
import type { TenantFileStorage } from '../utils/uploads.js';

export function createBroadcastRouter(
  env: AppEnv,
  fileStorage: TenantFileStorage,
  prisma: PrismaClient = getPrismaClient(),
  whatsappService?: WhatsappService,
  batchDelayMs?: number,
): Router {
  const router = Router();
  const service = new BroadcastService(env, fileStorage, prisma, whatsappService, batchDelayMs);

  router.get('/broadcasts/workspace', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const data = await service.getWorkspace(tenantId, readOnly);
    res.json(data);
  });

  router.post('/broadcasts/preview', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const input = broadcastAudienceSchema.parse(req.body);
    const preview = await service.previewRecipients(tenantId, input, readOnly);
    res.json(preview);
  });

  router.get('/broadcasts', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const query = listBroadcastsQuerySchema.parse(req.query);
    const result = await service.listBroadcasts(tenantId, query, readOnly);
    res.json(result);
  });

  router.get('/broadcasts/:broadcastId', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const result = await service.getBroadcastById(tenantId, String(req.params.broadcastId), readOnly);
    res.json(result);
  });

  router.post('/broadcasts/drafts', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const forbiddenFields = [
      'whatsappMode',
      'whatsappReminderMode',
      'whatsappBroadcastAutoEnabled',
      'whatsappBroadcastTemplateApproved',
    ];
    if (
      req.body &&
      typeof req.body === 'object' &&
      forbiddenFields.some((f) => f in (req.body as Record<string, unknown>))
    ) {
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        'Only Super Admin can change WhatsApp mode or Automatic Broadcast authorization.',
      );
    }

    const input = saveBroadcastDraftSchema.parse(req.body);
    const result = await service.saveDraft(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json(result);
  });

  router.patch('/broadcasts/drafts/:draftId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = saveBroadcastDraftSchema.parse(req.body);
    const result = await service.saveDraft(
      tenantId,
      input,
      {
        userId: req.auth!.userId,
        role: req.auth!.role,
        ipAddress: req.ip,
      },
      String(req.params.draftId),
    );
    res.json(result);
  });

  router.delete('/broadcasts/drafts/:draftId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    await service.deleteDraft(tenantId, String(req.params.draftId), {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  });

  router.post('/broadcasts/send', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const forbiddenFields = [
      'whatsappMode',
      'whatsappReminderMode',
      'whatsappBroadcastAutoEnabled',
      'whatsappBroadcastTemplateApproved',
    ];
    if (
      req.body &&
      typeof req.body === 'object' &&
      forbiddenFields.some((f) => f in (req.body as Record<string, unknown>))
    ) {
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        'Only Super Admin can change WhatsApp mode or Automatic Broadcast authorization.',
      );
    }

    const input = sendBroadcastSchema.parse(req.body);
    const result = await service.confirmAndStartBroadcast(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(result.idempotent ? 200 : 201).json(result);
  });

  router.post('/broadcasts/:broadcastId/recipients/:recipientId/manual-opened', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const result = await service.markRecipientManuallyOpened(
      tenantId,
      String(req.params.broadcastId),
      String(req.params.recipientId),
      {
        userId: req.auth!.userId,
        role: req.auth!.role,
        ipAddress: req.ip,
      },
    );
    res.json(result);
  });

  router.post('/broadcasts/:broadcastId/retry', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const result = await service.retryFailedRecipients(tenantId, String(req.params.broadcastId), {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json(result);
  });

  router.post('/broadcasts/:broadcastId/cancel', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const result = await service.cancelBroadcast(tenantId, String(req.params.broadcastId), {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json(result);
  });

  return router;
}
