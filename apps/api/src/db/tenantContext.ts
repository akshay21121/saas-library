import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { ERROR_CODES } from '@librarypilot/shared';
import { AppError } from '../utils/errors.js';
import { getPrismaClient } from './prisma.js';

const uuidSchema = z.string().uuid('Invalid tenant identifier');

export const STRICT_TENANT_TABLES = [
  'branches',
  'subscriptions',
  'tenant_domains',
  'custom_domains',
  'library_settings',
  'floors',
  'floor_plans',
  'floor_plan_versions',
  'floor_plan_objects',
  'seats',
  'shifts',
  'bookings',
  'students',
  'admissions',
  'membership_renewals',
  'fee_structures',
  'invoices',
  'invoice_items',
  'payments',
  'receipts',
  'attendance',
  'expenses',
  'website_settings',
  'website_pages',
  'website_sections',
  'website_sliders',
  'website_offers',
  'website_faqs',
  'website_gallery',
  'website_testimonials',
  'website_announcements',
  'whatsapp_logs',
  'whatsapp_broadcasts',
  'whatsapp_broadcast_recipients',
  'biometric_devices',
  'student_biometric_identities',
  'student_face_profiles',
  'gate_liveness_challenges',
  'door_access_commands',
  'access_gate_events',
] as const;

export const MIXED_TENANT_TABLES = [
  'users',
  'login_otp_challenges',
  'email_logs',
  'notifications',
  'audit_logs',
] as const;

export interface TenantContextOptions {
  readOnly?: boolean;
  client?: PrismaClient;
}

/**
 * Executes database operations strictly scoped to `tenantId` via PostgreSQL
 * transaction-local RLS session variables (`app.current_tenant_id` and `app.bypass_rls = 'off'`).
 * When `readOnly` is true (e.g., Supreme Admin inspection), PostgreSQL enforces
 * `SET TRANSACTION READ ONLY` so any attempted mutation fails at the database engine level.
 */
export async function withTenantContext<T>(
  tenantId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options: TenantContextOptions = {},
): Promise<T> {
  const parsedTenantId = uuidSchema.safeParse(tenantId);
  if (!parsedTenantId.success) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid tenant ID format');
  }

  const client = options.client ?? getPrismaClient();

  return client.$transaction(async (tx) => {
    if (options.readOnly) {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    }

    await tx.$executeRaw`
      SELECT
        set_config('app.current_tenant_id', ${parsedTenantId.data}, true),
        set_config('app.bypass_rls', 'off', true)
    `;

    return fn(tx);
  });
}

/**
 * Executes platform-level operations (Supreme Admin management, public hostname lookup,
 * auth login lookup) with transaction-local `app.bypass_rls = 'on'`.
 * Must NEVER be called directly from unauthenticated or tenant-scoped mutation routes
 * without explicit authorization checks.
 */
export async function withPlatformContext<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  client: PrismaClient = getPrismaClient(),
): Promise<T> {
  return client.$transaction(async (tx) => {
    await tx.$executeRaw`
      SELECT
        set_config('app.current_tenant_id', '', true),
        set_config('app.bypass_rls', 'on', true)
    `;

    return fn(tx);
  });
}

/**
 * Defense-in-depth application guard verifying a fetched record belongs to `expectedTenantId`.
 */
export function assertTenantOwnership<T extends { tenantId: string | null | undefined }>(
  record: T | null | undefined,
  expectedTenantId: string,
  entityName = 'Resource',
): T {
  if (!record) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, `${entityName} not found`);
  }
  if (record.tenantId !== expectedTenantId) {
    throw new AppError(
      403,
      ERROR_CODES.FORBIDDEN,
      `Cross-tenant access denied for ${entityName}`,
    );
  }
  return record;
}
