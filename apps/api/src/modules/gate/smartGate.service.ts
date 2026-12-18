import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  computeAverageCentroid,
  cosineSimilarity,
  DEFAULT_FACE_MARGIN_GAP,
  DEFAULT_FACE_MATCH_THRESHOLD,
  DEFAULT_FACE_PAD_THRESHOLD,
  ERROR_CODES,
  LIVENESS_CHALLENGE_TYPES,
  matchFaceEmbedding1ToN,
  type AppRole,
  type CreateScannerDeviceInput,
  type EnrollStudentFaceInput,
  type FaceAttendanceAction,
  type GateFacePadMode,
  type KioskVerifyFaceInput,
  type ListSmartGateLogsQuery,
  type LivenessChallengeType,
  type OwnerVirtualTestVerifyFaceInput,
  type PadDecision,
  type PairKioskDeviceInput,
  type UpdateSmartGateSettingsInput,
} from '@librarypilot/shared';
import type { AppEnv } from '../../config/env.js';
import { getPrismaClient } from '../../db/prisma.js';
import { withPlatformContext, withTenantContext } from '../../db/tenantContext.js';
import { AppError } from '../../utils/errors.js';
import { recordShiftCheckInInTx } from '../studentsAttendance/studentsAttendance.service.js';
import { getZonedDateTimeParts } from '../whatsapp/whatsappScheduler.service.js';
import { authorizeStudentMembershipAndShiftInTx } from './authorizeEntry.js';
import {
  computeFrameDifference,
  OnnxSfaceFaceEngine,
  type FaceEmbeddingEngine,
} from './faceEngine.service.js';
import {
  OnnxMiniFasNetPadEngine,
  type FacePadEngine,
  type PadEvaluationResult,
} from './padEngine.service.js';

export interface SmartGateActor {
  userId: string;
  role: AppRole;
  ipAddress?: string;
}

export interface AuthenticatedKioskContext {
  deviceId: string;
  tenantId: string;
  deviceCode: string;
  deviceName: string;
  tenantName: string;
  subdomainSlug: string;
}

