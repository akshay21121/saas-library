import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { signAccessToken } from '../modules/auth/tokens.js';
import { OnnxSfaceFaceEngine, type FaceEmbeddingEngine } from '../modules/gate/faceEngine.service.js';
import type { FacePadEngine, PadEvaluationResult } from '../modules/gate/padEngine.service.js';
import { SmartGateService } from '../modules/gate/smartGate.service.js';
import { computeBufferSha256, ensureVerifiedModelAsset } from '../scripts/downloadFaceModels.js';
import { AppError } from '../utils/errors.js';
import {
  ERROR_CODES,
  l2NormalizeEmbedding,
  SFACE_EMBEDDING_DIM,
  SFACE_MODEL_VERSION,
  SFACE_PREPROCESS_VERSION,
} from '@librarypilot/shared';

function makeBasisVector(weights: Record<number, number>): number[] {
  const vec = new Array<number>(SFACE_EMBEDDING_DIM).fill(0);
  for (const [idxStr, val] of Object.entries(weights)) {
    vec[Number(idxStr)] = val;
  }
  return l2NormalizeEmbedding(vec);
}

function makeFakeBase64Sample(tag: string, frameSeed = Math.floor(Math.random() * 1_000_000)): string {
  const raw = `${tag}:${frameSeed}:${'X'.repeat(80)}`;
  return `data:image/jpeg;base64,${Buffer.from(raw, 'utf8').toString('base64')}`;
}

function decodeTagFromBase64(imageBase64: string): { tag: string; seedByte: number } {
  const cleaned = imageBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '').trim();
  const text = Buffer.from(cleaned, 'base64').toString('utf8');
  const [tag = 'UNKNOWN_PERSON', seedStr = '0'] = text.split(':');
  const seedNum = Number(seedStr) || 0;
  return { tag, seedByte: seedNum % 250 };
}

function createFakeFaceEngine(): FaceEmbeddingEngine & { setAvailable: (val: boolean) => void } {
  let available = true;
  const tagMap = new Map<string, number[]>([
    ['STUDENT_A', makeBasisVector({ 0: 1 })],
    ['STUDENT_A_DUPLICATE', makeBasisVector({ 0: 0.99, 1: 0.05 })],
    ['STUDENT_B_EXPIRED', makeBasisVector({ 1: 1 })],
    ['STUDENT_NIGHT', makeBasisVector({ 2: 1 })],
    ['STUDENT_TWIN_LOOKALIKE', makeBasisVector({ 0: 0.71, 2: 0.704 })],
    ['UNKNOWN_PERSON', makeBasisVector({ 10: 1 })],
    ['OTHER_TENANT_STUDENT', makeBasisVector({ 15: 1 })],
  ]);

  return {
    setAvailable: (val: boolean) => {
      available = val;
    },
    getStatus: async () => ({
      available,
      modelVersion: SFACE_MODEL_VERSION,
      preprocessVersion: SFACE_PREPROCESS_VERSION,
      modelPath: '/mock/models/face_recognition_sface_2021dec_int8.onnx',
      ...(available ? {} : { reason: 'Mocked offline ONNX model' }),
    }),
    validateSampleQuality: async (imageBase64: string) => {
      const { tag, seedByte } = decodeTagFromBase64(imageBase64);
      if (tag.startsWith('BLURRY_OR_DARK')) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Captured image is too blurry. Hold steady and try again.');
      }
      // Fill distinct pixel patterns per frame seed so frozen-frame MAE detection works deterministically
      const rgb112 = new Uint8Array(112 * 112 * 3);
      for (let i = 0; i < rgb112.length; i += 1) {
        rgb112[i] = (i + seedByte * 37) % 251;
      }
      return {
        rgb112,
        width: 112,
        height: 112,
        brightness: 128,
        sharpnessScore: 14,
        qualityScore: 0.92,
      };
    },
    extractEmbedding: async (imageBase64: string) => {
      if (!available) {
        throw new AppError(503, ERROR_CODES.INTERNAL_ERROR, 'Face recognition engine unavailable');
      }
      const { tag } = decodeTagFromBase64(imageBase64);
      if (tag.startsWith('BLURRY_OR_DARK')) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Captured image is too dark or overexposed.');
      }
      const vec = tagMap.get(tag) ?? makeBasisVector({ 25: 1 });
      return {
        embedding: vec,
        qualityScore: 0.91,
        modelVersion: SFACE_MODEL_VERSION,
        preprocessVersion: SFACE_PREPROCESS_VERSION,
      };
    },
  };
}

