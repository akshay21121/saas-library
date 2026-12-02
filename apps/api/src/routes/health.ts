import { Router } from 'express';
import { healthResponseSchema } from '@librarypilot/shared';
import type { AppEnv } from '../config/env.js';

export function createHealthRouter(env: AppEnv): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const payload = healthResponseSchema.parse({
      status: 'ok',
      service: '@librarypilot/api',
      timestamp: new Date().toISOString(),
      environment: env.NODE_ENV,
      hostContext: req.hostContext ?? {
        kind: 'LOCAL_DEV',
        host: 'localhost',
        slug: null,
      },
    });
    res.json(payload);
  });

  return router;
}
