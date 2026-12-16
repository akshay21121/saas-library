import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  ERROR_CODES,
  evaluateBiometricShiftWindow,
  type AppRole,
  type ConfirmBiometricEntryInput,
  type CreateBiometricDeviceInput,
  type GatewayBiometricScanInput,
  type ListBiometricLogsQuery,
  type MapStudentBiometricInput,
  type ShiftWindowCandidate,
  type UpdateBiometricDeviceInput,
  type UpdateBiometricSettingsInput,
  type VirtualBiometricScanInput,
} from '@librarypilot/shared';
import type { AppEnv } from '../../config/env.js';
import { getPrismaClient } from '../../db/prisma.js';
import { withPlatformContext, withTenantContext } from '../../db/tenantContext.js';
import { AppError } from '../../utils/errors.js';
import { getZonedDateTimeParts } from '../whatsapp/whatsappScheduler.service.js';

export interface BiometricActor {
  userId: string;
  role: AppRole;
  ipAddress?: string;
}

export interface AuthenticatedGatewayContext {
  deviceId: string;
  tenantId: string;
  deviceCode: string;
  deviceName: string;
  mode: string;
  requireEntryConfirmation: boolean;
}

function sha256Hex(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

function deriveCipherKey(secret: string): Buffer {
  return createHash('sha256').update(`biometric-gateway:${secret}`, 'utf8').digest();
}

function encryptSecret(plaintext: string, appSecret: string): string {
  const iv = randomBytes(12);
  const key = deriveCipherKey(appSecret);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptSecret(payload: string, appSecret: string): string {
  const [ivHex, tagHex, dataHex] = payload.split(':');
  if (!ivHex || !tagHex || !dataHex) {
    throw new Error('Invalid encrypted secret format');
  }
  const key = deriveCipherKey(appSecret);
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]).toString('utf8');
}

function isBookingCurrentlyActive(booking: {
  status: string;
  reservedUntil: Date | null;
}): boolean {
  if (booking.status === 'BOOKED') return true;
  if (booking.status === 'RESERVED') {
    if (!booking.reservedUntil) return true;
    return booking.reservedUntil > new Date();
  }
  return false;
}

