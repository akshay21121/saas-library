import type { Prisma, PrismaClient } from '@prisma/client';
import crypto from 'node:crypto';
import {
  ERROR_CODES,
  type CreateBlogPostInput,
  type CreateEnquiryInput,
  type OwnerChangePlanInput,
  type UpdateBlogPostInput,
  type UpdateEnquiryInput,
  type UpdateTenantSubscriptionInput,
  type UpsertCmsPageInput,
} from '@librarypilot/shared';
import type { AppEnv } from '../../config/env.js';
import { getPrismaClient } from '../../db/prisma.js';
import { withPlatformContext, withTenantContext } from '../../db/tenantContext.js';
import { AppError } from '../../utils/errors.js';
import type { EmailService } from '../email/email.service.js';
import { DEFAULT_SAAS_HOME_CONTENT } from './defaultSaasContent.js';

export class PlatformGrowthService {
  constructor(
    private readonly env: AppEnv,
    private readonly emailService: EmailService,
    private readonly prisma: PrismaClient = getPrismaClient(),
  ) {}

  // ============================================================================
  // PHASE 12: MAIN SAAS CMS & BLOG
  // ============================================================================

  async listCmsPages() {
    return withPlatformContext(
      async (tx) => tx.saasCmsPage.findMany({ orderBy: { slug: 'asc' } }),
      this.prisma,
    );
  }

  async upsertCmsPage(input: UpsertCmsPageInput, actorId: string) {
    return withPlatformContext(async (tx) => {
      const page = await tx.saasCmsPage.upsert({
        where: { slug: input.slug },
        update: {
          title: input.title,
          pageType: input.pageType ?? 'CUSTOM_PAGE',
          sortOrder: input.sortOrder ?? 0,
          content: input.content as Prisma.InputJsonValue,
          seoTitle: input.seoTitle ?? null,
          seoDesc: input.seoDesc ?? null,
          isPublished: input.isPublished,
        },
        create: {
          slug: input.slug,
          title: input.title,
          pageType: input.pageType ?? 'CUSTOM_PAGE',
          sortOrder: input.sortOrder ?? 0,
          content: input.content as Prisma.InputJsonValue,
          seoTitle: input.seoTitle ?? null,
          seoDesc: input.seoDesc ?? null,
          isPublished: input.isPublished,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId,
          actorRole: 'SUPREME_ADMIN',
          action: 'SAAS_CMS_PAGE_UPSERTED',
          entityType: 'SaasCmsPage',
          entityId: page.id,
          metadata: { slug: page.slug, isPublished: page.isPublished },
        },
      });
      return page;
    }, this.prisma);
  }

