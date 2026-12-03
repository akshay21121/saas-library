import type { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import {
  createEnquirySchema,
  publicDirectoryQuerySchema,
} from '@librarypilot/shared';
import type { AppEnv } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import type { EmailService } from '../modules/email/email.service.js';
import { PlatformGrowthService } from '../modules/platform/platformGrowth.service.js';
import {
  WebsiteDomainsService,
  type DnsResolver,
} from '../modules/website/website.service.js';
import type { TenantFileStorage } from '../utils/uploads.js';

export function createPublicSiteRouter(
  env: AppEnv,
  prisma: PrismaClient = getPrismaClient(),
  fileStorage: TenantFileStorage,
  emailService: EmailService,
  customDnsResolver?: DnsResolver,
): Router {
  const router = Router();
  const websiteService = new WebsiteDomainsService(env, fileStorage, prisma, customDnsResolver);
  const growthService = new PlatformGrowthService(env, emailService, prisma);

  // Tenant Public Website renderer (subdomain, verified custom domain, or ?slug= preview)
  router.get('/site', async (req, res) => {
    const slugParam = typeof req.query.slug === 'string' ? req.query.slug : undefined;
    const preview = req.query.preview === 'true';
    const data = await websiteService.getPublicTenantSite({
      hostContext: req.hostContext,
      slugParam,
      preview,
    });
    res.json(data);
  });

  // Main SaaS Marketing Website (CMS pages, blogs, pricing plans)
  router.get('/saas/home', async (_req, res) => {
    const data = await growthService.getPublicSaasSite();
    res.json(data);
  });

  router.get('/saas/pages/:slug', async (req, res) => {
    const page = await growthService.getPublicCmsPage(String(req.params.slug));
    res.json({ page });
  });

  router.get('/saas/blog/:slug', async (req, res) => {
    const post = await growthService.getPublicBlogPost(String(req.params.slug));
    res.json({ post });
  });

  // Public Library Directory (strictly active + opt-in + admin allowed)
  router.get('/directory', async (req, res) => {
    const query = publicDirectoryQuerySchema.parse(req.query);
    const data = await growthService.listPublicDirectory(query);
    res.json(data);
  });

  // Public Book-a-Demo / Lead Enquiry form
  router.post('/enquiries', async (req, res) => {
    const input = createEnquirySchema.parse(req.body);
    const enquiry = await growthService.submitPublicEnquiry(input);
    res.status(201).json({ enquiry });
  });

  return router;
}
