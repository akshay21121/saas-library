import type { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import multer from 'multer';
import {
  ERROR_CODES,
  addCustomDomainSchema,
  reorderWebsiteGallerySchema,
  reorderWebsiteSectionsSchema,
  reorderWebsiteSlidersSchema,
  updateWebsiteGalleryItemSchema,
  updateWebsiteSectionSchema,
  updateWebsiteSettingsSchema,
  updateWebsiteSliderSchema,
  websiteAnnouncementSchema,
  websiteFaqSchema,
  websiteOfferSchema,
  websiteSectionSchema,
  websiteSliderSchema,
  websiteTestimonialSchema,
} from '@librarypilot/shared';
import type { AppEnv } from '../config/env.js';
import { getPrismaClient } from '../db/prisma.js';
import { resolveEffectiveTenant } from '../middleware/auth.js';
import {
  WebsiteDomainsService,
  type DnsResolver,
} from '../modules/website/website.service.js';
import { AppError } from '../utils/errors.js';
import type { TenantFileStorage } from '../utils/uploads.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const faviconUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
});

export function createWebsiteRouter(
  env: AppEnv,
  fileStorage: TenantFileStorage,
  prisma: PrismaClient = getPrismaClient(),
  customDnsResolver?: DnsResolver,
): Router {
  const router = Router();
  const service = new WebsiteDomainsService(env, fileStorage, prisma, customDnsResolver);

  const actorFromReq = (req: Parameters<Parameters<typeof router.get>[1]>[0]) => ({
    userId: req.auth!.userId,
    role: req.auth!.role,
    ipAddress: req.ip,
  });

  router.get('/website', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const data = await service.getWebsiteWorkspace(tenantId, readOnly);
    res.json(data);
  });

  router.patch('/website/settings', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = updateWebsiteSettingsSchema.parse(req.body);
    const setting = await service.updateWebsiteSettings(tenantId, input, actorFromReq(req));
    res.json({ setting });
  });

  router.post('/website/sliders', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = websiteSliderSchema.parse(req.body);
    const slider = await service.addSlider(tenantId, input);
    res.status(201).json({ slider });
  });

  router.patch('/website/sliders/:id', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = updateWebsiteSliderSchema.parse(req.body);
    const slider = await service.updateSlider(tenantId, String(req.params.id), input);
    res.json({ slider });
  });

  router.post('/website/sliders/reorder', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = reorderWebsiteSlidersSchema.parse(req.body);
    const sliders = await service.reorderSliders(tenantId, input.sliderIds);
    res.json({ sliders });
  });

  router.delete('/website/sliders/:id', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    await service.deleteSlider(tenantId, String(req.params.id));
    res.json({ ok: true });
  });

  router.post('/website/offers', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = websiteOfferSchema.parse(req.body);
    const offer = await service.addOffer(tenantId, input);
    res.status(201).json({ offer });
  });

  router.delete('/website/offers/:id', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    await service.deleteOffer(tenantId, String(req.params.id));
    res.json({ ok: true });
  });

  router.post('/website/faqs', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = websiteFaqSchema.parse(req.body);
    const faq = await service.addFaq(tenantId, input);
    res.status(201).json({ faq });
  });

  router.delete('/website/faqs/:id', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    await service.deleteFaq(tenantId, String(req.params.id));
    res.json({ ok: true });
  });

  router.post('/website/testimonials', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = websiteTestimonialSchema.parse(req.body);
    const testimonial = await service.addTestimonial(tenantId, input);
    res.status(201).json({ testimonial });
  });

  router.delete('/website/testimonials/:id', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    await service.deleteTestimonial(tenantId, String(req.params.id));
    res.json({ ok: true });
  });

  router.post('/website/announcements', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = websiteAnnouncementSchema.parse(req.body);
    const announcement = await service.addAnnouncement(tenantId, input);
    res.status(201).json({ announcement });
  });

  router.delete('/website/announcements/:id', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    await service.deleteAnnouncement(tenantId, String(req.params.id));
    res.json({ ok: true });
  });

  router.post('/website/media', upload.single('file'), async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    if (!req.file) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Image file is required');
    }
    const result = await service.uploadSiteMedia(tenantId, req.file.buffer);
    res.status(201).json(result);
  });

  router.post('/website/favicon', faviconUpload.single('file'), async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    if (!req.file) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Favicon image file is required');
    }
    const result = await service.uploadSiteFavicon(tenantId, req.file.buffer);
    res.status(201).json(result);
  });

  router.post('/website/gallery', upload.single('file'), async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    if (!req.file) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Gallery image file is required');
    }
    const title = typeof req.body?.title === 'string' ? req.body.title : undefined;
    const item = await service.uploadGalleryImage(tenantId, title, req.file.buffer);
    res.status(201).json({ item });
  });

  router.patch('/website/gallery/:id', upload.single('file'), async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const parsed = updateWebsiteGalleryItemSchema.parse(req.body ?? {});
    if (!req.file && parsed.title === undefined && parsed.imageUrl === undefined && parsed.sortOrder === undefined) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Provide an updated image or caption');
    }
    const item = await service.updateGalleryItem(tenantId, String(req.params.id), {
      ...parsed,
      ...(req.file ? { buffer: req.file.buffer } : {}),
    });
    res.json({ item });
  });

  router.post('/website/gallery/reorder', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = reorderWebsiteGallerySchema.parse(req.body);
    const gallery = await service.reorderGallery(tenantId, input.galleryIds);
    res.json({ gallery });
  });

  router.delete('/website/gallery/:id', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    await service.deleteGalleryItem(tenantId, String(req.params.id));
    res.json({ ok: true });
  });

  router.post('/website/sections', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = websiteSectionSchema.parse(req.body);
    const section = await service.addSection(tenantId, input);
    res.status(201).json({ section });
  });

  router.patch('/website/sections/:id', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = updateWebsiteSectionSchema.parse(req.body);
    const section = await service.updateSection(tenantId, String(req.params.id), input);
    res.json({ section });
  });

  router.post('/website/sections/reorder', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = reorderWebsiteSectionsSchema.parse(req.body);
    const sections = await service.reorderSections(tenantId, input.sectionIds);
    res.json({ sections });
  });

  router.delete('/website/sections/:id', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    await service.deleteSection(tenantId, String(req.params.id));
    res.json({ ok: true });
  });

  router.post('/domains', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = addCustomDomainSchema.parse(req.body);
    const domain = await service.addCustomDomain(tenantId, input, actorFromReq(req));
    res.status(201).json({ domain });
  });

  router.post('/domains/:domainId/verify', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const domain = await service.verifyCustomDomain(
      tenantId,
      String(req.params.domainId),
      actorFromReq(req),
    );
    res.json({ domain });
  });

  router.post('/domains/:domainId/primary', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const domain = await service.setPrimaryCustomDomain(
      tenantId,
      String(req.params.domainId),
      actorFromReq(req),
    );
    res.json({ domain });
  });

  router.delete('/domains/:domainId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    await service.removeCustomDomain(
      tenantId,
      String(req.params.domainId),
      actorFromReq(req),
    );
    res.json({ ok: true });
  });

  return router;
}