  async deleteCmsPage(id: string) {
    return withPlatformContext(async (tx) => {
      const existing = await tx.saasCmsPage.findUnique({ where: { id } });
      if (!existing) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'CMS page not found');
      await tx.saasCmsPage.delete({ where: { id } });
    }, this.prisma);
  }

  async listBlogPosts(publishedOnly = false) {
    return withPlatformContext(
      async (tx) =>
        tx.saasBlogPost.findMany({
          where: publishedOnly ? { isPublished: true } : undefined,
          orderBy: { createdAt: 'desc' },
        }),
      this.prisma,
    );
  }

  async createBlogPost(input: CreateBlogPostInput, actorId: string) {
    return withPlatformContext(async (tx) => {
      const dup = await tx.saasBlogPost.findUnique({ where: { slug: input.slug } });
      if (dup) {
        throw new AppError(409, ERROR_CODES.CONFLICT, 'Blog slug already exists');
      }
      const post = await tx.saasBlogPost.create({
        data: {
          slug: input.slug,
          title: input.title,
          excerpt: input.excerpt ?? null,
          body: input.body,
          coverUrl: input.coverUrl ?? null,
          isPublished: input.isPublished,
          publishedAt: input.isPublished ? new Date() : null,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId,
          actorRole: 'SUPREME_ADMIN',
          action: 'SAAS_BLOG_CREATED',
          entityType: 'SaasBlogPost',
          entityId: post.id,
          metadata: { slug: post.slug },
        },
      });
      return post;
    }, this.prisma);
  }

  async updateBlogPost(id: string, input: UpdateBlogPostInput) {
    return withPlatformContext(async (tx) => {
      const existing = await tx.saasBlogPost.findUnique({ where: { id } });
      if (!existing) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Blog post not found');
      return tx.saasBlogPost.update({
        where: { id },
        data: {
          ...(input.slug !== undefined ? { slug: input.slug } : {}),
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.excerpt !== undefined ? { excerpt: input.excerpt } : {}),
          ...(input.body !== undefined ? { body: input.body } : {}),
          ...(input.coverUrl !== undefined ? { coverUrl: input.coverUrl } : {}),
          ...(input.isPublished !== undefined
            ? {
                isPublished: input.isPublished,
                publishedAt:
                  input.isPublished && !existing.publishedAt ? new Date() : existing.publishedAt,
              }
            : {}),
        },
      });
    }, this.prisma);
  }

  async deleteBlogPost(id: string) {
    return withPlatformContext(async (tx) => {
      const existing = await tx.saasBlogPost.findUnique({ where: { id } });
      if (!existing) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Blog post not found');
      await tx.saasBlogPost.delete({ where: { id } });
    }, this.prisma);
  }

  async getPublicSaasSite() {
    return withPlatformContext(async (tx) => {
      const [pages, posts, plans] = await Promise.all([
        tx.saasCmsPage.findMany({ where: { isPublished: true }, orderBy: { slug: 'asc' } }),
        tx.saasBlogPost.findMany({
          where: { isPublished: true },
          orderBy: { createdAt: 'desc' },
          take: 12,
        }),
        tx.subscriptionPlan.findMany({
          where: { isActive: true },
          orderBy: { sortOrder: 'asc' },
        }),
      ]);

      const homePage = pages.find((p) => p.slug === 'home');
      const homeContent =
        homePage && typeof homePage.content === 'object' && homePage.content !== null
          ? {
              ...DEFAULT_SAAS_HOME_CONTENT,
              ...(homePage.content as Record<string, unknown>),
            }
          : DEFAULT_SAAS_HOME_CONTENT;

      const directory = await this.listPublicDirectory({});

      return {
        domain: this.env.MAIN_SAAS_DOMAIN,
        supportEmail: this.env.SUPPORT_EMAIL,
        homeContent,
        seo: {
          title: homePage?.seoTitle ?? 'LibraryPilot — Multi-Tenant Study Library Management SaaS',
          description:
            homePage?.seoDesc ??
            'Manage Seats, Students, Fees, Attendance and Your Own Library Website – All From One Powerful Platform.',
        },
        pages: pages.filter((p) => p.slug !== 'home'),
        posts,
        featuredLibraries: directory.libraries.slice(0, 6),
        plans: plans.map((p) => ({
          id: p.id,
          name: p.name,
          slug: p.slug,
          description: p.description,
          monthlyPrice: Number(p.monthlyPrice),
          yearlyPrice: Number(p.yearlyPrice),
          currency: p.currency,
          maxSeats: p.maxSeats,
          maxFloors: p.maxFloors,
          customDomain: p.customDomain,
          whatsappApi: p.whatsappApi,
          features: p.features,
        })),
      };
    }, this.prisma);
  }

  async getPublicCmsPage(slug: string) {
    return withPlatformContext(async (tx) => {
      const page = await tx.saasCmsPage.findUnique({ where: { slug } });
      if (!page || !page.isPublished) {
        throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Page not found');
      }
      return page;
    }, this.prisma);
  }

  async getPublicBlogPost(slug: string) {
    return withPlatformContext(async (tx) => {
      const post = await tx.saasBlogPost.findUnique({ where: { slug } });
      if (!post || !post.isPublished) {
        throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Article not found');
      }
      return post;
    }, this.prisma);
  }

  // ============================================================================
  // PHASE 13: PUBLIC LIBRARY DIRECTORY & LEAD MANAGEMENT
  // ============================================================================

  async listPublicDirectory(filters: { search?: string; city?: string; facility?: string }) {
    return withPlatformContext(async (tx) => {
      const tenants = await tx.tenant.findMany({
        where: { status: 'ACTIVE' },
        include: {
          librarySetting: true,
          websiteSetting: true,
          tenantDomains: true,
          customDomains: true,
          seats: { where: { status: 'ACTIVE' }, select: { id: true } },
        },
        orderBy: { registrationDate: 'desc' },
      });

      const visible = tenants
        .filter(
          (t) =>
            t.librarySetting?.directoryListed === true &&
            t.librarySetting?.adminDirectoryAllow !== false,
        )
        .map((t) => {
          const verifiedCustom = t.customDomains.find(
            (d) => d.verificationStatus === 'VERIFIED' && d.isPrimary,
          );
          const primarySubdomain =
            t.tenantDomains[0]?.hostname ?? `${t.subdomainSlug}.${this.env.MAIN_SAAS_DOMAIN}`;
          const facilities = Array.isArray(t.websiteSetting?.facilities)
            ? (t.websiteSetting!.facilities as string[])
            : [];

          return {
            id: t.id,
            name: t.librarySetting?.libraryDisplayName ?? t.name,
            subdomainSlug: t.subdomainSlug,
            city: t.city,
            state: t.state,
            country: t.country,
            logoUrl: t.librarySetting?.logoUrl ?? null,
            tagline: t.websiteSetting?.tagline ?? null,
            facilities,
            seatCount: t.seats.length,
            websiteUrl: `https://${verifiedCustom?.hostname ?? primarySubdomain}`,
          };
        })
        .filter((item) => {
          if (filters.city && item.city?.toLowerCase() !== filters.city.toLowerCase()) {
            return false;
          }
          if (
            filters.facility &&
            !item.facilities.some((f) =>
              f.toLowerCase().includes(filters.facility!.toLowerCase()),
            )
          ) {
            return false;
          }
          if (filters.search) {
            const q = filters.search.toLowerCase();
            const match =
              item.name.toLowerCase().includes(q) ||
              (item.city ?? '').toLowerCase().includes(q) ||
              (item.tagline ?? '').toLowerCase().includes(q);
            if (!match) return false;
          }
          return true;
        });

      return { libraries: visible };
    }, this.prisma);
  }

  async setAdminDirectoryVisibility(tenantId: string, allow: boolean, actorId: string) {
    return withPlatformContext(async (tx) => {
      const setting = await tx.librarySetting.findFirst({ where: { tenantId } });
      if (!setting) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Library settings not found');
      const updated = await tx.librarySetting.update({
        where: { tenantId },
        data: { adminDirectoryAllow: allow },
      });
      await tx.auditLog.create({
        data: {
          tenantId,
          actorId,
          actorRole: 'SUPREME_ADMIN',
          action: 'ADMIN_DIRECTORY_VISIBILITY_UPDATED',
          entityType: 'LibrarySetting',
          entityId: setting.id,
          metadata: { adminDirectoryAllow: allow },
        },
      });
      return updated;
    }, this.prisma);
  }

  async submitPublicEnquiry(input: CreateEnquiryInput) {
    if (input.honeypot && input.honeypot.trim().length > 0) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid submission rejected');
    }

    const result = await withPlatformContext(async (tx) => {
      // Prevent repeated rapid duplicate submissions for same email/mobile within 2 minutes
      const existingRecent = await tx.enquiry.findMany({
        orderBy: { createdAt: 'desc' },
      });
      const twoMinsAgo = Date.now() - 2 * 60 * 1000;
      const normalizedEmail = input.email.toLowerCase();
      const normalizedMobile = input.mobile.replace(/[^\d+]/g, '');

      const duplicate = existingRecent.find((e) => {
        const createdMs = e.createdAt ? new Date(e.createdAt).getTime() : 0;
        if (createdMs < twoMinsAgo) return false;
        const eMobile = String(e.mobile ?? '').replace(/[^\d+]/g, '');
        return (
          String(e.email ?? '').toLowerCase() === normalizedEmail ||
          (normalizedMobile.length >= 7 && eMobile === normalizedMobile)
        );
      });

      if (duplicate) {
        throw new AppError(
          429,
          ERROR_CODES.RATE_LIMITED,
          `Your enquiry (${duplicate.referenceNumber ?? 'submitted'}) was recently received. Please wait a couple of minutes before submitting again.`,
        );
      }

      const year = new Date().getUTCFullYear();
      const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
      const referenceNumber = `ENQ-${year}-${randomPart}`;

      const enquiry = await tx.enquiry.create({
        data: {
          referenceNumber,
          ownerName: input.ownerName,
          libraryName: input.libraryName,
          mobile: input.mobile,
          email: normalizedEmail,
          state: input.state?.trim() || null,
          city: input.city,
          country: input.country,
          seatCount: input.seatCount,
          message: input.message ?? null,
          status: 'NEW',
        },
      });

      const admins = await tx.user.findMany({
        where: { role: 'SUPREME_ADMIN', isActive: true },
        select: { id: true, email: true },
      });
      for (const admin of admins) {
        await tx.notification.create({
          data: {
            userId: admin.id,
            title: `New Enquiry [${referenceNumber}]: ${enquiry.libraryName}`,
            body: `${enquiry.ownerName} (${enquiry.city}${enquiry.state ? `, ${enquiry.state}` : ''}, ${enquiry.seatCount} seats) requested contact.`,
          },
        });
      }

      return {
        enquiry,
        adminEmails: admins.map((a) => a.email).filter(Boolean),
      };
    }, this.prisma);

    // Best-effort email alert to active Supreme Admins (non-blocking if SMTP unconfigured)
    if (typeof this.emailService.sendAdminNewEnquiryEmail === 'function') {
      for (const adminEmail of result.adminEmails) {
        await this.emailService
          .sendAdminNewEnquiryEmail({
            to: adminEmail,
            referenceNumber: result.enquiry.referenceNumber,
            ownerName: result.enquiry.ownerName,
            libraryName: result.enquiry.libraryName,
            email: result.enquiry.email,
            mobile: result.enquiry.mobile,
            country: result.enquiry.country,
            state: result.enquiry.state,
            city: result.enquiry.city,
            seatCount: result.enquiry.seatCount,
            message: result.enquiry.message,
          })
          .catch(() => undefined);
      }
    }

    return result.enquiry;
  }

  async listEnquiries(filters: { status?: string; search?: string }) {
    return withPlatformContext(async (tx) => {
      const list = await tx.enquiry.findMany({
        include: {
          notes: {
            orderBy: { createdAt: 'desc' },
            include: { author: { select: { name: true, email: true } } },
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      const enquiries = list.filter((e) => {
        if (filters.status && e.status !== filters.status) return false;
        if (filters.search) {
          const q = filters.search.toLowerCase();
          const hit =
            (e.referenceNumber ?? '').toLowerCase().includes(q) ||
            e.libraryName.toLowerCase().includes(q) ||
            e.ownerName.toLowerCase().includes(q) ||
            e.city.toLowerCase().includes(q) ||
            (e.state ?? '').toLowerCase().includes(q) ||
            e.email.toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      });

      return { enquiries };
    }, this.prisma);
  }

  async updateEnquiry(id: string, input: UpdateEnquiryInput) {
    return withPlatformContext(async (tx) => {
      const existing = await tx.enquiry.findUnique({ where: { id } });
      if (!existing) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Enquiry not found');
      return tx.enquiry.update({
        where: { id },
        data: {
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.followUpDate !== undefined
            ? { followUpDate: input.followUpDate ? new Date(input.followUpDate) : null }
            : {}),
        },
      });
    }, this.prisma);
  }

  async addEnquiryNote(enquiryId: string, note: string, authorId: string) {
    return withPlatformContext(async (tx) => {
      const existing = await tx.enquiry.findUnique({ where: { id: enquiryId } });
      if (!existing) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Enquiry not found');
      return tx.enquiryNote.create({
        data: { enquiryId, authorId, note },
        include: { author: { select: { name: true, email: true } } },
      });
    }, this.prisma);
  }

  async sendEnquiryEmail(enquiryId: string, subject: string, message: string, actorId: string) {
    const enquiry = await withPlatformContext(
      async (tx) => tx.enquiry.findUnique({ where: { id: enquiryId } }),
      this.prisma,
    );
    if (!enquiry) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Enquiry not found');

    const delivery = await this.emailService.sendPlatformEmail({
      to: enquiry.email,
      subject,
      template: 'LEAD_FOLLOW_UP',
      text: message,
    });

    await withPlatformContext(async (tx) => {
      await tx.enquiryNote.create({
        data: {
          enquiryId,
          authorId: actorId,
          note: `Email (${delivery.status}): ${subject}`,
        },
      });
    }, this.prisma);

    return delivery;
  }

  // ============================================================================
  // PHASE 14: SUBSCRIPTIONS, SAAS PRICING & ANALYTICS
  // ============================================================================

  async updateTenantSubscription(
    tenantId: string,
    input: UpdateTenantSubscriptionInput,
    actorId: string,
  ) {
    return withPlatformContext(async (tx) => {
      const [tenant, plan] = await Promise.all([
        tx.tenant.findUnique({ where: { id: tenantId } }),
        tx.subscriptionPlan.findUnique({ where: { id: input.planId } }),
      ]);
      if (!tenant) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Tenant not found');
      if (!plan) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Subscription plan not found');

      const price =
        input.billingCycle === 'YEARLY'
          ? Number(plan.yearlyPrice)
          : input.billingCycle === 'QUARTERLY'
            ? Number(plan.monthlyPrice) * 3
            : Number(plan.monthlyPrice);

      const existing = await tx.subscription.findFirst({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
      });

      const endsAt = new Date(Date.now() + input.extendDays * 24 * 60 * 60 * 1000);
      const subscription = existing
        ? await tx.subscription.update({
            where: { id: existing.id },
            data: {
              planId: plan.id,
              billingCycle: input.billingCycle,
              status: input.status,
              amount: price,
              endsAt,
            },
            include: { plan: true },
          })
        : await tx.subscription.create({
            data: {
              tenantId,
              planId: plan.id,
              billingCycle: input.billingCycle,
              status: input.status,
              amount: price,
              currency: plan.currency,
              startsAt: new Date(),
              endsAt,
            },
            include: { plan: true },
          });

      if (input.suspendIfExpired && input.status === 'EXPIRED') {
        await tx.tenant.update({
          where: { id: tenantId },
          data: {
            status: 'SUSPENDED',
            suspendedAt: new Date(),
            suspensionReason: 'Subscription expired',
          },
        });
      }

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId,
          actorRole: 'SUPREME_ADMIN',
          action: 'SUBSCRIPTION_UPDATED',
          entityType: 'Subscription',
          entityId: subscription.id,
          metadata: { planName: plan.name, status: subscription.status, amount: price },
        },
      });

      return subscription;
    }, this.prisma);
  }

  async getAdminRevenueAnalytics() {
    return withPlatformContext(async (tx) => {
      const [tenants, subscriptions, plans, enquiries] = await Promise.all([
        tx.tenant.findMany({ select: { id: true, status: true } }),
        tx.subscription.findMany({ include: { plan: true, tenant: { select: { name: true, status: true } } } }),
        tx.subscriptionPlan.findMany({ orderBy: { sortOrder: 'asc' } }),
        tx.enquiry.findMany({ select: { id: true, status: true } }),
      ]);

      let mrr = 0;
      const byPlanMap = new Map<string, { planName: string; count: number; mrr: number }>();
      for (const plan of plans) {
        byPlanMap.set(plan.id, { planName: plan.name, count: 0, mrr: 0 });
      }

      for (const sub of subscriptions) {
        if (sub.status === 'ACTIVE') {
          const monthlyEq =
            sub.billingCycle === 'YEARLY'
              ? Number(sub.amount) / 12
              : sub.billingCycle === 'QUARTERLY'
                ? Number(sub.amount) / 3
                : Number(sub.amount);
          mrr += monthlyEq;
          const bucket = byPlanMap.get(sub.planId);
          if (bucket) {
            bucket.count += 1;
            bucket.mrr += monthlyEq;
          }
        }
      }

      return {
        kpis: {
          mrr: Math.round(mrr * 100) / 100,
          arr: Math.round(mrr * 12 * 100) / 100,
          totalLibraries: tenants.length,
          activeLibraries: tenants.filter((t) => t.status === 'ACTIVE').length,
          trialLibraries: tenants.filter((t) => t.status === 'TRIAL').length,
          suspendedLibraries: tenants.filter((t) => t.status === 'SUSPENDED').length,
          openLeads: enquiries.filter(
            (e) => e.status === 'NEW' || e.status === 'CONTACTED' || e.status === 'DEMO_SCHEDULED',
          ).length,
          convertedLeads: enquiries.filter((e) => e.status === 'CONVERTED').length,
        },
        revenueByPlan: Array.from(byPlanMap.values()),
        subscriptions: subscriptions.map((s) => ({
          id: s.id,
          tenantId: s.tenantId,
          tenantName: s.tenant.name,
          tenantStatus: s.tenant.status,
          planName: s.plan.name,
          billingCycle: s.billingCycle,
          status: s.status,
          amount: Number(s.amount),
          endsAt: s.endsAt,
        })),
      };
    }, this.prisma);
  }

  async getOwnerSubscriptionAndReports(tenantId: string, month: string, readOnly: boolean) {
    const [plans, currentSub] = await Promise.all([
      withPlatformContext(
        async (tx) =>
          tx.subscriptionPlan.findMany({
            where: { isActive: true },
            orderBy: { sortOrder: 'asc' },
          }),
        this.prisma,
      ),
      withPlatformContext(
        async (tx) =>
          tx.subscription.findFirst({
            where: { tenantId },
            orderBy: { createdAt: 'desc' },
            include: { plan: true },
          }),
        this.prisma,
      ),
    ]);

    return withTenantContext(
      tenantId,
      async (tx) => {
        const [yStr, mStr] = month.split('-');
        const monthStart = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, 1));
        const monthEnd = new Date(Date.UTC(Number(yStr), Number(mStr), 1));

        const [seats, floors, shifts, bookings, payments, expenses, invoices, attendance] =
          await Promise.all([
            tx.seat.findMany({ where: { tenantId }, select: { id: true, status: true } }),
            tx.floor.findMany({ where: { tenantId }, select: { id: true } }),
            tx.shift.findMany({ where: { tenantId, isActive: true } }),
            tx.booking.findMany({
              where: { tenantId, status: { in: ['BOOKED', 'RESERVED'] } },
              select: { shiftId: true, status: true, reservedUntil: true },
            }),
            tx.payment.findMany({
              where: {
                tenantId,
                status: 'SUCCESS',
                paidAt: { gte: monthStart, lt: monthEnd },
              },
              select: { amount: true, method: true },
            }),
            tx.expense.findMany({
              where: {
                tenantId,
                expenseDate: { gte: monthStart, lt: monthEnd },
              },
              select: { amount: true, category: true },
            }),
            tx.invoice.findMany({
              where: { tenantId, status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] } },
              select: { totalAmount: true, paidAmount: true },
            }),
            tx.attendance.findMany({
              where: { tenantId, date: { gte: monthStart, lt: monthEnd } },
              select: { status: true },
            }),
          ]);

        const now = new Date();
        const activeBookings = bookings.filter(
          (b) => b.status === 'BOOKED' || !b.reservedUntil || b.reservedUntil > now,
        );
        const activeSeatsCount = seats.filter((s) => s.status === 'ACTIVE').length;

        const occupancyByShift = shifts.map((s) => {
          const booked = activeBookings.filter((b) => b.shiftId === s.id).length;
          return {
            shiftId: s.id,
            name: s.name,
            shortLabel: s.shortLabel,
            booked,
            capacity: activeSeatsCount,
            occupancyPercent:
              activeSeatsCount > 0 ? Math.round((booked / activeSeatsCount) * 100) : 0,
          };
        });

        const totalCollections = payments.reduce((sum, p) => sum + Number(p.amount), 0);
        const totalExpenses = expenses.reduce((sum, e) => sum + Number(e.amount), 0);
        const pendingDues = invoices.reduce(
          (sum, i) => sum + Math.max(0, Number(i.totalAmount) - Number(i.paidAmount)),
          0,
        );
        const attPresent = attendance.filter(
          (a) => a.status === 'PRESENT' || a.status === 'LATE',
        ).length;
        const attendanceRate =
          attendance.length > 0 ? Math.round((attPresent / attendance.length) * 100) : 0;

        return {
          month,
          subscription: currentSub
            ? {
                id: currentSub.id,
                planId: currentSub.planId,
                planName: currentSub.plan.name,
                status: currentSub.status,
                billingCycle: currentSub.billingCycle,
                amount: Number(currentSub.amount),
                endsAt: currentSub.endsAt,
                trialEndsAt: currentSub.trialEndsAt,
                maxSeats: currentSub.plan.maxSeats,
                maxFloors: currentSub.plan.maxFloors,
                customDomain: currentSub.plan.customDomain,
                whatsappApi: currentSub.plan.whatsappApi,
              }
            : null,
          usage: {
            seatsUsed: seats.length,
            floorsUsed: floors.length,
          },
          availablePlans: plans.map((p) => ({
            id: p.id,
            name: p.name,
            slug: p.slug,
            monthlyPrice: Number(p.monthlyPrice),
            yearlyPrice: Number(p.yearlyPrice),
            maxSeats: p.maxSeats,
            maxFloors: p.maxFloors,
            customDomain: p.customDomain,
            whatsappApi: p.whatsappApi,
            features: p.features,
          })),
          reports: {
            totalCollections,
            totalExpenses,
            netSurplus: totalCollections - totalExpenses,
            pendingDues,
            pendingInvoicesCount: invoices.length,
            attendanceRate,
            occupancyByShift,
          },
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async ownerChangeSubscriptionPlan(
    tenantId: string,
    input: OwnerChangePlanInput,
    actorId: string,
  ) {
    return this.updateTenantSubscription(
      tenantId,
      {
        planId: input.planId,
        billingCycle: input.billingCycle,
        status: 'ACTIVE',
        extendDays: input.billingCycle === 'YEARLY' ? 365 : input.billingCycle === 'QUARTERLY' ? 90 : 30,
        suspendIfExpired: false,
      },
      actorId,
    );
  }
}
