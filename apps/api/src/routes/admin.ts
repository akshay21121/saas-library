import type { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import {
  createLibrarySchema,
  listLibrariesQuerySchema,
  updateLibrarySchema,
  updateLibraryStatusSchema,
} from '@librarypilot/shared';
import type { AppEnv } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import { createRequireAuth, requireRole } from '../middleware/auth.js';
import { AdminService } from '../modules/admin/admin.service.js';
import { EmailService } from '../modules/email/email.service.js';

export function createAdminRouter(
  env: AppEnv,
  prisma: PrismaClient = getPrismaClient(),
  emailService: EmailService = new EmailService(env, prisma),
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(env, prisma);
  const adminService = new AdminService(env, emailService, prisma);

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

  router.post('/libraries/:id/resend-invite', async (req, res) => {
    const result = await adminService.resendOwnerInvite(req.params.id, req.auth!.userId, {
      ipAddress: req.ip,
    });
    res.json(result);
  });

  return router;
}
