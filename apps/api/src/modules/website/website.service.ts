import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  ERROR_CODES,
  doShiftsOverlap,
  type AddCustomDomainInput,
  type AppRole,
  type HostClassification,
  type UpdateWebsiteGalleryItemInput,
  type UpdateWebsiteSectionInput,
  type UpdateWebsiteSettingsInput,
  type UpdateWebsiteSliderInput,
  type WebsiteAnnouncementInput,
  type WebsiteFaqInput,
  type WebsiteOfferInput,
  type WebsiteSectionInput,
  type WebsiteSliderInput,
  type WebsiteTestimonialInput,
} from '@librarypilot/shared';
import type { AppEnv } from '../../config/env.js';
import { getPrismaClient } from '../../db/prisma.js';
import { withPlatformContext, withTenantContext } from '../../db/tenantContext.js';
import { AppError } from '../../utils/errors.js';
import type { TenantFileStorage } from '../../utils/uploads.js';

export interface WebsiteActor {
  userId: string;
  role: AppRole;
  ipAddress?: string;
}

export interface DnsResolver {
  resolveTxt(hostname: string): Promise<string[][]>;
  resolveCname(hostname: string): Promise<string[]>;
}

export class NodeDnsResolver implements DnsResolver {
  async resolveTxt(hostname: string): Promise<string[][]> {
    try {
      return await dns.resolveTxt(hostname);
    } catch {
      return [];
    }
  }
  async resolveCname(hostname: string): Promise<string[]> {
    try {
      return await dns.resolveCname(hostname);
    } catch {
      return [];
    }
  }
}

export class WebsiteDomainsService {
  private readonly dnsResolver: DnsResolver;

  constructor(
    private readonly env: AppEnv,
    private readonly fileStorage: TenantFileStorage,
    private readonly prisma: PrismaClient = getPrismaClient(),
    customDnsResolver?: DnsResolver,
  ) {
    this.dnsResolver = customDnsResolver ?? new NodeDnsResolver();
  }

  async getWebsiteWorkspace(tenantId: string, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const [
          setting,
          sections,
          sliders,
          offers,
          faqs,
          gallery,
          testimonials,
          announcements,
          tenantDomains,
          customDomains,
        ] = await Promise.all([
          tx.websiteSetting.findFirst({ where: { tenantId } }),
          tx.websiteSection.findMany({
            where: { tenantId },
            orderBy: { sortOrder: 'asc' },
          }),
          tx.websiteSlider.findMany({
            where: { tenantId },
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          }),
          tx.websiteOffer.findMany({
            where: { tenantId },
            orderBy: { createdAt: 'desc' },
          }),
          tx.websiteFaq.findMany({
            where: { tenantId },
            orderBy: { sortOrder: 'asc' },
          }),
          tx.websiteGalleryItem.findMany({
            where: { tenantId },
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          }),
          tx.websiteTestimonial.findMany({
            where: { tenantId },
            orderBy: { createdAt: 'desc' },
          }),
          tx.websiteAnnouncement
            ? tx.websiteAnnouncement.findMany({
                where: { tenantId },
                orderBy: { createdAt: 'desc' },
              })
            : Promise.resolve([]),
          tx.tenantDomain.findMany({ where: { tenantId } }),
          tx.customDomain.findMany({
            where: { tenantId },
            orderBy: { createdAt: 'desc' },
          }),
        ]);

        return {
          setting,
          sections,
          sliders,
          offers,
          faqs,
          gallery,
          testimonials,
          announcements,
          tenantDomains,
          customDomains: customDomains.map((cd) => ({
            ...cd,
            dnsInstructions: {
              txtRecordHost: `_librarypilot.${cd.hostname}`,
              txtRecordValue: cd.verificationToken,
              cnameHost: cd.hostname,
              cnameTarget: this.env.MAIN_SAAS_DOMAIN,
            },
          })),
          mainDomain: this.env.MAIN_SAAS_DOMAIN,
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async updateWebsiteSettings(
    tenantId: string,
    input: UpdateWebsiteSettingsInput,
    actor: WebsiteActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.websiteSetting.findFirst({ where: { tenantId } });
        const nextPublished = input.isPublished ?? existing?.isPublished ?? false;

        const data = {
          templateKey: input.templateKey,
          primaryColor: input.primaryColor,
          accentColor: input.accentColor,
          tagline: input.tagline?.trim() || null,
          aboutText: input.aboutText?.trim() || null,
          facilities: input.facilities as unknown as Prisma.InputJsonValue,
          openingHours: input.openingHours?.trim() || null,
          googleMapsUrl: input.googleMapsUrl?.trim() || null,
          whatsappNumber: input.whatsappNumber?.trim() || null,
          seoTitle: input.seoTitle?.trim() || null,
          seoDescription: input.seoDescription?.trim() || null,
          socialImageUrl: input.socialImageUrl?.trim() || null,
          faviconUrl:
            input.faviconUrl === undefined
              ? existing?.faviconUrl ?? null
              : input.faviconUrl?.trim() || null,
          isPublished: nextPublished,
          publishedAt:
            nextPublished && !existing?.publishedAt ? new Date() : existing?.publishedAt ?? null,
        };

        const setting = existing
          ? await tx.websiteSetting.update({ where: { tenantId }, data })
          : await tx.websiteSetting.create({ data: { tenantId, ...data } });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'WEBSITE_SETTINGS_UPDATED',
            entityType: 'WebsiteSetting',
            entityId: setting.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { isPublished: setting.isPublished, templateKey: setting.templateKey },
          },
        });

