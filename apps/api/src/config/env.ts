import { z } from 'zod';
import { MAIN_SAAS_DOMAIN } from '@librarypilot/shared';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    MAIN_SAAS_DOMAIN: z.string().trim().min(1).default(MAIN_SAAS_DOMAIN),
    APP_BASE_URL: z.string().url().default('http://localhost:5173'),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
    CORS_ALLOWED_ORIGINS: z
      .string()
      .default('http://localhost:5173,https://library.masterdesk.in'),
    DATABASE_URL: z.string().url().optional(),
    REDIS_URL: z.string().optional(),
    JWT_ACCESS_SECRET: z
      .string()
      .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters')
      .optional(),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    ACCOUNT_TOKEN_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(48),
    SMTP_HOST: z.string().trim().optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_SECURE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    SMTP_USER: z.string().trim().optional(),
    SMTP_PASS: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    SMTP_FROM_NAME: z.string().trim().default('LibraryPilot'),
    SMTP_FROM_EMAIL: z.string().email().default('noreply@library.masterdesk.in'),
    SUPPORT_EMAIL: z.string().email().default('support@library.masterdesk.in'),
    UPLOAD_DIR: z.string().trim().min(1).default('./uploads'),
    WHATSAPP_ACCESS_TOKEN: z.string().trim().optional(),
    WHATSAPP_APP_SECRET: z.string().trim().optional(),
    WHATSAPP_WEBHOOK_VERIFY_TOKEN: z.string().trim().optional(),
    SMART_GATE_ENCRYPTION_KEY: z
      .string()
      .min(32, 'SMART_GATE_ENCRYPTION_KEY must be at least 32 characters')
      .optional(),
    SMART_GATE_PREVIOUS_ENCRYPTION_KEYS: z.string().optional(),
    SMART_GATE_PAIRING_LIMIT_PER_10M: z.coerce.number().int().min(1).max(200).default(10),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production' && !data.JWT_ACCESS_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_ACCESS_SECRET'],
        message: 'JWT_ACCESS_SECRET is required in production',
      });
    }
  });

export type AppEnv = z.infer<typeof envSchema> & {
  resolvedJwtSecret: string;
  resolvedSmartGateEncryptionKey: string;
  smartGateUsingDedicatedKey: boolean;
  smartGatePreviousEncryptionKeys: string[];
  resolvedSmtpPassword: string | undefined;
};

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid API environment configuration: ${details}`);
  }
  const resolvedJwtSecret =
    parsed.data.JWT_ACCESS_SECRET ??
    'dev-only-insecure-secret-change-in-production-librarypilot';
  const prevKeys = (parsed.data.SMART_GATE_PREVIOUS_ENCRYPTION_KEYS ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter((k) => k.length >= 16);

  return {
    ...parsed.data,
    resolvedJwtSecret,
    resolvedSmartGateEncryptionKey: parsed.data.SMART_GATE_ENCRYPTION_KEY ?? resolvedJwtSecret,
    smartGateUsingDedicatedKey: Boolean(parsed.data.SMART_GATE_ENCRYPTION_KEY),
    smartGatePreviousEncryptionKeys: prevKeys,
    resolvedSmtpPassword: parsed.data.SMTP_PASSWORD ?? parsed.data.SMTP_PASS,
  };
}
