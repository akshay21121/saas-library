import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { AppRole } from '@librarypilot/shared';
import type { AppEnv } from '../../config/env.js';

export interface AccessTokenClaims {
  sub: string;
  role: AppRole;
  tenantId: string | null;
  sid: string;
  inspectingTenantId?: string;
  readOnly?: boolean;
}

const ISSUER = 'librarypilot';
const AUDIENCE = 'librarypilot-api';

function getSecretKey(env: AppEnv): Uint8Array {
  return new TextEncoder().encode(env.resolvedJwtSecret);
}

export function generateOpaqueToken(byteLength = 48): string {
  return randomBytes(byteLength).toString('base64url');
}

export function sha256Hex(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

export async function signAccessToken(
  claims: AccessTokenClaims,
  env: AppEnv,
): Promise<string> {
  return new SignJWT({
    role: claims.role,
    tenantId: claims.tenantId,
    sid: claims.sid,
    ...(claims.inspectingTenantId ? { inspectingTenantId: claims.inspectingTenantId } : {}),
    ...(claims.readOnly ? { readOnly: true } : {}),
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(claims.sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${env.JWT_ACCESS_TTL_SECONDS}s`)
    .sign(getSecretKey(env));
}

export async function verifyAccessToken(
  token: string,
  env: AppEnv,
): Promise<AccessTokenClaims> {
  const { payload } = await jwtVerify(token, getSecretKey(env), {
    issuer: ISSUER,
    audience: AUDIENCE,
  });

  if (
    typeof payload.sub !== 'string' ||
    (payload.role !== 'SUPREME_ADMIN' && payload.role !== 'LIBRARY_OWNER') ||
    typeof payload.sid !== 'string'
  ) {
    throw new Error('Malformed access token claims');
  }

  return {
    sub: payload.sub,
    role: payload.role,
    tenantId: typeof payload.tenantId === 'string' ? payload.tenantId : null,
    sid: payload.sid,
    inspectingTenantId:
      typeof payload.inspectingTenantId === 'string' ? payload.inspectingTenantId : undefined,
    readOnly: payload.readOnly === true,
  };
}
