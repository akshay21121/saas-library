import type { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import multer from 'multer';
import {
  ERROR_CODES,
  listNotificationsQuerySchema,
  markManualWhatsappOpenedSchema,
  OWNER_BRANDING_CATEGORIES,
  ownerChangePlanSchema,
  updateLibrarySettingsSchema,
  updateNotificationPreferencesSchema,
  type OwnerBrandingCategory,
} from '@librarypilot/shared';
import type { AppEnv } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import {
  createRequireAuth,
  enforceReadOnlyInspection,
  requireRole,
  resolveEffectiveTenant,
} from '../middleware/auth.js';
import { OwnerService } from '../modules/owner/owner.service.js';
import { NotificationCenterService } from '../modules/notifications/notificationCenter.service.js';
import { createFloorPlanRouter } from './floorPlan.js';
import { createSeatBookingRouter } from './seatBooking.js';
import { createShiftsFeesRouter } from './shiftsFees.js';
import { createStudentsAttendanceRouter } from './studentsAttendance.js';
import { createBillingRouter } from './billing.js';
import { createOwnerBiometricRouter } from './biometric.js';
import { createOwnerSmartGateRouter } from './smartGate.js';
import type { FaceEmbeddingEngine } from '../modules/gate/faceEngine.service.js';
import type { FacePadEngine } from '../modules/gate/padEngine.service.js';
import { createBroadcastRouter } from './broadcast.js';
import { createWebsiteRouter } from './website.js';
import { EmailService } from '../modules/email/email.service.js';
import { PlatformGrowthService } from '../modules/platform/platformGrowth.service.js';
import type { DnsResolver } from '../modules/website/website.service.js';
import { WhatsappService } from '../modules/whatsapp/whatsapp.service.js';
import { AppError } from '../utils/errors.js';
import type { TenantFileStorage } from '../utils/uploads.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 }, // 2 MiB max for branding assets
});

export function createOwnerRouter(
  env: AppEnv,
  prisma: PrismaClient = getPrismaClient(),
  fileStorage: TenantFileStorage,
  whatsappService: WhatsappService = new WhatsappService(env, prisma),
  emailService: EmailService = new EmailService(env, prisma),
  customDnsResolver?: DnsResolver,
  customFaceEngine?: FaceEmbeddingEngine,
  customPadEngine?: FacePadEngine,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(env, prisma);
  const readOnlyGuard = enforceReadOnlyInspection(prisma);
  const ownerService = new OwnerService(fileStorage, prisma);
  const notificationCenter = new NotificationCenterService(prisma);
  const growthService = new PlatformGrowthService(env, emailService, prisma);

  router.use(
    requireAuth,
    requireRole('LIBRARY_OWNER', 'SUPREME_ADMIN'),
    readOnlyGuard,
  );

  router.get('/context', (req, res) => {
    const context = resolveEffectiveTenant(req);
    res.json({ ok: true, ...context });
  });

  router.post('/context', (req, res) => {
    const context = resolveEffectiveTenant(req);
    res.json({ ok: true, mutated: true, ...context });
  });

  router.get('/overview', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const overview = await ownerService.getOverview(tenantId, readOnly);
    res.json(overview);
  });

  router.get('/settings', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const settings = await ownerService.getSettings(tenantId, readOnly);
    res.json(settings);
  });

  router.patch('/settings', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = updateLibrarySettingsSchema.parse(req.body);
    const setting = await ownerService.updateSettings(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ setting });
  });

  router.post('/uploads/:category', upload.single('file'), async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const category = req.params.category as OwnerBrandingCategory;
    if (!OWNER_BRANDING_CATEGORIES.includes(category)) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid branding asset category');
    }
    if (!req.file) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Image file is required');
    }

    const result = await ownerService.uploadBrandingAsset(
      tenantId,
      category,
      req.file.buffer,
      {
        userId: req.auth!.userId,
        role: req.auth!.role,
        ipAddress: req.ip,
      },
    );

    res.status(201).json(result);
  });

  router.get('/notifications', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const query = listNotificationsQuerySchema.parse(req.query);
    const data = await notificationCenter.listOwnerNotifications(tenantId, query, readOnly);
    res.json(data);
  });

  router.get('/notifications/history', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const query = listNotificationsQuerySchema.parse(req.query);
    const data = await notificationCenter.getOwnerNotificationHistory(tenantId, query, readOnly);
    res.json(data);
  });

  router.patch('/notifications/read-all', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const result = await notificationCenter.markAllNotificationsRead(tenantId);
    res.json(result);
  });

  router.patch('/notifications/preferences', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = updateNotificationPreferencesSchema.parse(req.body);
    const preferences = await notificationCenter.updateOwnerPreferences(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ preferences });
  });

  router.patch('/notifications/:id/read', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const notification = await ownerService.markNotificationRead(tenantId, req.params.id);
    res.json({ notification });
  });

  router.post('/whatsapp/manual-opened', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = markManualWhatsappOpenedSchema.parse(req.body);
    const result = await notificationCenter.recordManualWhatsappOpened(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json(result);
  });

  router.use(createFloorPlanRouter(prisma, fileStorage));
  router.use(createSeatBookingRouter(prisma));
  router.use(createShiftsFeesRouter(prisma));
  router.use(createStudentsAttendanceRouter(prisma, fileStorage, whatsappService));
  router.use(createBillingRouter(prisma, whatsappService));
  router.use(
    createBroadcastRouter(
      env,
      fileStorage,
      prisma,
      whatsappService,
      env.NODE_ENV === 'test' ? 0 : 100,
    ),
  );
  router.use(createOwnerBiometricRouter(env, prisma));
  router.use(createOwnerSmartGateRouter(env, prisma, customFaceEngine, customPadEngine));
  router.use(createWebsiteRouter(env, fileStorage, prisma, customDnsResolver));

  router.get('/subscription-reports', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const month =
      typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
        ? req.query.month
        : new Date().toISOString().slice(0, 7);
    const data = await growthService.getOwnerSubscriptionAndReports(
      tenantId,
      month,
      readOnly,
    );
    res.json(data);
  });

  router.post('/subscription/change-plan', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = ownerChangePlanSchema.parse(req.body);
    const subscription = await growthService.ownerChangeSubscriptionPlan(
      tenantId,
      input,
      req.auth!.userId,
    );
    res.json({ subscription });
  });

  return router;
}
