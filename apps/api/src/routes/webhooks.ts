import { ERROR_CODES } from '@librarypilot/shared';
import { Router, type Request } from 'express';
import type { AppEnv } from '../config/env.js';
import type { WhatsappService } from '../modules/whatsapp/whatsapp.service.js';
import { AppError } from '../utils/errors.js';

export function createWebhooksRouter(
  env: AppEnv,
  whatsappService: WhatsappService,
): Router {
  const router = Router();

  router.get('/whatsapp', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (
      mode === 'subscribe' &&
      env.WHATSAPP_WEBHOOK_VERIFY_TOKEN &&
      token === env.WHATSAPP_WEBHOOK_VERIFY_TOKEN
    ) {
      res.status(200).send(String(challenge ?? ''));
      return;
    }

    throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Webhook verification failed');
  });

  router.post('/whatsapp', async (req: Request & { rawBody?: Buffer }, res) => {
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');
    const signature = req.header('x-hub-signature-256');

    if (!whatsappService.verifySignature(rawBody, signature)) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid webhook signature');
    }

    const result = await whatsappService.processWebhookPayload(req.body);
    res.json({ ok: true, ...result });
  });

  return router;
}
