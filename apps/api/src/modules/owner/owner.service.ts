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
        const sixMonthsStart = new Date(now.getFullYear(), now.getMonth() - 5, 1);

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
          allInvoices,
          recentPeriodPayments,
          recentPeriodExpenses,
          unreadNotifications,
          floorPlanObjectCount,
          websiteSetting,
          recentPayments,
          recentAdmissions,
          shiftsList,
          periodBookings,
          recentBookingsList,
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
            where: { tenantId, status: { notIn: ['DRAFT', 'VOID'] } },
            select: { status: true, totalAmount: true, paidAmount: true, dueDate: true },
          }),
          tx.payment.findMany({
            where: { tenantId, status: 'SUCCESS', paidAt: { gte: sixMonthsStart } },
            select: { amount: true, paidAt: true },
          }),
          tx.expense.findMany({
            where: { tenantId, expenseDate: { gte: sixMonthsStart } },
            select: { amount: true, expenseDate: true },
          }),
          tx.notification.count({ where: { tenantId, isRead: false } }),
          tx.floorPlanObject.count({ where: { tenantId } }),
          tx.websiteSetting.findUnique({
            where: { tenantId },
            select: { isPublished: true, primaryColor: true, accentColor: true },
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
          typeof tx.shift?.findMany === 'function'
            ? tx.shift.findMany({
                where: { tenantId, isActive: true },
                orderBy: [{ sortOrder: 'asc' }, { startTime: 'asc' }],
                select: { id: true, name: true, shortLabel: true },
              })
            : Promise.resolve([]),
          typeof tx.booking?.findMany === 'function'
            ? tx.booking.findMany({
                where: {
                  tenantId,
                  status: { in: ['BOOKED', 'RESERVED', 'COMPLETED'] },
                },
                select: {
                  id: true,
                  shiftId: true,
                  status: true,
                  startDate: true,
                  endDate: true,
                },
              })
            : Promise.resolve([]),
          typeof tx.booking?.findMany === 'function'
            ? tx.booking.findMany({
                where: { tenantId },
                orderBy: { createdAt: 'desc' },
                take: 6,
                include: {
                  student: { select: { fullName: true } },
                  seat: { select: { seatNumber: true } },
                  shift: { select: { name: true, shortLabel: true } },
                },
              })
            : Promise.resolve([]),
        ]);

        if (!tenant) {
          throw new AppError(404, ERROR_CODES.TENANT_NOT_FOUND, 'Library not found');
        }

        // Invoice / Payment Status breakdown (compare due dates against library local date so due-today invoices aren't prematurely OVERDUE)
        const todayLocalIso = (() => {
          const tz = librarySetting?.timezone?.trim() || 'Asia/Kolkata';
          try {
            return new Intl.DateTimeFormat('en-CA', {
              timeZone: tz,
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
            }).format(now);
          } catch {
            return now.toISOString().slice(0, 10);
          }
        })();

        let pendingAmount = 0;
        let pendingInvoicesCount = 0;
        let paidCount = 0;
        let pendingCount = 0;
        let overdueCount = 0;
        let paidInvoiceTotal = 0;
        let pendingOnlyAmount = 0;
        let overdueOnlyAmount = 0;

        for (const inv of allInvoices) {
          const total = Number(inv.totalAmount);
          const paid = Number(inv.paidAmount);
          const balance = Math.max(0, Math.round((total - paid) * 100) / 100);
          const rawStatus = inv.status;
          const isPaid = rawStatus === 'PAID' || (rawStatus === undefined && balance <= 0);
          const dueIso =
            inv.dueDate !== undefined && inv.dueDate !== null
              ? new Date(inv.dueDate).toISOString().slice(0, 10)
              : null;
          const isOverdue =
            rawStatus === 'OVERDUE' || (!isPaid && dueIso !== null && dueIso < todayLocalIso);

          if (isPaid) {
            paidCount += 1;
            paidInvoiceTotal += total;
          } else if (isOverdue) {
            overdueCount += 1;
            pendingInvoicesCount += 1;
            pendingAmount += balance;
            overdueOnlyAmount += balance;
          } else {
            pendingCount += 1;
            pendingInvoicesCount += 1;
            pendingAmount += balance;
            pendingOnlyAmount += balance;
          }
        }

        // Current month collections & expenses + 6-month revenue trend
        const monthlyCollections = recentPeriodPayments.reduce((sum, p) => {
          if (p.paidAt && new Date(p.paidAt) < monthStart) return sum;
          return sum + Number(p.amount);
        }, 0);
        const monthlyExpensesTotal = recentPeriodExpenses.reduce((sum, e) => {
          if (e.expenseDate && new Date(e.expenseDate) < monthStart) return sum;
          return sum + Number(e.amount);
        }, 0);

        const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const monthlyBuckets: Array<{ key: string; label: string; collected: number; expenses: number }> = [];
        for (let offset = 5; offset >= 0; offset -= 1) {
          const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
          const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
          monthlyBuckets.push({
            key,
            label: monthLabels[d.getMonth()]!,
            collected: 0,
            expenses: 0,
          });
        }
        const bucketMap = new Map(monthlyBuckets.map((b) => [b.key, b]));
        for (const p of recentPeriodPayments) {
          const dt = p.paidAt ? new Date(p.paidAt) : now;
          const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
          const b = bucketMap.get(key);
          if (b) b.collected += Number(p.amount);
        }
        for (const e of recentPeriodExpenses) {
          const dt = e.expenseDate ? new Date(e.expenseDate) : now;
          const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
          const b = bucketMap.get(key);
          if (b) b.expenses += Number(e.amount);
        }

        const totalShiftCapacity = activeSeats * activeShifts;
        const occupancyPercent =
          totalShiftCapacity > 0
            ? Math.min(100, Math.round((activeBookings / totalShiftCapacity) * 100))
            : 0;

        // Helper for booking occupancy within a date window [winStart, winEnd]
        const countOccupiedInWindow = (winStart: Date, winEnd: Date) => {
          let count = 0;
          for (const b of periodBookings) {
            const bStart = new Date(b.startDate);
            const bEnd = b.endDate ? new Date(b.endDate) : null;
            if (bStart > winEnd) continue;
            if (bEnd && bEnd < winStart) continue;
            if (b.status === 'BOOKED' || b.status === 'RESERVED' || (b.status === 'COMPLETED' && bEnd)) {
              count += 1;
            }
          }
          return totalShiftCapacity > 0 ? Math.min(totalShiftCapacity, count) : count;
        };

        const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const dailyTrend = Array.from({ length: 7 }, (_, i) => {
          const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - i));
          const winStart = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
          const winEnd = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
          const occupied = countOccupiedInWindow(winStart, winEnd);
          const rate =
            totalShiftCapacity > 0 ? Math.round((occupied / totalShiftCapacity) * 100) : 0;
          return {
            label: dayNames[d.getDay()]!,
            occupied,
            capacity: totalShiftCapacity,
            rate,
          };
        });

        const weeklyTrend = Array.from({ length: 6 }, (_, i) => {
          const offsetWeeks = 5 - i;
          const winEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offsetWeeks * 7, 23, 59, 59, 999);
          const winStart = new Date(winEnd.getFullYear(), winEnd.getMonth(), winEnd.getDate() - 6, 0, 0, 0, 0);
          const occupied = countOccupiedInWindow(winStart, winEnd);
          const rate =
            totalShiftCapacity > 0 ? Math.round((occupied / totalShiftCapacity) * 100) : 0;
          return {
            label: offsetWeeks === 0 ? 'This Wk' : `W-${offsetWeeks}`,
            occupied,
            capacity: totalShiftCapacity,
            rate,
          };
        });

        const monthlyTrend = monthlyBuckets.map((b, idx) => {
          const d = new Date(now.getFullYear(), now.getMonth() - (5 - idx), 1);
          const winStart = new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
          const winEnd = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
          const occupied = countOccupiedInWindow(winStart, winEnd);
          const rate =
            totalShiftCapacity > 0 ? Math.round((occupied / totalShiftCapacity) * 100) : 0;
          return {
            label: b.label,
            occupied,
            capacity: totalShiftCapacity,
            rate,
          };
        });

        // Shift-wise occupancy
        const activeOnlyBookings = periodBookings.filter(
          (b) => b.status === 'BOOKED' || b.status === 'RESERVED',
        );
        const shiftCountMap = new Map<string, number>();
        for (const b of activeOnlyBookings) {
          shiftCountMap.set(b.shiftId, (shiftCountMap.get(b.shiftId) ?? 0) + 1);
        }
        const shiftOccupancy = shiftsList.map((s) => {
          const bookedCount = shiftCountMap.get(s.id) ?? 0;
          return {
            shiftId: s.id,
            shiftName: s.name,
            shortLabel: s.shortLabel,
            bookedCount,
            capacity: activeSeats,
            occupancyPercent:
              activeSeats > 0 ? Math.min(100, Math.round((bookedCount / activeSeats) * 100)) : 0,
          };
        });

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
          theme: {
            primaryColor: websiteSetting?.primaryColor ?? '#2563eb',
            accentColor: websiteSetting?.accentColor ?? '#0f172a',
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
            pendingInvoicesCount,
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
          analytics: {
            occupancyTrend: {
              daily: dailyTrend,
              weekly: weeklyTrend,
              monthly: monthlyTrend,
            },
            monthlyRevenue: monthlyBuckets,
            shiftOccupancy,
            paymentStatus: {
              paidCount,
              pendingCount,
              overdueCount,
              paidAmount: paidInvoiceTotal,
              pendingAmount: pendingOnlyAmount,
              overdueAmount: overdueOnlyAmount,
            },
          },
          recentBookings: recentBookingsList.map((b) => ({
            id: b.id,
            studentName: b.student?.fullName ?? 'Student',
            seatNumber: b.seat?.seatNumber ?? 0,
            shiftName: b.shift?.name ?? 'Shift',
            shortLabel: b.shift?.shortLabel ?? 'S',
            status: b.status,
            startDate: b.startDate,
          })),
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
