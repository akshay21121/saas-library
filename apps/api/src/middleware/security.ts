import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { classifyHost } from '@librarypilot/shared';
import type { AppEnv } from '../config/env.js';

export function createSecurityMiddleware(env: AppEnv) {
  const staticOrigins = new Set(
    env.CORS_ALLOWED_ORIGINS.split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );

  const helmetMiddleware = helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  });

  const corsMiddleware = cors({
    credentials: true,
    origin(origin, callback) {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (staticOrigins.has(origin)) {
        callback(null, true);
        return;
      }
      try {
        const parsed = new URL(origin);
        const classification = classifyHost(parsed.host, env.MAIN_SAAS_DOMAIN);
        if (
          classification.kind === 'TENANT_SUBDOMAIN' ||
          classification.kind === 'SAAS_MAIN' ||
          classification.kind === 'CUSTOM_DOMAIN' ||
          (env.NODE_ENV !== 'production' && classification.kind === 'LOCAL_DEV')
        ) {
          callback(null, true);
          return;
        }
      } catch {
        // Fall through to rejection
      }
      callback(new Error(`Origin not allowed by CORS: ${origin}`));
    },
  });

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: env.NODE_ENV === 'test' ? 1000 : 120,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
  });

  return { helmetMiddleware, corsMiddleware, apiLimiter };
}