function sha256Hex(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

function deriveTemplateKey(secret: string, version: 'v1' | 'v2'): Buffer {
  const domain =
    version === 'v2' ? `smart-gate-face-template-v2:${secret}` : `smart-gate-face-template:${secret}`;
  return createHash('sha256').update(domain, 'utf8').digest();
}

function encryptEmbeddingVector(vector: number[], env: AppEnv): string {
  const iv = randomBytes(12);
  const version: 'v1' | 'v2' = env.smartGateUsingDedicatedKey ? 'v2' : 'v1';
  const secret =
    version === 'v2' ? env.resolvedSmartGateEncryptionKey : env.resolvedJwtSecret;
  const key = deriveTemplateKey(secret, version);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const payload = Buffer.from(JSON.stringify(vector.map((v) => Number(v.toFixed(6)))), 'utf8');
  const encrypted = Buffer.concat([cipher.update(payload), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${version}:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptEmbeddingVector(encoded: string, env: AppEnv): number[] {
  const [ver, ivHex, tagHex, dataHex] = encoded.split(':');
  if ((ver !== 'v1' && ver !== 'v2') || !ivHex || !tagHex || !dataHex) {
    throw new Error('Unsupported encrypted face embedding format');
  }

  const candidateSecrets =
    ver === 'v2'
      ? [
          env.resolvedSmartGateEncryptionKey,
          ...env.smartGatePreviousEncryptionKeys,
          env.resolvedJwtSecret,
        ]
      : [
          env.resolvedJwtSecret,
          ...env.smartGatePreviousEncryptionKeys,
          env.resolvedSmartGateEncryptionKey,
        ];

  const uniqueSecrets = [...new Set(candidateSecrets.filter(Boolean))];
  let lastError: unknown = null;
  for (const secret of uniqueSecrets) {
    try {
      const key = deriveTemplateKey(secret, ver);
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
      decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
      const jsonBuf = Buffer.concat([
        decipher.update(Buffer.from(dataHex, 'hex')),
        decipher.final(),
      ]);
      const parsed = JSON.parse(jsonBuf.toString('utf8'));
      if (!Array.isArray(parsed) || parsed.length === 0) {
        throw new Error('Invalid decrypted face embedding vector');
      }
      return parsed.map(Number);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Unable to decrypt face embedding vector with active or previous rotation keys.');
}

function encryptGatewaySecret(plaintext: string, appSecret: string): string {
  const iv = randomBytes(12);
  const key = createHash('sha256').update(`biometric-gateway:${appSecret}`, 'utf8').digest();
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function generatePairingCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += alphabet[(bytes[i] ?? 0) % alphabet.length];
  }
  return out;
}

function pickRandomChallengeSequence(): LivenessChallengeType[] {
  const pool = [...LIVENESS_CHALLENGE_TYPES];
  const aIdx = randomBytes(1)[0]! % pool.length;
  const first = pool.splice(aIdx, 1)[0]!;
  const bIdx = randomBytes(1)[0]! % pool.length;
  const second = pool[bIdx]!;
  return [first, second];
}

export class SmartGateService {
  private readonly failedPairingAttempts = new Map<string, number>();

  constructor(
    private readonly env: AppEnv,
    private readonly prisma: PrismaClient = getPrismaClient(),
    private readonly faceEngine: FaceEmbeddingEngine = new OnnxSfaceFaceEngine(),
    private readonly padEngine: FacePadEngine = new OnnxMiniFasNetPadEngine(),
  ) {}

  async getWorkspace(tenantId: string, readOnly: boolean) {
    const [engineStatus, padEngineStatus] = await Promise.all([
      this.faceEngine.getStatus(),
      this.padEngine.getStatus(),
    ]);

    return withTenantContext(
      tenantId,
      async (tx) => {
        const [setting, devices, faceProfiles, students, bookings, events] = await Promise.all([
          tx.librarySetting.findFirst({
            where: { tenantId },
            select: {
              timezone: true,
              gateFaceEnabled: true,
              gateFaceAutoAttendanceEnabled: true,
              gateFaceThreshold: true,
              gateFaceMarginGap: true,
              gateFaceLivenessRequired: true,
              gateFacePadMode: true,
              gateFacePadThreshold: true,
              gateFaceRetentionDays: true,
              gateKioskPinHash: true,
              gateKioskPinUpdatedAt: true,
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
              deviceRole: true,
              direction: true,
              apiKeyPrefix: true,
              pairingExpiresAt: true,
              pairedAt: true,
              isActive: true,
              lastHeartbeatAt: true,
              createdAt: true,
            },
          }),
          tx.studentFaceProfile.findMany({
            where: { tenantId },
            select: {
              id: true,
              studentId: true,
              status: true,
              modelVersion: true,
              preprocessVersion: true,
              embeddingDim: true,
              sampleCount: true,
              qualityScore: true,
              consentGivenAt: true,
              consentTextVersion: true,
              revokedAt: true,
              updatedAt: true,
            },
          }),
          tx.student.findMany({
            where: { tenantId },
            orderBy: { fullName: 'asc' },
            select: {
              id: true,
              fullName: true,
              mobile: true,
              isActive: true,
              admissions: {
                where: { status: 'ACTIVE' },
                orderBy: { createdAt: 'desc' },
                take: 1,
                select: {
                  id: true,
                  admissionNo: true,
                  startDate: true,
                  endDate: true,
                },
              },
            },
          }),
          tx.booking.findMany({
            where: { tenantId, status: { in: ['BOOKED', 'RESERVED'] } },
            include: {
              shift: {
                select: { id: true, name: true, shortLabel: true, startTime: true, endTime: true },
              },
              seat: { select: { seatNumber: true } },
            },
          }),
          tx.accessGateEvent.findMany({
            where: { tenantId },
            orderBy: { createdAt: 'desc' },
            take: 80,
            include: {
              student: { select: { id: true, fullName: true, mobile: true } },
              device: { select: { id: true, name: true, deviceCode: true, deviceRole: true } },
            },
          }),
        ]);

        const nowMs = Date.now();
        const profileByStudent = new Map(faceProfiles.map((p) => [p.studentId, p]));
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
          if (!b.shift) continue;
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

        const scanners = devices.filter(
          (d) => d.deviceRole === 'KIOSK_SCANNER' || d.mode === 'VIRTUAL_POC',
        );
        const onlineScanners = scanners.filter(
          (d) => d.isActive && d.lastHeartbeatAt && nowMs - d.lastHeartbeatAt.getTime() <= 120_000,
        ).length;

        const faceEvents = events.filter((e) => e.credentialType === 'FACE_1TON');
        const activeProfiles = faceProfiles.filter((p) => p.status === 'ACTIVE');
        const studentsEnriched = students.map((s) => ({
          id: s.id,
          fullName: s.fullName,
          mobile: s.mobile,
          isActive: s.isActive,
          activeAdmission: s.admissions[0] ?? null,
          activeShifts: bookingsByStudent.get(s.id) ?? [],
          faceProfile: profileByStudent.get(s.id) ?? null,
        }));

        return {
          engineStatus,
          padEngineStatus,
          settings: {
            timezone: setting?.timezone ?? 'Asia/Kolkata',
            gateFaceEnabled: setting?.gateFaceEnabled ?? false,
            gateFaceAutoAttendanceEnabled: setting?.gateFaceAutoAttendanceEnabled ?? false,
            gateFaceThreshold: setting?.gateFaceThreshold ?? DEFAULT_FACE_MATCH_THRESHOLD,
            gateFaceMarginGap: setting?.gateFaceMarginGap ?? DEFAULT_FACE_MARGIN_GAP,
            gateFaceLivenessRequired: setting?.gateFaceLivenessRequired ?? true,
            gateFacePadMode: (setting?.gateFacePadMode as GateFacePadMode) ?? 'OFF',
            gateFacePadThreshold: setting?.gateFacePadThreshold ?? DEFAULT_FACE_PAD_THRESHOLD,
            gateFaceRetentionDays: setting?.gateFaceRetentionDays ?? 30,
            gateKioskPinConfigured: Boolean((setting as { gateKioskPinHash?: string | null } | null)?.gateKioskPinHash),
            gateKioskPinUpdatedAt: (setting as { gateKioskPinUpdatedAt?: Date | null } | null)?.gateKioskPinUpdatedAt ?? null,
            biometricAccessEnabled: setting?.biometricAccessEnabled ?? false,
            biometricEarlyEntryMinutes: setting?.biometricEarlyEntryMinutes ?? 15,
            biometricEntryCutoffMode:
              (setting?.biometricEntryCutoffMode as 'SHIFT_END' | 'MINUTES_AFTER_START') ??
              'SHIFT_END',
            biometricEntryCutoffMinutes: setting?.biometricEntryCutoffMinutes ?? null,
            biometricDuplicateCooldownSeconds:
              setting?.biometricDuplicateCooldownSeconds ?? 60,
          },
          metrics: {
            totalEnrolledStudents: activeProfiles.length,
            activeScanners: scanners.filter((s) => s.isActive).length,
            onlineScanners,
            recentFaceAttempts: faceEvents.length,
            faceAllowedCount: faceEvents.filter((e) => e.decision === 'ALLOW').length,
            faceDeniedCount: faceEvents.filter((e) => e.decision === 'DENY').length,
            studentsWithoutFaceEnrollment: studentsEnriched.filter(
              (s) => s.isActive && (!s.faceProfile || s.faceProfile.status !== 'ACTIVE'),
            ).length,
          },
          devices: devices.map((d) => ({
            ...d,
            isOnline: Boolean(
              d.isActive && d.lastHeartbeatAt && nowMs - d.lastHeartbeatAt.getTime() <= 120_000,
            ),
          })),
          students: studentsEnriched,
          logs: events,
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async updateSettings(
    tenantId: string,
    input: UpdateSmartGateSettingsInput,
    actor: SmartGateActor,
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
            gateFaceEnabled: input.gateFaceEnabled,
            gateFaceAutoAttendanceEnabled: input.gateFaceAutoAttendanceEnabled,
            gateFaceThreshold: input.gateFaceThreshold,
            gateFaceMarginGap: input.gateFaceMarginGap,
            gateFaceLivenessRequired: input.gateFaceLivenessRequired,
            gateFacePadMode: input.gateFacePadMode,
            gateFacePadThreshold: input.gateFacePadThreshold,
            gateFaceRetentionDays: input.gateFaceRetentionDays,
            biometricEarlyEntryMinutes: input.biometricEarlyEntryMinutes,
            biometricEntryCutoffMode: input.biometricEntryCutoffMode,
            biometricEntryCutoffMinutes:
              input.biometricEntryCutoffMode === 'MINUTES_AFTER_START'
                ? (input.biometricEntryCutoffMinutes ?? 30)
                : null,
            biometricDuplicateCooldownSeconds: input.biometricDuplicateCooldownSeconds,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'SMART_GATE_SETTINGS_UPDATED',
            entityType: 'LibrarySetting',
            entityId: setting.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              gateFaceEnabled: updated.gateFaceEnabled,
              gateFaceAutoAttendanceEnabled: updated.gateFaceAutoAttendanceEnabled,
              gateFaceThreshold: updated.gateFaceThreshold,
              gateFaceMarginGap: updated.gateFaceMarginGap,
              gateFaceLivenessRequired: updated.gateFaceLivenessRequired,
              gateFacePadMode: updated.gateFacePadMode,
              gateFacePadThreshold: updated.gateFacePadThreshold,
              biometricEarlyEntryMinutes: updated.biometricEarlyEntryMinutes,
            } as Prisma.InputJsonValue,
          },
        });

        return { settings: updated };
      },
      { client: this.prisma },
    );
  }

  async enrollStudentFace(
    tenantId: string,
    studentId: string,
    input: EnrollStudentFaceInput,
    actor: SmartGateActor,
  ) {
    const extracted = [];
    for (const sample of input.samples) {
      if (sample.faceCount !== 1) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Each capture sample must contain exactly one face.');
      }
      if (sample.centeredScore < 0.5) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Face must be centered inside the capture guide.');
      }
      extracted.push(await this.faceEngine.extractEmbedding(sample.imageBase64));
    }

    const centroid = computeAverageCentroid(extracted.map((e) => e.embedding));
    const avgQuality =
      extracted.reduce((sum, e) => sum + e.qualityScore, 0) / extracted.length;
    const modelVersion = extracted[0]!.modelVersion;
    const preprocessVersion = extracted[0]!.preprocessVersion;
    const embeddingEnc = encryptEmbeddingVector(centroid, this.env);

    return withTenantContext(
      tenantId,
      async (tx) => {
        const [student, setting, otherActiveProfiles, existingForStudent] = await Promise.all([
          tx.student.findFirst({
            where: { id: studentId, tenantId },
            select: { id: true, fullName: true, isActive: true },
          }),
          tx.librarySetting.findFirst({
            where: { tenantId },
            select: { gateFaceThreshold: true },
          }),
          tx.studentFaceProfile.findMany({
            where: { tenantId, status: 'ACTIVE' },
            include: { student: { select: { id: true, fullName: true } } },
          }),
          tx.studentFaceProfile.findFirst({
            where: { tenantId, studentId },
          }),
        ]);

        if (!student) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Student not found in this library.');
        }
        if (!student.isActive) {
          throw new AppError(409, ERROR_CODES.CONFLICT, 'Cannot enroll face profile for an inactive student.');
        }
        if (existingForStudent && !input.replaceExisting) {
          throw new AppError(409, ERROR_CODES.CONFLICT, 'Face profile already exists for this student.');
        }

        // Duplicate-face guard within tenant so one person cannot enroll under multiple student records
        const duplicateThreshold = Math.max(setting?.gateFaceThreshold ?? DEFAULT_FACE_MATCH_THRESHOLD, 0.52);
        for (const other of otherActiveProfiles) {
          if (other.studentId === studentId) continue;
          const vec = decryptEmbeddingVector(other.embeddingEnc, this.env);
          if (vec.length !== centroid.length) continue;
          const sim = cosineSimilarity(centroid, vec);
          if (sim >= duplicateThreshold) {
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              `Captured face closely matches another enrolled student (${other.student?.fullName ?? 'another student'}, similarity ${sim.toFixed(2)}).`,
            );
          }
        }

        const now = new Date();
        const profile = existingForStudent
          ? await tx.studentFaceProfile.update({
              where: { id: existingForStudent.id },
              data: {
                status: 'ACTIVE',
                modelVersion,
                preprocessVersion,
                embeddingDim: centroid.length,
                embeddingEnc,
                sampleCount: extracted.length,
                qualityScore: Number(avgQuality.toFixed(3)),
                consentGivenAt: now,
                consentTextVersion: input.consentTextVersion,
                consentRecordedById: actor.userId,
                revokedAt: null,
              },
            })
          : await tx.studentFaceProfile.create({
              data: {
                tenantId,
                studentId,
                status: 'ACTIVE',
                modelVersion,
                preprocessVersion,
                embeddingDim: centroid.length,
                embeddingEnc,
                sampleCount: extracted.length,
                qualityScore: Number(avgQuality.toFixed(3)),
                consentGivenAt: now,
                consentTextVersion: input.consentTextVersion,
                consentRecordedById: actor.userId,
              },
            });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: existingForStudent ? 'STUDENT_FACE_REENROLLED' : 'STUDENT_FACE_ENROLLED',
            entityType: 'StudentFaceProfile',
            entityId: profile.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              studentId,
              sampleCount: extracted.length,
              qualityScore: profile.qualityScore,
              modelVersion,
              consentTextVersion: input.consentTextVersion,
            },
          },
        });

        // Never expose embeddingEnc in response
        return {
          profile: {
            id: profile.id,
            studentId: profile.studentId,
            status: profile.status,
            modelVersion: profile.modelVersion,
            preprocessVersion: profile.preprocessVersion,
            embeddingDim: profile.embeddingDim,
            sampleCount: profile.sampleCount,
            qualityScore: profile.qualityScore,
            consentGivenAt: profile.consentGivenAt,
            consentTextVersion: profile.consentTextVersion,
          },
        };
      },
      { client: this.prisma },
    );
  }

  async revokeOrDeleteStudentFace(
    tenantId: string,
    studentId: string,
    mode: 'REVOKE' | 'DELETE',
    actor: SmartGateActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const profile = await tx.studentFaceProfile.findFirst({
          where: { tenantId, studentId },
        });
        if (!profile) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'No face profile found for this student.');
        }

        if (mode === 'DELETE') {
          await tx.studentFaceProfile.delete({ where: { id: profile.id } });
        } else {
          await tx.studentFaceProfile.update({
            where: { id: profile.id },
            data: { status: 'REVOKED', revokedAt: new Date() },
          });
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: mode === 'DELETE' ? 'STUDENT_FACE_DELETED' : 'STUDENT_FACE_REVOKED',
            entityType: 'StudentFaceProfile',
            entityId: profile.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { studentId },
          },
        });

        return { ok: true, mode };
      },
      { client: this.prisma },
    );
  }

  async createScannerDevice(
    tenantId: string,
    input: CreateScannerDeviceInput,
    actor: SmartGateActor,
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
            `Scanner code "${input.deviceCode}" is already registered in this library.`,
          );
        }

        const initialToken = `lp_kiosk_init_${randomBytes(16).toString('hex')}`;
        const rawHmacSecret = randomBytes(24).toString('hex');
        const pairingCode = generatePairingCode();
        const pairingExpiresAt = new Date(Date.now() + 10 * 60_000);

        const device = await tx.biometricDevice.create({
          data: {
            tenantId,
            name: input.name,
            deviceCode: input.deviceCode,
            mode: 'VIRTUAL_POC',
            deviceRole: 'KIOSK_SCANNER',
            direction: 'ENTRY',
            apiKeyHash: sha256Hex(initialToken),
            apiKeyPrefix: 'pending_pair',
            hmacSecretEnc: encryptGatewaySecret(rawHmacSecret, this.env.resolvedJwtSecret),
            pairingCodeHash: sha256Hex(pairingCode),
            pairingExpiresAt,
            requireEntryConfirmation: false,
            isActive: true,
          },
          select: {
            id: true,
            tenantId: true,
            name: true,
            deviceCode: true,
            mode: true,
            deviceRole: true,
            isActive: true,
            pairingExpiresAt: true,
            createdAt: true,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'SMART_GATE_SCANNER_CREATED',
            entityType: 'BiometricDevice',
            entityId: device.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { deviceCode: device.deviceCode },
          },
        });

        return {
          device,
          pairingCode,
          pairingExpiresAt,
        };
      },
      { client: this.prisma },
    );
  }

  async regenerateScannerPairingCode(
    tenantId: string,
    deviceId: string,
    actor: SmartGateActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const device = await tx.biometricDevice.findFirst({
          where: { id: deviceId, tenantId, deviceRole: 'KIOSK_SCANNER' },
        });
        if (!device) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Scanner device not found.');
        }

        const pairingCode = generatePairingCode();
        const pairingExpiresAt = new Date(Date.now() + 10 * 60_000);
        this.failedPairingAttempts.delete(device.deviceCode.toLowerCase());
        await tx.biometricDevice.update({
          where: { id: device.id },
          data: {
            pairingCodeHash: sha256Hex(pairingCode),
            pairingExpiresAt,
            isActive: true,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'SMART_GATE_SCANNER_PAIRING_ROTATED',
            entityType: 'BiometricDevice',
            entityId: device.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
          },
        });

        return {
          deviceCode: device.deviceCode,
          pairingCode,
          pairingExpiresAt,
        };
      },
      { client: this.prisma },
    );
  }

  async updateScannerStatus(
    tenantId: string,
    deviceId: string,
    isActive: boolean,
    actor: SmartGateActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const device = await tx.biometricDevice.findFirst({
          where: { id: deviceId, tenantId, deviceRole: 'KIOSK_SCANNER' },
        });
        if (!device) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Scanner device not found.');
        }

        const revokedTokenHash = sha256Hex(`revoked:${randomBytes(24).toString('hex')}`);
        const updated = await tx.biometricDevice.update({
          where: { id: device.id },
          data: isActive
            ? { isActive: true }
            : {
                isActive: false,
                apiKeyHash: revokedTokenHash,
                apiKeyPrefix: 'revoked',
                pairingCodeHash: null,
                pairingExpiresAt: null,
              },
          select: {
            id: true,
            tenantId: true,
            name: true,
            deviceCode: true,
            deviceRole: true,
            isActive: true,
            apiKeyPrefix: true,
            pairedAt: true,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: isActive ? 'SMART_GATE_SCANNER_REACTIVATED' : 'SMART_GATE_SCANNER_REVOKED',
            entityType: 'BiometricDevice',
            entityId: device.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { deviceCode: device.deviceCode, isActive },
          },
        });

        return { device: updated };
      },
      { client: this.prisma },
    );
  }

  async pairKioskDevice(input: PairKioskDeviceInput) {
    const normalizedCode = input.pairingCode.trim().toUpperCase();
    const codeHash = sha256Hex(normalizedCode);
    const attemptKey = input.deviceCode.trim().toLowerCase();

    const matched = await withPlatformContext(async (tx) => {
      const candidates = await tx.biometricDevice.findMany({
        where: {
          deviceCode: input.deviceCode,
          deviceRole: 'KIOSK_SCANNER',
          pairingCodeHash: codeHash,
        },
        include: {
          tenant: { select: { id: true, name: true, subdomainSlug: true, status: true } },
        },
      });

      if (input.tenantSlug) {
        return (
          candidates.find(
            (c) => c.tenant.subdomainSlug.toLowerCase() === input.tenantSlug!.toLowerCase(),
          ) ?? null
        );
      }
      return candidates.length === 1 ? candidates[0]! : null;
    }, this.prisma);

    if (!matched) {
      const failCount = (this.failedPairingAttempts.get(attemptKey) ?? 0) + 1;
      this.failedPairingAttempts.set(attemptKey, failCount);
      if (failCount >= 5) {
        // Invalidate pending pairing code(s) for this device code to block brute-force guessing
        await withPlatformContext(async (tx) => {
          const pending = await tx.biometricDevice.findMany({
            where: { deviceCode: input.deviceCode, deviceRole: 'KIOSK_SCANNER' },
            select: { id: true },
          });
          for (const d of pending) {
            await tx.biometricDevice.update({
              where: { id: d.id },
              data: { pairingCodeHash: null, pairingExpiresAt: null },
            });
          }
        }, this.prisma).catch(() => undefined);
        throw new AppError(
          401,
          ERROR_CODES.UNAUTHORIZED,
          'Too many invalid pairing attempts. Pairing code invalidated; generate a new code in Owner Dashboard.',
        );
      }
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid or inactive scanner pairing code.');
    }

    if (matched.tenant.status === 'SUSPENDED' || !matched.isActive) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid or inactive scanner pairing code.');
    }
    if (!matched.pairingExpiresAt || matched.pairingExpiresAt <= new Date()) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Scanner pairing code has expired. Generate a new code.');
    }

    this.failedPairingAttempts.delete(attemptKey);

    const rawKioskToken = `lp_kiosk_${randomBytes(24).toString('hex')}`;
    const tokenHash = sha256Hex(rawKioskToken);

    await withTenantContext(
      matched.tenantId,
      async (tx) => {
        await tx.biometricDevice.update({
          where: { id: matched.id },
          data: {
            apiKeyHash: tokenHash,
            apiKeyPrefix: rawKioskToken.slice(0, 15),
            pairingCodeHash: null,
            pairingExpiresAt: null,
            pairedAt: new Date(),
            lastHeartbeatAt: new Date(),
          },
        });
      },
      { client: this.prisma },
    );

    return {
      kioskToken: rawKioskToken,
      device: {
        id: matched.id,
        name: matched.name,
        deviceCode: matched.deviceCode,
      },
      tenant: {
        name: matched.tenant.name,
        subdomainSlug: matched.tenant.subdomainSlug,
      },
    };
  }

  async authenticateKiosk(rawToken?: string): Promise<AuthenticatedKioskContext> {
    if (!rawToken || !rawToken.trim()) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Missing kiosk scanner authentication token.');
    }

    const keyHash = sha256Hex(rawToken.trim());
    const found = await withPlatformContext(async (tx) => {
      return tx.biometricDevice.findFirst({
        where: { apiKeyHash: keyHash },
        include: {
          tenant: { select: { id: true, name: true, subdomainSlug: true, status: true } },
        },
      });
    }, this.prisma);

    if (!found) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid or rotated kiosk scanner token.');
    }
    if (found.deviceRole !== 'KIOSK_SCANNER') {
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        'Legacy biometric gateway credentials cannot access kiosk endpoints.',
      );
    }
    if (found.tenant.status === 'SUSPENDED') {
      throw new AppError(403, ERROR_CODES.TENANT_SUSPENDED, 'Library tenant is suspended.');
    }
    if (!found.isActive) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Scanner device has been deactivated by library owner.');
    }

    return {
      deviceId: found.id,
      tenantId: found.tenantId,
      deviceCode: found.deviceCode,
      deviceName: found.name,
      tenantName: found.tenant.name,
      subdomainSlug: found.tenant.subdomainSlug,
    };
  }

  async recordHeartbeat(kiosk: AuthenticatedKioskContext) {
    return withTenantContext(
      kiosk.tenantId,
      async (tx) => {
        const [setting, updatedDevice, enrolledCount] = await Promise.all([
          tx.librarySetting.findFirst({
            where: { tenantId: kiosk.tenantId },
            select: {
              gateFaceEnabled: true,
              gateFaceAutoAttendanceEnabled: true,
              gateFaceLivenessRequired: true,
              gateFacePadMode: true,
              gateFacePadThreshold: true,
              timezone: true,
            },
          }),
          tx.biometricDevice.update({
            where: { id: kiosk.deviceId },
            data: { lastHeartbeatAt: new Date() },
            select: { id: true, name: true, deviceCode: true, isActive: true, lastHeartbeatAt: true },
          }),
          tx.studentFaceProfile.count({
            where: { tenantId: kiosk.tenantId, status: 'ACTIVE' },
          }),
        ]);

        const [engineStatus, padStatus] = await Promise.all([
          this.faceEngine.getStatus(),
          this.padEngine.getStatus(),
        ]);

        return {
          device: updatedDevice,
          tenant: { name: kiosk.tenantName, subdomainSlug: kiosk.subdomainSlug },
          config: {
            gateFaceEnabled: setting?.gateFaceEnabled ?? false,
            gateFaceAutoAttendanceEnabled: setting?.gateFaceAutoAttendanceEnabled ?? false,
            livenessRequired: setting?.gateFaceLivenessRequired ?? true,
            gateFacePadMode: (setting?.gateFacePadMode as GateFacePadMode) ?? 'OFF',
            gateFacePadThreshold: setting?.gateFacePadThreshold ?? DEFAULT_FACE_PAD_THRESHOLD,
            timezone: setting?.timezone ?? 'Asia/Kolkata',
            enrolledCount,
            engineAvailable: engineStatus.available,
            padAvailable: padStatus.available,
          },
        };
      },
      { client: this.prisma },
    );
  }

  async issueLivenessChallenge(tenantId: string, deviceId: string) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const device = await tx.biometricDevice.findFirst({
          where: { id: deviceId, tenantId, deviceRole: 'KIOSK_SCANNER', isActive: true },
          select: { id: true },
        });
        if (!device) {
          throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Scanner device is inactive or unauthorized.');
        }

        const sequence = pickRandomChallengeSequence();
        const rawNonce = randomBytes(20).toString('hex');
        const expiresAt = new Date(Date.now() + 30_000);

        const challenge = await tx.gateLivenessChallenge.create({
          data: {
            tenantId,
            deviceId: device.id,
            challengeSequence: sequence as unknown as Prisma.InputJsonValue,
            nonceHash: sha256Hex(rawNonce),
            status: 'ISSUED',
            expiresAt,
          },
        });

        return {
          challengeId: challenge.id,
          challengeNonce: rawNonce,
          sequence,
          expiresAt,
        };
      },
      { client: this.prisma },
    );
  }

  async verifyFaceVirtualGate(params: {
    tenantId: string;
    deviceId: string;
    input: KioskVerifyFaceInput | OwnerVirtualTestVerifyFaceInput;
    allowTimeSimulation?: boolean;
  }) {
    const { tenantId, deviceId, input, allowTimeSimulation = false } = params;
    const ownerInput = allowTimeSimulation
      ? (input as OwnerVirtualTestVerifyFaceInput)
      : undefined;
    const isTimeOverride = Boolean(
      allowTimeSimulation && (ownerInput?.simulatedDate || ownerInput?.simulatedTime),
    );
    const nowReal = new Date();

    const settingsAndRateCheck = await withTenantContext(
      tenantId,
      async (tx) => {
        const oneMinAgo = new Date(Date.now() - 60_000);
        const [setting, device, recentFailures] = await Promise.all([
          tx.librarySetting.findFirst({
            where: { tenantId },
            select: {
              timezone: true,
              gateFaceEnabled: true,
              gateFaceAutoAttendanceEnabled: true,
              gateFaceThreshold: true,
              gateFaceMarginGap: true,
              gateFaceLivenessRequired: true,
              gateFacePadMode: true,
              gateFacePadThreshold: true,
              biometricEarlyEntryMinutes: true,
              biometricEntryCutoffMode: true,
              biometricEntryCutoffMinutes: true,
              biometricDuplicateCooldownSeconds: true,
            },
          }),
          tx.biometricDevice.findFirst({
            where: { id: deviceId, tenantId, deviceRole: 'KIOSK_SCANNER' },
            select: { id: true, isActive: true, name: true, deviceRole: true },
          }),
          tx.accessGateEvent.count({
            where: {
              tenantId,
              deviceId,
              credentialType: 'FACE_1TON',
              decision: 'DENY',
              createdAt: { gte: oneMinAgo },
            },
          }),
        ]);
        return { setting, device, recentFailures };
      },
      { readOnly: true, client: this.prisma },
    );

    const setting = settingsAndRateCheck.setting;
    const padMode: GateFacePadMode = (setting?.gateFacePadMode as GateFacePadMode) ?? 'OFF';
    let padEval: PadEvaluationResult | null = null;
    const zoned = getZonedDateTimeParts(nowReal, setting?.timezone ?? 'Asia/Kolkata');
    const localDateIso =
      (allowTimeSimulation ? ownerInput?.simulatedDate : undefined) ??
      `${zoned.year}-${String(zoned.month).padStart(2, '0')}-${String(zoned.day).padStart(2, '0')}`;
    const localTimeHhMm =
      (allowTimeSimulation ? ownerInput?.simulatedTime : undefined) ??
      `${String(zoned.hour).padStart(2, '0')}:${String(zoned.minute).padStart(2, '0')}`;
    const evaluatedAt = isTimeOverride
      ? new Date(`${localDateIso}T${localTimeHhMm}:00.000Z`)
      : nowReal;

    const writePadAuditInTx = async (tx: Prisma.TransactionClient, eventId: string) => {
      if (!padEval || padMode === 'OFF') return;
      await tx.auditLog.create({
        data: {
          tenantId,
          actorId: null,
          actorRole: null,
          action: 'SMART_GATE_PAD_EVALUATED',
          entityType: 'AccessGateEvent',
          entityId: eventId,
          metadata: {
            deviceId,
            padMode,
            padDecision: padEval.decision,
            padScore: padEval.padScore,
            printScore: padEval.printScore,
            replayScore: padEval.replayScore,
            margin: padEval.margin,
            crossCropSimilarity: padEval.crossCropSimilarity,
            challengeVerified: padEval.challengeVerified,
            challengeDetails: padEval.challengeDetails,
            modelVersion: padEval.modelVersion,
            yunetModelVersion: padEval.yunetModelVersion,
            latencyMs: padEval.latencyMs,
            reasonCode: padEval.reasonCode,
            limitationNotes: padEval.limitationNotes,
          } as unknown as Prisma.InputJsonValue,
        },
      });
    };

    const persistVirtualDenial = async (opts: {
      reasonCode: string;
      reasonMessage: string;
      studentId?: string | null;
      studentName?: string | null;
      admissionId?: string | null;
      matchConfidence?: number | null;
      secondBestConfidence?: number | null;
      modelVersion?: string | null;
      livenessPassed?: boolean | null;
      challengeId?: string | null;
    }) => {
      const currentPadDecision: PadDecision = padEval?.decision ?? (padMode === 'OFF' ? 'SKIPPED' : 'ERROR');
      return withTenantContext(
        tenantId,
        async (tx) => {
          const evt = await tx.accessGateEvent.create({
            data: {
              tenantId,
              deviceId: settingsAndRateCheck.device?.id ?? null,
              studentId: opts.studentId ?? null,
              deviceUserId: 'FACE_1TON',
              admissionId: opts.admissionId ?? null,
              commandId: null, // NEVER issue real door command in Phase 1
              attendanceId: null, // NEVER touch Attendance in Phase 1
              credentialType: 'FACE_1TON',
              direction: 'ENTRY',
              decision: 'DENY',
              reasonCode: opts.reasonCode,
              reasonMessage: opts.reasonMessage.slice(0, 255),
              evaluatedAt,
              localDate: localDateIso,
              localTime: localTimeHhMm,
              entryConfirmed: false,
              isSimulated: true,
              isVirtualGate: true,
              matchConfidence: opts.matchConfidence ?? null,
              secondBestConfidence: opts.secondBestConfidence ?? null,
              modelVersion: opts.modelVersion ?? null,
              livenessPassed: opts.livenessPassed ?? null,
              challengeId: opts.challengeId ?? null,
              simulatedAttendanceStatus: null,
              padMode,
              padDecision: currentPadDecision,
              padScore: padEval?.padScore ?? null,
              padModelVersion: padEval?.modelVersion ?? null,
              padLatencyMs: padEval?.latencyMs ?? null,
              padReasonCode: padEval?.reasonCode ?? null,
            },
          });
          await writePadAuditInTx(tx, evt.id);
          return {
            decision: 'DENY' as const,
            reasonCode: opts.reasonCode,
            reasonMessage: opts.reasonMessage,
            isVirtualGateOnly: true as const,
            simulatedDoorState: 'LOCKED_VIRTUAL' as const,
            simulatedAttendanceStatus: null,
            student: opts.studentId
              ? { id: opts.studentId, fullName: opts.studentName ?? 'Student' }
              : null,
            matchedShift: null,
            livenessPassed: opts.livenessPassed ?? false,
            matchConfidence: opts.matchConfidence ?? null,
            padMode,
            padDecision: currentPadDecision,
            padScore: padEval?.padScore ?? null,
            padReasonCode: padEval?.reasonCode ?? null,
            event: evt,
          };
        },
        { client: this.prisma },
      );
    };

    if (!settingsAndRateCheck.device || !settingsAndRateCheck.device.isActive) {
      return persistVirtualDenial({
        reasonCode: 'DEVICE_INACTIVE',
        reasonMessage: 'Scanner device is deactivated or unauthorized.',
      });
    }

    if (!setting?.gateFaceEnabled) {
      return persistVirtualDenial({
        reasonCode: 'GATE_DISABLED',
        reasonMessage: 'Face-First Smart Gate POC is currently disabled for this library.',
      });
    }

    if (settingsAndRateCheck.recentFailures >= 25) {
      return persistVirtualDenial({
        reasonCode: 'RATE_LIMITED',
        reasonMessage: 'Too many failed verification attempts. Wait 60 seconds or ask staff for help.',
      });
    }

    // 1. Validate server-issued one-time randomized liveness challenge
    let livenessPassed = false;
    let challengeId: string | null = null;
    if (setting.gateFaceLivenessRequired) {
      if (!input.liveness) {
        return persistVirtualDenial({
          reasonCode: 'LIVENESS_FAILED',
          reasonMessage: 'Active liveness verification is required before scanning.',
          livenessPassed: false,
        });
      }

      const livenessResult = await withTenantContext(
        tenantId,
        async (tx) => {
          const ch = await tx.gateLivenessChallenge.findFirst({
            where: { id: input.liveness!.challengeId, tenantId, deviceId },
          });
          if (!ch) {
            return { ok: false as const, code: 'LIVENESS_FAILED', msg: 'Liveness challenge not found for this scanner.' };
          }
          if (ch.status !== 'ISSUED') {
            return { ok: false as const, code: 'CHALLENGE_REPLAYED', msg: 'Liveness challenge was already used. Please try again.' };
          }
          if (ch.expiresAt <= new Date()) {
            await tx.gateLivenessChallenge.update({
              where: { id: ch.id },
              data: { status: 'EXPIRED' },
            });
            return { ok: false as const, code: 'CHALLENGE_EXPIRED', msg: 'Liveness challenge expired. Hold steady and retry.' };
          }

          const providedHash = sha256Hex(input.liveness!.challengeNonce);
          const aBuf = Buffer.from(providedHash, 'utf8');
          const bBuf = Buffer.from(ch.nonceHash, 'utf8');
          if (aBuf.length !== bBuf.length || !timingSafeEqual(aBuf, bBuf)) {
            return { ok: false as const, code: 'LIVENESS_FAILED', msg: 'Invalid liveness challenge nonce.' };
          }

          const expectedSeq = Array.isArray(ch.challengeSequence)
            ? (ch.challengeSequence as LivenessChallengeType[])
            : [];
          const providedSteps = input.liveness!.completedSteps;
          const actionOrderValid =
            expectedSeq.length >= 2 &&
            providedSteps.length === expectedSeq.length &&
            expectedSeq.every((expectedAction, idx) => providedSteps[idx]?.action === expectedAction);

          // Enforce realistic monotonic challenge timing (blocks instant forged bursts)
          let timingValid = true;
          for (let i = 1; i < providedSteps.length; i += 1) {
            const deltaMs = providedSteps[i]!.capturedAtMs - providedSteps[i - 1]!.capturedAtMs;
            if (deltaMs < 150 || deltaMs > 25_000) {
              timingValid = false;
              break;
            }
          }

          const seqValid = actionOrderValid && timingValid;

          await tx.gateLivenessChallenge.update({
            where: { id: ch.id },
            data: { status: seqValid ? 'USED' : 'FAILED', usedAt: new Date() },
          });

          if (!actionOrderValid) {
            return {
              ok: false as const,
              code: 'LIVENESS_FAILED',
              msg: 'Randomized liveness challenge sequence mismatch.',
            };
          }
          if (!timingValid) {
            return {
              ok: false as const,
              code: 'LIVENESS_FAILED',
              msg: 'Suspicious liveness step timing detected. Perform each prompt naturally.',
            };
          }
          return { ok: true as const, challengeId: ch.id };
        },
        { client: this.prisma },
      );

      if (!livenessResult.ok) {
        return persistVirtualDenial({
          reasonCode: livenessResult.code,
          reasonMessage: livenessResult.msg,
          livenessPassed: false,
          challengeId: input.liveness.challengeId,
        });
      }

      livenessPassed = true;
      challengeId = livenessResult.challengeId;
    }

    // 2. Server-side image quality validation, multi-frame pixel motion & SFace extraction
    const stepValidatedFrames: Array<{ rgb112: Uint8Array; embedding: number[] }> = [];
    if (setting.gateFaceLivenessRequired && input.liveness) {
      for (const step of input.liveness.completedSteps) {
        try {
          const quality = await this.faceEngine.validateSampleQuality(step.imageBase64);
          const extracted = await this.faceEngine.extractEmbedding(step.imageBase64);
          stepValidatedFrames.push({ rgb112: quality.rgb112, embedding: extracted.embedding });
        } catch (err) {
          if (err instanceof AppError && err.statusCode === 503) {
            throw err;
          }
          return persistVirtualDenial({
            reasonCode: 'IMAGE_QUALITY_REJECTED',
            reasonMessage:
              err instanceof Error
                ? `Liveness frame rejected: ${err.message}`
                : 'Liveness frame quality rejected.',
            livenessPassed: false,
            challengeId,
          });
        }
      }
    }

    const probeVectors = [];
    let firstProbeRgb: Uint8Array | null = null;
    for (const sample of input.samples) {
      if (sample.faceCount !== 1) {
        return persistVirtualDenial({
          reasonCode: 'MULTIPLE_FACES',
          reasonMessage: 'Multiple faces detected. Only one student may stand in front of the scanner.',
          livenessPassed,
          challengeId,
        });
      }
      try {
        const q = await this.faceEngine.validateSampleQuality(sample.imageBase64);
        if (!firstProbeRgb) firstProbeRgb = q.rgb112;
        probeVectors.push(await this.faceEngine.extractEmbedding(sample.imageBase64));
      } catch (err) {
        if (err instanceof AppError && err.statusCode === 503) {
          throw err;
        }
        return persistVirtualDenial({
          reasonCode: 'IMAGE_QUALITY_REJECTED',
          reasonMessage: err instanceof Error ? err.message : 'Face image quality rejected.',
          livenessPassed,
          challengeId,
        });
      }
    }

    const probeCentroid = computeAverageCentroid(probeVectors.map((v) => v.embedding));
    const modelVersion = probeVectors[0]!.modelVersion;

    // Server-side multi-frame pixel difference + same-person identity consistency check
    if (setting.gateFaceLivenessRequired && stepValidatedFrames.length > 0 && firstProbeRgb) {
      const sequenceFrames = [...stepValidatedFrames.map((s) => s.rgb112), firstProbeRgb];
      for (let i = 1; i < sequenceFrames.length; i += 1) {
        const diff = computeFrameDifference(sequenceFrames[i - 1]!, sequenceFrames[i]!);
        if (diff.identicalPixels || diff.meanAbsDiff < 1.2) {
          return persistVirtualDenial({
            reasonCode: 'LIVENESS_FAILED',
            reasonMessage:
              'Static or frozen frames detected across liveness steps. Stand live in front of the camera.',
            modelVersion,
            livenessPassed: false,
            challengeId,
          });
        }
      }

      const consistencyFloor = Math.max(
        0.3,
        (setting.gateFaceThreshold ?? DEFAULT_FACE_MATCH_THRESHOLD) - 0.1,
      );
      for (const stepFrame of stepValidatedFrames) {
        const sim = cosineSimilarity(stepFrame.embedding, probeCentroid);
        if (sim < consistencyFloor) {
          return persistVirtualDenial({
            reasonCode: 'LIVENESS_FAILED',
            reasonMessage:
              'Face identity changed between liveness steps and final verification.',
            modelVersion,
            livenessPassed: false,
            challengeId,
          });
        }
      }
    }

    // 2B. Phase 2B Passive Anti-Spoofing (PAD) + Cross-Crop Binding + Independent Challenge Evidence
    if (padMode === 'LOG_ONLY' || padMode === 'ENFORCE') {
      padEval = await this.padEngine.evaluateVerificationEvidence({
        wideContextBase64: input.samples[0]?.wideContextBase64,
        tightProbeBase64: input.samples[0]!.imageBase64,
        tightProbeEmbedding: probeVectors[0]!.embedding,
        faceEngine: this.faceEngine,
        challengeSteps:
          setting.gateFaceLivenessRequired && input.liveness
            ? input.liveness.completedSteps.map((s) => ({
                action: s.action,
                imageBase64: s.imageBase64,
                wideContextBase64: s.wideContextBase64,
              }))
            : undefined,
        padThreshold: setting.gateFacePadThreshold ?? DEFAULT_FACE_PAD_THRESHOLD,
        verifyChallengeEvidence: Boolean(setting.gateFaceLivenessRequired && input.liveness),
      });

      if (padMode === 'ENFORCE' && padEval.decision !== 'PASS') {
        const failReason = padEval.reasonCode ?? 'PAD_UNAVAILABLE';
        if (failReason === 'LIVENESS_FAILED') {
          livenessPassed = false;
        }
        return persistVirtualDenial({
          reasonCode: failReason,
          reasonMessage: padEval.reasonMessage,
          modelVersion,
          livenessPassed,
          challengeId,
        });
      }
    }

    // 3. Tenant-scoped 1:N matching (encrypted embeddings decrypted ONLY in memory inside tenant scope)
    const activeProfiles = await withTenantContext(
      tenantId,
      async (tx) => {
        return tx.studentFaceProfile.findMany({
          where: { tenantId, status: 'ACTIVE', embeddingDim: probeCentroid.length },
          select: { studentId: true, embeddingEnc: true },
        });
      },
      { readOnly: true, client: this.prisma },
    );

    const enrolledCandidates = activeProfiles.map((p) => ({
      studentId: p.studentId,
      embedding: decryptEmbeddingVector(p.embeddingEnc, this.env),
    }));

    const matchOutcome = matchFaceEmbedding1ToN({
      probeEmbedding: probeCentroid,
      enrolledProfiles: enrolledCandidates,
      threshold: setting.gateFaceThreshold ?? DEFAULT_FACE_MATCH_THRESHOLD,
      marginGap: setting.gateFaceMarginGap ?? DEFAULT_FACE_MARGIN_GAP,
    });

    if (matchOutcome.status !== 'MATCHED') {
      return persistVirtualDenial({
        reasonCode: matchOutcome.status,
        reasonMessage:
          matchOutcome.status === 'AMBIGUOUS_MATCH'
            ? 'Ambiguous face match detected. Please retry in clearer lighting or ask staff.'
            : 'Face not recognized among active enrolled students of this library.',
        matchConfidence: Number(matchOutcome.bestScore.toFixed(4)),
        secondBestConfidence:
          matchOutcome.secondBestScore !== null
            ? Number(matchOutcome.secondBestScore.toFixed(4))
            : null,
        modelVersion,
        livenessPassed,
        challengeId,
      });
    }

    // 4. Authoritative Membership, Booking, Shift & Cooldown Check (ZERO real Attendance / DoorCommand writes!)
    return withTenantContext(
      tenantId,
      async (tx) => {
        const authRes = await authorizeStudentMembershipAndShiftInTx(tx, {
          tenantId,
          studentId: matchOutcome.studentId,
          localDateIso,
          localTimeHhMm,
          evaluatedAt,
          earlyEntryMinutes: setting.biometricEarlyEntryMinutes ?? 15,
          entryCutoffMode:
            (setting.biometricEntryCutoffMode as 'SHIFT_END' | 'MINUTES_AFTER_START') ??
            'SHIFT_END',
          entryCutoffMinutes: setting.biometricEntryCutoffMinutes,
          duplicateCooldownSeconds: setting.biometricDuplicateCooldownSeconds ?? 60,
        });

        if (!authRes) {
          const evt = await tx.accessGateEvent.create({
            data: {
              tenantId,
              deviceId,
              deviceUserId: 'FACE_1TON',
              credentialType: 'FACE_1TON',
              decision: 'DENY',
              reasonCode: 'UNKNOWN_FACE',
              reasonMessage: 'Matched profile student no longer exists in this library.',
              evaluatedAt,
              localDate: localDateIso,
              localTime: localTimeHhMm,
              entryConfirmed: false,
              isSimulated: true,
              isVirtualGate: true,
              matchConfidence: Number(matchOutcome.bestScore.toFixed(4)),
              secondBestConfidence:
                matchOutcome.secondBestScore !== null
                  ? Number(matchOutcome.secondBestScore.toFixed(4))
                  : null,
              modelVersion,
              livenessPassed,
              challengeId,
              padMode,
              padDecision: padEval?.decision ?? 'SKIPPED',
              padScore: padEval?.padScore ?? null,
              padModelVersion: padEval?.modelVersion ?? null,
              padLatencyMs: padEval?.latencyMs ?? null,
              padReasonCode: padEval?.reasonCode ?? null,
            },
          });
          await writePadAuditInTx(tx, evt.id);
          return {
            decision: 'DENY' as const,
            reasonCode: 'UNKNOWN_FACE',
            reasonMessage: evt.reasonMessage,
            isVirtualGateOnly: true as const,
            simulatedDoorState: 'LOCKED_VIRTUAL' as const,
            simulatedAttendanceStatus: null,
            student: null,
            matchedShift: null,
            livenessPassed,
            matchConfidence: Number(matchOutcome.bestScore.toFixed(4)),
            padMode,
            padDecision: padEval?.decision ?? 'SKIPPED',
            padScore: padEval?.padScore ?? null,
            padReasonCode: padEval?.reasonCode ?? null,
            event: evt,
          };
        }

        if (authRes.decision === 'DENY') {
          const evt = await tx.accessGateEvent.create({
            data: {
              tenantId,
              deviceId,
              studentId: authRes.student.id,
              deviceUserId: 'FACE_1TON',
              admissionId: authRes.admissionId,
              credentialType: 'FACE_1TON',
              decision: 'DENY',
              reasonCode: authRes.reasonCode,
              reasonMessage: authRes.reasonMessage.slice(0, 255),
              evaluatedAt,
              localDate: localDateIso,
              localTime: localTimeHhMm,
              entryConfirmed: false,
              isSimulated: true,
              isVirtualGate: true,
              matchConfidence: Number(matchOutcome.bestScore.toFixed(4)),
              secondBestConfidence:
                matchOutcome.secondBestScore !== null
                  ? Number(matchOutcome.secondBestScore.toFixed(4))
                  : null,
              modelVersion,
              livenessPassed,
              challengeId,
              simulatedAttendanceStatus: null,
              padMode,
              padDecision: padEval?.decision ?? 'SKIPPED',
              padScore: padEval?.padScore ?? null,
              padModelVersion: padEval?.modelVersion ?? null,
              padLatencyMs: padEval?.latencyMs ?? null,
              padReasonCode: padEval?.reasonCode ?? null,
            },
          });
          await writePadAuditInTx(tx, evt.id);
          return {
            decision: 'DENY' as const,
            reasonCode: authRes.reasonCode,
            reasonMessage: authRes.reasonMessage,
            isVirtualGateOnly: true as const,
            simulatedDoorState: 'LOCKED_VIRTUAL' as const,
            simulatedAttendanceStatus: null,
            student: authRes.student,
            matchedShift: null,
            livenessPassed,
            matchConfidence: Number(matchOutcome.bestScore.toFixed(4)),
            padMode,
            padDecision: padEval?.decision ?? 'SKIPPED',
            padScore: padEval?.padScore ?? null,
            padReasonCode: padEval?.reasonCode ?? null,
            event: evt,
          };
        }

        // Phase 2A: Write real attendance ONLY on live kiosk verification when explicitly enabled
        // Owner Virtual Gate Testing (`allowTimeSimulation === true`) ALWAYS stays simulated (0 attendance writes)
        const shouldWriteRealAttendance =
          allowTimeSimulation !== true && Boolean(setting.gateFaceAutoAttendanceEnabled);

        if (shouldWriteRealAttendance) {
          const checkInRes = await recordShiftCheckInInTx(tx, {
            tenantId,
            studentId: authRes.student.id,
            shiftId: authRes.matchedShift.shiftId,
            date: new Date(`${authRes.matchedShift.sessionDateIso}T00:00:00.000Z`),
            checkInAt: evaluatedAt,
            status: authRes.matchedShift.statusForAttendance,
            notes: `[Smart Gate Face] Auto check-in (${authRes.matchedShift.shiftName})`,
          });

          const isCooldownPreserved =
            authRes.duplicateCooldown && checkInRes.outcome === 'REENTRY_PRESERVED';
          const attendanceAction: FaceAttendanceAction = isCooldownPreserved
            ? 'COOLDOWN_PRESERVED'
            : checkInRes.outcome;

          const reasonCode = authRes.duplicateCooldown
            ? 'DUPLICATE_COOLDOWN'
            : checkInRes.outcome === 'REENTRY_PRESERVED'
              ? 'REENTRY_ALLOWED'
              : 'ACCESS_ALLOWED';

          const reasonMessage =
            attendanceAction === 'MARKED_PRESENT'
              ? `Access granted for ${authRes.student.fullName} (${authRes.matchedShift.shiftName}): attendance marked PRESENT.`
              : attendanceAction === 'MARKED_LATE'
                ? `Access granted for ${authRes.student.fullName} (${authRes.matchedShift.shiftName}): attendance marked LATE.`
                : attendanceAction === 'COOLDOWN_PRESERVED'
                  ? `Access granted for ${authRes.student.fullName} (${authRes.matchedShift.shiftName}): already checked in (cooldown scan, original check-in preserved).`
                  : `Access granted (re-entry) for ${authRes.student.fullName} (${authRes.matchedShift.shiftName}): already checked in; original check-in preserved.`;

          const evt = await tx.accessGateEvent.create({
            data: {
              tenantId,
              deviceId,
              studentId: authRes.student.id,
              deviceUserId: 'FACE_1TON',
              shiftId: authRes.matchedShift.shiftId,
              bookingId: authRes.matchedShift.bookingId,
              admissionId: authRes.admissionId,
              commandId: null, // Physical door unlocking remains disabled in Phase 2A
              attendanceId: checkInRes.attendance.id,
              credentialType: 'FACE_1TON',
              direction: 'ENTRY',
              decision: 'ALLOW',
              reasonCode,
              reasonMessage: reasonMessage.slice(0, 255),
              evaluatedAt,
              localDate: localDateIso,
              localTime: localTimeHhMm,
              entryConfirmed: true,
              entryConfirmedAt: evaluatedAt,
              isSimulated: false,
              isVirtualGate: true,
              matchConfidence: Number(matchOutcome.bestScore.toFixed(4)),
              secondBestConfidence:
                matchOutcome.secondBestScore !== null
                  ? Number(matchOutcome.secondBestScore.toFixed(4))
                  : null,
              modelVersion,
              livenessPassed,
              challengeId,
              simulatedAttendanceStatus: null,
              attendanceAction,
              padMode,
              padDecision: padEval?.decision ?? 'SKIPPED',
              padScore: padEval?.padScore ?? null,
              padModelVersion: padEval?.modelVersion ?? null,
              padLatencyMs: padEval?.latencyMs ?? null,
              padReasonCode: padEval?.reasonCode ?? null,
            },
          });
          await writePadAuditInTx(tx, evt.id);

          await tx.auditLog.create({
            data: {
              tenantId,
              actorId: null,
              actorRole: null,
              action:
                attendanceAction === 'MARKED_PRESENT' || attendanceAction === 'MARKED_LATE'
                  ? 'SMART_GATE_FACE_ATTENDANCE_MARKED'
                  : 'SMART_GATE_FACE_REENTRY_ALLOWED',
              entityType: 'Attendance',
              entityId: checkInRes.attendance.id,
              metadata: {
                studentId: authRes.student.id,
                shiftId: authRes.matchedShift.shiftId,
                deviceId,
                attendanceAction,
                matchConfidence: Number(matchOutcome.bestScore.toFixed(4)),
              },
            },
          });

          return {
            decision: 'ALLOW' as const,
            reasonCode: evt.reasonCode,
            reasonMessage,
            duplicateCooldown: authRes.duplicateCooldown,
            isVirtualGateOnly: true as const,
            simulatedDoorState: authRes.duplicateCooldown
              ? ('COOLDOWN_SUPPRESSED' as const)
              : ('UNLOCKED_VIRTUAL' as const),
            simulatedAttendanceStatus: null,
            attendanceMarked:
              attendanceAction === 'MARKED_PRESENT' || attendanceAction === 'MARKED_LATE',
            isReentry:
              attendanceAction === 'REENTRY_PRESERVED' ||
              attendanceAction === 'COOLDOWN_PRESERVED',
            attendanceAction,
            attendanceId: checkInRes.attendance.id,
            student: authRes.student,
            matchedShift: authRes.matchedShift,
            livenessPassed,
            matchConfidence: Number(matchOutcome.bestScore.toFixed(4)),
            padMode,
            padDecision: padEval?.decision ?? 'SKIPPED',
            padScore: padEval?.padScore ?? null,
            padReasonCode: padEval?.reasonCode ?? null,
            event: evt,
          };
        }

        const evt = await tx.accessGateEvent.create({
          data: {
            tenantId,
            deviceId,
            studentId: authRes.student.id,
            deviceUserId: 'FACE_1TON',
            shiftId: authRes.matchedShift.shiftId,
            bookingId: authRes.matchedShift.bookingId,
            admissionId: authRes.admissionId,
            commandId: null, // Strictly virtual POC — NO hardware unlock command created
            attendanceId: null, // Virtual / Owner Simulation — NO Attendance row created/modified
            credentialType: 'FACE_1TON',
            decision: 'ALLOW',
            reasonCode: authRes.duplicateCooldown ? 'DUPLICATE_COOLDOWN' : 'VIRTUAL_ACCESS_ALLOWED',
            reasonMessage: authRes.reasonMessage.slice(0, 255),
            evaluatedAt,
            localDate: localDateIso,
            localTime: localTimeHhMm,
            entryConfirmed: false,
            isSimulated: true,
            isVirtualGate: true,
            matchConfidence: Number(matchOutcome.bestScore.toFixed(4)),
            secondBestConfidence:
              matchOutcome.secondBestScore !== null
                ? Number(matchOutcome.secondBestScore.toFixed(4))
                : null,
            modelVersion,
            livenessPassed,
            challengeId,
            simulatedAttendanceStatus: authRes.wouldMarkAttendanceStatus,
            attendanceAction: 'SIMULATED',
            padMode,
            padDecision: padEval?.decision ?? 'SKIPPED',
            padScore: padEval?.padScore ?? null,
            padModelVersion: padEval?.modelVersion ?? null,
            padLatencyMs: padEval?.latencyMs ?? null,
            padReasonCode: padEval?.reasonCode ?? null,
          },
        });
        await writePadAuditInTx(tx, evt.id);

        return {
          decision: 'ALLOW' as const,
          reasonCode: evt.reasonCode,
          reasonMessage: authRes.reasonMessage,
          duplicateCooldown: authRes.duplicateCooldown,
          isVirtualGateOnly: true as const,
          simulatedDoorState: authRes.duplicateCooldown
            ? ('COOLDOWN_SUPPRESSED' as const)
            : ('UNLOCKED_VIRTUAL' as const),
          simulatedAttendanceStatus: authRes.wouldMarkAttendanceStatus,
          attendanceMarked: false,
          isReentry: false,
          attendanceAction: 'SIMULATED' as const,
          attendanceId: null,
          student: authRes.student,
          matchedShift: authRes.matchedShift,
          livenessPassed,
          matchConfidence: Number(matchOutcome.bestScore.toFixed(4)),
          padMode,
          padDecision: padEval?.decision ?? 'SKIPPED',
          padScore: padEval?.padScore ?? null,
          padReasonCode: padEval?.reasonCode ?? null,
          event: evt,
        };
      },
      { client: this.prisma },
    );
  }
}
