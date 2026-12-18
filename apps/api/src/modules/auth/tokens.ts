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
  sessionScope?: 'PORTAL' | 'KIOSK_ENROLLMENT';
  kioskDeviceId?: string;
}

export interface KioskPinTicketClaims {
  purpose: 'kiosk_pin_grant' | 'kiosk_pin_window';
  tenantId: string;
  deviceId: string;
  sessionId?: string;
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
    ...(claims.sessionScope ? { sessionScope: claims.sessionScope } : {}),
    ...(claims.kioskDeviceId ? { kioskDeviceId: claims.kioskDeviceId } : {}),
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(claims.sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${env.JWT_ACCESS_TTL_SECONDS}s`)
    .sign(getSecretKey(env));
}

export async function signKioskPinTicket(
  claims: KioskPinTicketClaims,
  ttlSeconds: number,
  env: AppEnv,
): Promise<string> {
  return new SignJWT({
    purpose: claims.purpose,
    tenantId: claims.tenantId,
    deviceId: claims.deviceId,
    ...(claims.sessionId ? { sid: claims.sessionId } : {}),
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(ISSUER)
    .setAudience('librarypilot-kiosk-pin')
    .setIssuedAt()
    .setExpirationTime(`${Math.max(1, Math.floor(ttlSeconds))}s`)
    .sign(getSecretKey(env));
}

export async function verifyKioskPinTicket(
  token: string,
  expectedPurpose: KioskPinTicketClaims['purpose'],
  env: AppEnv,
): Promise<KioskPinTicketClaims> {
  const { payload } = await jwtVerify(token, getSecretKey(env), {
    issuer: ISSUER,
    audience: 'librarypilot-kiosk-pin',
  });
  if (
    payload.purpose !== expectedPurpose ||
    typeof payload.tenantId !== 'string' ||
    typeof payload.deviceId !== 'string'
  ) {
    throw new Error('Invalid kiosk PIN ticket claims');
  }
  return {
    purpose: expectedPurpose,
    tenantId: payload.tenantId,
    deviceId: payload.deviceId,
    sessionId: typeof payload.sid === 'string' ? payload.sid : undefined,
  };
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
    ...(payload.sessionScope === 'KIOSK_ENROLLMENT' ? { sessionScope: 'KIOSK_ENROLLMENT' as const } : {}),
    ...(typeof payload.kioskDeviceId === 'string' ? { kioskDeviceId: payload.kioskDeviceId } : {}),
  };
}
