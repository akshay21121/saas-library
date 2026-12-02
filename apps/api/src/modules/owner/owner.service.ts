import type { PrismaClient } from '@prisma/client';
import {
  ERROR_CODES,
  type AppRole,
  type OwnerBrandingCategory,
  type UpdateLibrarySettingsInput,
} from '@librarypilot/shared';
import { getPrismaClient } from '../../db/prisma.js';
import { withTenantContext } from '../../db/tenantContext.js';
import { AppError } from '../../utils/errors.js';
import type { TenantFileStorage } from '../../utils/uploads.js';

export class OwnerService {
  constructor(
    private readonly fileStorage: TenantFileStorage,
    private readonly prisma: PrismaClient = getPrismaClient(),
  ) {}

  async getOverview(tenantId: string, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const now = new Date();
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

        const [
          tenant,
          librarySetting,
          primaryDomain,
          latestSubscription,
          totalSeats,
          activeSeats,
          activeShifts,
          activeBookings,
          activeStudents,
          pendingInvoices,
          monthlyPayments,
          monthlyExpenses,
          unreadNotifications,
          floorPlanObjectCount,
          websiteSetting,
          recentPayments,
          recentAdmissions,
        ] = await Promise.all([
          tx.tenant.findUnique({ where: { id: tenantId } }),
          tx.librarySetting.findUnique({ where: { tenantId } }),
          tx.tenantDomain.findFirst({ where: { tenantId, isPrimary: true } }),
          tx.subscription.findFirst({
            where: { tenantId },
            orderBy: { createdAt: 'desc' },
            include: { plan: true },
          }),
          tx.seat.count({ where: { tenantId } }),
          tx.seat.count({ where: { tenantId, status: 'ACTIVE' } }),
          tx.shift.count({ where: { tenantId, isActive: true } }),
          tx.booking.count({ where: { tenantId, status: { in: ['BOOKED', 'RESERVED'] } } }),
          tx.student.count({ where: { tenantId, isActive: true } }),
          tx.invoice.findMany({
            where: { tenantId, status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] } },
            select: { totalAmount: true, paidAmount: true },
          }),
          tx.payment.findMany({
            where: { tenantId, status: 'SUCCESS', paidAt: { gte: monthStart } },
            select: { amount: true },
          }),
          tx.expense.findMany({
            where: { tenantId, expenseDate: { gte: monthStart } },
            select: { amount: true },
          }),
          tx.notification.count({ where: { tenantId, isRead: false } }),
          tx.floorPlanObject.count({ where: { tenantId } }),
          tx.websiteSetting.findUnique({
            where: { tenantId },
            select: { isPublished: true },
          }),
          tx.payment.findMany({
            where: { tenantId, status: 'SUCCESS' },
            orderBy: { paidAt: 'desc' },
            take: 5,
            include: { student: { select: { fullName: true } } },
          }),
          tx.admission.findMany({
            where: { tenantId },
            orderBy: { createdAt: 'desc' },
            take: 5,
            include: { student: { select: { fullName: true } } },
          }),
        ]);

        if (!tenant) {
          throw new AppError(404, ERROR_CODES.TENANT_NOT_FOUND, 'Library not found');
        }

        const pendingAmount = pendingInvoices.reduce(
          (sum, inv) => sum + Math.max(0, Number(inv.totalAmount) - Number(inv.paidAmount)),
          0,
        );
        const monthlyCollections = monthlyPayments.reduce(
          (sum, p) => sum + Number(p.amount),
          0,
        );
        const monthlyExpensesTotal = monthlyExpenses.reduce(
          (sum, e) => sum + Number(e.amount),
          0,
        );

        const totalShiftCapacity = activeSeats * activeShifts;
        const occupancyPercent =
          totalShiftCapacity > 0
            ? Math.min(100, Math.round((activeBookings / totalShiftCapacity) * 100))
            : 0;

        return {
          library: {
            id: tenant.id,
            name: librarySetting?.libraryDisplayName ?? tenant.name,
            subdomainSlug: tenant.subdomainSlug,
            domainHostname: primaryDomain?.hostname ?? null,
            status: tenant.status,
            currency: librarySetting?.currency ?? 'INR',
            logoUrl: librarySetting?.logoUrl ?? null,
          },
          subscription: latestSubscription
            ? {
                planName: latestSubscription.plan?.name ?? 'Custom',
                status: latestSubscription.status,
                trialEndsAt: latestSubscription.trialEndsAt,
                maxSeats: latestSubscription.plan?.maxSeats ?? 100,
                maxFloors: latestSubscription.plan?.maxFloors ?? 3,
              }
            : null,
          metrics: {
            totalSeats,
            activeSeats,
            activeShifts,
            activeBookings,
            occupancyPercent,
            activeStudents,
            monthlyCollections,
            pendingInvoicesCount: pendingInvoices.length,
            pendingAmount,
            monthlyExpenses: monthlyExpensesTotal,
            unreadNotifications,
          },
          setupChecklist: {
            brandingConfigured: Boolean(librarySetting?.logoUrl),
            shiftsConfigured: activeShifts > 0,
            floorPlanDesigned: floorPlanObjectCount > 0,
            seatsCreated: totalSeats > 0,
            websitePublished: Boolean(websiteSetting?.isPublished),
          },
          recentPayments: recentPayments.map((p) => ({
            id: p.id,
            studentName: p.student.fullName,
            amount: Number(p.amount),
            method: p.method,
            paidAt: p.paidAt,
          })),
          recentAdmissions: recentAdmissions.map((a) => ({
            id: a.id,
            admissionNo: a.admissionNo,
            studentName: a.student.fullName,
            status: a.status,
            startDate: a.startDate,
          })),
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async getSettings(tenantId: string, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const [setting, domains, customDomains] = await Promise.all([
          tx.librarySetting.findUnique({ where: { tenantId } }),
          tx.tenantDomain.findMany({ where: { tenantId }, orderBy: { isPrimary: 'desc' } }),
          tx.customDomain.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' } }),
        ]);

        if (!setting) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Library settings not found');
        }

        return { setting, domains, customDomains };
      },
      { readOnly, client: this.prisma },
    );
  }

  async updateSettings(
    tenantId: string,
    input: UpdateLibrarySettingsInput,
    actor: { userId: string; role: AppRole; ipAddress?: string },
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.librarySetting.findUnique({ where: { tenantId } });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Library settings not found');
        }

        const updated = await tx.librarySetting.update({
          where: { tenantId },
          data: {
            libraryDisplayName: input.libraryDisplayName,
            address: input.address || null,
            contactNumber: input.contactNumber || null,
            email: input.email || null,
            gstin: input.gstin || null,
            receiptHeader: input.receiptHeader || null,
            receiptFooter: input.receiptFooter || null,
            currency: input.currency,
            timezone: input.timezone,
            directoryListed: input.directoryListed,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'LIBRARY_SETTINGS_UPDATED',
            entityType: 'LibrarySetting',
            entityId: updated.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
          },
        });

        return updated;
      },
      { client: this.prisma },
    );
  }

  async uploadBrandingAsset(
    tenantId: string,
    category: OwnerBrandingCategory,
    buffer: Buffer,
    actor: { userId: string; role: AppRole; ipAddress?: string },
  ) {
    const stored = await this.fileStorage.saveTenantImage({
      tenantId,
      category,
      buffer,
    });

    const fieldData =
      category === 'logo'
        ? { logoUrl: stored.publicUrl }
        : category === 'signature'
          ? { signatureUrl: stored.publicUrl }
          : { stampUrl: stored.publicUrl };

    const updated = await withTenantContext(
      tenantId,
      async (tx) => {
        const setting = await tx.librarySetting.update({
          where: { tenantId },
          data: fieldData,
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'BRANDING_ASSET_UPLOADED',
            entityType: 'LibrarySetting',
            entityId: setting.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { category, url: stored.publicUrl },
          },
        });

        return setting;
      },
      { client: this.prisma },
    );

    return { setting: updated, asset: stored };
  }

  async listNotifications(tenantId: string, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        return tx.notification.findMany({
          where: { tenantId },
          orderBy: { createdAt: 'desc' },
          take: 25,
        });
      },
      { readOnly, client: this.prisma },
    );
  }

  async markNotificationRead(tenantId: string, notificationId: string) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.notification.findFirst({
          where: { id: notificationId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Notification not found');
        }
        return tx.notification.update({
          where: { id: notificationId },
          data: { isRead: true, readAt: new Date() },
        });
      },
      { client: this.prisma },
    );
  }
}