function createSmartGateMockPrisma() {
  const tenantA = '11111111-1111-4111-8111-111111111111';
  const tenantB = '22222222-2222-4222-8222-222222222222';
  const ownerAId = 'aaaaaaaa-0000-4000-8000-000000000001';
  const ownerBId = 'bbbbbbbb-0000-4000-8000-000000000001';
  const sessionAId = 'aaaaaaaa-1111-4111-8111-000000000001';
  const sessionBId = 'bbbbbbbb-1111-4111-8111-000000000001';

  const studentAId = 'aaaaaaaa-2222-4222-8222-000000000001';
  const studentBExpiredId = 'aaaaaaaa-2222-4222-8222-000000000002';
  const studentNightId = 'aaaaaaaa-2222-4222-8222-000000000003';
  const studentOtherTenantId = 'bbbbbbbb-2222-4222-8222-000000000001';

  const shiftAfternoonId = 'aaaaaaaa-3333-4333-8333-000000000001';
  const shiftNightId = 'aaaaaaaa-3333-4333-8333-000000000002';
  const shiftAllDayId = 'aaaaaaaa-3333-4333-8333-000000000004';
  const legacyGatewayDevId = 'aaaaaaaa-4444-4444-8444-000000000099';
  const legacyGatewayRawKey = 'lp_bio_legacy_gateway_secret_key_123456';

  const todayIso = new Date().toISOString().slice(0, 10);
  const nextMonthIso = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const pastStartIso = new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10);
  const expiredEndIso = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10);

  const tenants = new Map<string, any>([
    [tenantA, { id: tenantA, name: 'Test5 Library', subdomainSlug: 'test5', status: 'ACTIVE' }],
    [tenantB, { id: tenantB, name: 'Other Library', subdomainSlug: 'other', status: 'ACTIVE' }],
  ]);

  const users = new Map<string, any>([
    [ownerAId, { id: ownerAId, tenantId: tenantA, role: 'LIBRARY_OWNER', isActive: true, tenant: tenants.get(tenantA) }],
    [ownerBId, { id: ownerBId, tenantId: tenantB, role: 'LIBRARY_OWNER', isActive: true, tenant: tenants.get(tenantB) }],
  ]);

  const sessions = new Map<string, any>([
    [sessionAId, { id: sessionAId, userId: ownerAId, revokedAt: null, expiresAt: new Date(Date.now() + 3600_000), user: users.get(ownerAId) }],
    [sessionBId, { id: sessionBId, userId: ownerBId, revokedAt: null, expiresAt: new Date(Date.now() + 3600_000), user: users.get(ownerBId) }],
  ]);

  const librarySettings = new Map<string, any>([
    [
      'ls-a',
      {
        id: 'ls-a',
        tenantId: tenantA,
        timezone: 'Asia/Kolkata',
        biometricAccessEnabled: true, // enabled in test to verify cross-role KIOSK token CANNOT touch biometric endpoints!
        biometricEarlyEntryMinutes: 15,
        biometricEntryCutoffMode: 'SHIFT_END',
        biometricEntryCutoffMinutes: null,
        biometricDuplicateCooldownSeconds: 60,
        gateFaceEnabled: false,
        gateFaceAutoAttendanceEnabled: false,
        gateFaceThreshold: 0.42,
        gateFaceMarginGap: 0.08,
        gateFaceLivenessRequired: true,
        gateFacePadMode: 'OFF',
        gateFacePadThreshold: 0.7,
        gateFaceRetentionDays: 30,
      },
    ],
    [
      'ls-b',
      {
        id: 'ls-b',
        tenantId: tenantB,
        timezone: 'Asia/Kolkata',
        biometricAccessEnabled: false,
        biometricEarlyEntryMinutes: 15,
        biometricEntryCutoffMode: 'SHIFT_END',
        biometricEntryCutoffMinutes: null,
        biometricDuplicateCooldownSeconds: 60,
        gateFaceEnabled: false,
        gateFaceAutoAttendanceEnabled: false,
        gateFaceThreshold: 0.42,
        gateFaceMarginGap: 0.08,
        gateFaceLivenessRequired: true,
        gateFacePadMode: 'OFF',
        gateFacePadThreshold: 0.7,
        gateFaceRetentionDays: 30,
      },
    ],
  ]);

  const shifts = new Map<string, any>([
    [
      shiftAfternoonId,
      {
        id: shiftAfternoonId,
        tenantId: tenantA,
        name: 'Afternoon',
        shortLabel: 'A',
        startTime: '12:00',
        endTime: '18:00',
        isOvernight: false,
        workingDays: [1, 2, 3, 4, 5, 6, 7],
        isActive: true,
      },
    ],
    [
      shiftNightId,
      {
        id: shiftNightId,
        tenantId: tenantA,
        name: 'Night Owl',
        shortLabel: 'N',
        startTime: '22:00',
        endTime: '05:00',
        isOvernight: true,
        workingDays: [1, 2, 3, 4, 5, 6, 7],
        isActive: true,
      },
    ],
    [
      shiftAllDayId,
      {
        id: shiftAllDayId,
        tenantId: tenantA,
        name: '24x7 Flex',
        shortLabel: 'F',
        startTime: '00:00',
        endTime: '23:59',
        isOvernight: false,
        workingDays: [1, 2, 3, 4, 5, 6, 7],
        isActive: true,
      },
    ],
  ]);

  const students = new Map<string, any>([
    [
      studentAId,
      { id: studentAId, tenantId: tenantA, fullName: 'Aarav Afternoon', phone: '9800000001', isActive: true, admissions: [], bookings: [] },
    ],
    [
      studentBExpiredId,
      { id: studentBExpiredId, tenantId: tenantA, fullName: 'Bhavna Expired', phone: '9800000002', isActive: true, admissions: [], bookings: [] },
    ],
    [
      studentNightId,
      { id: studentNightId, tenantId: tenantA, fullName: 'Nikhil Night', phone: '9800000003', isActive: true, admissions: [], bookings: [] },
    ],
    [
      studentOtherTenantId,
      { id: studentOtherTenantId, tenantId: tenantB, fullName: 'Tenant B Student', phone: '9800000099', isActive: true, admissions: [], bookings: [] },
    ],
  ]);

  const admissions = new Map<string, any>([
    [
      'adm-a',
      {
        id: 'adm-a',
        tenantId: tenantA,
        studentId: studentAId,
        status: 'ACTIVE',
        startDate: new Date(`${pastStartIso}T00:00:00.000Z`),
        endDate: new Date(`${nextMonthIso}T00:00:00.000Z`),
        createdAt: new Date(),
      },
    ],
    [
      'adm-b-exp',
      {
        id: 'adm-b-exp',
        tenantId: tenantA,
        studentId: studentBExpiredId,
        status: 'EXPIRED',
        startDate: new Date(`${pastStartIso}T00:00:00.000Z`),
        endDate: new Date(`${expiredEndIso}T00:00:00.000Z`),
        createdAt: new Date(),
      },
    ],
    [
      'adm-night',
      {
        id: 'adm-night',
        tenantId: tenantA,
        studentId: studentNightId,
        status: 'ACTIVE',
        startDate: new Date(`${pastStartIso}T00:00:00.000Z`),
        endDate: new Date(`${nextMonthIso}T00:00:00.000Z`),
        createdAt: new Date(),
      },
    ],
  ]);

  const bookings = new Map<string, any>([
    [
      'bk-a',
      {
        id: 'bk-a',
        tenantId: tenantA,
        studentId: studentAId,
        seatId: 'seat-1',
        shiftId: shiftAfternoonId,
        admissionId: 'adm-a',
        status: 'BOOKED',
        startDate: new Date(`${pastStartIso}T00:00:00.000Z`),
        endDate: new Date(`${nextMonthIso}T00:00:00.000Z`),
        reservedUntil: null,
      },
    ],
    [
      'bk-b-exp',
      {
        id: 'bk-b-exp',
        tenantId: tenantA,
        studentId: studentBExpiredId,
        seatId: 'seat-2',
        shiftId: shiftAfternoonId,
        admissionId: 'adm-b-exp',
        status: 'BOOKED',
        startDate: new Date(`${pastStartIso}T00:00:00.000Z`),
        endDate: new Date(`${expiredEndIso}T00:00:00.000Z`),
        reservedUntil: null,
      },
    ],
    [
      'bk-night',
      {
        id: 'bk-night',
        tenantId: tenantA,
        studentId: studentNightId,
        seatId: 'seat-3',
        shiftId: shiftNightId,
        admissionId: 'adm-night',
        status: 'BOOKED',
        startDate: new Date(`${pastStartIso}T00:00:00.000Z`),
        endDate: new Date(`${nextMonthIso}T00:00:00.000Z`),
        reservedUntil: null,
      },
    ],
  ]);

  const legacyKeyHash = createHash('sha256').update(legacyGatewayRawKey, 'utf8').digest('hex');
  const devices = new Map<string, any>([
    [
      legacyGatewayDevId,
      {
        id: legacyGatewayDevId,
        tenantId: tenantA,
        name: 'Legacy Fingerprint Virtual Box',
        deviceCode: 'FP-LEGACY-1',
        mode: 'VIRTUAL_POC',
        deviceRole: 'GATEWAY',
        direction: 'ENTRY',
        apiKeyHash: legacyKeyHash,
        apiKeyPrefix: 'lp_bio_legacy',
        hmacSecretEnc: 'unused',
        pairingCodeHash: null,
        pairingExpiresAt: null,
        pairedAt: null,
        requireEntryConfirmation: true,
        isActive: true,
        lastHeartbeatAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
  ]);

  const biometricIdentities = new Map<string, any>([
    [
      'bio-id-a',
      {
        id: 'bio-id-a',
        tenantId: tenantA,
        studentId: studentAId,
        deviceId: null,
        deviceUserId: 'FP-101',
        fingerLabel: 'Right Index',
        isActive: true,
      },
    ],
  ]);

  const faceProfiles = new Map<string, any>();
  const challenges = new Map<string, any>();
  const events = new Map<string, any>();
  const attendances = new Map<string, any>();
  const commands = new Map<string, any>();
  const auditLogs: any[] = [];

  const matches = (row: any, where?: any): boolean => {
    if (!where) return true;
    for (const [k, v] of Object.entries(where)) {
      if (v === undefined) continue;
      if (v instanceof Date) {
        if (!(row[k] instanceof Date) || row[k].getTime() !== v.getTime()) return false;
        continue;
      }
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
        const obj = v as any;
        if ('in' in obj && !obj.in.includes(row[k])) return false;
        if ('gte' in obj) {
          const left = row[k] instanceof Date ? row[k].getTime() : row[k];
          const right = obj.gte instanceof Date ? obj.gte.getTime() : obj.gte;
          if (!(left >= right)) return false;
        }
        if ('gt' in obj) {
          const left = row[k] instanceof Date ? row[k].getTime() : row[k];
          const right = obj.gt instanceof Date ? obj.gt.getTime() : obj.gt;
          if (!(left > right)) return false;
        }
        if ('lte' in obj) {
          const left = row[k] instanceof Date ? row[k].getTime() : row[k];
          const right = obj.lte instanceof Date ? obj.lte.getTime() : obj.lte;
          if (!(left <= right)) return false;
        }
        continue;
      }
      if (row[k] !== v) return false;
    }
    return true;
  };

  let txReadOnly = false;
  const tx: any = {
    $executeRaw: async () => 1,
    $executeRawUnsafe: async (sql: string) => {
      if (sql.includes('READ ONLY')) txReadOnly = true;
      return 1;
    },
    authSession: {
      findUnique: async ({ where }: any) => sessions.get(where.id) ?? null,
    },
    librarySetting: {
      findFirst: async ({ where }: any) => [...librarySettings.values()].find((s) => matches(s, where)) ?? null,
      update: async ({ where, data }: any) => {
        if (txReadOnly) throw new Error('cannot execute UPDATE in read-only tx');
        const row = { ...librarySettings.get(where.id), ...data };
        librarySettings.set(where.id, row);
        return row;
      },
    },
    biometricDevice: {
      findMany: async ({ where }: any) =>
        [...devices.values()]
          .filter((d) => matches(d, where))
          .map((d) => ({ ...d, tenant: tenants.get(d.tenantId) })),
      findFirst: async ({ where }: any) => {
        const d = [...devices.values()].find((x) => matches(x, where));
        if (!d) return null;
        return { ...d, tenant: tenants.get(d.tenantId) };
      },
      create: async ({ data }: any) => {
        const row = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), lastHeartbeatAt: null, pairedAt: null, ...data };
        devices.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = { ...devices.get(where.id), ...data, updatedAt: new Date() };
        devices.set(where.id, row);
        return row;
      },
    },
    studentBiometricIdentity: {
      findFirst: async ({ where }: any) => {
        const found = [...biometricIdentities.values()].find((i) => matches(i, where));
        if (!found) return null;
        return { ...found, student: students.get(found.studentId) };
      },
    },
    student: {
      findMany: async ({ where }: any) =>
        [...students.values()]
          .filter((s) => matches(s, where))
          .map((s) => ({
            ...s,
            faceProfiles: [...faceProfiles.values()].filter((fp) => fp.studentId === s.id),
            admissions: [...admissions.values()].filter((a) => a.studentId === s.id),
            bookings: [...bookings.values()]
              .filter((b) => b.studentId === s.id)
              .map((b) => ({
                ...b,
                shift: shifts.get(b.shiftId) ?? null,
                seat: { seatNumber: 1 },
              })),
          })),
      findFirst: async ({ where }: any) => [...students.values()].find((s) => matches(s, where)) ?? null,
    },
    admission: {
      findMany: async ({ where }: any) => [...admissions.values()].filter((a) => matches(a, where)),
    },
    booking: {
      findMany: async ({ where }: any) =>
        [...bookings.values()]
          .filter((b) => matches(b, where))
          .map((b) => ({
            ...b,
            shift: shifts.get(b.shiftId) ?? null,
            seat: { seatNumber: 1 },
          })),
    },
    shift: {
      findMany: async ({ where }: any) => [...shifts.values()].filter((s) => matches(s, where)),
    },
    membershipRenewal: {
      findMany: async () => [],
    },
    studentFaceProfile: {
      findMany: async ({ where }: any) =>
        [...faceProfiles.values()]
          .filter((fp) => matches(fp, where))
          .map((fp) => ({ ...fp, student: students.get(fp.studentId) ?? null })),
      findFirst: async ({ where }: any) => [...faceProfiles.values()].find((fp) => matches(fp, where)) ?? null,
      count: async ({ where }: any) => [...faceProfiles.values()].filter((fp) => matches(fp, where)).length,
      create: async ({ data }: any) => {
        const row = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), revokedAt: null, ...data };
        faceProfiles.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = { ...faceProfiles.get(where.id), ...data, updatedAt: new Date() };
        faceProfiles.set(where.id, row);
        return row;
      },
      delete: async ({ where }: any) => {
        faceProfiles.delete(where.id);
      },
    },
    gateLivenessChallenge: {
      findFirst: async ({ where }: any) => [...challenges.values()].find((c) => matches(c, where)) ?? null,
      create: async ({ data }: any) => {
        const row = { id: randomUUID(), createdAt: new Date(), completedAt: null, ...data };
        challenges.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = { ...challenges.get(where.id), ...data };
        challenges.set(where.id, row);
        return row;
      },
    },
    accessGateEvent: {
      findMany: async ({ where, take }: any) => {
        const rows = [...events.values()]
          .filter((e) => matches(e, where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .map((e) => ({
            ...e,
            student: e.studentId ? students.get(e.studentId) ?? null : null,
            device: e.deviceId ? devices.get(e.deviceId) ?? null : null,
          }));
        return take ? rows.slice(0, take) : rows;
      },
      findFirst: async ({ where, orderBy }: any) => {
        let list = [...events.values()].filter((e) => matches(e, where));
        if (orderBy?.evaluatedAt === 'desc') {
          list = list.sort((a, b) => b.evaluatedAt.getTime() - a.evaluatedAt.getTime());
        }
        return list[0] ?? null;
      },
      count: async ({ where }: any) => [...events.values()].filter((e) => matches(e, where)).length,
      create: async ({ data }: any) => {
        const row = { id: randomUUID(), createdAt: new Date(), entryConfirmedAt: null, ...data };
        events.set(row.id, row);
        return row;
      },
    },
    attendance: {
      findFirst: async ({ where }: any) => [...attendances.values()].find((a) => matches(a, where)) ?? null,
      create: async ({ data }: any) => {
        const key = `${data.tenantId}:${data.studentId}:${data.shiftId}:${data.date.toISOString().slice(0, 10)}`;
        if (
          [...attendances.values()].some(
            (a) => `${a.tenantId}:${a.studentId}:${a.shiftId}:${a.date.toISOString().slice(0, 10)}` === key,
          )
        ) {
          const err: any = new Error('Unique constraint violation on attendance');
          err.code = 'P2002';
          throw err;
        }
        const row = { id: randomUUID(), createdAt: new Date(), checkOutAt: null, notes: null, ...data };
        attendances.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = { ...attendances.get(where.id), ...data };
        attendances.set(where.id, row);
        return row;
      },
      upsert: async ({ where, create }: any) => {
        const keyObj = where.tenantId_studentId_shiftId_date;
        const existing = [...attendances.values()].find(
          (a) =>
            a.tenantId === keyObj.tenantId &&
            a.studentId === keyObj.studentId &&
            a.shiftId === keyObj.shiftId &&
            a.date.getTime() === keyObj.date.getTime(),
        );
        if (existing) return existing;
        const row = { id: randomUUID(), createdAt: new Date(), checkOutAt: null, notes: null, ...create };
        attendances.set(row.id, row);
        return row;
      },
    },
    doorAccessCommand: {
      create: async ({ data }: any) => {
        const row = { id: randomUUID(), ...data };
        commands.set(row.id, row);
        return row;
      },
    },
    auditLog: {
      create: async ({ data }: any) => {
        const row = { id: randomUUID(), createdAt: new Date(), ...data };
        auditLogs.push(row);
        return row;
      },
    },
  };

  return {
    prisma: {
      $transaction: async (fn: any) => {
        txReadOnly = false;
        return fn(tx);
      },
    } as any,
    ids: {
      tenantA,
      tenantB,
      ownerAId,
      ownerBId,
      sessionAId,
      sessionBId,
      studentAId,
      studentBExpiredId,
      studentNightId,
      studentOtherTenantId,
      shiftAfternoonId,
      shiftAllDayId,
      legacyGatewayDevId,
      legacyGatewayRawKey,
      todayIso,
    },
    stores: {
      devices,
      libraries: undefined,
      auditLogs,
      faceProfiles,
      challenges,
      events,
      attendances,
      commands,
      bookings,
      librarySettings,
    },
  };
}