        return setting;
      },
      { client: this.prisma },
    );
  }

  async addSlider(tenantId: string, input: WebsiteSliderInput) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existingCount = (
          await tx.websiteSlider.findMany({ where: { tenantId }, select: { id: true } })
        ).length;
        return tx.websiteSlider.create({
          data: {
            tenantId,
            title: input.title,
            subtitle: input.subtitle ?? null,
            imageUrl: input.imageUrl,
            ctaLabel: input.ctaLabel ?? null,
            ctaUrl: input.ctaUrl ?? null,
            sortOrder: input.sortOrder > 0 ? input.sortOrder : existingCount,
            isActive: input.isActive,
          },
        });
      },
      { client: this.prisma },
    );
  }

  async updateSlider(tenantId: string, sliderId: string, input: UpdateWebsiteSliderInput) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.websiteSlider.findFirst({
          where: { id: sliderId, tenantId },
        });
        if (!existing) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Slider not found');
        return tx.websiteSlider.update({
          where: { id: sliderId },
          data: {
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(input.subtitle !== undefined ? { subtitle: input.subtitle } : {}),
            ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
            ...(input.ctaLabel !== undefined ? { ctaLabel: input.ctaLabel } : {}),
            ...(input.ctaUrl !== undefined ? { ctaUrl: input.ctaUrl } : {}),
            ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          },
        });
      },
      { client: this.prisma },
    );
  }

  async reorderSliders(tenantId: string, sliderIds: string[]) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        for (let idx = 0; idx < sliderIds.length; idx++) {
          const id = sliderIds[idx];
          const existing = await tx.websiteSlider.findFirst({
            where: { id, tenantId },
            select: { id: true },
          });
          if (existing) {
            await tx.websiteSlider.update({
              where: { id },
              data: { sortOrder: idx },
            });
          }
        }
        return tx.websiteSlider.findMany({
          where: { tenantId },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        });
      },
      { client: this.prisma },
    );
  }

  async deleteSlider(tenantId: string, sliderId: string) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.websiteSlider.findFirst({
          where: { id: sliderId, tenantId },
        });
        if (!existing) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Slider not found');
        await tx.websiteSlider.delete({ where: { id: sliderId } });
      },
      { client: this.prisma },
    );
  }

  async addOffer(tenantId: string, input: WebsiteOfferInput) {
    return withTenantContext(
      tenantId,
      async (tx) =>
        tx.websiteOffer.create({
          data: {
            tenantId,
            title: input.title,
            description: input.description ?? null,
            badgeText: input.badgeText ?? null,
            startsAt: input.startsAt ? new Date(input.startsAt) : null,
            expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
            isActive: input.isActive,
          },
        }),
      { client: this.prisma },
    );
  }

  async deleteOffer(tenantId: string, offerId: string) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.websiteOffer.findFirst({
          where: { id: offerId, tenantId },
        });
        if (!existing) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Offer not found');
        await tx.websiteOffer.delete({ where: { id: offerId } });
      },
      { client: this.prisma },
    );
  }

  async addFaq(tenantId: string, input: WebsiteFaqInput) {
    return withTenantContext(
      tenantId,
      async (tx) =>
        tx.websiteFaq.create({
          data: {
            tenantId,
            question: input.question,
            answer: input.answer,
            sortOrder: input.sortOrder,
            isActive: input.isActive,
          },
        }),
      { client: this.prisma },
    );
  }

  async deleteFaq(tenantId: string, faqId: string) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.websiteFaq.findFirst({ where: { id: faqId, tenantId } });
        if (!existing) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'FAQ not found');
        await tx.websiteFaq.delete({ where: { id: faqId } });
      },
      { client: this.prisma },
    );
  }

  async addTestimonial(tenantId: string, input: WebsiteTestimonialInput) {
    return withTenantContext(
      tenantId,
      async (tx) =>
        tx.websiteTestimonial.create({
          data: {
            tenantId,
            author: input.author,
            role: input.role ?? null,
            quote: input.quote,
            rating: input.rating,
            isActive: input.isActive,
          },
        }),
      { client: this.prisma },
    );
  }

  async deleteTestimonial(tenantId: string, testimonialId: string) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.websiteTestimonial.findFirst({
          where: { id: testimonialId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Testimonial not found');
        }
        await tx.websiteTestimonial.delete({ where: { id: testimonialId } });
      },
      { client: this.prisma },
    );
  }

  async addAnnouncement(tenantId: string, input: WebsiteAnnouncementInput) {
    return withTenantContext(
      tenantId,
      async (tx) =>
        tx.websiteAnnouncement.create({
          data: {
            tenantId,
            title: input.title,
            body: input.body,
            badgeText: input.badgeText ?? null,
            isActive: input.isActive,
          },
        }),
      { client: this.prisma },
    );
  }

  async deleteAnnouncement(tenantId: string, announcementId: string) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.websiteAnnouncement.findFirst({
          where: { id: announcementId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Announcement not found');
        }
        await tx.websiteAnnouncement.delete({ where: { id: announcementId } });
      },
      { client: this.prisma },
    );
  }

  async uploadSiteMedia(tenantId: string, buffer: Buffer) {
    const stored = await this.fileStorage.saveTenantImage({
      tenantId,
      category: 'gallery',
      buffer,
    });
    return { imageUrl: stored.publicUrl };
  }

  async uploadSiteFavicon(tenantId: string, buffer: Buffer) {
    if (buffer.length > 2 * 1024 * 1024) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Favicon must be 2 MB or smaller');
    }
    const stored = await this.fileStorage.saveTenantImage({
      tenantId,
      category: 'favicon',
      buffer,
    });
    return {
      faviconUrl: stored.publicUrl,
      mime: stored.mime,
      sizeBytes: stored.sizeBytes,
    };
  }

  async uploadGalleryImage(
    tenantId: string,
    title: string | undefined,
    buffer: Buffer,
  ) {
    const stored = await this.fileStorage.saveTenantImage({
      tenantId,
      category: 'gallery',
      buffer,
    });
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existingCount = (
          await tx.websiteGalleryItem.findMany({ where: { tenantId }, select: { id: true } })
        ).length;
        return tx.websiteGalleryItem.create({
          data: {
            tenantId,
            title: title?.trim() || null,
            imageUrl: stored.publicUrl,
            sortOrder: existingCount,
          },
        });
      },
      { client: this.prisma },
    );
  }

  async updateGalleryItem(
    tenantId: string,
    itemId: string,
    params: UpdateWebsiteGalleryItemInput & { buffer?: Buffer },
  ) {
    const nextUrl = params.buffer
      ? (
          await this.fileStorage.saveTenantImage({
            tenantId,
            category: 'gallery',
            buffer: params.buffer,
          })
        ).publicUrl
      : params.imageUrl;

    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.websiteGalleryItem.findFirst({
          where: { id: itemId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Gallery item not found');
        }
        return tx.websiteGalleryItem.update({
          where: { id: itemId },
          data: {
            ...(params.title !== undefined ? { title: params.title?.trim() || null } : {}),
            ...(nextUrl !== undefined ? { imageUrl: nextUrl } : {}),
            ...(params.sortOrder !== undefined ? { sortOrder: params.sortOrder } : {}),
          },
        });
      },
      { client: this.prisma },
    );
  }

  async reorderGallery(tenantId: string, galleryIds: string[]) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        for (let idx = 0; idx < galleryIds.length; idx++) {
          const id = galleryIds[idx];
          const existing = await tx.websiteGalleryItem.findFirst({
            where: { id, tenantId },
            select: { id: true },
          });
          if (existing) {
            await tx.websiteGalleryItem.update({
              where: { id },
              data: { sortOrder: idx },
            });
          }
        }
        return tx.websiteGalleryItem.findMany({
          where: { tenantId },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        });
      },
      { client: this.prisma },
    );
  }

  async deleteGalleryItem(tenantId: string, itemId: string) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.websiteGalleryItem.findFirst({
          where: { id: itemId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Gallery item not found');
        }
        await tx.websiteGalleryItem.delete({ where: { id: itemId } });
      },
      { client: this.prisma },
    );
  }

  async addSection(tenantId: string, input: WebsiteSectionInput) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        let page = await tx.websitePage.findFirst({
          where: { tenantId, isHome: true },
        });
        if (!page) {
          page = await tx.websitePage.create({
            data: { tenantId, title: 'Home', slug: 'home', isHome: true, isPublished: true },
          });
        }
        return tx.websiteSection.create({
          data: {
            tenantId,
            pageId: page.id,
            type: input.type,
            title: input.title ?? null,
            content: input.content as Prisma.InputJsonValue,
            sortOrder: input.sortOrder,
            isEnabled: input.isEnabled,
          },
        });
      },
      { client: this.prisma },
    );
  }

  async updateSection(
    tenantId: string,
    sectionId: string,
    input: UpdateWebsiteSectionInput,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.websiteSection.findFirst({
          where: { id: sectionId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Section not found');
        }
        return tx.websiteSection.update({
          where: { id: sectionId },
          data: {
            ...(input.type !== undefined ? { type: input.type } : {}),
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(input.content !== undefined
              ? { content: input.content as Prisma.InputJsonValue }
              : {}),
            ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
            ...(input.isEnabled !== undefined ? { isEnabled: input.isEnabled } : {}),
          },
        });
      },
      { client: this.prisma },
    );
  }

  async reorderSections(tenantId: string, sectionIds: string[]) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        for (let idx = 0; idx < sectionIds.length; idx++) {
          const id = sectionIds[idx];
          const existing = await tx.websiteSection.findFirst({
            where: { id, tenantId },
            select: { id: true },
          });
          if (existing) {
            await tx.websiteSection.update({
              where: { id },
              data: { sortOrder: idx },
            });
          }
        }
        return tx.websiteSection.findMany({
          where: { tenantId },
          orderBy: { sortOrder: 'asc' },
        });
      },
      { client: this.prisma },
    );
  }

  async deleteSection(tenantId: string, sectionId: string) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.websiteSection.findFirst({
          where: { id: sectionId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Section not found');
        }
        await tx.websiteSection.delete({ where: { id: sectionId } });
      },
      { client: this.prisma },
    );
  }

  async addCustomDomain(
    tenantId: string,
    input: AddCustomDomainInput,
    actor: WebsiteActor,
  ) {
    const hostname = input.hostname.toLowerCase();
    if (
      hostname === this.env.MAIN_SAAS_DOMAIN ||
      hostname.endsWith(`.${this.env.MAIN_SAAS_DOMAIN}`)
    ) {
      throw new AppError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        `Platform subdomains under ${this.env.MAIN_SAAS_DOMAIN} cannot be added as custom domains.`,
      );
    }

    // Check global uniqueness across all tenants before creating
    const duplicate = await withPlatformContext(async (tx) => {
      return tx.customDomain.findFirst({ where: { hostname } });
    }, this.prisma);

    if (duplicate) {
      throw new AppError(
        409,
        ERROR_CODES.CONFLICT,
        `Domain "${hostname}" is already assigned to another workspace.`,
      );
    }

    const token = `librarypilot-verify=${crypto.randomBytes(12).toString('hex')}`;
    return withTenantContext(
      tenantId,
      async (tx) => {
        const domain = await tx.customDomain.create({
          data: {
            tenantId,
            hostname,
            verificationToken: token,
            verificationStatus: 'PENDING',
            sslStatus: 'PENDING',
            isPrimary: false,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'CUSTOM_DOMAIN_ADDED',
            entityType: 'CustomDomain',
            entityId: domain.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { hostname },
          },
        });

        return domain;
      },
      { client: this.prisma },
    );
  }

  async verifyCustomDomain(tenantId: string, domainId: string, actor: WebsiteActor) {
    const domain = await withTenantContext(
      tenantId,
      async (tx) => tx.customDomain.findFirst({ where: { id: domainId, tenantId } }),
      { readOnly: true, client: this.prisma },
    );
    if (!domain) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Custom domain not found');
    }

    const [txtRecords, cnameRecords] = await Promise.all([
      this.dnsResolver.resolveTxt(`_librarypilot.${domain.hostname}`),
      this.dnsResolver.resolveCname(domain.hostname),
    ]);

    const txtFlat = txtRecords.flat().map((v) => v.trim());
    const hasTxtMatch = txtFlat.includes(domain.verificationToken);
    const hasCnameMatch = cnameRecords.some(
      (c) =>
        c.toLowerCase().replace(/\.$/, '') === this.env.MAIN_SAAS_DOMAIN.toLowerCase(),
    );

    const verified = hasTxtMatch && hasCnameMatch;
    const lastError = verified
      ? null
      : !hasTxtMatch
        ? `TXT record missing at _librarypilot.${domain.hostname}`
        : `CNAME record missing or not pointing to ${this.env.MAIN_SAAS_DOMAIN}`;

    return withTenantContext(
      tenantId,
      async (tx) => {
        const updated = await tx.customDomain.update({
          where: { id: domainId },
          data: {
            verificationStatus: verified ? 'VERIFIED' : 'FAILED',
            verifiedAt: verified ? new Date() : null,
            lastCheckedAt: new Date(),
            lastError,
            sslStatus: verified ? 'PROVISIONING' : 'PENDING',
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'CUSTOM_DOMAIN_VERIFIED',
            entityType: 'CustomDomain',
            entityId: domainId,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { hostname: domain.hostname, verified, lastError },
          },
        });

        return updated;
      },
      { client: this.prisma },
    );
  }

  async setPrimaryCustomDomain(tenantId: string, domainId: string, actor: WebsiteActor) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const domain = await tx.customDomain.findFirst({
          where: { id: domainId, tenantId },
        });
        if (!domain) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Custom domain not found');
        }
        if (domain.verificationStatus !== 'VERIFIED') {
          throw new AppError(
            400,
            ERROR_CODES.DOMAIN_NOT_VERIFIED,
            'Verify DNS ownership before setting a custom domain as primary.',
          );
        }

        await tx.customDomain.updateMany({
          where: { tenantId },
          data: { isPrimary: false },
        });

        const updated = await tx.customDomain.update({
          where: { id: domainId },
          data: { isPrimary: true },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'CUSTOM_DOMAIN_SET_PRIMARY',
            entityType: 'CustomDomain',
            entityId: domainId,
            ipAddress: actor.ipAddress?.slice(0, 64),
          },
        });

        return updated;
      },
      { client: this.prisma },
    );
  }

  async removeCustomDomain(tenantId: string, domainId: string, actor: WebsiteActor) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.customDomain.findFirst({
          where: { id: domainId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Custom domain not found');
        }
        await tx.customDomain.delete({ where: { id: domainId } });
        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'CUSTOM_DOMAIN_REMOVED',
            entityType: 'CustomDomain',
            entityId: domainId,
            ipAddress: actor.ipAddress?.slice(0, 64),
          },
        });
      },
      { client: this.prisma },
    );
  }

  async getPublicTenantSite(params: {
    hostContext?: HostClassification;
    slugParam?: string;
    preview?: boolean;
  }) {
    const resolved = await withPlatformContext(async (tx) => {
      let tenant = null;

      if (params.hostContext?.kind === 'TENANT_SUBDOMAIN' && params.hostContext.slug) {
        tenant = await tx.tenant.findFirst({
          where: { subdomainSlug: params.hostContext.slug },
        });
      } else if (params.hostContext?.kind === 'CUSTOM_DOMAIN') {
        const cd = await tx.customDomain.findFirst({
          where: { hostname: params.hostContext.host },
        });
        if (!cd || cd.verificationStatus !== 'VERIFIED') {
          throw new AppError(
            403,
            ERROR_CODES.DOMAIN_NOT_VERIFIED,
            'Custom domain is not verified.',
          );
        }
        tenant = await tx.tenant.findUnique({ where: { id: cd.tenantId } });
      } else if (params.slugParam) {
        tenant = await tx.tenant.findFirst({
          where: { subdomainSlug: params.slugParam.trim().toLowerCase() },
        });
      }

      if (!tenant) {
        throw new AppError(404, ERROR_CODES.TENANT_NOT_FOUND, 'Library website not found');
      }
      if (tenant.status === 'SUSPENDED') {
        throw new AppError(
          403,
          ERROR_CODES.TENANT_SUSPENDED,
          'This library website is temporarily unavailable.',
        );
      }
      return tenant;
    }, this.prisma);

    return withTenantContext(
      resolved.id,
      async (tx) => {
        const [
          librarySetting,
          websiteSetting,
          sections,
          sliders,
          offers,
          faqs,
          gallery,
          testimonials,
          announcements,
          feeStructures,
          seats,
          shifts,
          activeBookings,
          activeStudentsCount,
        ] = await Promise.all([
          tx.librarySetting.findFirst({ where: { tenantId: resolved.id } }),
          tx.websiteSetting.findFirst({ where: { tenantId: resolved.id } }),
          tx.websiteSection.findMany({
            where: { tenantId: resolved.id, isEnabled: true },
            orderBy: { sortOrder: 'asc' },
          }),
          tx.websiteSlider.findMany({
            where: { tenantId: resolved.id, isActive: true },
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          }),
          tx.websiteOffer.findMany({
            where: { tenantId: resolved.id, isActive: true },
            orderBy: { createdAt: 'desc' },
          }),
          tx.websiteFaq.findMany({
            where: { tenantId: resolved.id, isActive: true },
            orderBy: { sortOrder: 'asc' },
          }),
          tx.websiteGalleryItem.findMany({
            where: { tenantId: resolved.id },
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          }),
          tx.websiteTestimonial.findMany({
            where: { tenantId: resolved.id, isActive: true },
            orderBy: { createdAt: 'desc' },
          }),
          tx.websiteAnnouncement
            ? tx.websiteAnnouncement.findMany({
                where: { tenantId: resolved.id, isActive: true },
                orderBy: { createdAt: 'desc' },
              })
            : Promise.resolve([]),
          tx.feeStructure.findMany({
            where: { tenantId: resolved.id, isActive: true },
            orderBy: { baseAmount: 'asc' },
            include: { shift: { select: { name: true, shortLabel: true } } },
          }),
          tx.seat.findMany({
            where: { tenantId: resolved.id, status: 'ACTIVE' },
            select: { id: true },
          }),
          tx.shift.findMany({
            where: { tenantId: resolved.id, isActive: true },
            orderBy: [{ sortOrder: 'asc' }, { startTime: 'asc' }],
          }),
          tx.booking.findMany({
            where: { tenantId: resolved.id, status: { in: ['BOOKED', 'RESERVED'] } },
            select: { seatId: true, shiftId: true, status: true, reservedUntil: true },
          }),
          tx.student
            ? tx.student.count({ where: { tenantId: resolved.id, isActive: true } })
            : Promise.resolve(0),
        ]);

        if (!params.preview && !websiteSetting?.isPublished) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Website is not published yet');
        }

        const now = new Date();
        const activeOffers = offers.filter(
          (o) =>
            (!o.startsAt || o.startsAt <= now) &&
            (!o.expiresAt || o.expiresAt > now),
        );

        const shiftById = new Map(shifts.map((s) => [s.id, s]));
        const validBookings = activeBookings.filter(
          (b) => b.status === 'BOOKED' || !b.reservedUntil || b.reservedUntil > now,
        );

        const seatAvailability = shifts.map((shift) => {
          const occupiedSeats = new Set<string>();
          for (const b of validBookings) {
            if (b.shiftId === shift.id) {
              occupiedSeats.add(b.seatId);
            } else {
              const bs = shiftById.get(b.shiftId);
              if (bs && doShiftsOverlap(shift, bs)) {
                occupiedSeats.add(b.seatId);
              }
            }
          }
          const availableSeats = Math.max(0, seats.length - occupiedSeats.size);
          return {
            shiftId: shift.id,
            name: shift.name,
            shortLabel: shift.shortLabel,
            startTime: shift.startTime,
            endTime: shift.endTime,
            totalSeats: seats.length,
            availableSeats,
          };
        });

        return {
          library: {
            id: resolved.id,
            name: librarySetting?.libraryDisplayName ?? resolved.name,
            subdomainSlug: resolved.subdomainSlug,
            logoUrl: librarySetting?.logoUrl ?? null,
            address: librarySetting?.address ?? resolved.address,
            city: resolved.city,
            country: resolved.country,
            contactNumber: librarySetting?.contactNumber ?? resolved.ownerMobile,
            email: librarySetting?.email ?? resolved.ownerEmail,
            currency: librarySetting?.currency ?? 'INR',
          },
          website: websiteSetting,
          sections,
          sliders,
          offers: activeOffers,
          faqs,
          gallery,
          testimonials,
          announcements,
          stats: {
            totalSeats: seats.length,
            totalShifts: shifts.length,
            activeMembersCount: activeStudentsCount,
            openSlotsAcrossShifts: seatAvailability.reduce((sum, s) => sum + s.availableSeats, 0),
          },
          pricing: feeStructures.map((f) => ({
            id: f.id,
            name: f.name,
            durationType: f.durationType,
            durationDays: f.durationDays,
            baseAmount: Number(f.baseAmount),
            admissionFee: Number(f.admissionFee),
            securityDeposit: Number(f.securityDeposit),
            shiftName: f.shift?.name ?? 'All Shifts',
          })),
          seatAvailability,
        };
      },
      { readOnly: true, client: this.prisma },
    );
  }
}
