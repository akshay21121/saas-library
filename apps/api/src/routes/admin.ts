import type { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import {
  addEnquiryNoteSchema,
  adminUpdateLibraryWhatsappSchema,
  createBlogPostSchema,
  createLibrarySchema,
  listEnquiriesQuerySchema,
  listLibrariesQuerySchema,
  listNotificationsQuerySchema,
  sendEnquiryEmailSchema,
  updateBlogPostSchema,
  updateEnquirySchema,
  updateLibrarySchema,
  updateLibraryStatusSchema,
  updateTenantSubscriptionSchema,
  upsertCmsPageSchema,
} from '@librarypilot/shared';
import { z } from 'zod';
import type { AppEnv } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import { createRequireAuth, requireRole } from '../middleware/auth.js';
import { AdminService } from '../modules/admin/admin.service.js';
import { EmailService } from '../modules/email/email.service.js';
import {
  NotificationCenterService,
  NotificationSchedulerService,
} from '../modules/notifications/notificationCenter.service.js';
import { PlatformGrowthService } from '../modules/platform/platformGrowth.service.js';
import { WhatsappReminderScheduler } from '../modules/whatsapp/whatsappScheduler.service.js';

export function createAdminRouter(
  env: AppEnv,
  prisma: PrismaClient = getPrismaClient(),
  emailService: EmailService = new EmailService(env, prisma),
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(env, prisma);
  const adminService = new AdminService(env, emailService, prisma);
  const growthService = new PlatformGrowthService(env, emailService, prisma);
  const notificationCenter = new NotificationCenterService(prisma);
  const notificationScheduler = new NotificationSchedulerService(env, emailService, prisma);
  const whatsappScheduler = new WhatsappReminderScheduler(env, prisma);

  router.use(requireAuth, requireRole('SUPREME_ADMIN'));

  router.get('/session', (req, res) => {
    res.json({ ok: true, userId: req.auth!.userId, role: req.auth!.role });
  });

  router.get('/overview', async (_req, res) => {
    const data = await adminService.getOverview();
    res.json(data);
  });

  router.get('/plans', async (_req, res) => {
    const plans = await adminService.listPlans();
    res.json({ plans });
  });

  router.get('/libraries/check-slug', async (req, res) => {
    const slug = typeof req.query.slug === 'string' ? req.query.slug : '';
    const result = await adminService.checkSlugAvailability(slug);
    res.json(result);
  });

  router.get('/libraries', async (req, res) => {
    const query = listLibrariesQuerySchema.parse(req.query);
    const data = await adminService.listLibraries(query);
    res.json(data);
  });

  router.get('/libraries/:id', async (req, res) => {
    const library = await adminService.getLibraryById(req.params.id);
    res.json({ library });
  });

  router.post('/libraries', async (req, res) => {
    const input = createLibrarySchema.parse(req.body);
    const result = await adminService.createLibrary(input, req.auth!.userId, {
      ipAddress: req.ip,
    });
    res.status(201).json(result);
  });

  router.patch('/libraries/:id', async (req, res) => {
    const input = updateLibrarySchema.parse(req.body);
    const library = await adminService.updateLibrary(
      req.params.id,
      input,
      req.auth!.userId,
      { ipAddress: req.ip },
    );
    res.json({ library });
  });

  router.patch('/libraries/:id/status', async (req, res) => {
    const input = updateLibraryStatusSchema.parse(req.body);
    const library = await adminService.updateLibraryStatus(
      req.params.id,
      input,
      req.auth!.userId,
      { ipAddress: req.ip },
    );
    res.json({ library });
  });

  router.patch('/libraries/:id/whatsapp', async (req, res) => {
    const input = adminUpdateLibraryWhatsappSchema.parse(req.body);
    const whatsappConfig = await adminService.updateLibraryWhatsapp(
      req.params.id,
      input,
      req.auth!.userId,
      { ipAddress: req.ip },
    );
    res.json({ whatsappConfig });
  });

  router.post('/whatsapp/run-scheduled', async (_req, res) => {
    const summary = await whatsappScheduler.runOnce();
    res.json({ summary });
  });

  router.post('/libraries/:id/resend-invite', async (req, res) => {
    const result = await adminService.resendOwnerInvite(req.params.id, req.auth!.userId, {
      ipAddress: req.ip,
    });
    res.json(result);
  });

  // Phase 12: Main SaaS CMS & Blog
  router.get('/cms/pages', async (_req, res) => {
    const pages = await growthService.listCmsPages();
    res.json({ pages });
  });

  router.post('/cms/pages', async (req, res) => {
    const input = upsertCmsPageSchema.parse(req.body);
    const page = await growthService.upsertCmsPage(input, req.auth!.userId);
    res.json({ page });
  });

  router.delete('/cms/pages/:id', async (req, res) => {
    await growthService.deleteCmsPage(String(req.params.id));
    res.json({ ok: true });
  });

  router.get('/cms/blog', async (_req, res) => {
    const posts = await growthService.listBlogPosts(false);
    res.json({ posts });
  });

  router.post('/cms/blog', async (req, res) => {
    const input = createBlogPostSchema.parse(req.body);
    const post = await growthService.createBlogPost(input, req.auth!.userId);
    res.status(201).json({ post });
  });

  router.patch('/cms/blog/:id', async (req, res) => {
    const input = updateBlogPostSchema.parse(req.body);
    const post = await growthService.updateBlogPost(String(req.params.id), input);
    res.json({ post });
  });

  router.delete('/cms/blog/:id', async (req, res) => {
    await growthService.deleteBlogPost(String(req.params.id));
    res.json({ ok: true });
  });

  // Phase 13: Directory override & Lead Management
  router.patch('/libraries/:id/directory-visibility', async (req, res) => {
    const { allow } = z.object({ allow: z.boolean() }).parse(req.body);
    const setting = await growthService.setAdminDirectoryVisibility(
      String(req.params.id),
      allow,
      req.auth!.userId,
    );
    res.json({ setting });
  });

  router.get('/enquiries', async (req, res) => {
    const query = listEnquiriesQuerySchema.parse(req.query);
    const data = await growthService.listEnquiries(query);
    res.json(data);
  });

  router.patch('/enquiries/:id', async (req, res) => {
    const input = updateEnquirySchema.parse(req.body);
    const enquiry = await growthService.updateEnquiry(String(req.params.id), input);
    res.json({ enquiry });
  });

  router.post('/enquiries/:id/notes', async (req, res) => {
    const { note } = addEnquiryNoteSchema.parse(req.body);
    const created = await growthService.addEnquiryNote(
      String(req.params.id),
      note,
      req.auth!.userId,
    );
    res.status(201).json({ note: created });
  });

  router.post('/enquiries/:id/email', async (req, res) => {
    const input = sendEnquiryEmailSchema.parse(req.body);
    const delivery = await growthService.sendEnquiryEmail(
      String(req.params.id),
      input.subject,
      input.message,
      req.auth!.userId,
    );
    res.json({ delivery });
  });

  // Phase 14: Subscriptions & SaaS Revenue Analytics
  router.patch('/libraries/:id/subscription', async (req, res) => {
    const input = updateTenantSubscriptionSchema.parse(req.body);
    const subscription = await growthService.updateTenantSubscription(
      String(req.params.id),
      input,
      req.auth!.userId,
    );
    res.json({ subscription });
  });

  router.get('/notifications', async (req, res) => {
    const query = listNotificationsQuerySchema.parse(req.query);
    const data = await notificationCenter.listAdminNotifications(req.auth!.userId, query);
    res.json(data);
  });

  router.patch('/notifications/read-all', async (req, res) => {
    const result = await notificationCenter.markAllAdminNotificationsRead(req.auth!.userId);
    res.json(result);
  });

  router.patch('/notifications/:id/read', async (req, res) => {
    const notification = await notificationCenter.markAdminNotificationRead(
      req.auth!.userId,
      String(req.params.id),
    );
    res.json({ notification });
  });

  router.post('/notifications/run-scheduled', async (_req, res) => {
    const whatsappSummary = await whatsappScheduler.runOnce();
    const notificationSummary = await notificationScheduler.runOnce();
    res.json({ whatsappSummary, notificationSummary });
  });

  router.get('/analytics/revenue', async (_req, res) => {
    const analytics = await growthService.getAdminRevenueAnalytics();
    res.json(analytics);
  });

  return router;
}