function makeEnrollBody(tag: string, consentAccepted = true) {
  return {
    consentAccepted,
    replaceExisting: true,
    samples: [
      { imageBase64: makeFakeBase64Sample(tag, 1), poseLabel: 'CENTER', faceCount: 1, centeredScore: 0.9, yawDeg: 0, eyeOpenScore: 0.85 },
      { imageBase64: makeFakeBase64Sample(tag, 2), poseLabel: 'LEFT', faceCount: 1, centeredScore: 0.88, yawDeg: -14, eyeOpenScore: 0.85 },
      { imageBase64: makeFakeBase64Sample(tag, 3), poseLabel: 'RIGHT', faceCount: 1, centeredScore: 0.87, yawDeg: 14, eyeOpenScore: 0.85 },
    ],
  };
}

function completeChallengeSteps(
  challenge: { challengeId: string; challengeNonce: string; sequence: Array<'BLINK' | 'TURN_LEFT' | 'TURN_RIGHT'> },
  tag: string,
  opts?: { freezeSeeds?: boolean; stepDelayMs?: number; overrideTags?: string[] },
) {
  const baseTs = Date.now() - 1000;
  const delay = opts?.stepDelayMs ?? 350;
  return {
    challengeId: challenge.challengeId,
    challengeNonce: challenge.challengeNonce,
    completedSteps: challenge.sequence.map((action, idx) => ({
      action,
      imageBase64: makeFakeBase64Sample(
        opts?.overrideTags?.[idx] ?? tag,
        opts?.freezeSeeds ? 99 : idx + 10,
      ),
      observedDelta: action === 'BLINK' ? 0.45 : 15,
      capturedAtMs: baseTs + idx * delay,
    })),
  };
}

