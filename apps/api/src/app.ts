import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import { loadEnv, type AppEnv } from './config/env.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createHostResolverMiddleware } from './middleware/hostResolver.js';
import { createSecurityMiddleware } from './middleware/security.js';
import { createHealthRouter } from './routes/health.js';

export function createApp(customEnv?: AppEnv): Express {
  const env = customEnv ?? loadEnv();
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY_HOPS);

  const { helmetMiddleware, corsMiddleware, apiLimiter } = createSecurityMiddleware(env);
  app.use(helmetMiddleware);
  app.use(corsMiddleware);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use('/api', apiLimiter);
  app.use(createHostResolverMiddleware(env.MAIN_SAAS_DOMAIN));

  app.use('/api/v1/health', createHealthRouter(env));

  app.use(notFoundHandler);
  app.use(createErrorHandler(env.NODE_ENV === 'production'));

  return app;
}
