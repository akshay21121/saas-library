import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import {
  MIXED_TENANT_TABLES,
  STRICT_TENANT_TABLES,
  assertTenantOwnership,
  withPlatformContext,
  withTenantContext,
} from '../db/tenantContext.js';
import { AppError } from '../utils/errors.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PRISMA_DIR = path.resolve(__dirname, '../../prisma');

function extractTenantTablesFromSchema(schemaText: string): {
  strict: string[];
  mixed: string[];
} {
  const modelBlocks = schemaText.split(/\nmodel\s+/).slice(1);
  const strict: string[] = [];
  const mixed: string[] = [];

  for (const block of modelBlocks) {
    const mapMatch = block.match(/@@map\("([^"]+)"\)/);
    if (!mapMatch?.[1]) continue;
    const tableName = mapMatch[1];
    if (tableName === 'tenants') continue;

    if (/^\s*tenantId\s+String\s+/m.test(block)) {
      strict.push(tableName);
    } else if (/^\s*tenantId\s+String\?\s+/m.test(block)) {
      mixed.push(tableName);
    }
  }

  return { strict: strict.sort(), mixed: mixed.sort() };
}

describe('Phase 2 schema & RLS coverage', () => {
  it('covers every tenant-scoped Prisma model in STRICT_TENANT_TABLES, MIXED_TENANT_TABLES, and RLS SQL', () => {
    const schemaText = fs.readFileSync(path.join(PRISMA_DIR, 'schema.prisma'), 'utf8');
    const migrationDirs = fs
      .readdirSync(path.join(PRISMA_DIR, 'migrations'), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    const rlsSql = migrationDirs
      .map((dir) => path.join(PRISMA_DIR, 'migrations', dir, 'migration.sql'))
      .filter((filePath) => fs.existsSync(filePath))
      .map((filePath) => fs.readFileSync(filePath, 'utf8'))
      .join('\n');

    const extracted = extractTenantTablesFromSchema(schemaText);

    expect([...STRICT_TENANT_TABLES].sort()).toEqual(extracted.strict);
    expect([...MIXED_TENANT_TABLES].sort()).toEqual(extracted.mixed);

    for (const table of [...extracted.strict, ...extracted.mixed]) {
      const hasQuotedRef =
        rlsSql.includes(`'${table}'`) || rlsSql.includes(`"${table}" ENABLE ROW LEVEL SECURITY`);
      expect(hasQuotedRef).toBe(true);
    }
    expect(rlsSql).toContain('ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY');
    expect(rlsSql).toContain('ALTER TABLE "tenants" FORCE ROW LEVEL SECURITY');

    expect(rlsSql).toContain('bookings_active_seat_shift_unique');
    expect(rlsSql).toContain('users_role_tenant_check');
  });
});

describe('tenantContext helpers', () => {
  it('rejects non-UUID tenant IDs before opening a transaction', async () => {
    const mockClient = { $transaction: vi.fn() } as unknown as PrismaClient;

    await expect(
      withTenantContext('not-a-uuid', async () => 'ok', { client: mockClient }),
    ).rejects.toThrow(AppError);

    expect(mockClient.$transaction).not.toHaveBeenCalled();
  });

  it('sets transaction-local RLS variables and READ ONLY mode when requested', async () => {
    const executeRaw = vi.fn().mockResolvedValue(1);
    const executeRawUnsafe = vi.fn().mockResolvedValue(0);
    const tx = {
      $executeRaw: executeRaw,
      $executeRawUnsafe: executeRawUnsafe,
    };
    const mockClient = {
      $transaction: vi.fn(async (cb: (clientTx: typeof tx) => Promise<unknown>) => cb(tx)),
    } as unknown as PrismaClient;

    const tenantId = '11111111-1111-4111-8111-111111111111';
    const result = await withTenantContext(tenantId, async () => 'inspected', {
      readOnly: true,
      client: mockClient,
    });

    expect(result).toBe('inspected');
    expect(executeRawUnsafe).toHaveBeenCalledWith('SET TRANSACTION READ ONLY');
    expect(executeRaw).toHaveBeenCalledTimes(1);
    const sqlStrings = executeRaw.mock.calls[0]?.[0] as TemplateStringsArray;
    expect(sqlStrings.join('?')).toContain("set_config('app.current_tenant_id'");
    expect(sqlStrings.join('?')).toContain("set_config('app.bypass_rls', 'off'");
  });

  it('sets bypass_rls=on inside withPlatformContext', async () => {
    const executeRaw = vi.fn().mockResolvedValue(1);
    const tx = { $executeRaw: executeRaw };
    const mockClient = {
      $transaction: vi.fn(async (cb: (clientTx: typeof tx) => Promise<unknown>) => cb(tx)),
    } as unknown as PrismaClient;

    const result = await withPlatformContext(async () => 'platform-ok', mockClient);
    expect(result).toBe('platform-ok');
    const sqlStrings = executeRaw.mock.calls[0]?.[0] as TemplateStringsArray;
    expect(sqlStrings.join('?')).toContain("set_config('app.bypass_rls', 'on'");
  });

  it('assertTenantOwnership enforces matching tenantId and 404/403 errors', () => {
    const t1 = '11111111-1111-4111-8111-111111111111';
    const t2 = '22222222-2222-4222-8222-222222222222';

    expect(assertTenantOwnership({ id: 's1', tenantId: t1 }, t1, 'Seat')).toEqual({
      id: 's1',
      tenantId: t1,
    });

    expect(() => assertTenantOwnership(null, t1, 'Seat')).toThrow(/not found/i);
    expect(() => assertTenantOwnership({ id: 's2', tenantId: t2 }, t1, 'Seat')).toThrow(
      /Cross-tenant access denied/i,
    );
  });
});