function formatDateOnly(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function parseUtcDateOnly(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`);
}

function buildEffectiveTimestamp(
  localDateIso: string,
  localTimeHhMm: string,
  fallbackNow: Date,
  isSimulatedOverride: boolean,
): Date {
  if (!isSimulatedOverride) return fallbackNow;
  const parsed = new Date(`${localDateIso}T${localTimeHhMm}:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? fallbackNow : parsed;
}

export class BiometricAccessService {
  constructor(
    private readonly env: AppEnv,
    private readonly prisma: PrismaClient = getPrismaClient(),
  ) {}

  async getWorkspace(tenantId: string, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const [setting, devices, identities, students, bookings, events, pendingCommands] =
          await Promise.all([
            tx.librarySetting.findFirst({
              where: { tenantId },
              select: {
                timezone: true,
                biometricAccessEnabled: true,
                biometricEarlyEntryMinutes: true,
                biometricEntryCutoffMode: true,
                biometricEntryCutoffMinutes: true,
                biometricDuplicateCooldownSeconds: true,
              },
            }),
            tx.biometricDevice.findMany({
              where: { tenantId },
              orderBy: { createdAt: 'desc' },
              select: {
                id: true,
                tenantId: true,
                name: true,
                deviceCode: true,
                mode: true,
                direction: true,
                apiKeyPrefix: true,
                requireEntryConfirmation: true,
                isActive: true,
                lastHeartbeatAt: true,
                createdAt: true,
              },
            }),
            tx.studentBiometricIdentity.findMany({
              where: { tenantId },
              orderBy: { createdAt: 'desc' },
              include: {
                student: {
                  select: { id: true, fullName: true, mobile: true, isActive: true },
                },
                device: {
                  select: { id: true, name: true, deviceCode: true },
                },
              },
            }),
            tx.student.findMany({
              where: { tenantId },
              orderBy: { fullName: 'asc' },
              select: { id: true, fullName: true, mobile: true, isActive: true },
            }),
            tx.booking.findMany({
              where: { tenantId, status: { in: ['BOOKED', 'RESERVED'] } },
              include: {
                shift: { select: { id: true, name: true, shortLabel: true, startTime: true, endTime: true } },
                seat: { select: { seatNumber: true } },
              },
            }),
            tx.accessGateEvent.findMany({
              where: { tenantId },
              orderBy: { createdAt: 'desc' },
              take: 50,
              include: {
                student: { select: { id: true, fullName: true, mobile: true } },
                device: { select: { id: true, name: true, deviceCode: true } },
              },
            }),
            tx.doorAccessCommand.findMany({
              where: { tenantId, status: 'ISSUED' },
              orderBy: { createdAt: 'desc' },
              take: 10,
              include: {
                student: { select: { id: true, fullName: true } },
                device: { select: { id: true, name: true, deviceCode: true } },
              },
            }),
          ]);

        const bookingsByStudent = new Map<
          string,
          Array<{
            shiftId: string;
            shiftName: string;
            shiftShortLabel: string;
            startTime: string;
            endTime: string;
            seatNumber: number | null;
          }>
        >();
        for (const b of bookings) {
          if (!isBookingCurrentlyActive(b) || !b.shift) continue;
          const list = bookingsByStudent.get(b.studentId) ?? [];
          list.push({
            shiftId: b.shift.id,
            shiftName: b.shift.name,
            shiftShortLabel: b.shift.shortLabel,
            startTime: b.shift.startTime,
            endTime: b.shift.endTime,
            seatNumber: b.seat?.seatNumber ?? null,
          });
          bookingsByStudent.set(b.studentId, list);
        }

        return {
          settings: {
            timezone: setting?.timezone ?? 'Asia/Kolkata',
            biometricAccessEnabled: setting?.biometricAccessEnabled ?? false,
            biometricEarlyEntryMinutes: setting?.biometricEarlyEntryMinutes ?? 15,
            biometricEntryCutoffMode:
              (setting?.biometricEntryCutoffMode as 'SHIFT_END' | 'MINUTES_AFTER_START') ??
              'SHIFT_END',
            biometricEntryCutoffMinutes: setting?.biometricEntryCutoffMinutes ?? null,
            biometricDuplicateCooldownSeconds:
              setting?.biometricDuplicateCooldownSeconds ?? 60,
          },
          devices,
          identities: identities.map((ident) => ({
            id: ident.id,
            studentId: ident.studentId,
            deviceId: ident.deviceId,
            deviceUserId: ident.deviceUserId,
            fingerLabel: ident.fingerLabel,
            isActive: ident.isActive,
            createdAt: ident.createdAt,
            student: ident.student,
            device: ident.device,
            activeShifts: bookingsByStudent.get(ident.studentId) ?? [],
          })),
          students: students.map((st) => ({
            ...st,
            activeShifts: bookingsByStudent.get(st.id) ?? [],
          })),
          logs: events,
          pendingCommands,
          emergencyExitNote:
            'Hardware Safety Requirement: Emergency exit / Push-to-Exit button must cut lock power directly in hardware and must NEVER depend on software or membership checks.',
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async updateSettings(
    tenantId: string,
    input: UpdateBiometricSettingsInput,
    actor: BiometricActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const setting = await tx.librarySetting.findFirst({ where: { tenantId } });
        if (!setting) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Library settings not found');
        }

        const updated = await tx.librarySetting.update({
          where: { id: setting.id },
          data: {
            biometricAccessEnabled: input.biometricAccessEnabled,
            biometricEarlyEntryMinutes: input.biometricEarlyEntryMinutes,
            biometricEntryCutoffMode: input.biometricEntryCutoffMode,
            biometricEntryCutoffMinutes:
              input.biometricEntryCutoffMode === 'MINUTES_AFTER_START'
                ? (input.biometricEntryCutoffMinutes ?? 30)
                : null,
            biometricDuplicateCooldownSeconds: input.biometricDuplicateCooldownSeconds,
          },
          select: {
            timezone: true,
            biometricAccessEnabled: true,
            biometricEarlyEntryMinutes: true,
            biometricEntryCutoffMode: true,
            biometricEntryCutoffMinutes: true,
            biometricDuplicateCooldownSeconds: true,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'BIOMETRIC_SETTINGS_UPDATED',
            entityType: 'LibrarySetting',
            entityId: setting.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              biometricAccessEnabled: updated.biometricAccessEnabled,
              biometricEarlyEntryMinutes: updated.biometricEarlyEntryMinutes,
              biometricEntryCutoffMode: updated.biometricEntryCutoffMode,
              biometricDuplicateCooldownSeconds: updated.biometricDuplicateCooldownSeconds,
            } as Prisma.InputJsonValue,
          },
        });

        return updated;
      },
      { client: this.prisma },
    );
  }

  async createDevice(
    tenantId: string,
    input: CreateBiometricDeviceInput,
    actor: BiometricActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.biometricDevice.findFirst({
          where: { tenantId, deviceCode: input.deviceCode },
          select: { id: true },
        });
        if (existing) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            `Device code "${input.deviceCode}" is already registered for this library.`,
          );
        }

        const rawApiKey = `lp_bio_${randomBytes(18).toString('hex')}`;
        const rawHmacSecret = randomBytes(24).toString('hex');
        const apiKeyHash = sha256Hex(rawApiKey);
        const hmacSecretEnc = encryptSecret(rawHmacSecret, this.env.resolvedJwtSecret);

        const device = await tx.biometricDevice.create({
          data: {
            tenantId,
            name: input.name,
            deviceCode: input.deviceCode,
            mode: input.mode,
            direction: input.direction,
            apiKeyHash,
            apiKeyPrefix: rawApiKey.slice(0, 14),
            hmacSecretEnc,
            requireEntryConfirmation: input.requireEntryConfirmation,
            isActive: true,
          },
          select: {
            id: true,
            tenantId: true,
            name: true,
            deviceCode: true,
            mode: true,
            direction: true,
            apiKeyPrefix: true,
            requireEntryConfirmation: true,
            isActive: true,
            createdAt: true,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'BIOMETRIC_DEVICE_CREATED',
            entityType: 'BiometricDevice',
            entityId: device.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { deviceCode: device.deviceCode, mode: device.mode },
          },
        });

        return {
          device,
          credentials: {
            apiKey: rawApiKey,
            hmacSecret: rawHmacSecret,
          },
        };
      },
      { client: this.prisma },
    );
  }

  async updateDevice(
    tenantId: string,
    deviceId: string,
    input: UpdateBiometricDeviceInput,
    actor: BiometricActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.biometricDevice.findFirst({
          where: { id: deviceId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Biometric device not found');
        }

        const updated = await tx.biometricDevice.update({
          where: { id: deviceId },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
            ...(input.requireEntryConfirmation !== undefined
              ? { requireEntryConfirmation: input.requireEntryConfirmation }
              : {}),
          },
          select: {
            id: true,
            tenantId: true,
            name: true,
            deviceCode: true,
            mode: true,
            direction: true,
            apiKeyPrefix: true,
            requireEntryConfirmation: true,
            isActive: true,
            lastHeartbeatAt: true,
            createdAt: true,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'BIOMETRIC_DEVICE_UPDATED',
            entityType: 'BiometricDevice',
            entityId: deviceId,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { isActive: updated.isActive, name: updated.name },
          },
        });

        return { device: updated };
      },
      { client: this.prisma },
    );
  }

  async mapStudentIdentity(
    tenantId: string,
    input: MapStudentBiometricInput,
    actor: BiometricActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const [student, device, conflictByUserId] = await Promise.all([
          tx.student.findFirst({
            where: { id: input.studentId, tenantId },
            select: { id: true, fullName: true },
          }),
          input.deviceId
            ? tx.biometricDevice.findFirst({
                where: { id: input.deviceId, tenantId },
                select: { id: true, name: true },
              })
            : Promise.resolve(null),
          tx.studentBiometricIdentity.findFirst({
            where: { tenantId, deviceUserId: input.deviceUserId },
          }),
        ]);

        if (!student) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Student not found in this library');
        }
        if (input.deviceId && !device) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Biometric device not found in this library');
        }
        if (conflictByUserId && conflictByUserId.studentId !== input.studentId) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            `Device user ID "${input.deviceUserId}" is already mapped to another student in this library.`,
          );
        }

        const existingForStudent = await tx.studentBiometricIdentity.findFirst({
          where: { tenantId, studentId: input.studentId },
        });

        const identity = existingForStudent
          ? await tx.studentBiometricIdentity.update({
              where: { id: existingForStudent.id },
              data: {
                deviceId: input.deviceId ?? null,
                deviceUserId: input.deviceUserId,
                fingerLabel: input.fingerLabel,
                isActive: input.isActive,
              },
              include: {
                student: { select: { id: true, fullName: true, mobile: true, isActive: true } },
                device: { select: { id: true, name: true, deviceCode: true } },
              },
            })
          : await tx.studentBiometricIdentity.create({
              data: {
                tenantId,
                studentId: input.studentId,
                deviceId: input.deviceId ?? null,
                deviceUserId: input.deviceUserId,
                fingerLabel: input.fingerLabel,
                isActive: input.isActive,
              },
              include: {
                student: { select: { id: true, fullName: true, mobile: true, isActive: true } },
                device: { select: { id: true, name: true, deviceCode: true } },
              },
            });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'BIOMETRIC_IDENTITY_MAPPED',
            entityType: 'StudentBiometricIdentity',
            entityId: identity.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              studentId: input.studentId,
              deviceUserId: input.deviceUserId,
              fingerLabel: input.fingerLabel,
            },
          },
        });

        return { identity };
      },
      { client: this.prisma },
    );
  }

  async deleteIdentity(tenantId: string, identityId: string, actor: BiometricActor) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.studentBiometricIdentity.findFirst({
          where: { id: identityId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Biometric identity mapping not found');
        }

        await tx.studentBiometricIdentity.delete({ where: { id: identityId } });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'BIOMETRIC_IDENTITY_REMOVED',
            entityType: 'StudentBiometricIdentity',
            entityId: identityId,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { studentId: existing.studentId, deviceUserId: existing.deviceUserId },
          },
        });
      },
      { client: this.prisma },
    );
  }

  async listLogs(tenantId: string, query: ListBiometricLogsQuery, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const events = await tx.accessGateEvent.findMany({
          where: {
            tenantId,
            ...(query.decision !== 'ALL' ? { decision: query.decision } : {}),
          },
          orderBy: { createdAt: 'desc' },
          take: query.limit,
          include: {
            student: { select: { id: true, fullName: true, mobile: true } },
            device: { select: { id: true, name: true, deviceCode: true } },
          },
        });
        return { logs: events };
      },
      { readOnly, client: this.prisma },
    );
  }

  async authenticateGateway(params: {
    apiKey?: string;
    timestampHeader?: string;
    signatureHeader?: string;
    rawBody: Buffer;
  }): Promise<AuthenticatedGatewayContext> {
    if (!params.apiKey || !params.apiKey.trim()) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Missing biometric gateway API key');
    }

    const keyHash = sha256Hex(params.apiKey.trim());
    const found = await withPlatformContext(async (tx) => {
      return tx.biometricDevice.findFirst({
        where: { apiKeyHash: keyHash },
        include: {
          tenant: { select: { id: true, status: true } },
        },
      });
    }, this.prisma);

    if (!found) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid biometric gateway API key');
    }
    if (found.tenant.status === 'SUSPENDED') {
      throw new AppError(403, ERROR_CODES.TENANT_SUSPENDED, 'Library tenant is suspended');
    }
    if (!found.isActive) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Biometric device is deactivated');
    }

    // Require HMAC-SHA256 signature for physical GATEWAY devices; allow optional signed HMAC on VIRTUAL_POC
    const requireHmac = found.mode === 'GATEWAY' || Boolean(params.signatureHeader);
    if (requireHmac) {
      if (!params.timestampHeader || !params.signatureHeader) {
        throw new AppError(
          401,
          ERROR_CODES.UNAUTHORIZED,
          'Gateway HMAC signature and timestamp headers are required',
        );
      }
      const tsNum = Number(params.timestampHeader);
      const driftSec = Math.abs(Math.floor(Date.now() / 1000) - tsNum);
      if (!Number.isFinite(tsNum) || driftSec > 60) {
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Biometric request timestamp expired');
      }

      const secret = decryptSecret(found.hmacSecretEnc, this.env.resolvedJwtSecret);
      const expectedSig = createHmac('sha256', secret)
        .update(`${params.timestampHeader}.${params.rawBody.toString('utf8')}`)
        .digest('hex');

      const providedHex = params.signatureHeader.replace(/^sha256=/, '').trim();
      const expectedBuf = Buffer.from(expectedSig, 'utf8');
      const providedBuf = Buffer.from(providedHex, 'utf8');
      if (
        expectedBuf.length !== providedBuf.length ||
        !timingSafeEqual(expectedBuf, providedBuf)
      ) {
        throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid biometric gateway HMAC signature');
      }
    }

    await withTenantContext(
      found.tenantId,
      async (tx) => {
        await tx.biometricDevice.update({
          where: { id: found.id },
          data: { lastHeartbeatAt: new Date() },
        });
      },
      { client: this.prisma },
    );

    return {
      deviceId: found.id,
      tenantId: found.tenantId,
      deviceCode: found.deviceCode,
      deviceName: found.name,
      mode: found.mode,
      requireEntryConfirmation: found.requireEntryConfirmation,
    };
  }

  async evaluateAndProcessScan(params: {
    tenantId: string;
    deviceId: string;
    deviceUserId: string;
    simulatedDate?: string;
    simulatedTime?: string;
    isSimulated: boolean;
    scanIdempotencyKey?: string;
  }) {
    const { tenantId, deviceId, deviceUserId, isSimulated } = params;
    const isTimeOverride = Boolean(params.simulatedDate || params.simulatedTime);
    const nowReal = new Date();

    return withTenantContext(
      tenantId,
      async (tx) => {
        if (params.scanIdempotencyKey) {
          const existingEvt = await tx.accessGateEvent.findFirst({
            where: { tenantId, idempotencyKey: params.scanIdempotencyKey },
          });
          if (existingEvt) {
            const existingCmd = existingEvt.commandId
              ? await tx.doorAccessCommand.findFirst({
                  where: { tenantId, id: existingEvt.commandId },
                })
              : null;
            return {
              decision: existingEvt.decision as 'ALLOW' | 'DENY',
              reasonCode: existingEvt.reasonCode,
              reasonMessage: existingEvt.reasonMessage,
              idempotentReplay: true,
              event: existingEvt,
              doorCommand: existingCmd,
              matchedShift: null,
              student: null,
            };
          }
        }

        const [setting, device, identity] = await Promise.all([
          tx.librarySetting.findFirst({
            where: { tenantId },
            select: {
              timezone: true,
              biometricAccessEnabled: true,
              biometricEarlyEntryMinutes: true,
              biometricEntryCutoffMode: true,
              biometricEntryCutoffMinutes: true,
              biometricDuplicateCooldownSeconds: true,
            },
          }),
          tx.biometricDevice.findFirst({
            where: { id: deviceId, tenantId },
          }),
          tx.studentBiometricIdentity.findFirst({
            where: { tenantId, deviceUserId, isActive: true },
            include: {
              student: true,
            },
          }),
        ]);

        const zoned = getZonedDateTimeParts(nowReal, setting?.timezone ?? 'Asia/Kolkata');
        const defaultLocalDate = `${zoned.year}-${String(zoned.month).padStart(2, '0')}-${String(zoned.day).padStart(2, '0')}`;
        const defaultLocalTime = `${String(zoned.hour).padStart(2, '0')}:${String(zoned.minute).padStart(2, '0')}`;

        const localDateIso = params.simulatedDate ?? defaultLocalDate;
        const localTimeHhMm = params.simulatedTime ?? defaultLocalTime;
        const evaluatedAt = buildEffectiveTimestamp(
          localDateIso,
          localTimeHhMm,
          nowReal,
          isTimeOverride,
        );

        const recordDenial = async (opts: {
          reasonCode: string;
          reasonMessage: string;
          studentId?: string | null;
          shiftId?: string | null;
          bookingId?: string | null;
          admissionId?: string | null;
          studentName?: string | null;
        }) => {
          const event = await tx.accessGateEvent.create({
            data: {
              tenantId,
              deviceId: device?.id ?? null,
              studentId: opts.studentId ?? null,
              deviceUserId,
              shiftId: opts.shiftId ?? null,
              bookingId: opts.bookingId ?? null,
              admissionId: opts.admissionId ?? null,
              direction: 'ENTRY',
              decision: 'DENY',
              reasonCode: opts.reasonCode,
              reasonMessage: opts.reasonMessage.slice(0, 255),
              evaluatedAt,
              localDate: localDateIso,
              localTime: localTimeHhMm,
              entryConfirmed: false,
              isSimulated,
              idempotencyKey: params.scanIdempotencyKey ?? null,
            },
          });

          return {
            decision: 'DENY' as const,
            reasonCode: opts.reasonCode,
            reasonMessage: opts.reasonMessage,
            idempotentReplay: false,
            event,
            doorCommand: null,
            matchedShift: null,
            student: opts.studentId
              ? { id: opts.studentId, fullName: opts.studentName ?? 'Student' }
              : null,
          };
        };

        if (!setting?.biometricAccessEnabled) {
          return recordDenial({
            reasonCode: 'BIOMETRIC_DISABLED',
            reasonMessage: 'Biometric gate access control is disabled for this library.',
          });
        }

        if (!device || !device.isActive) {
          return recordDenial({
            reasonCode: 'DEVICE_INACTIVE',
            reasonMessage: 'Registered biometric device is inactive or missing.',
          });
        }

        if (!identity || (identity.deviceId && identity.deviceId !== device.id)) {
          return recordDenial({
            reasonCode: 'UNKNOWN_USER',
            reasonMessage: `No active student fingerprint mapping found for device user "${deviceUserId}".`,
          });
        }

        const student = identity.student;
        if (!student || !student.isActive) {
          return recordDenial({
            reasonCode: 'STUDENT_INACTIVE',
            reasonMessage: `Student "${student?.fullName ?? deviceUserId}" is marked inactive.`,
            studentId: student?.id ?? null,
            studentName: student?.fullName ?? null,
          });
        }

        const [admissions, bookings, shifts, renewals] = await Promise.all([
          tx.admission.findMany({
            where: { tenantId, studentId: student.id },
            orderBy: { createdAt: 'desc' },
          }),
          tx.booking.findMany({
            where: {
              tenantId,
              studentId: student.id,
              status: { in: ['BOOKED', 'RESERVED'] },
            },
          }),
          tx.shift.findMany({
            where: { tenantId, isActive: true },
          }),
          typeof (tx as any).membershipRenewal?.findMany === 'function'
            ? (tx as any).membershipRenewal.findMany({
                where: { tenantId, studentId: student.id },
              })
            : Promise.resolve([]),
        ]);

        const nonCancelledAdmissions = admissions.filter(
          (a) => a.status !== 'CANCELLED' && a.status !== 'SUSPENDED',
        );

        const resolveAdmEnd = (adm: (typeof admissions)[number]): string | null => {
          const fromAdm = formatDateOnly(adm.endDate);
          if (fromAdm) return fromAdm;
          const bMatch =
            bookings.find((b) => b.admissionId === adm.id && b.endDate) ??
            bookings.find((b) => isBookingCurrentlyActive(b) && b.endDate);
          if (bMatch?.endDate) return formatDateOnly(bMatch.endDate);
          const ren = (renewals as Array<{ newAdmissionId: string; newEndDate: Date }>).find(
            (r) => r.newAdmissionId === adm.id,
          );
          return ren ? formatDateOnly(ren.newEndDate) : null;
        };

        const coveringAdmission = nonCancelledAdmissions.find((adm) => {
          if (adm.status !== 'ACTIVE') return false;
          const startIso = formatDateOnly(adm.startDate);
          const endIso = resolveAdmEnd(adm);
          return Boolean(startIso && startIso <= localDateIso && (endIso === null || endIso >= localDateIso));
        });

        if (!coveringAdmission) {
          const hasExpired = nonCancelledAdmissions.some((adm) => {
            const endIso = resolveAdmEnd(adm);
            return Boolean(endIso && endIso < localDateIso);
          });
          return recordDenial({
            reasonCode: hasExpired ? 'EXPIRED_MEMBERSHIP' : 'NO_ACTIVE_MEMBERSHIP',
            reasonMessage: hasExpired
              ? `Membership for ${student.fullName} has expired as of ${localDateIso}. Door remains locked.`
              : `No active membership covers ${localDateIso} for ${student.fullName}.`,
            studentId: student.id,
            studentName: student.fullName,
          });
        }

        const shiftMap = new Map(shifts.map((s) => [s.id, s]));
        const candidates: ShiftWindowCandidate[] = [];
        for (const b of bookings) {
          if (!isBookingCurrentlyActive(b)) continue;
          const shift = shiftMap.get(b.shiftId);
          if (!shift) continue;
          candidates.push({
            bookingId: b.id,
            shiftId: shift.id,
            shiftName: shift.name,
            shiftShortLabel: shift.shortLabel,
            startTime: shift.startTime,
            endTime: shift.endTime,
            isOvernight: shift.isOvernight,
            workingDays: shift.workingDays,
            bookingStartDateIso: formatDateOnly(b.startDate) ?? localDateIso,
            bookingEndDateIso: formatDateOnly(b.endDate),
          });
        }

        if (candidates.length === 0) {
          return recordDenial({
            reasonCode: 'NO_VALID_BOOKING',
            reasonMessage: `${student.fullName} has an active membership but no valid active seat booking.`,
            studentId: student.id,
            admissionId: coveringAdmission.id,
            studentName: student.fullName,
          });
        }

        const earlyMinutes = setting.biometricEarlyEntryMinutes ?? 15;
        const cutoffMode =
          (setting.biometricEntryCutoffMode as 'SHIFT_END' | 'MINUTES_AFTER_START') ?? 'SHIFT_END';
        const matched = evaluateBiometricShiftWindow({
          candidates,
          localDateIso,
          localTimeHhMm,
          earlyEntryMinutes: earlyMinutes,
          entryCutoffMode: cutoffMode,
          entryCutoffMinutes: setting.biometricEntryCutoffMinutes,
        });

        if (!matched) {
          const summaryList = candidates
            .map((c) => `${c.shiftName} (${c.startTime}–${c.endTime})`)
            .join(', ');
          return recordDenial({
            reasonCode: 'OUTSIDE_SHIFT_WINDOW',
            reasonMessage: `Entry at ${localTimeHhMm} is outside allowed window (early grace: ${earlyMinutes} min) for ${summaryList}.`,
            studentId: student.id,
            admissionId: coveringAdmission.id,
            studentName: student.fullName,
          });
        }

        // Duplicate scan & repeated unlock guard within configured cooldownSeconds
        const cooldownSeconds = setting.biometricDuplicateCooldownSeconds ?? 60;
        const recentAllow = await tx.accessGateEvent.findFirst({
          where: {
            tenantId,
            studentId: student.id,
            shiftId: matched.shiftId,
            decision: 'ALLOW',
            localDate: localDateIso,
          },
          orderBy: { evaluatedAt: 'desc' },
        });

        if (
          recentAllow &&
          Math.abs(evaluatedAt.getTime() - recentAllow.evaluatedAt.getTime()) < cooldownSeconds * 1000
        ) {
          const dupMsg = `Repeated scan within ${cooldownSeconds}s cooldown for ${matched.shiftName}; repeated door unlock suppressed and attendance preserved.`;
          const event = await tx.accessGateEvent.create({
            data: {
              tenantId,
              deviceId: device.id,
              studentId: student.id,
              deviceUserId,
              shiftId: matched.shiftId,
              bookingId: matched.bookingId,
              admissionId: coveringAdmission.id,
              commandId: recentAllow.commandId,
              attendanceId: recentAllow.attendanceId,
              direction: 'ENTRY',
              decision: 'ALLOW',
              reasonCode: 'DUPLICATE_COOLDOWN',
              reasonMessage: dupMsg.slice(0, 255),
              evaluatedAt,
              localDate: localDateIso,
              localTime: localTimeHhMm,
              entryConfirmed: recentAllow.entryConfirmed,
              entryConfirmedAt: recentAllow.entryConfirmedAt,
              isSimulated,
              idempotencyKey: params.scanIdempotencyKey ?? null,
            },
          });

          return {
            decision: 'ALLOW' as const,
            reasonCode: 'DUPLICATE_COOLDOWN',
            reasonMessage: dupMsg,
            idempotentReplay: false,
            duplicateCooldown: true,
            event,
            doorCommand: null,
            matchedShift: matched,
            student: { id: student.id, fullName: student.fullName },
          };
        }

        const command = await tx.doorAccessCommand.create({
          data: {
            tenantId,
            deviceId: device.id,
            studentId: student.id,
            shiftId: matched.shiftId,
            bookingId: matched.bookingId,
            sessionDate: parseUtcDateOnly(matched.sessionDateIso),
            commandType: 'UNLOCK_DOOR',
            unlockDurationMs: 4000,
            status: 'ISSUED',
            isSimulated,
            expiresAt: new Date(evaluatedAt.getTime() + 60_000),
          },
        });

        const allowMsg = `Authorized entry for ${student.fullName} (${matched.shiftName}: allowed ${matched.allowedFromHhMm}–${matched.allowedUntilHhMm}). Door unlock issued; awaiting entry confirmation.`;
        const event = await tx.accessGateEvent.create({
          data: {
            tenantId,
            deviceId: device.id,
            studentId: student.id,
            deviceUserId,
            shiftId: matched.shiftId,
            bookingId: matched.bookingId,
            admissionId: coveringAdmission.id,
            commandId: command.id,
            direction: 'ENTRY',
            decision: 'ALLOW',
            reasonCode: 'AUTHORIZED',
            reasonMessage: allowMsg.slice(0, 255),
            evaluatedAt,
            localDate: localDateIso,
            localTime: localTimeHhMm,
            entryConfirmed: false,
            isSimulated,
            idempotencyKey: params.scanIdempotencyKey ?? null,
          },
        });

        return {
          decision: 'ALLOW' as const,
          reasonCode: 'AUTHORIZED',
          reasonMessage: allowMsg,
          idempotentReplay: false,
          duplicateCooldown: false,
          event,
          doorCommand: command,
          matchedShift: matched,
          student: { id: student.id, fullName: student.fullName },
        };
      },
      { client: this.prisma },
    );
  }

  async confirmEntry(params: {
    tenantId: string;
    commandId: string;
    outcome: ConfirmBiometricEntryInput['outcome'];
    deviceId?: string;
    isSimulated?: boolean;
    actor?: BiometricActor;
  }) {
    const { tenantId, commandId, outcome } = params;

    return withTenantContext(
      tenantId,
      async (tx) => {
        const command = await tx.doorAccessCommand.findFirst({
          where: { id: commandId, tenantId },
        });
        if (!command) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Door unlock command not found');
        }
        if (params.deviceId && command.deviceId !== params.deviceId) {
          throw new AppError(
            403,
            ERROR_CODES.FORBIDDEN,
            'Door unlock command belongs to a different device',
          );
        }

        if (command.status === 'CONFIRMED') {
          const existingAtt = command.attendanceId
            ? await tx.attendance.findFirst({ where: { id: command.attendanceId, tenantId } })
            : null;
          return {
            alreadyConfirmed: true,
            command,
            attendance: existingAtt,
            attendanceCreated: false,
            attendancePreserved: true,
          };
        }

        if (command.status !== 'ISSUED' && command.status !== 'DISPATCHED') {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            `Door unlock command is already in state ${command.status}`,
          );
        }

        const linkedEvent = await tx.accessGateEvent.findFirst({
          where: { tenantId, commandId: command.id },
        });
        const confirmedAt = linkedEvent?.evaluatedAt ?? new Date();

        if (outcome !== 'CONFIRMED') {
          const updatedCmd = await tx.doorAccessCommand.update({
            where: { id: command.id },
            data: { status: outcome },
          });
          if (linkedEvent) {
            await tx.accessGateEvent.update({
              where: { id: linkedEvent.id },
              data: {
                reasonMessage: `Entry ${outcome.toLowerCase()} — door not entered; attendance NOT marked.`,
              },
            });
          }
          return {
            alreadyConfirmed: false,
            command: updatedCmd,
            attendance: null,
            attendanceCreated: false,
            attendancePreserved: false,
          };
        }

        // Reuse existing attendance deduplication rules (@@unique([tenantId, studentId, shiftId, date]))
        // Preserve existing checkInAt if student already scanned earlier in this same shift/day!
        const existingAttendance = await tx.attendance.findFirst({
          where: {
            tenantId,
            studentId: command.studentId,
            shiftId: command.shiftId,
            date: command.sessionDate,
          },
        });

        let attendanceRecord;
        let attendanceCreated = false;

        if (existingAttendance) {
          attendanceRecord = await tx.attendance.update({
            where: { id: existingAttendance.id },
            data: {
              status: existingAttendance.status === 'ABSENT' ? 'PRESENT' : existingAttendance.status,
              checkInAt: existingAttendance.checkInAt ?? confirmedAt,
            },
          });
        } else {
          const isSim = params.isSimulated ?? command.isSimulated;
          attendanceRecord = await tx.attendance.create({
            data: {
              tenantId,
              studentId: command.studentId,
              shiftId: command.shiftId,
              date: command.sessionDate,
              status: 'PRESENT',
              checkInAt: confirmedAt,
              notes: isSim
                ? '[Biometric POC] Simulated gate entry confirmed'
                : 'Biometric gate entry confirmed',
            },
          });
          attendanceCreated = true;
        }

        const updatedCmd = await tx.doorAccessCommand.update({
          where: { id: command.id },
          data: {
            status: 'CONFIRMED',
            confirmedAt,
            attendanceId: attendanceRecord.id,
          },
        });

        if (linkedEvent) {
          await tx.accessGateEvent.update({
            where: { id: linkedEvent.id },
            data: {
              entryConfirmed: true,
              entryConfirmedAt: confirmedAt,
              attendanceId: attendanceRecord.id,
            },
          });
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: params.actor?.userId ?? null,
            actorRole: params.actor?.role ?? null,
            action: 'BIOMETRIC_ENTRY_CONFIRMED',
            entityType: 'Attendance',
            entityId: attendanceRecord.id,
            ipAddress: params.actor?.ipAddress?.slice(0, 64),
            metadata: {
              commandId: command.id,
              studentId: command.studentId,
              shiftId: command.shiftId,
              attendanceCreated,
              isSimulated: command.isSimulated,
            },
          },
        });

        return {
          alreadyConfirmed: false,
          command: updatedCmd,
          attendance: attendanceRecord,
          attendanceCreated,
          attendancePreserved: !attendanceCreated,
        };
      },
      { client: this.prisma },
    );
  }
}
