import type { Prisma, PrismaClient } from '@prisma/client';
import {
  DEFAULT_WHATSAPP_REMINDER_SCHEDULE,
  ERROR_CODES,
  isReservedSubdomainSlug,
  subdomainSlugSchema,
  whatsappReminderScheduleSchema,
  type AdminUpdateLibraryWhatsappInput,
  type CreateLibraryInput,
  type ListLibrariesQuery,
  type UpdateLibraryInput,
  type UpdateLibraryStatusInput,
} from '@librarypilot/shared';
import type { AppEnv } from '../../config/env.js';
import { getPrismaClient } from '../../db/prisma.js';
import { withPlatformContext } from '../../db/tenantContext.js';
import { AppError } from '../../utils/errors.js';
import { generateOpaqueToken, sha256Hex } from '../auth/tokens.js';
import type { EmailDeliveryResult, EmailService } from '../email/email.service.js';

export interface RequestMeta {
  ipAddress?: string;
}

export class AdminService {
  constructor(
    private readonly env: AppEnv,
    private readonly emailService: EmailService,
    private readonly prisma: PrismaClient = getPrismaClient(),
  ) {}

  async getOverview() {
    return withPlatformContext(async (tx) => {
      const [totalLibraries, activeLibraries, trialLibraries, suspendedLibraries, activeSubs, failedEmails, recentLibraries] =
        await Promise.all([
          tx.tenant.count(),
          tx.tenant.count({ where: { status: 'ACTIVE' } }),
          tx.tenant.count({ where: { status: 'TRIAL' } }),
          tx.tenant.count({ where: { status: 'SUSPENDED' } }),
          tx.subscription.findMany({
            where: { status: { in: ['ACTIVE', 'TRIALING'] } },
            include: { plan: true },
          }),
          tx.emailLog.count({ where: { status: 'FAILED' } }),
          tx.tenant.findMany({
            take: 5,
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              name: true,
              subdomainSlug: true,
              status: true,
              city: true,
              createdAt: true,
            },
          }),
        ]);

      const estimatedMrr = activeSubs.reduce((sum, sub) => {
        if (sub.status !== 'ACTIVE') return sum;
        const monthly = Number(sub.plan?.monthlyPrice ?? sub.amount ?? 0);
        return sum + monthly;
      }, 0);

      return {
        totalLibraries,
        activeLibraries,
        trialLibraries,
        suspendedLibraries,
        estimatedMrr,
        failedEmails,
        recentLibraries,
      };
    }, this.prisma);
  }

  async listPlans() {
    return withPlatformContext(async (tx) => {
      return tx.subscriptionPlan.findMany({
        where: { isActive: true },
        orderBy: { sortOrder: 'asc' },
      });
    }, this.prisma);
  }

  async checkSlugAvailability(rawSlug: string) {
    const parsed = subdomainSlugSchema.safeParse(rawSlug);
    if (!parsed.success) {
      return {
        available: false,
        slug: rawSlug.trim().toLowerCase(),
        reason: parsed.error.issues[0]?.message ?? 'Invalid subdomain slug',
      };
    }

    const slug = parsed.data;
    if (isReservedSubdomainSlug(slug)) {
      return { available: false, slug, reason: 'This subdomain is reserved by the platform' };
    }

    const hostname = `${slug}.${this.env.MAIN_SAAS_DOMAIN}`;
    const existing = await withPlatformContext(async (tx) => {
      const [bySlug, byDomain] = await Promise.all([
        tx.tenant.findUnique({ where: { subdomainSlug: slug }, select: { id: true } }),
        tx.tenantDomain.findUnique({ where: { hostname }, select: { id: true } }),
      ]);
      return bySlug ?? byDomain;
    }, this.prisma);

    if (existing) {
      return { available: false, slug, reason: 'Subdomain slug is already in use' };
    }

    return { available: true, slug, hostname };
  }

  async listLibraries(query: ListLibrariesQuery) {
    const skip = (query.page - 1) * query.limit;
    const where: Prisma.TenantWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { subdomainSlug: { contains: query.search, mode: 'insensitive' } },
              { ownerName: { contains: query.search, mode: 'insensitive' } },
              { ownerEmail: { contains: query.search, mode: 'insensitive' } },
              { city: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    return withPlatformContext(async (tx) => {
      const [items, total] = await Promise.all([
        tx.tenant.findMany({
          where,
          skip,
          take: query.limit,
          orderBy: { createdAt: 'desc' },
          include: {
            users: {
              where: { role: 'LIBRARY_OWNER' },
              select: { id: true, email: true, isActive: true, activatedAt: true },
              take: 1,
            },
            tenantDomains: {
              where: { isPrimary: true },
              select: { hostname: true, isActive: true },
              take: 1,
            },
            subscriptions: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              include: { plan: { select: { id: true, name: true, monthlyPrice: true } } },
            },
            emailLogs: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: {
                id: true,
                status: true,
                errorMessage: true,
                sentAt: true,
                createdAt: true,
              },
            },
            librarySetting: {
              select: {
                whatsappReminderMode: true,
                whatsappManualNumber: true,
                whatsappEnabled: true,
                whatsappPhoneId: true,
                whatsappTemplateName: true,
                whatsappTemplateApproved: true,
                whatsappCustomMessage: true,
                whatsappPendingMetaTemplateName: true,
                whatsappMetaTemplateStatus: true,
                whatsappSchedule: true,
                whatsappWelcomeEnabled: true,
                whatsappWelcomeAutoEnabled: true,
                whatsappWelcomeTemplateName: true,
                whatsappWelcomeTemplateApproved: true,
                whatsappReceiptEnabled: true,
                whatsappReceiptAutoEnabled: true,
                whatsappReceiptTemplateName: true,
                whatsappReceiptTemplateApproved: true,
                whatsappBroadcastAutoEnabled: true,
                whatsappBroadcastTemplateName: true,
                whatsappBroadcastTemplateApproved: true,
              },
            },
          },
        }),
        tx.tenant.count({ where }),
      ]);

      return {
        items: items.map((t) => {
          const ls = t.librarySetting;
          const scheduleParsed = whatsappReminderScheduleSchema.safeParse(
            ls?.whatsappSchedule ?? {},
          );
          return {
            id: t.id,
            name: t.name,
            subdomainSlug: t.subdomainSlug,
            domainHostname:
              t.tenantDomains[0]?.hostname ?? `${t.subdomainSlug}.${this.env.MAIN_SAAS_DOMAIN}`,
            ownerName: t.ownerName,
            ownerEmail: t.ownerEmail,
            ownerMobile: t.ownerMobile,
            address: t.address,
            country: t.country,
            state: t.state,
            city: t.city,
            postalCode: t.postalCode,
            status: t.status,
            registrationDate: t.registrationDate,
            ownerActivated: t.users[0]?.isActive ?? false,
            subscription: t.subscriptions[0]
              ? {
                  id: t.subscriptions[0].id,
                  status: t.subscriptions[0].status,
                  trialDays: t.subscriptions[0].trialDays,
                  trialEndsAt: t.subscriptions[0].trialEndsAt,
                  planId: t.subscriptions[0].planId,
                  planName: t.subscriptions[0].plan?.name ?? 'Custom',
                }
              : null,
            latestEmailLog: t.emailLogs[0] ?? null,
            whatsappConfig: {
              whatsappReminderMode: ls?.whatsappReminderMode ?? 'MANUAL',
              whatsappManualNumber: ls?.whatsappManualNumber ?? '',
              whatsappEnabled: ls?.whatsappEnabled ?? false,
              whatsappPhoneId: ls?.whatsappPhoneId ?? '',
              whatsappTemplateName: ls?.whatsappTemplateName ?? 'fee_due_reminder',
              whatsappTemplateApproved: ls?.whatsappTemplateApproved ?? true,
              whatsappCustomMessage: ls?.whatsappCustomMessage ?? '',
              whatsappPendingMetaTemplateName: ls?.whatsappPendingMetaTemplateName ?? '',
              whatsappMetaTemplateStatus: (ls?.whatsappMetaTemplateStatus ?? 'APPROVED') as
                | 'APPROVED'
                | 'PENDING_APPROVAL'
                | 'REJECTED',
              whatsappSchedule: scheduleParsed.success
                ? scheduleParsed.data
                : { ...DEFAULT_WHATSAPP_REMINDER_SCHEDULE },
              whatsappWelcomeEnabled: (ls as any)?.whatsappWelcomeEnabled ?? true,
              whatsappWelcomeAutoEnabled: (ls as any)?.whatsappWelcomeAutoEnabled ?? false,
              whatsappWelcomeTemplateName: (ls as any)?.whatsappWelcomeTemplateName ?? 'admission_welcome',
              whatsappWelcomeTemplateApproved: (ls as any)?.whatsappWelcomeTemplateApproved ?? false,
              whatsappReceiptEnabled: (ls as any)?.whatsappReceiptEnabled ?? true,
              whatsappReceiptAutoEnabled: (ls as any)?.whatsappReceiptAutoEnabled ?? false,
              whatsappReceiptTemplateName: (ls as any)?.whatsappReceiptTemplateName ?? 'payment_receipt',
              whatsappReceiptTemplateApproved: (ls as any)?.whatsappReceiptTemplateApproved ?? false,
              whatsappBroadcastAutoEnabled: (ls as any)?.whatsappBroadcastAutoEnabled ?? false,
              whatsappBroadcastTemplateName: (ls as any)?.whatsappBroadcastTemplateName ?? 'library_announcement',
              whatsappBroadcastTemplateApproved: (ls as any)?.whatsappBroadcastTemplateApproved ?? false,
            },
          };
        }),
        total,
        page: query.page,
        limit: query.limit,
      };
    }, this.prisma);
  }

  async getLibraryById(tenantId: string) {
    return withPlatformContext(async (tx) => {
      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        include: {
          users: {
            where: { role: 'LIBRARY_OWNER' },
            select: { id: true, email: true, name: true, isActive: true, activatedAt: true, lastLoginAt: true },
          },
          tenantDomains: true,
          customDomains: true,
          subscriptions: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: { plan: true },
          },
          emailLogs: { orderBy: { createdAt: 'desc' }, take: 10 },
          auditLogs: { orderBy: { createdAt: 'desc' }, take: 15 },
        },
      });

      if (!tenant) {
        throw new AppError(404, ERROR_CODES.TENANT_NOT_FOUND, 'Library not found');
      }

      return tenant;
    }, this.prisma);
  }

  async createLibrary(
    input: CreateLibraryInput,
    actorId: string,
    meta: RequestMeta = {},
  ): Promise<{
    library: {
      id: string;
      name: string;
      subdomainSlug: string;
      domainHostname: string;
      ownerEmail: string;
      status: string;
    };
    emailDelivery: EmailDeliveryResult;
  }> {
    const slugCheck = await this.checkSlugAvailability(input.subdomainSlug);
    if (!slugCheck.available) {
      throw new AppError(
        409,
        ERROR_CODES.CONFLICT,
        slugCheck.reason ?? 'Subdomain slug is unavailable',
      );
    }

    const hostname = `${slugCheck.slug}.${this.env.MAIN_SAAS_DOMAIN}`;
    const rawActivationToken = generateOpaqueToken(36);
    const tokenExpiresAt = new Date(
      Date.now() + this.env.ACCOUNT_TOKEN_TTL_HOURS * 60 * 60 * 1000,
    );
    const registrationDate = new Date(input.registrationDate);
    if (Number.isNaN(registrationDate.getTime())) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid registration date');
    }

    const provisioned = await withPlatformContext(async (tx) => {
      const existingUser = await tx.user.findUnique({
        where: { email: input.ownerEmail.toLowerCase() },
        select: { id: true },
      });
      if (existingUser) {
        throw new AppError(
          409,
          ERROR_CODES.CONFLICT,
          'An account with this owner email already exists',
        );
      }

      const plan = await tx.subscriptionPlan.findUnique({
        where: { id: input.subscriptionPlanId },
      });
      if (!plan || !plan.isActive) {
        throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Selected subscription plan not found');
      }

      const tenant = await tx.tenant.create({
        data: {
          name: input.libraryName,
          subdomainSlug: slugCheck.slug,
          ownerName: input.ownerName,
          ownerEmail: input.ownerEmail.toLowerCase(),
          ownerMobile: input.ownerMobile,
          address: input.address || null,
          country: input.country,
          state: input.state || null,
          city: input.city || null,
          postalCode: input.postalCode || null,
          status: input.status,
          registrationDate,
        },
      });

      const ownerUser = await tx.user.create({
        data: {
          tenantId: tenant.id,
          role: 'LIBRARY_OWNER',
          name: input.ownerName,
          email: input.ownerEmail.toLowerCase(),
          mobile: input.ownerMobile,
          passwordHash: null,
          isActive: false,
        },
      });

      await tx.tenantDomain.create({
        data: {
          tenantId: tenant.id,
          hostname,
          isPrimary: true,
          isActive: input.status !== 'SUSPENDED',
        },
      });

      await tx.librarySetting.create({
        data: {
          tenantId: tenant.id,
          libraryDisplayName: input.libraryName,
          address: input.address || null,
          contactNumber: input.ownerMobile,
          email: input.ownerEmail.toLowerCase(),
          whatsappReminderMode: input.whatsappReminderMode ?? 'MANUAL',
          whatsappEnabled:
            input.whatsappReminderMode === 'AUTOMATIC' ? (input.whatsappEnabled ?? false) : false,
          whatsappPhoneId:
            input.whatsappReminderMode === 'AUTOMATIC'
              ? (input.whatsappPhoneId?.trim() || null)
              : null,
          whatsappTemplateName:
            input.whatsappTemplateName?.trim() || 'fee_due_reminder',
          whatsappSchedule: (input.whatsappSchedule ??
            DEFAULT_WHATSAPP_REMINDER_SCHEDULE) as unknown as Prisma.InputJsonValue,
        },
      });

      const branch = await tx.branch.create({
        data: {
          tenantId: tenant.id,
          name: 'Main Branch',
          code: 'MAIN',
          address: input.address || null,
          city: input.city || null,
          isDefault: true,
        },
      });

      const groundFloor = await tx.floor.create({
        data: {
          tenantId: tenant.id,
          branchId: branch.id,
          name: 'Ground Floor',
          level: 0,
          sortOrder: 0,
        },
      });

      await tx.floorPlan.create({
        data: {
          tenantId: tenant.id,
          floorId: groundFloor.id,
        },
      });

      await tx.websiteSetting.create({
        data: {
          tenantId: tenant.id,
          isPublished: false,
        },
      });

      await tx.websitePage.create({
        data: {
          tenantId: tenant.id,
          title: 'Home',
          slug: 'home',
          isHome: true,
          isPublished: false,
        },
      });

      const trialEndsAt =
        input.trialDays > 0
          ? new Date(registrationDate.getTime() + input.trialDays * 24 * 60 * 60 * 1000)
          : null;

      await tx.subscription.create({
        data: {
          tenantId: tenant.id,
          planId: plan.id,
          status: input.status === 'TRIAL' ? 'TRIALING' : 'ACTIVE',
          billingCycle: 'MONTHLY',
          amount: plan.monthlyPrice,
          currency: plan.currency,
          trialDays: input.trialDays,
          trialEndsAt,
          startsAt: registrationDate,
        },
      });

      await tx.accountToken.create({
        data: {
          userId: ownerUser.id,
          type: 'OWNER_ACTIVATION',
          tokenHash: sha256Hex(rawActivationToken),
          expiresAt: tokenExpiresAt,
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          actorId,
          actorRole: 'SUPREME_ADMIN',
          action: 'TENANT_CREATED',
          entityType: 'Tenant',
          entityId: tenant.id,
          ipAddress: meta.ipAddress?.slice(0, 64),
          metadata: { subdomainSlug: slugCheck.slug, planId: plan.id },
        },
      });

      return tenant;
    }, this.prisma);

    const emailDelivery = await this.emailService.sendOwnerWelcomeEmail({
      tenantId: provisioned.id,
      libraryName: provisioned.name,
      ownerName: provisioned.ownerName,
      ownerEmail: provisioned.ownerEmail,
      subdomainSlug: provisioned.subdomainSlug,
      activationToken: rawActivationToken,
    });

    return {
      library: {
        id: provisioned.id,
        name: provisioned.name,
        subdomainSlug: provisioned.subdomainSlug,
        domainHostname: hostname,
        ownerEmail: provisioned.ownerEmail,
        status: provisioned.status,
      },
      emailDelivery,
    };
  }

  async updateLibrary(
    tenantId: string,
    input: UpdateLibraryInput,
    actorId: string,
    meta: RequestMeta = {},
  ) {
    return withPlatformContext(async (tx) => {
      const existing = await tx.tenant.findUnique({ where: { id: tenantId } });
      if (!existing) {
        throw new AppError(404, ERROR_CODES.TENANT_NOT_FOUND, 'Library not found');
      }

      const updated = await tx.tenant.update({
        where: { id: tenantId },
        data: {
          ...(input.libraryName !== undefined ? { name: input.libraryName } : {}),
          ...(input.ownerName !== undefined ? { ownerName: input.ownerName } : {}),
          ...(input.ownerMobile !== undefined ? { ownerMobile: input.ownerMobile } : {}),
          ...(input.address !== undefined ? { address: input.address || null } : {}),
          ...(input.country !== undefined ? { country: input.country } : {}),
          ...(input.state !== undefined ? { state: input.state || null } : {}),
          ...(input.city !== undefined ? { city: input.city || null } : {}),
          ...(input.postalCode !== undefined ? { postalCode: input.postalCode || null } : {}),
        },
      });

      if (
        input.libraryName !== undefined ||
        input.address !== undefined ||
        input.ownerMobile !== undefined ||
        input.whatsappReminderMode !== undefined ||
        input.whatsappEnabled !== undefined ||
        input.whatsappPhoneId !== undefined ||
        input.whatsappTemplateName !== undefined ||
        input.whatsappSchedule !== undefined
      ) {
        await tx.librarySetting.updateMany({
          where: { tenantId },
          data: {
            ...(input.libraryName !== undefined ? { libraryDisplayName: input.libraryName } : {}),
            ...(input.address !== undefined ? { address: input.address || null } : {}),
            ...(input.ownerMobile !== undefined ? { contactNumber: input.ownerMobile } : {}),
            ...(input.whatsappReminderMode !== undefined
              ? { whatsappReminderMode: input.whatsappReminderMode }
              : {}),
            ...(input.whatsappEnabled !== undefined
              ? { whatsappEnabled: input.whatsappEnabled }
              : {}),
            ...(input.whatsappPhoneId !== undefined
              ? { whatsappPhoneId: input.whatsappPhoneId?.trim() || null }
              : {}),
            ...(input.whatsappTemplateName !== undefined
              ? { whatsappTemplateName: input.whatsappTemplateName.trim() }
              : {}),
            ...(input.whatsappSchedule !== undefined
              ? { whatsappSchedule: input.whatsappSchedule as unknown as Prisma.InputJsonValue }
              : {}),
          },
        });
      }

      if (input.ownerName !== undefined || input.ownerMobile !== undefined) {
        await tx.user.updateMany({
          where: { tenantId, role: 'LIBRARY_OWNER' },
          data: {
            ...(input.ownerName !== undefined ? { name: input.ownerName } : {}),
            ...(input.ownerMobile !== undefined ? { mobile: input.ownerMobile } : {}),
          },
        });
      }

      if (input.subscriptionPlanId) {
        const plan = await tx.subscriptionPlan.findUnique({
          where: { id: input.subscriptionPlanId },
        });
        if (!plan || !plan.isActive) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Subscription plan not found');
        }
        const latestSub = await tx.subscription.findFirst({
          where: { tenantId },
          orderBy: { createdAt: 'desc' },
        });
        if (latestSub) {
          await tx.subscription.update({
            where: { id: latestSub.id },
            data: { planId: plan.id, amount: plan.monthlyPrice },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId,
          actorRole: 'SUPREME_ADMIN',
          action: 'TENANT_UPDATED',
          entityType: 'Tenant',
          entityId: tenantId,
          ipAddress: meta.ipAddress?.slice(0, 64),
        },
      });

      return updated;
    }, this.prisma);
  }

  async updateLibraryWhatsapp(
    tenantId: string,
    input: AdminUpdateLibraryWhatsappInput,
    actorId: string,
    meta: RequestMeta = {},
  ) {
    return withPlatformContext(async (tx) => {
      const tenant = await tx.tenant.findUnique({ where: { id: tenantId } });
      if (!tenant) {
        throw new AppError(404, ERROR_CODES.TENANT_NOT_FOUND, 'Library not found');
      }

      const existingSetting = await tx.librarySetting.findFirst({ where: { tenantId } });
      const currentScheduleParsed = whatsappReminderScheduleSchema.safeParse(
        existingSetting?.whatsappSchedule ?? {},
      );
      const nextSchedule =
        input.whatsappSchedule ??
        (currentScheduleParsed.success
          ? currentScheduleParsed.data
          : { ...DEFAULT_WHATSAPP_REMINDER_SCHEDULE });

      const pendingName = existingSetting?.whatsappPendingMetaTemplateName?.trim() || '';
      const approvePending = Boolean(input.approvePendingTemplate && pendingName);
      const nextTemplateName = approvePending
        ? pendingName
        : input.whatsappTemplateName?.trim() ||
          existingSetting?.whatsappTemplateName ||
          'fee_due_reminder';
      const nextTemplateStatus = approvePending
        ? 'APPROVED'
        : input.whatsappMetaTemplateStatus ??
          existingSetting?.whatsappMetaTemplateStatus ??
          'APPROVED';
      const nextTemplateApproved = approvePending
        ? true
        : input.whatsappTemplateApproved !== undefined
          ? input.whatsappTemplateApproved
          : nextTemplateStatus === 'APPROVED'
            ? true
            : (existingSetting?.whatsappTemplateApproved ?? true);

      const nextData = {
        whatsappReminderMode: input.whatsappReminderMode,
        whatsappEnabled:
          input.whatsappReminderMode === 'AUTOMATIC'
            ? (input.whatsappEnabled ?? existingSetting?.whatsappEnabled ?? false)
            : false,
        whatsappPhoneId:
          input.whatsappPhoneId !== undefined
            ? (input.whatsappPhoneId?.trim() || null)
            : (existingSetting?.whatsappPhoneId ?? null),
        whatsappTemplateName: nextTemplateName,
        whatsappTemplateApproved: nextTemplateApproved,
        whatsappMetaTemplateStatus: nextTemplateStatus,
        ...(approvePending ? { whatsappPendingMetaTemplateName: null } : {}),
        whatsappSchedule: nextSchedule as unknown as Prisma.InputJsonValue,
        ...(input.whatsappWelcomeAutoEnabled !== undefined
          ? {
              whatsappWelcomeAutoEnabled:
                input.whatsappReminderMode === 'AUTOMATIC' ? input.whatsappWelcomeAutoEnabled : false,
            }
          : {}),
        ...(input.whatsappWelcomeTemplateName !== undefined
          ? { whatsappWelcomeTemplateName: input.whatsappWelcomeTemplateName.trim() }
          : {}),
        ...(input.whatsappWelcomeTemplateApproved !== undefined
          ? { whatsappWelcomeTemplateApproved: input.whatsappWelcomeTemplateApproved }
          : {}),
        ...(input.whatsappReceiptAutoEnabled !== undefined
          ? {
              whatsappReceiptAutoEnabled:
                input.whatsappReminderMode === 'AUTOMATIC' ? input.whatsappReceiptAutoEnabled : false,
            }
          : {}),
        ...(input.whatsappReceiptTemplateName !== undefined
          ? { whatsappReceiptTemplateName: input.whatsappReceiptTemplateName.trim() }
          : {}),
        ...(input.whatsappReceiptTemplateApproved !== undefined
          ? { whatsappReceiptTemplateApproved: input.whatsappReceiptTemplateApproved }
          : {}),
        ...(input.whatsappBroadcastAutoEnabled !== undefined
          ? {
              whatsappBroadcastAutoEnabled:
                input.whatsappReminderMode === 'AUTOMATIC' ? input.whatsappBroadcastAutoEnabled : false,
            }
          : {}),
        ...(input.whatsappBroadcastTemplateName !== undefined
          ? { whatsappBroadcastTemplateName: input.whatsappBroadcastTemplateName.trim() }
          : {}),
        ...(input.whatsappBroadcastTemplateApproved !== undefined
          ? { whatsappBroadcastTemplateApproved: input.whatsappBroadcastTemplateApproved }
          : {}),
      };

      const setting = existingSetting
        ? await tx.librarySetting.update({ where: { tenantId }, data: nextData })
        : await tx.librarySetting.create({
            data: {
              tenantId,
              libraryDisplayName: tenant.name,
              ...nextData,
            },
          });

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId,
          actorRole: 'SUPREME_ADMIN',
          action: 'ADMIN_WHATSAPP_CONFIG_UPDATED',
          entityType: 'LibrarySetting',
          entityId: setting.id,
          ipAddress: meta.ipAddress?.slice(0, 64),
          metadata: {
            whatsappReminderMode: setting.whatsappReminderMode,
            whatsappEnabled: setting.whatsappEnabled,
          },
        },
      });

      return {
        whatsappReminderMode: setting.whatsappReminderMode,
        whatsappManualNumber: setting.whatsappManualNumber ?? '',
        whatsappEnabled: setting.whatsappEnabled,
        whatsappPhoneId: setting.whatsappPhoneId ?? '',
        whatsappTemplateName: setting.whatsappTemplateName ?? 'fee_due_reminder',
        whatsappTemplateApproved: setting.whatsappTemplateApproved ?? true,
        whatsappCustomMessage: setting.whatsappCustomMessage ?? '',
        whatsappPendingMetaTemplateName: setting.whatsappPendingMetaTemplateName ?? '',
        whatsappMetaTemplateStatus: setting.whatsappMetaTemplateStatus ?? 'APPROVED',
        whatsappSchedule: nextSchedule,
        whatsappWelcomeAutoEnabled: (setting as any).whatsappWelcomeAutoEnabled ?? false,
        whatsappWelcomeTemplateName: (setting as any).whatsappWelcomeTemplateName ?? 'admission_welcome',
        whatsappWelcomeTemplateApproved: (setting as any).whatsappWelcomeTemplateApproved ?? false,
        whatsappReceiptAutoEnabled: (setting as any).whatsappReceiptAutoEnabled ?? false,
        whatsappReceiptTemplateName: (setting as any).whatsappReceiptTemplateName ?? 'payment_receipt',
        whatsappReceiptTemplateApproved: (setting as any).whatsappReceiptTemplateApproved ?? false,
        whatsappBroadcastAutoEnabled: (setting as any).whatsappBroadcastAutoEnabled ?? false,
        whatsappBroadcastTemplateName: (setting as any).whatsappBroadcastTemplateName ?? 'library_announcement',
        whatsappBroadcastTemplateApproved: (setting as any).whatsappBroadcastTemplateApproved ?? false,
      };
    }, this.prisma);
  }

  async updateLibraryStatus(
    tenantId: string,
    input: UpdateLibraryStatusInput,
    actorId: string,
    meta: RequestMeta = {},
  ) {
    return withPlatformContext(async (tx) => {
      const tenant = await tx.tenant.findUnique({ where: { id: tenantId } });
      if (!tenant) {
        throw new AppError(404, ERROR_CODES.TENANT_NOT_FOUND, 'Library not found');
      }

      const now = new Date();
      const isSuspending = input.status === 'SUSPENDED';

      const updated = await tx.tenant.update({
        where: { id: tenantId },
        data: {
          status: input.status,
          suspendedAt: isSuspending ? now : null,
          suspensionReason: isSuspending ? input.suspensionReason || 'Suspended by admin' : null,
        },
      });

      await tx.tenantDomain.updateMany({
        where: { tenantId },
        data: { isActive: !isSuspending },
      });

      if (isSuspending) {
        const owners = await tx.user.findMany({
          where: { tenantId },
          select: { id: true },
        });
        const ownerIds = owners.map((u) => u.id);
        if (ownerIds.length > 0) {
          await tx.authSession.updateMany({
            where: { userId: { in: ownerIds }, revokedAt: null },
            data: { revokedAt: now },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId,
          actorRole: 'SUPREME_ADMIN',
          action: isSuspending ? 'TENANT_SUSPENDED' : 'TENANT_ACTIVATED',
          entityType: 'Tenant',
          entityId: tenantId,
          ipAddress: meta.ipAddress?.slice(0, 64),
          metadata: { status: input.status },
        },
      });

      return updated;
    }, this.prisma);
  }

  async resendOwnerInvite(
    tenantId: string,
    actorId: string,
    meta: RequestMeta = {},
  ): Promise<{ emailDelivery: EmailDeliveryResult }> {
    const rawToken = generateOpaqueToken(36);
    const expiresAt = new Date(
      Date.now() + this.env.ACCOUNT_TOKEN_TTL_HOURS * 60 * 60 * 1000,
    );

    const payload = await withPlatformContext(async (tx) => {
      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        include: {
          users: {
            where: { role: 'LIBRARY_OWNER' },
            take: 1,
          },
        },
      });

      if (!tenant) {
        throw new AppError(404, ERROR_CODES.TENANT_NOT_FOUND, 'Library not found');
      }

      const owner = tenant.users[0];
      if (!owner) {
        throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Library owner account not found');
      }

      if (owner.isActive) {
        throw new AppError(
          409,
          ERROR_CODES.CONFLICT,
          'Owner account is already active. Use password reset instead.',
        );
      }

      await tx.accountToken.updateMany({
        where: { userId: owner.id, type: 'OWNER_ACTIVATION', usedAt: null },
        data: { usedAt: new Date() },
      });

      await tx.accountToken.create({
        data: {
          userId: owner.id,
          type: 'OWNER_ACTIVATION',
          tokenHash: sha256Hex(rawToken),
          expiresAt,
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId,
          actorRole: 'SUPREME_ADMIN',
          action: 'OWNER_INVITE_RESENT',
          entityType: 'User',
          entityId: owner.id,
          ipAddress: meta.ipAddress?.slice(0, 64),
        },
      });

      return {
        tenantId: tenant.id,
        libraryName: tenant.name,
        ownerName: owner.name,
        ownerEmail: owner.email,
        subdomainSlug: tenant.subdomainSlug,
      };
    }, this.prisma);

    const emailDelivery = await this.emailService.sendOwnerWelcomeEmail({
      ...payload,
      activationToken: rawToken,
    });

    return { emailDelivery };
  }
}
