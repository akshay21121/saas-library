import { z } from 'zod';
import { MAIN_SAAS_DOMAIN } from '@librarypilot/shared';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MAIN_SAAS_DOMAIN: z.string().trim().min(1).default(MAIN_SAAS_DOMAIN),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
  CORS_ALLOWED_ORIGINS: z
    .string()
    .default('http://localhost:5173,https://library.masterdesk.in'),
  DATABASE_URL: z.string().url().optional(),
  REDIS_URL: z.string().optional(),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid API environment configuration: ${details}`);
  }
  return parsed.data;
}