describe('Phase 1 Face-First Smart Gate Virtual POC (Security Remediated)', () => {
  const env = loadEnv({
    NODE_ENV: 'test',
    JWT_ACCESS_SECRET: 'test-jwt-secret-key-at-least-32-chars-long',
    SMART_GATE_ENCRYPTION_KEY: 'dedicated-biometric-template-key-at-least-32',
    SMART_GATE_PAIRING_LIMIT_PER_10M: '10',
  });

  let mockDb: ReturnType<typeof createSmartGateMockPrisma>;
  let faceEngine: ReturnType<typeof createFakeFaceEngine>;
  let app: ReturnType<typeof createApp>;
  let ownerAToken: string;
  let ownerBToken: string;

  beforeEach(async () => {
    mockDb = createSmartGateMockPrisma();
    faceEngine = createFakeFaceEngine();
    app = createApp(env, mockDb.prisma, undefined, undefined, undefined, undefined, faceEngine);

    ownerAToken = await signAccessToken(
      { sub: mockDb.ids.ownerAId, sid: mockDb.ids.sessionAId, role: 'LIBRARY_OWNER', tenantId: mockDb.ids.tenantA },
      env,
    );
    ownerBToken = await signAccessToken(
      { sub: mockDb.ids.ownerBId, sid: mockDb.ids.sessionBId, role: 'LIBRARY_OWNER', tenantId: mockDb.ids.tenantB },
      env,
    );
  });

  it('defaults Face Gate to disabled, requires consent & >=3 clean samples, blocks duplicate faces and cross-tenant access', async () => {
    const wsRes = await request(app)
      .get('/api/v1/owner/gate/workspace')
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(wsRes.status).toBe(200);
    expect(wsRes.body.settings.gateFaceEnabled).toBe(false);
    expect(wsRes.body.engineStatus.available).toBe(true);

    // Reject missing consent
    const noConsent = await request(app)
      .post(`/api/v1/owner/gate/students/${mockDb.ids.studentAId}/face-enroll`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send(makeEnrollBody('STUDENT_A', false));
    expect(noConsent.status).toBe(400);

    // Reject blurry/dark sample quality error
    const blurryRes = await request(app)
      .post(`/api/v1/owner/gate/students/${mockDb.ids.studentAId}/face-enroll`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send(makeEnrollBody('BLURRY_OR_DARK', true));
    expect(blurryRes.status).toBe(400);

    // Enroll Student A cleanly with v2 dedicated encryption envelope
    const okEnroll = await request(app)
      .post(`/api/v1/owner/gate/students/${mockDb.ids.studentAId}/face-enroll`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send(makeEnrollBody('STUDENT_A', true));
    expect(okEnroll.status).toBe(201);
    expect(okEnroll.body.profile.status).toBe('ACTIVE');
    expect(okEnroll.body.profile.embeddingEnc).toBeUndefined();
    const storedProfile = [...mockDb.stores.faceProfiles.values()][0];
    expect(storedProfile.embeddingEnc.startsWith('v2:')).toBe(true);

    // Prevent duplicate face under another student in same tenant
    const dupEnroll = await request(app)
      .post(`/api/v1/owner/gate/students/${mockDb.ids.studentBExpiredId}/face-enroll`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send(makeEnrollBody('STUDENT_A_DUPLICATE', true));
    expect(dupEnroll.status).toBe(409);

    // Cross-tenant enrollment blocked
    const crossEnroll = await request(app)
      .post(`/api/v1/owner/gate/students/${mockDb.ids.studentAId}/face-enroll`)
      .set('Authorization', `Bearer ${ownerBToken}`)
      .send(makeEnrollBody('OTHER_TENANT_STUDENT', true));
    expect(crossEnroll.status).toBe(404);
  });

  it('blocks simulatedDate/Time on live kiosk, enforces strict deviceRole isolation (403), detects forged/frozen/swapped liveness, and preserves zero real Attendance or DoorCommand', async () => {
    const createScanner = await request(app)
      .post('/api/v1/owner/gate/scanners')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ name: 'Entrance Android Kiosk', deviceCode: 'kiosk-front-1' });
    expect(createScanner.status).toBe(201);
    const { device, pairingCode } = createScanner.body;

    const pairRes = await request(app)
      .post('/api/v1/kiosk/pair')
      .send({ tenantSlug: 'test5', deviceCode: 'kiosk-front-1', pairingCode });
    expect(pairRes.status).toBe(200);
    const kioskToken: string = pairRes.body.kioskToken;

    // 1. Strict Device Role Isolation (403)
    const kioskOnBioScan = await request(app)
      .post('/api/v1/biometric/scan')
      .set('X-Biometric-Key', kioskToken)
      .send({ deviceUserId: 'FP-101' });
    expect(kioskOnBioScan.status).toBe(403);

    const kioskOnBioConfirm = await request(app)
      .post('/api/v1/biometric/confirm-entry')
      .set('X-Biometric-Key', kioskToken)
      .send({ commandId: randomUUID(), outcome: 'ENTERED' });
    expect(kioskOnBioConfirm.status).toBe(403);

    const legacyOnKioskHb = await request(app)
      .post('/api/v1/kiosk/heartbeat')
      .set('X-Kiosk-Token', mockDb.ids.legacyGatewayRawKey)
      .send({});
    expect(legacyOnKioskHb.status).toBe(403);

    const legacyOnKioskCh = await request(app)
      .post('/api/v1/kiosk/challenge')
      .set('X-Kiosk-Token', mockDb.ids.legacyGatewayRawKey)
      .send({});
    expect(legacyOnKioskCh.status).toBe(403);

    // Enroll test students & enable Face Gate
    await request(app)
      .post(`/api/v1/owner/gate/students/${mockDb.ids.studentAId}/face-enroll`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send(makeEnrollBody('STUDENT_A', true));
    await request(app)
      .post(`/api/v1/owner/gate/students/${mockDb.ids.studentBExpiredId}/face-enroll`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send(makeEnrollBody('STUDENT_B_EXPIRED', true));
    await request(app)
      .post(`/api/v1/owner/gate/students/${mockDb.ids.studentNightId}/face-enroll`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send(makeEnrollBody('STUDENT_NIGHT', true));

    await request(app)
      .patch('/api/v1/owner/gate/settings')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        gateFaceEnabled: true,
        gateFaceAutoAttendanceEnabled: false,
        gateFaceThreshold: 0.42,
        gateFaceMarginGap: 0.08,
        gateFaceLivenessRequired: true,
        gateFacePadMode: 'OFF',
        gateFacePadThreshold: 0.7,
        gateFaceRetentionDays: 30,
        biometricEarlyEntryMinutes: 15,
        biometricEntryCutoffMode: 'SHIFT_END',
        biometricDuplicateCooldownSeconds: 60,
      });

    // 2. Malicious /kiosk/verify-face sending simulatedDate/simulatedTime MUST be rejected (400)
    const chForTimeSpoof = await request(app)
      .post('/api/v1/kiosk/challenge')
      .set('X-Kiosk-Token', kioskToken)
      .send({});
    const spoofTimeRes = await request(app)
      .post('/api/v1/kiosk/verify-face')
      .set('X-Kiosk-Token', kioskToken)
      .send({
        liveness: completeChallengeSteps(chForTimeSpoof.body, 'STUDENT_A'),
        samples: [{ imageBase64: makeFakeBase64Sample('STUDENT_A', 55), poseLabel: 'LIVE', faceCount: 1, centeredScore: 0.9, yawDeg: 0, eyeOpenScore: 0.85 }],
        simulatedDate: mockDb.ids.todayIso,
        simulatedTime: '12:30',
      });
    expect(spoofTimeRes.status).toBe(400);

    // Also test live /kiosk/verify-face without overrides using a 24x7 shift student
    mockDb.stores.bookings.set('bk-a-247', {
      id: 'bk-a-247',
      tenantId: mockDb.ids.tenantA,
      studentId: mockDb.ids.studentAId,
      seatId: 'seat-1',
      shiftId: mockDb.ids.shiftAllDayId,
      admissionId: 'adm-a',
      status: 'BOOKED',
      startDate: new Date(`${mockDb.ids.todayIso}T00:00:00.000Z`),
      endDate: new Date(Date.now() + 30 * 86_400_000),
      reservedUntil: null,
    });
    const chLive = await request(app)
      .post('/api/v1/kiosk/challenge')
      .set('X-Kiosk-Token', kioskToken)
      .send({});
    const liveOkRes = await request(app)
      .post('/api/v1/kiosk/verify-face')
      .set('X-Kiosk-Token', kioskToken)
      .send({
        liveness: completeChallengeSteps(chLive.body, 'STUDENT_A'),
        samples: [{ imageBase64: makeFakeBase64Sample('STUDENT_A', 77), poseLabel: 'LIVE', faceCount: 1, centeredScore: 0.9, yawDeg: 0, eyeOpenScore: 0.85 }],
      });
    expect(liveOkRes.status).toBe(200);
    expect(liveOkRes.body.decision).toBe('ALLOW');
    // Remove 24x7 shift so Afternoon 12:00-18:00 shift rules apply cleanly below
    mockDb.stores.bookings.delete('bk-a-247');
    for (const ev of mockDb.stores.events.values()) {
      ev.evaluatedAt = new Date(Date.now() - 120_000);
    }

    // 3. Forged scalar-only liveness (missing keyframe images) rejected 400
    const chScalar = await request(app).post('/api/v1/kiosk/challenge').set('X-Kiosk-Token', kioskToken).send({});
    const scalarRes = await request(app)
      .post('/api/v1/kiosk/verify-face')
      .set('X-Kiosk-Token', kioskToken)
      .send({
        liveness: {
          challengeId: chScalar.body.challengeId,
          challengeNonce: chScalar.body.challengeNonce,
          completedSteps: chScalar.body.sequence.map((action: any) => ({
            action,
            observedDelta: 15,
            capturedAtMs: Date.now(),
          })),
        },
        samples: [{ imageBase64: makeFakeBase64Sample('STUDENT_A', 80), poseLabel: 'LIVE', faceCount: 1, centeredScore: 0.9, yawDeg: 0, eyeOpenScore: 0.85 }],
      });
    expect(scalarRes.status).toBe(400);

    // 4. Static / frozen frames across challenge steps -> DENY LIVENESS_FAILED
    const chFrozen = await request(app).post('/api/v1/kiosk/challenge').set('X-Kiosk-Token', kioskToken).send({});
    const frozenRes = await request(app)
      .post('/api/v1/kiosk/verify-face')
      .set('X-Kiosk-Token', kioskToken)
      .send({
        liveness: completeChallengeSteps(chFrozen.body, 'STUDENT_A', { freezeSeeds: true }),
        samples: [{ imageBase64: makeFakeBase64Sample('STUDENT_A', 99), poseLabel: 'LIVE', faceCount: 1, centeredScore: 0.9, yawDeg: 0, eyeOpenScore: 0.85 }],
      });
    expect(frozenRes.status).toBe(200);
    expect(frozenRes.body.decision).toBe('DENY');
    expect(frozenRes.body.reasonCode).toBe('LIVENESS_FAILED');

    // 5. Suspicious instant burst timestamps (<150ms apart) -> DENY LIVENESS_FAILED
    const chBurst = await request(app).post('/api/v1/kiosk/challenge').set('X-Kiosk-Token', kioskToken).send({});
    const burstRes = await request(app)
      .post('/api/v1/kiosk/verify-face')
      .set('X-Kiosk-Token', kioskToken)
      .send({
        liveness: completeChallengeSteps(chBurst.body, 'STUDENT_A', { stepDelayMs: 10 }),
        samples: [{ imageBase64: makeFakeBase64Sample('STUDENT_A', 88), poseLabel: 'LIVE', faceCount: 1, centeredScore: 0.9, yawDeg: 0, eyeOpenScore: 0.85 }],
      });
    expect(burstRes.body.decision).toBe('DENY');
    expect(burstRes.body.reasonCode).toBe('LIVENESS_FAILED');

    // 6. Accomplice bait-and-switch (different face completes liveness, student photo held at end) -> DENY LIVENESS_FAILED
    const chSwap = await request(app).post('/api/v1/kiosk/challenge').set('X-Kiosk-Token', kioskToken).send({});
    const swapRes = await request(app)
      .post('/api/v1/kiosk/verify-face')
      .set('X-Kiosk-Token', kioskToken)
      .send({
        liveness: completeChallengeSteps(chSwap.body, 'STUDENT_A', { overrideTags: ['UNKNOWN_PERSON', 'UNKNOWN_PERSON'] }),
        samples: [{ imageBase64: makeFakeBase64Sample('STUDENT_A', 89), poseLabel: 'LIVE', faceCount: 1, centeredScore: 0.9, yawDeg: 0, eyeOpenScore: 0.85 }],
      });
    expect(swapRes.body.decision).toBe('DENY');
    expect(swapRes.body.reasonCode).toBe('LIVENESS_FAILED');

    // 7. Authorized Owner Virtual Test retains shift & overnight simulations safely
    const ownerVerifyAt = async (tag: string, timeHhMm: string, dateIso = mockDb.ids.todayIso) => {
      const ch = await request(app)
        .post(`/api/v1/owner/gate/virtual-test/${device.id}/challenge`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({});
      return request(app)
        .post(`/api/v1/owner/gate/virtual-test/${device.id}/verify-face`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          liveness: completeChallengeSteps(ch.body, tag),
          samples: [{ imageBase64: makeFakeBase64Sample(tag, 50), poseLabel: 'LIVE', faceCount: 1, centeredScore: 0.9, yawDeg: 0, eyeOpenScore: 0.85 }],
          simulatedDate: dateIso,
          simulatedTime: timeHhMm,
        });
    };

    expect((await ownerVerifyAt('STUDENT_A', '11:30')).body.reasonCode).toBe('OUTSIDE_SHIFT_WINDOW');
    const r1145 = await ownerVerifyAt('STUDENT_A', '11:45');
    expect(r1145.body.decision).toBe('ALLOW');
    expect(r1145.body.simulatedAttendanceStatus).toBe('WOULD_MARK_PRESENT');
    expect((await ownerVerifyAt('STUDENT_A', '11:45')).body.reasonCode).toBe('DUPLICATE_COOLDOWN');
    expect((await ownerVerifyAt('STUDENT_A', '18:01')).body.reasonCode).toBe('OUTSIDE_SHIFT_WINDOW');
    expect((await ownerVerifyAt('UNKNOWN_PERSON', '12:30')).body.reasonCode).toBe('UNKNOWN_FACE');
    expect((await ownerVerifyAt('STUDENT_TWIN_LOOKALIKE', '12:30')).body.reasonCode).toBe('AMBIGUOUS_MATCH');
    expect((await ownerVerifyAt('STUDENT_B_EXPIRED', '12:30')).body.reasonCode).toBe('EXPIRED_MEMBERSHIP');

    const tomorrowIso = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    expect((await ownerVerifyAt('STUDENT_NIGHT', '01:15', tomorrowIso)).body.decision).toBe('ALLOW');

    // 8. Owner Deactivate/Revoke scanner immediately invalidates active kiosk token permanently
    const revokeScannerRes = await request(app)
      .patch(`/api/v1/owner/gate/scanners/${device.id}/status`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ isActive: false });
    expect(revokeScannerRes.status).toBe(200);
    expect(revokeScannerRes.body.device.isActive).toBe(false);

    const postRevokeHb = await request(app)
      .post('/api/v1/kiosk/heartbeat')
      .set('X-Kiosk-Token', kioskToken)
      .send({});
    expect(postRevokeHb.status).toBe(401);

    // Zero Attendance & zero hardware DoorAccessCommand created across ALL face tests
    expect(mockDb.stores.attendances.size).toBe(0);
    expect(mockDb.stores.commands.size).toBe(0);
  });

  it('enforces pairing brute-force lockout & route rate limit, backward-compatible encryption key rotation, and fail-closed model checksums', async () => {
    // 1. Pairing brute-force lockout (5 wrong attempts invalidate pairing code) + 11th request hits 429 rate limiter
    const createScanner = await request(app)
      .post('/api/v1/owner/gate/scanners')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ name: 'Rate Test Kiosk', deviceCode: 'kiosk-rate-1' });
    const { pairingCode } = createScanner.body;

    for (let i = 0; i < 5; i += 1) {
      const bad = await request(app)
        .post('/api/v1/kiosk/pair')
        .send({ tenantSlug: 'test5', deviceCode: 'kiosk-rate-1', pairingCode: `BAD00${i}` });
      expect(bad.status).toBe(401);
    }

    // Even the formerly valid pairingCode is now invalidated after 5 bad guesses
    const invalidatedRes = await request(app)
      .post('/api/v1/kiosk/pair')
      .send({ tenantSlug: 'test5', deviceCode: 'kiosk-rate-1', pairingCode });
    expect(invalidatedRes.status).toBe(401);

    // Requests 7..10 -> 401; Request 11 -> 429 RATE_LIMITED
    for (let i = 7; i <= 10; i += 1) {
      await request(app)
        .post('/api/v1/kiosk/pair')
        .send({ tenantSlug: 'test5', deviceCode: 'kiosk-rate-1', pairingCode: 'WRONG9' });
    }
    const rateLimitedRes = await request(app)
      .post('/api/v1/kiosk/pair')
      .send({ tenantSlug: 'test5', deviceCode: 'kiosk-rate-1', pairingCode: 'WRONG9' });
    expect(rateLimitedRes.status).toBe(429);

    // 2. Encryption key separation & zero-downtime key rotation (v1 -> v2 -> rotated v2)
    const legacyEnv = loadEnv({
      NODE_ENV: 'test',
      JWT_ACCESS_SECRET: 'test-jwt-secret-key-at-least-32-chars-long',
    });
    const legacySvc = new SmartGateService(legacyEnv, mockDb.prisma, faceEngine);
    await legacySvc.enrollStudentFace(mockDb.ids.tenantA, mockDb.ids.studentAId, makeEnrollBody('STUDENT_A', true) as any, {
      userId: mockDb.ids.ownerAId,
      role: 'LIBRARY_OWNER',
    });
    const firstKey = [...mockDb.stores.faceProfiles.keys()][0]!;
    const v1Profile = mockDb.stores.faceProfiles.get(firstKey);
    expect(v1Profile.embeddingEnc.startsWith('v1:')).toBe(true);

    // Rotate onto dedicated key + new previous key list while keeping v1 & previous v2 readable
    const rotatedEnv = loadEnv({
      NODE_ENV: 'test',
      JWT_ACCESS_SECRET: 'test-jwt-secret-key-at-least-32-chars-long',
      SMART_GATE_ENCRYPTION_KEY: 'brand-new-rotated-biometric-key-32-chars',
      SMART_GATE_PREVIOUS_ENCRYPTION_KEYS: 'dedicated-biometric-template-key-at-least-32',
    });
    const rotatedSvc = new SmartGateService(rotatedEnv, mockDb.prisma, faceEngine);
    const scannerForSvc = await rotatedSvc.createScannerDevice(
      mockDb.ids.tenantA,
      { name: 'Svc Scanner', deviceCode: 'svc-scan-1' },
      { userId: mockDb.ids.ownerAId, role: 'LIBRARY_OWNER' },
    );
    await rotatedSvc.updateSettings(
      mockDb.ids.tenantA,
      {
        gateFaceEnabled: true,
        gateFaceAutoAttendanceEnabled: false,
        gateFaceThreshold: 0.42,
        gateFaceMarginGap: 0.08,
        gateFaceLivenessRequired: false,
        gateFacePadMode: 'OFF',
        gateFacePadThreshold: 0.7,
        gateFaceRetentionDays: 30,
        biometricEarlyEntryMinutes: 15,
        biometricEntryCutoffMode: 'SHIFT_END',
        biometricDuplicateCooldownSeconds: 60,
      },
      { userId: mockDb.ids.ownerAId, role: 'LIBRARY_OWNER' },
    );

    const matchLegacyV1 = await rotatedSvc.verifyFaceVirtualGate({
      tenantId: mockDb.ids.tenantA,
      deviceId: scannerForSvc.device.id,
      allowTimeSimulation: true,
      input: {
        samples: [{ imageBase64: makeFakeBase64Sample('STUDENT_A', 12), poseLabel: 'LIVE', faceCount: 1, centeredScore: 0.9, yawDeg: 0, eyeOpenScore: 0.85 }],
        simulatedDate: mockDb.ids.todayIso,
        simulatedTime: '12:30',
      },
    });
    expect(matchLegacyV1.decision).toBe('ALLOW');

    // 3. Model integrity checks: missing file, checksum mismatch, corrupted file & download verifier
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lp-face-audit-'));
    try {
      const rawPattern = Buffer.alloc(112 * 112 * 3);
      for (let y = 0; y < 112; y += 1) {
        for (let x = 0; x < 112; x += 1) {
          const idx = (y * 112 + x) * 3;
          rawPattern[idx] = (x * 13 + y * 7) % 255;
          rawPattern[idx + 1] = (x * 5 + y * 19) % 255;
          rawPattern[idx + 2] = 128;
        }
      }
      const texturedJpeg = await sharp(rawPattern, { raw: { width: 112, height: 112, channels: 3 } })
        .jpeg({ quality: 95 })
        .toBuffer();
      const texturedJpegBase64 = `data:image/jpeg;base64,${texturedJpeg.toString('base64')}`;

      const missingEngine = new OnnxSfaceFaceEngine(path.join(tmpDir, 'nonexistent.onnx'));
      expect((await missingEngine.getStatus()).available).toBe(false);
      await expect(missingEngine.extractEmbedding(texturedJpegBase64)).rejects.toMatchObject({
        statusCode: 503,
      });

      // Write corrupted bytes pretending to be official SFace INT8 weights
      const corruptPath = path.join(tmpDir, 'face_recognition_sface_2021dec_int8.onnx');
      await fs.writeFile(corruptPath, Buffer.alloc(150_000, 0xaa));
      const corruptEngine = new OnnxSfaceFaceEngine(corruptPath);
      const corruptStatus = await corruptEngine.getStatus();
      expect(corruptStatus.available).toBe(false);
      expect(corruptStatus.reason).toMatch(/integrity check failed/i);
      await expect(corruptEngine.extractEmbedding(texturedJpegBase64)).rejects.toMatchObject({
        statusCode: 503,
      });

      // Verify sharp rejects real flat/dark JPEG buffer and accepts sharp textured JPEG buffer
      const darkJpeg = await sharp({
        create: { width: 112, height: 112, channels: 3, background: { r: 5, g: 5, b: 5 } },
      })
        .jpeg()
        .toBuffer();
      await expect(
        corruptEngine.validateSampleQuality(`data:image/jpeg;base64,${darkJpeg.toString('base64')}`),
      ).rejects.toMatchObject({ statusCode: 400 });

      const validQ = await corruptEngine.validateSampleQuality(texturedJpegBase64);
      expect(validQ.width).toBe(112);
      expect(validQ.sharpnessScore).toBeGreaterThan(2.2);

      // Verify ensureVerifiedModelAsset rejects mismatched SHA-256 and succeeds on valid SHA-256
      const goodPayload = Buffer.alloc(2048, 0x55);
      const badPayload = Buffer.alloc(2048, 0x77);
      const goodHash = computeBufferSha256(goodPayload);
      const assetDest = path.join(tmpDir, 'verified.onnx');
      const assetDef = {
        name: 'Test Asset',
        url: 'https://example.invalid/model.onnx',
        destRelativeToRepo: 'verified.onnx',
        minBytes: 1024,
        expectedSha256: goodHash,
      };
      await expect(
        ensureVerifiedModelAsset({
          asset: assetDef,
          destPath: assetDest,
          fetchImpl: (async () => ({ ok: true, arrayBuffer: async () => badPayload.buffer })) as any,
        }),
      ).rejects.toThrow(/checksum mismatch/i);

      const saved = await ensureVerifiedModelAsset({
        asset: assetDef,
        destPath: assetDest,
        fetchImpl: (async () => ({ ok: true, arrayBuffer: async () => goodPayload.buffer })) as any,
      });
      expect(saved.sha256).toBe(goodHash);
      expect(saved.source).toBe('downloaded');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('Phase 2A Safe Mode: handles opt-in auto-attendance (first entry PRESENT/LATE, valid re-entry, 60s cooldown, concurrent scans, zero checkout, zero door commands, and simulated Owner Virtual Testing)', async () => {
    const createScanner = await request(app)
      .post('/api/v1/owner/gate/scanners')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ name: 'Entrance Scanner', deviceCode: 'kiosk-phase2-1' });
    const { device, pairingCode } = createScanner.body;

    const pairRes = await request(app)
      .post('/api/v1/kiosk/pair')
      .send({ tenantSlug: 'test5', deviceCode: 'kiosk-phase2-1', pairingCode });
    const kioskToken: string = pairRes.body.kioskToken;

    // Enroll Student A, Student Night, and Student B (expired)
    await request(app)
      .post(`/api/v1/owner/gate/students/${mockDb.ids.studentAId}/face-enroll`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send(makeEnrollBody('STUDENT_A', true));
    await request(app)
      .post(`/api/v1/owner/gate/students/${mockDb.ids.studentNightId}/face-enroll`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send(makeEnrollBody('STUDENT_NIGHT', true));
    await request(app)
      .post(`/api/v1/owner/gate/students/${mockDb.ids.studentBExpiredId}/face-enroll`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send(makeEnrollBody('STUDENT_B_EXPIRED', true));

    // Give Student A and Student Night active 24x7 Flex booking covering any live server UTC/IST hour
    mockDb.stores.bookings.set('bk-a-live', {
      id: 'bk-a-live',
      tenantId: mockDb.ids.tenantA,
      studentId: mockDb.ids.studentAId,
      seatId: 'seat-1',
      shiftId: mockDb.ids.shiftAllDayId,
      admissionId: 'adm-a',
      status: 'BOOKED',
      startDate: new Date(`${mockDb.ids.todayIso}T00:00:00.000Z`),
      endDate: new Date(Date.now() + 30 * 86_400_000),
      reservedUntil: null,
    });
    mockDb.stores.bookings.set('bk-night-live', {
      id: 'bk-night-live',
      tenantId: mockDb.ids.tenantA,
      studentId: mockDb.ids.studentNightId,
      seatId: 'seat-3',
      shiftId: mockDb.ids.shiftAllDayId,
      admissionId: 'adm-night',
      status: 'BOOKED',
      startDate: new Date(`${mockDb.ids.todayIso}T00:00:00.000Z`),
      endDate: new Date(Date.now() + 30 * 86_400_000),
      reservedUntil: null,
    });

    // Enable Face Gate + Phase 2A Auto-Attendance explicitly
    const enableRes = await request(app)
      .patch('/api/v1/owner/gate/settings')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        gateFaceEnabled: true,
        gateFaceAutoAttendanceEnabled: true,
        gateFaceThreshold: 0.42,
        gateFaceMarginGap: 0.08,
        gateFaceLivenessRequired: true,
        gateFacePadMode: 'OFF',
        gateFacePadThreshold: 0.7,
        gateFaceRetentionDays: 30,
        biometricEarlyEntryMinutes: 15,
        biometricEntryCutoffMode: 'SHIFT_END',
        biometricDuplicateCooldownSeconds: 60,
      });
    expect(enableRes.status).toBe(200);
    expect(enableRes.body.settings.gateFaceAutoAttendanceEnabled).toBe(true);

    const runLiveScan = async (tag: string, seed = Math.floor(Math.random() * 1000)) => {
      const ch = await request(app).post('/api/v1/kiosk/challenge').set('X-Kiosk-Token', kioskToken).send({});
      return request(app)
        .post('/api/v1/kiosk/verify-face')
        .set('X-Kiosk-Token', kioskToken)
        .send({
          liveness: completeChallengeSteps(ch.body, tag),
          samples: [{ imageBase64: makeFakeBase64Sample(tag, seed), poseLabel: 'LIVE', faceCount: 1, centeredScore: 0.9, yawDeg: 0, eyeOpenScore: 0.85 }],
        });
    };

    // 1. Owner Virtual Gate Testing MUST remain strictly simulated even when gateFaceAutoAttendanceEnabled = true
    const chOwnerTest = await request(app)
      .post(`/api/v1/owner/gate/virtual-test/${device.id}/challenge`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({});
    const ownerSimRes = await request(app)
      .post(`/api/v1/owner/gate/virtual-test/${device.id}/verify-face`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        liveness: completeChallengeSteps(chOwnerTest.body, 'STUDENT_A'),
        samples: [{ imageBase64: makeFakeBase64Sample('STUDENT_A', 51), poseLabel: 'LIVE', faceCount: 1, centeredScore: 0.9, yawDeg: 0, eyeOpenScore: 0.85 }],
        simulatedDate: mockDb.ids.todayIso,
        simulatedTime: '11:45',
      });
    expect(ownerSimRes.status).toBe(200);
    expect(ownerSimRes.body.decision).toBe('ALLOW');
    expect(ownerSimRes.body.attendanceAction).toBe('SIMULATED');
    expect(ownerSimRes.body.attendanceId).toBeNull();
    expect(mockDb.stores.attendances.size).toBe(0);

    // Clear prior event so live test counts cleanly as first entry
    mockDb.stores.events.clear();

    // 2. First live scan for Student A -> Marks real Attendance automatically (PRESENT or LATE depending on clock vs 00:30), checkOutAt = null
    const firstEntry = await runLiveScan('STUDENT_A', 101);
    expect(firstEntry.status).toBe(200);
    expect(firstEntry.body.decision).toBe('ALLOW');
    expect(firstEntry.body.reasonCode).toBe('ACCESS_ALLOWED');
    expect(firstEntry.body.attendanceMarked).toBe(true);
    expect(['MARKED_PRESENT', 'MARKED_LATE']).toContain(firstEntry.body.attendanceAction);
    expect(mockDb.stores.attendances.size).toBe(1);
    const attRow = [...mockDb.stores.attendances.values()][0]!;
    const originalCheckInMs = attRow.checkInAt.getTime();
    const originalStatus = attRow.status;
    expect(attRow.checkOutAt).toBeNull();
    expect(mockDb.stores.commands.size).toBe(0); // Physical locks strictly disabled

    // 3. Re-scan within 60s cooldown -> ALLOW DUPLICATE_COOLDOWN (does NOT deny, preserves original checkInAt & 1 row)
    const cooldownScan = await runLiveScan('STUDENT_A', 102);
    expect(cooldownScan.status).toBe(200);
    expect(cooldownScan.body.decision).toBe('ALLOW');
    expect(cooldownScan.body.reasonCode).toBe('DUPLICATE_COOLDOWN');
    expect(cooldownScan.body.attendanceAction).toBe('COOLDOWN_PRESERVED');
    expect(cooldownScan.body.attendanceMarked).toBe(false);
    expect(cooldownScan.body.isReentry).toBe(true);
    expect(mockDb.stores.attendances.size).toBe(1);

    // 4. Valid re-entry AFTER >60s -> repeats liveness/face/shift validation, returns ALLOW REENTRY_ALLOWED, preserves original checkInAt & checkOutAt=null
    for (const ev of mockDb.stores.events.values()) {
      ev.evaluatedAt = new Date(Date.now() - 120_000);
    }
    const reentryScan = await runLiveScan('STUDENT_A', 103);
    expect(reentryScan.status).toBe(200);
    expect(reentryScan.body.decision).toBe('ALLOW');
    expect(reentryScan.body.reasonCode).toBe('REENTRY_ALLOWED');
    expect(reentryScan.body.attendanceAction).toBe('REENTRY_PRESERVED');
    expect(reentryScan.body.attendanceMarked).toBe(false);
    expect(reentryScan.body.isReentry).toBe(true);
    expect(mockDb.stores.attendances.size).toBe(1);
    const afterReentryRow = [...mockDb.stores.attendances.values()][0]!;
    expect(afterReentryRow.checkInAt.getTime()).toBe(originalCheckInMs);
    expect(afterReentryRow.status).toBe(originalStatus);
    expect(afterReentryRow.checkOutAt).toBeNull();

    // Re-entry with forged frozen liveness still gets DENIED even though already checked in!
    const chForgedReentry = await request(app).post('/api/v1/kiosk/challenge').set('X-Kiosk-Token', kioskToken).send({});
    const forgedReentry = await request(app)
      .post('/api/v1/kiosk/verify-face')
      .set('X-Kiosk-Token', kioskToken)
      .send({
        liveness: completeChallengeSteps(chForgedReentry.body, 'STUDENT_A', { freezeSeeds: true }),
        samples: [{ imageBase64: makeFakeBase64Sample('STUDENT_A', 99), poseLabel: 'LIVE', faceCount: 1, centeredScore: 0.9, yawDeg: 0, eyeOpenScore: 0.85 }],
      });
    expect(forgedReentry.body.decision).toBe('DENY');
    expect(forgedReentry.body.reasonCode).toBe('LIVENESS_FAILED');

    // 5. Simultaneous concurrent scans for Student Night -> atomic upsert produces cleanly 1 row without 500 error
    const [chSim1, chSim2] = await Promise.all([
      request(app).post('/api/v1/kiosk/challenge').set('X-Kiosk-Token', kioskToken).send({}),
      request(app).post('/api/v1/kiosk/challenge').set('X-Kiosk-Token', kioskToken).send({}),
    ]);
    const [concurrent1, concurrent2] = await Promise.all([
      request(app)
        .post('/api/v1/kiosk/verify-face')
        .set('X-Kiosk-Token', kioskToken)
        .send({
          liveness: completeChallengeSteps(chSim1.body, 'STUDENT_NIGHT'),
          samples: [{ imageBase64: makeFakeBase64Sample('STUDENT_NIGHT', 201), poseLabel: 'LIVE', faceCount: 1, centeredScore: 0.9, yawDeg: 0, eyeOpenScore: 0.85 }],
        }),
      request(app)
        .post('/api/v1/kiosk/verify-face')
        .set('X-Kiosk-Token', kioskToken)
        .send({
          liveness: completeChallengeSteps(chSim2.body, 'STUDENT_NIGHT'),
          samples: [{ imageBase64: makeFakeBase64Sample('STUDENT_NIGHT', 202), poseLabel: 'LIVE', faceCount: 1, centeredScore: 0.9, yawDeg: 0, eyeOpenScore: 0.85 }],
        }),
    ]);
    expect(concurrent1.status).toBe(200);
    expect(concurrent2.status).toBe(200);
    expect(concurrent1.body.decision).toBe('ALLOW');
    expect(concurrent2.body.decision).toBe('ALLOW');
    const nightAtts = [...mockDb.stores.attendances.values()].filter((a) => a.studentId === mockDb.ids.studentNightId);
    expect(nightAtts).toHaveLength(1);
    expect(nightAtts[0]!.checkOutAt).toBeNull();

    // 6. Verify invalid face, expired membership, and tenant B cross-tenant isolation
    const unknownRes = await runLiveScan('UNKNOWN_PERSON', 301);
    expect(unknownRes.body.decision).toBe('DENY');
    expect(unknownRes.body.reasonCode).toBe('UNKNOWN_FACE');
    const expiredRes = await runLiveScan('STUDENT_B_EXPIRED', 302);
    expect(expiredRes.body.decision).toBe('DENY');
    expect(expiredRes.body.reasonCode).toBe('EXPIRED_MEMBERSHIP');

    // Wrong shift on live kiosk: remove Student A's 24x7 Flex booking while current time is outside Afternoon (or replace with narrow shift far away)
    mockDb.stores.bookings.delete('bk-a-live');
    mockDb.stores.bookings.delete('bk-a');
    for (const ev of mockDb.stores.events.values()) {
      ev.evaluatedAt = new Date(Date.now() - 120_000);
    }
    const noValidBookingRes = await runLiveScan('STUDENT_A', 303);
    expect(noValidBookingRes.body.decision).toBe('DENY');
    expect(noValidBookingRes.body.reasonCode).toBe('NO_VALID_BOOKING');

    // 7. Verify shared recordShiftCheckInInTx directly for LATE status, ABSENT -> LATE upgrade, and existing checkOutAt preservation
    const { recordShiftCheckInInTx } = await import('../modules/studentsAttendance/studentsAttendance.service.js');
    const lateShiftDate = new Date('2026-12-20T00:00:00.000Z');
    await mockDb.prisma.$transaction(async (tx: any) => {
      const firstLate = await recordShiftCheckInInTx(tx, {
        tenantId: mockDb.ids.tenantA,
        studentId: mockDb.ids.studentAId,
        shiftId: mockDb.ids.shiftAfternoonId,
        date: lateShiftDate,
        checkInAt: new Date('2026-12-20T07:10:00.000Z'),
        status: 'LATE',
        notes: '[Smart Gate Face] Auto check-in',
      });
      expect(firstLate.created).toBe(true);
      expect(firstLate.outcome).toBe('MARKED_LATE');
      expect(firstLate.attendance.status).toBe('LATE');
      expect(firstLate.attendance.checkOutAt).toBeNull();

      // Re-entry preserves LATE status & original checkInAt without writing checkOutAt
      const reentryLate = await recordShiftCheckInInTx(tx, {
        tenantId: mockDb.ids.tenantA,
        studentId: mockDb.ids.studentAId,
        shiftId: mockDb.ids.shiftAfternoonId,
        date: lateShiftDate,
        checkInAt: new Date('2026-12-20T08:30:00.000Z'),
        status: 'PRESENT',
      });
      expect(reentryLate.created).toBe(false);
      expect(reentryLate.outcome).toBe('REENTRY_PRESERVED');
      expect(reentryLate.attendance.status).toBe('LATE');
      expect(reentryLate.attendance.checkInAt.toISOString()).toBe('2026-12-20T07:10:00.000Z');
      expect(reentryLate.attendance.checkOutAt).toBeNull();
    });

    expect(mockDb.stores.attendances.size).toBe(3); // Student A live + Student Night concurrent + Student A LATE test
    expect(mockDb.stores.commands.size).toBe(0); // Never issues physical door commands
  });
});

describe('Phase 2B Advanced Face Anti-Spoofing (PAD) Integration, Fail-Closed & Tenant Isolation', () => {
  const env = loadEnv({
    NODE_ENV: 'test',
    JWT_ACCESS_SECRET: 'test-jwt-secret-key-at-least-32-chars-long',
    SMART_GATE_ENCRYPTION_KEY: 'dedicated-biometric-template-key-at-least-32',
  });

  function createConfigurableMockPadEngine() {
    let available = true;
    const tagDecisions = new Map<string, Partial<PadEvaluationResult>>();

    const engine: FacePadEngine & {
      setAvailable: (v: boolean) => void;
      setNextByTag: (tag: string, override: Partial<PadEvaluationResult>) => void;
    } = {
      setAvailable: (v) => {
        available = v;
      },
      setNextByTag: (tag, override) => {
        tagDecisions.set(tag, override);
      },
      getStatus: async () => ({
        available,
        padModelVersion: 'minifasnet_v2_2.7_80x80_onnx_v1',
        padPreprocessVersion: 'bgr_2.7x_80x80_u8_nchw_v1',
        yunetModelVersion: 'yunet_2023mar_640x640_onnx_v1',
        padModelPath: '/mock/models/MiniFASNetV2.onnx',
        yunetModelPath: '/mock/models/face_detection_yunet_2023mar.onnx',
        ...(available ? {} : { reason: 'Mocked missing/corrupt PAD weights' }),
      }),
      evaluateVerificationEvidence: async (params) => {
        if (!available) {
          return {
            decision: 'ERROR',
            reasonCode: 'PAD_UNAVAILABLE',
            reasonMessage: 'Mocked missing/corrupt PAD weights',
            padScore: null,
            printScore: null,
            replayScore: null,
            margin: null,
            crossCropSimilarity: null,
            challengeVerified: false,
            challengeDetails: [],
            modelVersion: 'minifasnet_v2_2.7_80x80_onnx_v1',
            preprocessVersion: 'bgr_2.7x_80x80_u8_nchw_v1',
            yunetModelVersion: 'yunet_2023mar_640x640_onnx_v1',
            latencyMs: 3,
            limitationNotes: [],
          };
        }
        const { tag } = decodeTagFromBase64(params.wideContextBase64 ?? params.tightProbeBase64);
        const override = tagDecisions.get(tag);
        if (!params.wideContextBase64) {
          return {
            decision: 'ERROR',
            reasonCode: 'PAD_CROP_MISMATCH',
            reasonMessage: 'Wide-context 2.7x anti-spoofing frame is required.',
            padScore: null,
            printScore: null,
            replayScore: null,
            margin: null,
            crossCropSimilarity: null,
            challengeVerified: false,
            challengeDetails: [],
            modelVersion: 'minifasnet_v2_2.7_80x80_onnx_v1',
            preprocessVersion: 'bgr_2.7x_80x80_u8_nchw_v1',
            yunetModelVersion: 'yunet_2023mar_640x80_onnx_v1',
            latencyMs: 2,
            limitationNotes: [],
          };
        }
        return {
          decision: 'PASS',
          reasonCode: null,
          reasonMessage: 'PAD passed.',
          padScore: 0.96,
          printScore: 0.02,
          replayScore: 0.02,
          margin: 0.94,
          crossCropSimilarity: 0.89,
          challengeVerified: true,
          challengeDetails: [],
          modelVersion: 'minifasnet_v2_2.7_80x80_onnx_v1',
          preprocessVersion: 'bgr_2.7x_80x80_u8_nchw_v1',
          yunetModelVersion: 'yunet_2023mar_640x640_onnx_v1',
          latencyMs: 12,
          limitationNotes: [],
          ...override,
        };
      },
    };
    return engine;
  }

  it('defaults PAD to OFF, supports LOG_ONLY shadow auditing, and enforces fail-closed PAD without breaking first entry, re-entry, concurrency, or tenant isolation', async () => {
    const mockDb = createSmartGateMockPrisma();
    const faceEngine = createFakeFaceEngine();
    const padEngine = createConfigurableMockPadEngine();
    const app = createApp(env, mockDb.prisma, undefined, undefined, undefined, undefined, faceEngine, padEngine);

    const ownerAToken = await signAccessToken(
      { sub: mockDb.ids.ownerAId, sid: mockDb.ids.sessionAId, role: 'LIBRARY_OWNER', tenantId: mockDb.ids.tenantA },
      env,
    );
    const ownerBToken = await signAccessToken(
      { sub: mockDb.ids.ownerBId, sid: mockDb.ids.sessionBId, role: 'LIBRARY_OWNER', tenantId: mockDb.ids.tenantB },
      env,
    );

    // 1. Verify PAD defaults strictly to OFF for existing tenants
    const wsDefault = await request(app)
      .get('/api/v1/owner/gate/workspace')
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(wsDefault.status).toBe(200);
    expect(wsDefault.body.settings.gateFacePadMode).toBe('OFF');
    expect(wsDefault.body.settings.gateFacePadThreshold).toBe(0.7);
    expect(wsDefault.body.padEngineStatus.available).toBe(true);

    // Enroll Student A & Student Night + add 24x7 Flex live bookings
    await request(app)
      .post(`/api/v1/owner/gate/students/${mockDb.ids.studentAId}/face-enroll`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send(makeEnrollBody('STUDENT_A'));
    await request(app)
      .post(`/api/v1/owner/gate/students/${mockDb.ids.studentNightId}/face-enroll`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send(makeEnrollBody('STUDENT_NIGHT'));

    mockDb.stores.bookings.set('bk-a-flex-2b', {
      id: 'bk-a-flex-2b',
      tenantId: mockDb.ids.tenantA,
      studentId: mockDb.ids.studentAId,
      seatId: 'seat-1',
      shiftId: 'aaaaaaaa-3333-4333-8333-000000000004',
      admissionId: 'adm-a',
      status: 'BOOKED',
      startDate: new Date(Date.now() - 86_400_000),
      endDate: new Date(Date.now() + 30 * 86_400_000),
      reservedUntil: null,
    });
    mockDb.stores.bookings.set('bk-n-flex-2b', {
      id: 'bk-n-flex-2b',
      tenantId: mockDb.ids.tenantA,
      studentId: mockDb.ids.studentNightId,
      seatId: 'seat-2',
      shiftId: 'aaaaaaaa-3333-4333-8333-000000000004',
      admissionId: 'adm-night',
      status: 'BOOKED',
      startDate: new Date(Date.now() - 86_400_000),
      endDate: new Date(Date.now() + 30 * 86_400_000),
      reservedUntil: null,
    });

    // Pair kiosk scanner
    const devRes = await request(app)
      .post('/api/v1/owner/gate/scanners')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ name: 'Entrance 2B', deviceCode: 'KIOSK-2B-1' });
    const pairRes = await request(app)
      .post('/api/v1/kiosk/pair')
      .send({ tenantSlug: 'test5', deviceCode: 'KIOSK-2B-1', pairingCode: devRes.body.pairingCode });
    const kioskToken = pairRes.body.kioskToken as string;

    const patchSettings = async (gateFacePadMode: 'OFF' | 'LOG_ONLY' | 'ENFORCE', gateFaceAutoAttendanceEnabled = true) =>
      request(app)
        .patch('/api/v1/owner/gate/settings')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          gateFaceEnabled: true,
          gateFaceAutoAttendanceEnabled,
          gateFaceThreshold: 0.42,
          gateFaceMarginGap: 0.08,
          gateFaceLivenessRequired: true,
          gateFacePadMode,
          gateFacePadThreshold: 0.7,
          gateFaceRetentionDays: 30,
          biometricEarlyEntryMinutes: 15,
          biometricEntryCutoffMode: 'SHIFT_END',
          biometricDuplicateCooldownSeconds: 60,
        });

    const scanWithWide = async (tightTag: string, wideTag?: string, seed = 400) => {
      const ch = await request(app).post('/api/v1/kiosk/challenge').set('X-Kiosk-Token', kioskToken).send({});
      return request(app)
        .post('/api/v1/kiosk/verify-face')
        .set('X-Kiosk-Token', kioskToken)
        .send({
          liveness: completeChallengeSteps(ch.body, tightTag),
          samples: [
            {
              imageBase64: makeFakeBase64Sample(tightTag, seed),
              ...(wideTag ? { wideContextBase64: makeFakeBase64Sample(wideTag, seed) } : {}),
              poseLabel: 'LIVE',
              faceCount: 1,
              centeredScore: 0.91,
              yawDeg: 0,
              eyeOpenScore: 0.88,
            },
          ],
        });
    };

    // 2. LOG_ONLY mode: records spoof result in event + AuditLog WITHOUT changing attendance decisions
    await patchSettings('LOG_ONLY', true);
    padEngine.setNextByTag('PHOTO_SPOOF', {
      decision: 'SPOOF',
      reasonCode: 'PAD_SPOOF_DETECTED',
      reasonMessage: 'Simulated phone screen spoof',
      padScore: 0.03,
      replayScore: 0.96,
      printScore: 0.01,
      margin: -0.93,
      latencyMs: 14,
    });
    const logOnlyRes = await scanWithWide('STUDENT_A', 'PHOTO_SPOOF', 401);
    expect(logOnlyRes.status).toBe(200);
    expect(logOnlyRes.body.decision).toBe('ALLOW'); // LOG_ONLY never blocks
    expect(logOnlyRes.body.padMode).toBe('LOG_ONLY');
    expect(logOnlyRes.body.padDecision).toBe('SPOOF');
    expect(logOnlyRes.body.padScore).toBe(0.03);
    expect(mockDb.stores.attendances.size).toBe(1);
    const padAudits1 = mockDb.stores.auditLogs.filter((a) => a.action === 'SMART_GATE_PAD_EVALUATED');
    expect(padAudits1.length).toBeGreaterThanOrEqual(1);
    expect(padAudits1[padAudits1.length - 1]!.metadata.padMode).toBe('LOG_ONLY');
    expect(padAudits1[padAudits1.length - 1]!.metadata.padScore).toBe(0.03);

    // Clear attendances to verify clean ENFORCE fail-closed behavior from scratch
    mockDb.stores.attendances.clear();
    mockDb.stores.events.clear();

    // 3. ENFORCE mode fail-closed checks (spoof, uncertain, timeout, missing weights, missing wide crop, forged challenge)
    await patchSettings('ENFORCE', true);

    // Spoof rejected before attendance
    const spoofDeny = await scanWithWide('STUDENT_A', 'PHOTO_SPOOF', 402);
    expect(spoofDeny.body.decision).toBe('DENY');
    expect(spoofDeny.body.reasonCode).toBe('PAD_SPOOF_DETECTED');
    expect(mockDb.stores.attendances.size).toBe(0);

    // Uncertain score rejected before attendance
    padEngine.setNextByTag('UNCERTAIN_FACE', {
      decision: 'UNCERTAIN',
      reasonCode: 'PAD_UNCERTAIN',
      reasonMessage: 'Uncertain PAD score',
      padScore: 0.58,
      margin: 0.16,
    });
    const uncertainDeny = await scanWithWide('STUDENT_A', 'UNCERTAIN_FACE', 403);
    expect(uncertainDeny.body.decision).toBe('DENY');
    expect(uncertainDeny.body.reasonCode).toBe('PAD_UNCERTAIN');
    expect(mockDb.stores.attendances.size).toBe(0);

    // Inference timeout rejected fail-closed
    padEngine.setNextByTag('TIMEOUT_FACE', {
      decision: 'ERROR',
      reasonCode: 'PAD_TIMEOUT',
      reasonMessage: 'PAD ONNX evaluation timed out after 3000ms.',
      padScore: null,
      margin: null,
    });
    const timeoutDeny = await scanWithWide('STUDENT_A', 'TIMEOUT_FACE', 404);
    expect(timeoutDeny.body.decision).toBe('DENY');
    expect(timeoutDeny.body.reasonCode).toBe('PAD_TIMEOUT');
    expect(mockDb.stores.attendances.size).toBe(0);

    // Missing wide crop fails closed
    const missingWideDeny = await scanWithWide('STUDENT_A', undefined, 405);
    expect(missingWideDeny.body.decision).toBe('DENY');
    expect(missingWideDeny.body.reasonCode).toBe('PAD_CROP_MISMATCH');
    expect(mockDb.stores.attendances.size).toBe(0);

    // Missing/corrupt weights fails closed
    padEngine.setAvailable(false);
    const missingWeightsDeny = await scanWithWide('STUDENT_A', 'STUDENT_A', 406);
    expect(missingWeightsDeny.body.decision).toBe('DENY');
    expect(missingWeightsDeny.body.reasonCode).toBe('PAD_UNAVAILABLE');
    expect(mockDb.stores.attendances.size).toBe(0);
    padEngine.setAvailable(true);

    // 4. ENFORCE mode genuine Student A: first entry -> cooldown -> valid re-entry -> spoofed re-entry blocked!
    const enforceFirst = await scanWithWide('STUDENT_A', 'STUDENT_A', 410);
    expect(enforceFirst.body.decision).toBe('ALLOW');
    expect(enforceFirst.body.reasonCode).toBe('ACCESS_ALLOWED');
    expect(enforceFirst.body.attendanceMarked).toBe(true);
    expect(enforceFirst.body.padDecision).toBe('PASS');
    expect(mockDb.stores.attendances.size).toBe(1);
    const firstRow = [...mockDb.stores.attendances.values()][0]!;
    const origTs = firstRow.checkInAt.getTime();

    // Cooldown (<60s)
    const enforceCooldown = await scanWithWide('STUDENT_A', 'STUDENT_A', 411);
    expect(enforceCooldown.body.decision).toBe('ALLOW');
    expect(enforceCooldown.body.reasonCode).toBe('DUPLICATE_COOLDOWN');
    expect(enforceCooldown.body.attendanceAction).toBe('COOLDOWN_PRESERVED');
    expect(mockDb.stores.attendances.size).toBe(1);

    // Re-entry (>60s)
    for (const ev of mockDb.stores.events.values()) {
      ev.evaluatedAt = new Date(Date.now() - 120_000);
    }
    const enforceReentry = await scanWithWide('STUDENT_A', 'STUDENT_A', 412);
    expect(enforceReentry.body.decision).toBe('ALLOW');
    expect(enforceReentry.body.reasonCode).toBe('REENTRY_ALLOWED');
    expect(enforceReentry.body.attendanceAction).toBe('REENTRY_PRESERVED');
    const rowAfterReentry = [...mockDb.stores.attendances.values()][0]!;
    expect(rowAfterReentry.checkInAt.getTime()).toBe(origTs);
    expect(rowAfterReentry.checkOutAt).toBeNull();

    // Spoofed re-entry attempt MUST STILL DENY and leave original attendance untouched
    const spoofReentry = await scanWithWide('STUDENT_A', 'PHOTO_SPOOF', 413);
    expect(spoofReentry.body.decision).toBe('DENY');
    expect(spoofReentry.body.reasonCode).toBe('PAD_SPOOF_DETECTED');
    expect(mockDb.stores.attendances.size).toBe(1);
    expect([...mockDb.stores.attendances.values()][0]!.checkInAt.getTime()).toBe(origTs);

    // Concurrent scans in ENFORCE mode for Student Night -> 1 clean attendance row
    const [conc1, conc2] = await Promise.all([
      scanWithWide('STUDENT_NIGHT', 'STUDENT_NIGHT', 420),
      scanWithWide('STUDENT_NIGHT', 'STUDENT_NIGHT', 421),
    ]);
    expect(conc1.body.decision).toBe('ALLOW');
    expect(conc2.body.decision).toBe('ALLOW');
    expect(
      [...mockDb.stores.attendances.values()].filter((a) => a.studentId === mockDb.ids.studentNightId),
    ).toHaveLength(1);

    // Expired & reused challenges denied before PAD/attendance in ENFORCE mode
    const chReuse = await request(app).post('/api/v1/kiosk/challenge').set('X-Kiosk-Token', kioskToken).send({});
    const payloadReuse = {
      liveness: completeChallengeSteps(chReuse.body, 'STUDENT_A'),
      samples: [
        {
          imageBase64: makeFakeBase64Sample('STUDENT_A', 430),
          wideContextBase64: makeFakeBase64Sample('STUDENT_A', 430),
          poseLabel: 'LIVE',
          faceCount: 1,
          centeredScore: 0.9,
          yawDeg: 0,
          eyeOpenScore: 0.85,
        },
      ],
    };
    await request(app).post('/api/v1/kiosk/verify-face').set('X-Kiosk-Token', kioskToken).send(payloadReuse);
    const replayDeny = await request(app).post('/api/v1/kiosk/verify-face').set('X-Kiosk-Token', kioskToken).send(payloadReuse);
    expect(replayDeny.body.decision).toBe('DENY');
    expect(replayDeny.body.reasonCode).toBe('CHALLENGE_REPLAYED');

    // Tenant B isolation: Tenant B's PAD mode remains OFF & Tenant B cannot see Tenant A's PAD logs
    const wsB = await request(app)
      .get('/api/v1/owner/gate/workspace')
      .set('Authorization', `Bearer ${ownerBToken}`);
    expect(wsB.status).toBe(200);
    expect(wsB.body.settings.gateFacePadMode).toBe('OFF');
    expect(wsB.body.logs).toHaveLength(0);
  });
});
