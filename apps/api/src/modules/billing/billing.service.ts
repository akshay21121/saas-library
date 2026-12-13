import type { Prisma, PrismaClient } from '@prisma/client';
import {
  DEFAULT_WHATSAPP_REMINDER_SCHEDULE,
  ERROR_CODES,
  whatsappReminderScheduleSchema,
  type AppRole,
  type CreateExpenseInput,
  type CreateInvoiceInput,
  type ListExpensesQuery,
  type ListInvoicesQuery,
  type RecordPaymentInput,
  type SendWhatsappReceiptInput,
  type SendWhatsappReminderInput,
  type SendWhatsappWelcomeInput,
  type UpdateExpenseInput,
  type UpdateOwnerManualWhatsappInput,
  type UpdateOwnerWhatsappTemplateInput,
  type WhatsappReminderModeValue,
  type WhatsappReminderSchedule,
} from '@librarypilot/shared';
import { getPrismaClient } from '../../db/prisma.js';
import { withTenantContext } from '../../db/tenantContext.js';
import { AppError } from '../../utils/errors.js';
import { generateBrandedDocumentPdfBuffer } from '../../utils/pdfReceipt.js';
import type { WhatsappService } from '../whatsapp/whatsapp.service.js';
import { recordInvoicePaymentTx } from './invoicePeriodHelper.js';

export interface BillingActor {
  userId: string;
  role: AppRole;
  ipAddress?: string;
}

function formatDateOnly(value: Date | string): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  return d.toISOString().slice(0, 10);
}

function formatLocalTodayIso(timezone?: string | null): string {
  const tz = timezone?.trim() || 'Asia/Kolkata';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function extractBillingPeriodMetadata(inv: {
  admission?: {
    admissionNo?: string | null;
    startDate?: Date | string | null;
    endDate?: Date | string | null;
    feeStructure?: { name?: string | null } | null;
  } | null;
  items?: Array<{ description?: string | null }>;
  notes?: string | null;
}) {
  const admStart = inv.admission?.startDate ? formatDateOnly(inv.admission.startDate) : null;
  const admEnd = inv.admission?.endDate ? formatDateOnly(inv.admission.endDate) : null;
  let billingPeriodStart = admStart;
  let billingPeriodEnd = admEnd;
  let membershipPlan = inv.admission?.feeStructure?.name ?? null;

  const searchSources = [
    ...(inv.items ?? []).map((item) => item.description ?? ''),
    inv.notes ?? '',
  ];

  for (const src of searchSources) {
    if (!billingPeriodStart || !billingPeriodEnd) {
      const rangeMatch = /\((\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})\)/.exec(src);
      if (rangeMatch) {
        billingPeriodStart = billingPeriodStart ?? rangeMatch[1]!;
        billingPeriodEnd = billingPeriodEnd ?? rangeMatch[2]!;
      }
    }
    if (!membershipPlan) {
      const planMatch = /Membership Renewal\s+—\s+(.+?)\s+\(\d{4}-\d{2}-\d{2}\s+to/i.exec(src);
      if (planMatch) {
        membershipPlan = planMatch[1]!.trim();
      }
    }
  }

  return {
    admissionNo: inv.admission?.admissionNo ?? null,
    membershipPlan,
    billingPeriodStart,
    billingPeriodEnd,
  };
}

function resolveWhatsappMode(setting: {
  whatsappReminderMode?: string | null;
  whatsappEnabled?: boolean | null;
  whatsappPhoneId?: string | null;
} | null): WhatsappReminderModeValue {
  if (setting?.whatsappReminderMode === 'AUTOMATIC' || setting?.whatsappReminderMode === 'MANUAL') {
    return setting.whatsappReminderMode;
  }
  return setting?.whatsappEnabled && setting?.whatsappPhoneId ? 'AUTOMATIC' : 'MANUAL';
}

function resolveWhatsappSchedule(raw: unknown) {
  const parsed = whatsappReminderScheduleSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : { ...DEFAULT_WHATSAPP_REMINDER_SCHEDULE };
}

function formatWhatsappConfig(setting: {
  whatsappReminderMode?: string | null;
  whatsappManualNumber?: string | null;
  contactNumber?: string | null;
  whatsappEnabled?: boolean | null;
  whatsappPhoneId?: string | null;
  whatsappTemplateName?: string | null;
  whatsappTemplateApproved?: boolean | null;
  whatsappCustomMessage?: string | null;
  whatsappPendingMetaTemplateName?: string | null;
  whatsappMetaTemplateStatus?: string | null;
  whatsappSchedule?: unknown;
  whatsappWelcomeEnabled?: boolean | null;
  whatsappWelcomeMessage?: string | null;
  whatsappWelcomeAutoEnabled?: boolean | null;
  whatsappWelcomeTemplateName?: string | null;
  whatsappWelcomeTemplateApproved?: boolean | null;
  whatsappReceiptEnabled?: boolean | null;
  whatsappReceiptMessage?: string | null;
  whatsappReceiptAutoEnabled?: boolean | null;
  whatsappReceiptTemplateName?: string | null;
  whatsappReceiptTemplateApproved?: boolean | null;
  timezone?: string | null;
} | null) {
  return {
    whatsappReminderMode: resolveWhatsappMode(setting),
    whatsappManualNumber: setting?.whatsappManualNumber ?? '',
    contactNumber: setting?.contactNumber ?? '',
    whatsappEnabled: setting?.whatsappEnabled ?? false,
    whatsappPhoneId: setting?.whatsappPhoneId ?? '',
    whatsappTemplateName: setting?.whatsappTemplateName ?? 'fee_due_reminder',
    whatsappTemplateApproved: setting?.whatsappTemplateApproved ?? true,
    whatsappCustomMessage: setting?.whatsappCustomMessage ?? '',
    whatsappPendingMetaTemplateName: setting?.whatsappPendingMetaTemplateName ?? '',
    whatsappMetaTemplateStatus: (setting?.whatsappMetaTemplateStatus ?? 'APPROVED') as
      | 'APPROVED'
      | 'PENDING_APPROVAL'
      | 'REJECTED',
    whatsappSchedule: resolveWhatsappSchedule(setting?.whatsappSchedule),
    whatsappWelcomeEnabled: setting?.whatsappWelcomeEnabled ?? true,
    whatsappWelcomeMessage: setting?.whatsappWelcomeMessage ?? '',
    whatsappWelcomeAutoEnabled: setting?.whatsappWelcomeAutoEnabled ?? false,
    whatsappWelcomeTemplateName: setting?.whatsappWelcomeTemplateName ?? 'admission_welcome',
    whatsappWelcomeTemplateApproved: setting?.whatsappWelcomeTemplateApproved ?? false,
    whatsappReceiptEnabled: setting?.whatsappReceiptEnabled ?? true,
    whatsappReceiptMessage: setting?.whatsappReceiptMessage ?? '',
    whatsappReceiptAutoEnabled: setting?.whatsappReceiptAutoEnabled ?? false,
    whatsappReceiptTemplateName: setting?.whatsappReceiptTemplateName ?? 'payment_receipt',
    whatsappReceiptTemplateApproved: setting?.whatsappReceiptTemplateApproved ?? false,
    timezone: setting?.timezone?.trim() || 'Asia/Kolkata',
  };
}

async function loadActiveSeatNumbersByStudent(
  tx: any,
  tenantId: string,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!tx.booking?.findMany) return map;
  const bookings = await tx.booking.findMany({
    where: { tenantId, status: { in: ['BOOKED', 'RESERVED'] } },
    include: { seat: { select: { seatNumber: true, label: true } } },
  });
  for (const b of bookings ?? []) {
    if (!b.studentId || map.has(b.studentId)) continue;
    const seatNum = b.seat?.seatNumber ?? null;
    const label = b.seat?.label ?? null;
    if (seatNum !== null && seatNum !== undefined) {
      map.set(b.studentId, label ? `${label} (#${seatNum})` : `Seat #${seatNum}`);
    } else if (label) {
      map.set(b.studentId, label);
    }
  }
  return map;
}

export class BillingService {
  constructor(
    private readonly prisma: PrismaClient = getPrismaClient(),
    private readonly whatsappService?: WhatsappService,
  ) {}

  async listInvoices(tenantId: string, query: ListInvoicesQuery, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const [invoices, students, setting, seatByStudent] = await Promise.all([
          tx.invoice.findMany({
            where: { tenantId },
            orderBy: { createdAt: 'desc' },
            include: {
              student: { select: { id: true, fullName: true, mobile: true } },
              admission: {
                select: {
                  id: true,
                  admissionNo: true,
                  startDate: true,
                  endDate: true,
                  feeStructure: { select: { id: true, name: true, durationType: true } },
                },
              },
              items: true,
              payments: {
                orderBy: { paidAt: 'desc' },
                include: { receipt: true },
              },
            },
          }),
          tx.student.findMany({
            where: { tenantId, isActive: true },
            orderBy: { fullName: 'asc' },
            select: { id: true, fullName: true, mobile: true },
          }),
          tx.librarySetting.findFirst({
            where: { tenantId },
            select: {
              currency: true,
              timezone: true,
              libraryDisplayName: true,
              logoUrl: true,
              signatureUrl: true,
              stampUrl: true,
              address: true,
              contactNumber: true,
              email: true,
              gstin: true,
              receiptHeader: true,
              receiptFooter: true,
              whatsappReminderMode: true,
              whatsappManualNumber: true,
              whatsappCustomMessage: true,
              whatsappEnabled: true,
              whatsappPhoneId: true,
              whatsappWelcomeEnabled: true,
              whatsappWelcomeMessage: true,
              whatsappWelcomeAutoEnabled: true,
              whatsappWelcomeTemplateApproved: true,
              whatsappReceiptEnabled: true,
              whatsappReceiptMessage: true,
              whatsappReceiptAutoEnabled: true,
              whatsappReceiptTemplateApproved: true,
            },
          }),
          loadActiveSeatNumbersByStudent(tx, tenantId),
        ]);

        const todayIso = formatLocalTodayIso(setting?.timezone);
        const enrichedAll = invoices.map((inv) => {
          const totalAmount = Number(inv.totalAmount);
          const paidAmount = Number(inv.paidAmount);
          const balanceDue = Math.max(0, Math.round((totalAmount - paidAmount) * 100) / 100);
          const dueDateIso = formatDateOnly(inv.dueDate);
          const isPastDue =
            balanceDue > 0 &&
            (inv.status === 'UNPAID' || inv.status === 'PARTIAL') &&
            dueDateIso < todayIso;
          const effectiveStatus = isPastDue ? 'OVERDUE' : inv.status;
          const periodMeta = extractBillingPeriodMetadata(inv as any);

          return {
            id: inv.id,
            invoiceNumber: inv.invoiceNumber,
            studentId: inv.studentId,
            student: {
              ...inv.student,
              seatNumber: seatByStudent.get(inv.studentId) ?? null,
            },
            admissionId: inv.admissionId,
            admissionNo: periodMeta.admissionNo,
            membershipPlan: periodMeta.membershipPlan,
            billingPeriodStart: periodMeta.billingPeriodStart,
            billingPeriodEnd: periodMeta.billingPeriodEnd,
            issueDate: inv.issueDate,
            dueDate: inv.dueDate,
            subtotal: Number(inv.subtotal),
            discountTotal: Number(inv.discountTotal),
            lateFeeTotal: Number(inv.lateFeeTotal),
            extraCharges: Number(inv.extraCharges),
            totalAmount,
            paidAmount,
            balanceDue,
            status: effectiveStatus,
            notes: inv.notes,
            items: inv.items.map((item) => ({
              id: item.id,
              description: item.description,
              quantity: item.quantity,
              unitPrice: Number(item.unitPrice),
              totalPrice: Number(item.totalPrice),
            })),
            payments: inv.payments.map((p) => ({
              id: p.id,
              amount: Number(p.amount),
              method: p.method,
              status: p.status,
              referenceNo: p.referenceNo,
              paidAt: p.paidAt,
              receipt: p.receipt ?? null,
            })),
          };
        });

        const enriched = enrichedAll.filter((inv) => {
          if (query.status && inv.status !== query.status) return false;
          if (query.studentId && inv.studentId !== query.studentId) return false;
          if (query.search) {
            const q = query.search.toLowerCase();
            const hit =
              inv.invoiceNumber.toLowerCase().includes(q) ||
              inv.student.fullName.toLowerCase().includes(q) ||
              inv.student.mobile.toLowerCase().includes(q);
            if (!hit) return false;
          }
          return true;
        });

        const summarySource = query.studentId
          ? enrichedAll.filter((i) => i.studentId === query.studentId && i.status !== 'VOID')
          : enrichedAll.filter((i) => i.status !== 'VOID');

        const totalBilled =
          Math.round(summarySource.reduce((acc, i) => acc + i.totalAmount, 0) * 100) / 100;
        const totalCollected =
          Math.round(summarySource.reduce((acc, i) => acc + i.paidAmount, 0) * 100) / 100;
        const totalOutstanding =
          Math.round(summarySource.reduce((acc, i) => acc + i.balanceDue, 0) * 100) / 100;

        return {
          invoices: enriched,
          students,
          branding: setting,
          whatsapp: {
            whatsappReminderMode: resolveWhatsappMode(setting),
            whatsappManualNumber: setting?.whatsappManualNumber ?? '',
            whatsappCustomMessage: setting?.whatsappCustomMessage ?? '',
            whatsappReceiptEnabled: (setting as any)?.whatsappReceiptEnabled ?? true,
            whatsappReceiptMessage: (setting as any)?.whatsappReceiptMessage ?? '',
            whatsappReceiptAutoReady: Boolean(
              resolveWhatsappMode(setting) === 'AUTOMATIC' &&
                setting?.whatsappEnabled &&
                setting?.whatsappPhoneId &&
                (setting as any)?.whatsappReceiptAutoEnabled === true &&
                (setting as any)?.whatsappReceiptTemplateApproved === true &&
                (setting as any)?.whatsappReceiptEnabled !== false,
            ),
          },
          summary: {
            totalBilled,
            totalCollected,
            totalOutstanding,
          },
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async createInvoice(
    tenantId: string,
    input: CreateInvoiceInput,
    actor: BillingActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const student = await tx.student.findFirst({
          where: { id: input.studentId, tenantId },
        });
        if (!student) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Student not found');
        }

        if (input.admissionId) {
          const admission = await tx.admission.findFirst({
            where: { id: input.admissionId, tenantId, studentId: input.studentId },
            select: { id: true },
          });
          if (!admission) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Admission not found for student');
          }
        }

        const dueDate = new Date(input.dueDate);
        if (Number.isNaN(dueDate.getTime())) {
          throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid due date');
        }

        const existingInvoices = await tx.invoice.findMany({
          where: { tenantId },
          select: { invoiceNumber: true },
        });
        const usedNumbers = new Set(existingInvoices.map((i) => i.invoiceNumber));
        const year = new Date().getUTCFullYear();
        let seq = existingInvoices.length + 1;
        let invoiceNumber = `INV-${year}-${String(seq).padStart(4, '0')}`;
        while (usedNumbers.has(invoiceNumber)) {
          seq += 1;
          invoiceNumber = `INV-${year}-${String(seq).padStart(4, '0')}`;
        }

        const computedItems = input.items.map((item) => ({
          description: item.description.trim(),
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          totalPrice: item.quantity * item.unitPrice,
        }));

        const subtotal = computedItems.reduce((sum, i) => sum + i.totalPrice, 0);
        const gross = subtotal + input.lateFeeTotal + input.extraCharges;
        const discountTotal = Math.min(gross, input.discountTotal);
        const totalAmount = Math.max(0, gross - discountTotal);

        const invoice = await tx.invoice.create({
          data: {
            tenantId,
            studentId: input.studentId,
            admissionId: input.admissionId ?? null,
            invoiceNumber,
            dueDate,
            subtotal,
            discountTotal,
            lateFeeTotal: input.lateFeeTotal,
            extraCharges: input.extraCharges,
            totalAmount,
            paidAmount: 0,
            status: totalAmount === 0 ? 'PAID' : 'UNPAID',
            notes: input.notes?.trim() || null,
          },
        });

        for (const item of computedItems) {
          await tx.invoiceItem.create({
            data: {
              tenantId,
              invoiceId: invoice.id,
              description: item.description,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              totalPrice: item.totalPrice,
            },
          });
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'INVOICE_CREATED',
            entityType: 'Invoice',
            entityId: invoice.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { invoiceNumber: invoice.invoiceNumber, totalAmount },
          },
        });

        return {
          ...invoice,
          subtotal: Number(invoice.subtotal),
          discountTotal: Number(invoice.discountTotal),
          lateFeeTotal: Number(invoice.lateFeeTotal),
          extraCharges: Number(invoice.extraCharges),
          totalAmount: Number(invoice.totalAmount),
          paidAmount: Number(invoice.paidAmount),
        };
      },
      { client: this.prisma },
    );
  }

  async voidInvoice(tenantId: string, invoiceId: string, actor: BillingActor) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const invoice = await tx.invoice.findFirst({
          where: { id: invoiceId, tenantId },
        });
        if (!invoice) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Invoice not found');
        }
        if (Number(invoice.paidAmount) > 0) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            'Cannot void an invoice that already has payments recorded.',
          );
        }

        const updated = await tx.invoice.update({
          where: { id: invoiceId },
          data: { status: 'VOID' },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'INVOICE_VOIDED',
            entityType: 'Invoice',
            entityId: invoiceId,
            ipAddress: actor.ipAddress?.slice(0, 64),
          },
        });

        return updated;
      },
      { client: this.prisma },
    );
  }

  async recordPayment(
    tenantId: string,
    input: RecordPaymentInput,
    actor: BillingActor,
  ) {
    const txRes = await withTenantContext(
      tenantId,
      async (tx) => {
        const invoice = await tx.invoice.findFirst({
          where: { id: input.invoiceId, tenantId },
        });
        if (!invoice) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Invoice not found');
        }
        if (invoice.status === 'VOID') {
          throw new AppError(409, ERROR_CODES.CONFLICT, 'Cannot record payment on a void invoice');
        }

        const totalAmount = Number(invoice.totalAmount);
        const alreadyPaid = Number(invoice.paidAmount);
        const remaining = Math.max(0, totalAmount - alreadyPaid);

        if (remaining <= 0) {
          throw new AppError(409, ERROR_CODES.CONFLICT, 'Invoice is already fully paid');
        }
        if (input.amount > remaining + 0.001) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            `Payment exceeds remaining balance (${remaining.toFixed(2)})`,
          );
        }

        const paidAt = input.paidAt ? new Date(input.paidAt) : new Date();
        if (Number.isNaN(paidAt.getTime())) {
          throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid payment date');
        }

        const paymentOutcome = await recordInvoicePaymentTx(tx, {
          tenantId,
          invoice,
          amount: input.amount,
          method: input.method,
          referenceNo: input.referenceNo,
          notes: input.notes,
          paidAt,
          actor,
        });

        const setting = typeof tx.librarySetting?.findFirst === 'function'
          ? await tx.librarySetting.findFirst({ where: { tenantId } })
          : null;
        const student = typeof tx.student?.findFirst === 'function'
          ? await tx.student.findFirst({
              where: { id: invoice.studentId, tenantId },
              select: { id: true, whatsappOptIn: true },
            })
          : null;

        return {
          paymentOutcome,
          shouldAutoSendReceipt: Boolean(
            this.whatsappService &&
              resolveWhatsappMode(setting) === 'AUTOMATIC' &&
              setting?.whatsappEnabled &&
              setting?.whatsappPhoneId &&
              (setting as any)?.whatsappReceiptEnabled !== false &&
              (setting as any)?.whatsappReceiptAutoEnabled === true &&
              (setting as any)?.whatsappReceiptTemplateApproved === true &&
              (setting as any)?.whatsappReceiptTemplateName?.trim() &&
              student?.whatsappOptIn !== false,
          ),
        };
      },
      { client: this.prisma },
    );

    if (txRes.shouldAutoSendReceipt) {
      try {
        await this.sendReceiptMessage(
          tenantId,
          {
            paymentId: txRes.paymentOutcome.payment.id,
            idempotencyKey: `receipt-auto:${tenantId}:${txRes.paymentOutcome.payment.id}`,
          },
          actor,
        );
      } catch {
        // Payment is already committed; automatic receipt dispatch failure must not fail payment recording.
      }
    }

    return txRes.paymentOutcome;
  }

  async generateInvoicePdf(tenantId: string, invoiceId: string, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const [invoice, setting, tenant] = await Promise.all([
          tx.invoice.findFirst({
            where: { id: invoiceId, tenantId },
            include: {
              student: true,
              admission: {
                select: {
                  admissionNo: true,
                  startDate: true,
                  endDate: true,
                  feeStructure: { select: { name: true } },
                },
              },
              items: true,
            },
          }),
          tx.librarySetting.findFirst({ where: { tenantId } }),
          tx.tenant.findUnique({ where: { id: tenantId } }),
        ]);

        if (!invoice) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Invoice not found');
        }

        const invMeta = extractBillingPeriodMetadata(invoice as any);
        const buffer = generateBrandedDocumentPdfBuffer({
          title: 'TAX / FEE INVOICE',
          libraryName: setting?.libraryDisplayName ?? tenant?.name ?? 'LibraryPilot',
          libraryAddress: setting?.address ?? tenant?.address,
          libraryContact: setting?.contactNumber ?? tenant?.ownerMobile,
          libraryEmail: setting?.email ?? tenant?.ownerEmail,
          gstin: setting?.gstin,
          receiptHeader: setting?.receiptHeader,
          receiptFooter: setting?.receiptFooter,
          documentNumber: invoice.invoiceNumber,
          issueDate: formatDateOnly(invoice.issueDate),
          dueDate: formatDateOnly(invoice.dueDate),
          membershipPlan: invMeta.membershipPlan,
          billingPeriod:
            invMeta.billingPeriodStart && invMeta.billingPeriodEnd
              ? `${invMeta.billingPeriodStart} to ${invMeta.billingPeriodEnd}`
              : null,
          studentName: invoice.student.fullName,
          studentMobile: invoice.student.mobile,
          currency: setting?.currency ?? 'INR',
          items: invoice.items.map((item) => ({
            description: item.description,
            quantity: item.quantity,
            unitPrice: Number(item.unitPrice),
            totalPrice: Number(item.totalPrice),
          })),
          subtotal: Number(invoice.subtotal),
          discountTotal: Number(invoice.discountTotal),
          lateFeeTotal: Number(invoice.lateFeeTotal),
          extraCharges: Number(invoice.extraCharges),
          totalAmount: Number(invoice.totalAmount),
          paidAmount: Number(invoice.paidAmount),
        });

        return {
          filename: `${invoice.invoiceNumber}.pdf`,
          buffer,
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async generateReceiptPdf(tenantId: string, receiptId: string, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const [receipt, setting, tenant] = await Promise.all([
          tx.receipt.findFirst({
            where: { id: receiptId, tenantId },
            include: {
              payment: {
                include: {
                  student: true,
                  invoice: {
                    include: {
                      items: true,
                      admission: {
                        select: {
                          admissionNo: true,
                          startDate: true,
                          endDate: true,
                          feeStructure: { select: { name: true } },
                        },
                      },
                    },
                  },
                },
              },
            },
          }),
          tx.librarySetting.findFirst({ where: { tenantId } }),
          tx.tenant.findUnique({ where: { id: tenantId } }),
        ]);

        if (!receipt) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Receipt not found');
        }

        const inv = receipt.payment.invoice;
        const rcpMeta = extractBillingPeriodMetadata(inv as any);
        const buffer = generateBrandedDocumentPdfBuffer({
          title: 'PAYMENT RECEIPT',
          libraryName: setting?.libraryDisplayName ?? tenant?.name ?? 'LibraryPilot',
          libraryAddress: setting?.address ?? tenant?.address,
          libraryContact: setting?.contactNumber ?? tenant?.ownerMobile,
          libraryEmail: setting?.email ?? tenant?.ownerEmail,
          gstin: setting?.gstin,
          receiptHeader: setting?.receiptHeader,
          receiptFooter: setting?.receiptFooter,
          documentNumber: `${receipt.receiptNumber} (Inv: ${inv.invoiceNumber})`,
          issueDate: formatDateOnly(receipt.issuedAt),
          membershipPlan: rcpMeta.membershipPlan,
          billingPeriod:
            rcpMeta.billingPeriodStart && rcpMeta.billingPeriodEnd
              ? `${rcpMeta.billingPeriodStart} to ${rcpMeta.billingPeriodEnd}`
              : null,
          paymentDate: formatDateOnly(receipt.payment.paidAt),
          studentName: receipt.payment.student.fullName,
          studentMobile: receipt.payment.student.mobile,
          currency: setting?.currency ?? 'INR',
          items: inv.items.map((item) => ({
            description: item.description,
            quantity: item.quantity,
            unitPrice: Number(item.unitPrice),
            totalPrice: Number(item.totalPrice),
          })),
          subtotal: Number(inv.subtotal),
          discountTotal: Number(inv.discountTotal),
          lateFeeTotal: Number(inv.lateFeeTotal),
          extraCharges: Number(inv.extraCharges),
          totalAmount: Number(inv.totalAmount),
          paidAmount: Number(receipt.payment.amount),
          paymentLine: `Paid Via: ${receipt.payment.method}${receipt.payment.referenceNo ? ` (Ref: ${receipt.payment.referenceNo})` : ''}`,
        });

        return {
          filename: `${receipt.receiptNumber}.pdf`,
          buffer,
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async listExpenses(tenantId: string, query: ListExpensesQuery, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const month = query.month ?? new Date().toISOString().slice(0, 7);
        const [yearStr, monthStr] = month.split('-');
        const monthStart = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1, 1));
        const monthEnd = new Date(Date.UTC(Number(yearStr), Number(monthStr), 1));

        const [allExpenses, monthlyPayments] = await Promise.all([
          tx.expense.findMany({
            where: { tenantId },
            orderBy: { expenseDate: 'desc' },
          }),
          tx.payment.findMany({
            where: {
              tenantId,
              status: 'SUCCESS',
              paidAt: { gte: monthStart, lt: monthEnd },
            },
            select: { amount: true },
          }),
        ]);

        const filtered = allExpenses
          .filter((e) => {
            if (query.month && (e.expenseDate < monthStart || e.expenseDate >= monthEnd)) {
              return false;
            }
            if (query.category && e.category !== query.category) {
              return false;
            }
            return true;
          })
          .map((e) => ({
            ...e,
            amount: Number(e.amount),
          }));

        const totalExpenses = filtered.reduce((sum, e) => sum + e.amount, 0);
        const monthlyCollections = monthlyPayments.reduce(
          (sum, p) => sum + Number(p.amount),
          0,
        );

        return {
          month,
          expenses: filtered,
          summary: {
            monthlyCollections,
            totalExpenses,
            netSurplus: monthlyCollections - totalExpenses,
          },
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async createExpense(
    tenantId: string,
    input: CreateExpenseInput,
    actor: BillingActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const expenseDate = new Date(input.expenseDate);
        if (Number.isNaN(expenseDate.getTime())) {
          throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid expense date');
        }

        const expense = await tx.expense.create({
          data: {
            tenantId,
            category: input.category.trim(),
            title: input.title.trim(),
            amount: input.amount,
            expenseDate,
            method: input.method,
            notes: input.notes?.trim() || null,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'EXPENSE_CREATED',
            entityType: 'Expense',
            entityId: expense.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { title: expense.title, amount: Number(expense.amount) },
          },
        });

        return { ...expense, amount: Number(expense.amount) };
      },
      { client: this.prisma },
    );
  }

  async updateExpense(
    tenantId: string,
    expenseId: string,
    input: UpdateExpenseInput,
    actor: BillingActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.expense.findFirst({
          where: { id: expenseId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Expense not found');
        }

        let expenseDate: Date | undefined;
        if (input.expenseDate !== undefined) {
          expenseDate = new Date(input.expenseDate);
          if (Number.isNaN(expenseDate.getTime())) {
            throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid expense date');
          }
        }

        const updated = await tx.expense.update({
          where: { id: expenseId },
          data: {
            ...(input.category !== undefined ? { category: input.category.trim() } : {}),
            ...(input.title !== undefined ? { title: input.title.trim() } : {}),
            ...(input.amount !== undefined ? { amount: input.amount } : {}),
            ...(expenseDate !== undefined ? { expenseDate } : {}),
            ...(input.method !== undefined ? { method: input.method } : {}),
            ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'EXPENSE_UPDATED',
            entityType: 'Expense',
            entityId: expenseId,
            ipAddress: actor.ipAddress?.slice(0, 64),
          },
        });

        return { ...updated, amount: Number(updated.amount) };
      },
      { client: this.prisma },
    );
  }

  async deleteExpense(tenantId: string, expenseId: string, actor: BillingActor) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.expense.findFirst({
          where: { id: expenseId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Expense not found');
        }

        await tx.expense.delete({ where: { id: expenseId } });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'EXPENSE_DELETED',
            entityType: 'Expense',
            entityId: expenseId,
            ipAddress: actor.ipAddress?.slice(0, 64),
          },
        });
      },
      { client: this.prisma },
    );
  }

  async getWhatsappOverview(tenantId: string, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const [setting, logs, unpaidInvoices, seatByStudent] = await Promise.all([
          tx.librarySetting.findFirst({
            where: { tenantId },
            select: {
              whatsappReminderMode: true,
              whatsappManualNumber: true,
              contactNumber: true,
              whatsappEnabled: true,
              whatsappPhoneId: true,
              whatsappTemplateName: true,
              whatsappTemplateApproved: true,
              whatsappCustomMessage: true,
              whatsappPendingMetaTemplateName: true,
              whatsappMetaTemplateStatus: true,
              whatsappSchedule: true,
              whatsappWelcomeEnabled: true,
              whatsappWelcomeMessage: true,
              whatsappWelcomeAutoEnabled: true,
              whatsappWelcomeTemplateName: true,
              whatsappWelcomeTemplateApproved: true,
              whatsappReceiptEnabled: true,
              whatsappReceiptMessage: true,
              whatsappReceiptAutoEnabled: true,
              whatsappReceiptTemplateName: true,
              whatsappReceiptTemplateApproved: true,
              timezone: true,
              libraryDisplayName: true,
              currency: true,
            },
          }),
          tx.whatsappLog.findMany({
            where: { tenantId },
            orderBy: { createdAt: 'desc' },
            take: 100,
            include: {
              student: { select: { id: true, fullName: true, mobile: true } },
            },
          }),
          tx.invoice.findMany({
            where: { tenantId, status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] } },
            include: {
              student: {
                select: { id: true, fullName: true, mobile: true, whatsappOptIn: true },
              },
            },
          }),
          loadActiveSeatNumbersByStudent(tx, tenantId),
        ]);

        return {
          config: formatWhatsappConfig(setting),
          libraryName: setting?.libraryDisplayName ?? 'Study Library',
          currency: setting?.currency ?? 'INR',
          logs,
          unpaidTargets: unpaidInvoices
            .filter((i) => Number(i.totalAmount) - Number(i.paidAmount) > 0)
            .map((i) => ({
              invoiceId: i.id,
              invoiceNumber: i.invoiceNumber,
              dueDate: i.dueDate,
              balanceDue: Math.max(0, Number(i.totalAmount) - Number(i.paidAmount)),
              studentId: i.studentId,
              studentName: i.student.fullName,
              studentMobile: i.student.mobile,
              studentSeatNumber: seatByStudent.get(i.studentId) ?? null,
              studentWhatsappOptIn: i.student.whatsappOptIn !== false,
            })),
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async updateWhatsappTemplate(
    tenantId: string,
    input: UpdateOwnerWhatsappTemplateInput,
    actor: BillingActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const current = await tx.librarySetting.findFirst({ where: { tenantId } });
        if (!current) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Library settings not found');
        }
        const mode = resolveWhatsappMode(current);
        const category = input.category ?? 'FEE_REMINDER';
        const rawText =
          input.templateText !== undefined
            ? input.templateText
            : (input.whatsappCustomMessage ?? '');
        const nextMessage = rawText.trim() || null;
        const pendingName = input.pendingMetaTemplateName?.trim() || null;

        const updateData: Record<string, unknown> = {};
        if (category === 'ADMISSION_WELCOME') {
          updateData.whatsappWelcomeMessage = nextMessage;
          if (input.enabled !== undefined) {
            updateData.whatsappWelcomeEnabled = input.enabled;
          }
        } else if (category === 'PAYMENT_RECEIPT') {
          updateData.whatsappReceiptMessage = nextMessage;
          if (input.enabled !== undefined) {
            updateData.whatsappReceiptEnabled = input.enabled;
          }
        } else {
          // Preserve existing approved Meta template name & approval flag until Super Admin activates a replacement
          updateData.whatsappCustomMessage = nextMessage;
          if (mode === 'AUTOMATIC' && pendingName) {
            updateData.whatsappPendingMetaTemplateName = pendingName;
            updateData.whatsappMetaTemplateStatus = 'PENDING_APPROVAL';
          }
        }

        const setting = await tx.librarySetting.update({
          where: { tenantId },
          data: updateData,
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'WHATSAPP_TEMPLATE_UPDATED',
            entityType: 'LibrarySetting',
            entityId: setting.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              category,
              mode,
              enabled: input.enabled,
              hasCustomMessage: Boolean(nextMessage),
              pendingMetaTemplateName: pendingName,
            },
          },
        });

        return formatWhatsappConfig(setting);
      },
      { client: this.prisma },
    );
  }

  async updateWhatsappSchedule(
    tenantId: string,
    input: WhatsappReminderSchedule,
    actor: BillingActor,
  ) {
    const nextSchedule = whatsappReminderScheduleSchema.parse(input);
    return withTenantContext(
      tenantId,
      async (tx) => {
        const current = await tx.librarySetting.findFirst({ where: { tenantId } });
        if (!current) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Library settings not found');
        }
        const mode = resolveWhatsappMode(current);
        if (mode !== 'AUTOMATIC') {
          throw new AppError(
            403,
            ERROR_CODES.FORBIDDEN,
            'Automatic reminder schedule is only editable when Super Admin assigns Automatic Mode.',
          );
        }

        const setting = await tx.librarySetting.update({
          where: { tenantId },
          data: {
            whatsappSchedule: nextSchedule as unknown as Prisma.InputJsonValue,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'WHATSAPP_SCHEDULE_UPDATED',
            entityType: 'LibrarySetting',
            entityId: setting.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              whatsappSchedule: nextSchedule as unknown as Prisma.InputJsonValue,
            },
          },
        });

        return formatWhatsappConfig(setting);
      },
      { client: this.prisma },
    );
  }

  async updateWhatsappConfig(
    tenantId: string,
    input: UpdateOwnerManualWhatsappInput,
    actor: BillingActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const current = await tx.librarySetting.findFirst({ where: { tenantId } });
        if (!current) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Library settings not found');
        }
        const mode = resolveWhatsappMode(current);
        if (mode !== 'MANUAL') {
          throw new AppError(
            403,
            ERROR_CODES.FORBIDDEN,
            'WhatsApp reminders are in Automatic Mode and managed by Super Admin.',
          );
        }

        const setting = await tx.librarySetting.update({
          where: { tenantId },
          data: {
            whatsappManualNumber: input.whatsappManualNumber.trim() || null,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'WHATSAPP_MANUAL_NUMBER_UPDATED',
            entityType: 'LibrarySetting',
            entityId: setting.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
          },
        });

        return {
          whatsappReminderMode: resolveWhatsappMode(setting),
          whatsappManualNumber: setting.whatsappManualNumber ?? '',
          whatsappEnabled: setting.whatsappEnabled ?? false,
          whatsappPhoneId: setting.whatsappPhoneId ?? '',
          whatsappTemplateName: setting.whatsappTemplateName ?? 'fee_due_reminder',
          whatsappSchedule: resolveWhatsappSchedule(setting.whatsappSchedule),
        };
      },
      { client: this.prisma },
    );
  }

  async sendFeeReminder(
    tenantId: string,
    input: SendWhatsappReminderInput,
    actor: BillingActor,
  ) {
    if (!this.whatsappService) {
      throw new AppError(500, ERROR_CODES.INTERNAL_ERROR, 'WhatsApp service unavailable');
    }

    const prep = await withTenantContext(
      tenantId,
      async (tx) => {
        const [setting, student, invoice] = await Promise.all([
          tx.librarySetting.findFirst({ where: { tenantId } }),
          tx.student.findFirst({ where: { id: input.studentId, tenantId } }),
          input.invoiceId
            ? tx.invoice.findFirst({ where: { id: input.invoiceId, tenantId } })
            : Promise.resolve(null),
        ]);

        if (!student) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Student not found');
        }
        const mode = resolveWhatsappMode(setting);
        if (mode !== 'AUTOMATIC') {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Automated WhatsApp reminders are disabled in Manual Mode. Use Send WhatsApp Reminder to send manually.',
          );
        }
        if (!setting?.whatsappEnabled || !setting.whatsappPhoneId) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Automatic WhatsApp Cloud API is not configured by Super Admin for this library.',
          );
        }
        const activeTemplateName = setting.whatsappTemplateName?.trim();
        if (setting.whatsappTemplateApproved === false || !activeTemplateName) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'An approved active Meta WhatsApp template is required before sending automated reminders.',
          );
        }
        if (student.whatsappOptIn === false) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Student has opted out of automated WhatsApp reminders.',
          );
        }

        const balance = invoice
          ? Math.max(0, Number(invoice.totalAmount) - Number(invoice.paidAmount))
          : 0;
        if (invoice && (balance <= 0 || invoice.status === 'PAID' || invoice.status === 'VOID')) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Invoice has already been settled; reminder cancelled.',
          );
        }

        const idempotencyKey =
          input.idempotencyKey ??
          `${tenantId}:${input.studentId}:${input.invoiceId ?? 'general'}:${new Date().toISOString().slice(0, 10)}`;

        return {
          phoneNumberId: setting.whatsappPhoneId,
          recipient: student.mobile,
          libraryName: setting.libraryDisplayName,
          currency: setting.currency,
          studentName: student.fullName,
          invoiceNumber: invoice?.invoiceNumber ?? 'Account',
          templateName: setting.whatsappTemplateName || input.templateName,
          balanceText: balance > 0 ? `${setting.currency} ${balance.toFixed(2)}` : 'Due',
          idempotencyKey,
        };
      },
      { readOnly: true, client: this.prisma },
    );

    const dispatch = await this.whatsappService.sendReminderWithIdempotency({
      tenantId,
      studentId: input.studentId,
      invoiceId: input.invoiceId,
      eventType: 'OWNER_CLOUD_TRIGGER',
      recipient: prep.recipient,
      phoneNumberId: prep.phoneNumberId,
      templateName: prep.templateName,
      idempotencyKey: prep.idempotencyKey,
      bodyVariables: [prep.studentName, prep.balanceText, prep.invoiceNumber, prep.libraryName],
    });

    await withTenantContext(
      tenantId,
      async (tx) => {
        if (typeof tx.notification?.updateMany === 'function') {
          await tx.notification.updateMany({
            where: {
              tenantId,
              ...(input.invoiceId ? { invoiceId: input.invoiceId } : { studentId: input.studentId }),
            },
            data: { whatsappStatus: dispatch.log.status },
          });
        }
        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'WHATSAPP_REMINDER_DISPATCHED',
            entityType: 'WhatsappLog',
            entityId: dispatch.log.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { status: dispatch.log.status, deduplicated: dispatch.deduplicated },
          },
        });
      },
      { client: this.prisma },
    );

    return dispatch;
  }

  async sendWelcomeMessage(
    tenantId: string,
    input: SendWhatsappWelcomeInput,
    actor: BillingActor,
  ) {
    if (!this.whatsappService) {
      throw new AppError(500, ERROR_CODES.INTERNAL_ERROR, 'WhatsApp service unavailable');
    }

    const prep = await withTenantContext(
      tenantId,
      async (tx) => {
        const [setting, student, admission] = await Promise.all([
          tx.librarySetting.findFirst({ where: { tenantId } }),
          tx.student.findFirst({ where: { id: input.studentId, tenantId } }),
          input.admissionId
            ? tx.admission.findFirst({
                where: { id: input.admissionId, tenantId, studentId: input.studentId },
              })
            : tx.admission.findFirst({
                where: { tenantId, studentId: input.studentId, status: 'ACTIVE' },
                orderBy: { createdAt: 'desc' },
              }),
        ]);

        if (!student) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Student not found');
        }
        if (!admission) {
          throw new AppError(
            404,
            ERROR_CODES.NOT_FOUND,
            'Completed admission record not found for student.',
          );
        }
        const mode = resolveWhatsappMode(setting);
        if (mode !== 'AUTOMATIC') {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Automated welcome messages are disabled in Manual Mode. Use Send Welcome WhatsApp manually.',
          );
        }
        if (!setting?.whatsappEnabled || !setting.whatsappPhoneId) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Automatic WhatsApp Cloud API is not configured by Super Admin for this library.',
          );
        }
        if ((setting as any).whatsappWelcomeEnabled === false) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Welcome WhatsApp messages are disabled in template settings.',
          );
        }
        const welcomeTemplateName = (setting as any).whatsappWelcomeTemplateName?.trim();
        if (
          (setting as any).whatsappWelcomeAutoEnabled !== true ||
          (setting as any).whatsappWelcomeTemplateApproved !== true ||
          !welcomeTemplateName
        ) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Super Admin must enable and approve the automatic Admission Welcome Meta template before automatic sending.',
          );
        }
        if (student.whatsappOptIn === false) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Student has opted out of automated WhatsApp messages.',
          );
        }

        const booking =
          typeof tx.booking?.findFirst === 'function'
            ? await tx.booking.findFirst({
                where: { tenantId, admissionId: admission.id },
                include: {
                  seat: { select: { seatNumber: true, label: true } },
                  shift: { select: { name: true } },
                },
              })
            : null;

        const seatLabel = booking?.seat?.seatNumber
          ? `Seat #${booking.seat.seatNumber}`
          : booking?.seat?.label || 'To be assigned';
        const shiftLabel = booking?.shift?.name || 'Standard Shift';
        const startText = formatDateOnly(admission.startDate);
        const endText = admission.endDate ? formatDateOnly(admission.endDate) : 'Ongoing';
        const idempotencyKey =
          input.idempotencyKey ?? `welcome:${tenantId}:${admission.id}`;

        return {
          admissionId: admission.id,
          phoneNumberId: setting.whatsappPhoneId,
          recipient: student.mobile,
          studentName: student.fullName,
          libraryName: setting.libraryDisplayName,
          seatLabel,
          shiftLabel,
          startText,
          endText,
          templateName: welcomeTemplateName,
          idempotencyKey,
        };
      },
      { readOnly: true, client: this.prisma },
    );

    const dispatch = await this.whatsappService.sendReminderWithIdempotency({
      tenantId,
      studentId: input.studentId,
      admissionId: prep.admissionId,
      eventType: 'ADMISSION_WELCOME',
      recipient: prep.recipient,
      phoneNumberId: prep.phoneNumberId,
      templateName: prep.templateName,
      idempotencyKey: prep.idempotencyKey,
      bodyVariables: [
        prep.studentName,
        prep.libraryName,
        prep.seatLabel,
        prep.shiftLabel,
        prep.startText,
        prep.endText,
      ],
    });

    await withTenantContext(
      tenantId,
      async (tx) => {
        if (typeof tx.notification?.create === 'function') {
          const dedupeKey = `notif:wa-welcome:${tenantId}:${prep.admissionId}`;
          const existingNotif =
            typeof tx.notification.findFirst === 'function'
              ? await tx.notification.findFirst({ where: { dedupeKey } })
              : null;
          if (!existingNotif) {
            await tx.notification.create({
              data: {
                tenantId,
                studentId: input.studentId,
                admissionId: prep.admissionId,
                category: 'WHATSAPP',
                eventType:
                  dispatch.log.status === 'FAILED'
                    ? 'WHATSAPP_WELCOME_FAILED'
                    : 'WHATSAPP_WELCOME_SENT',
                dedupeKey,
                title:
                  dispatch.log.status === 'FAILED'
                    ? `Welcome WhatsApp Failed — ${prep.studentName}`
                    : `Welcome WhatsApp Sent — ${prep.studentName}`,
                body:
                  dispatch.log.status === 'FAILED'
                    ? `Admission welcome message failed: ${dispatch.log.errorMessage ?? 'Delivery failed'}.`
                    : `Admission welcome message accepted by WhatsApp Cloud API (${prep.seatLabel} • ${prep.shiftLabel}).`,
                actionPath: '/owner/students',
                whatsappStatus: dispatch.log.status,
                metadata: {
                  studentName: prep.studentName,
                  messageCategory: 'ADMISSION_WELCOME',
                } as Prisma.InputJsonValue,
              },
            });
          } else if (typeof tx.notification.updateMany === 'function') {
            await tx.notification.updateMany({
              where: { id: existingNotif.id, tenantId },
              data: { whatsappStatus: dispatch.log.status },
            });
          }
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'WHATSAPP_WELCOME_DISPATCHED',
            entityType: 'WhatsappLog',
            entityId: dispatch.log.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              admissionId: prep.admissionId,
              status: dispatch.log.status,
              deduplicated: dispatch.deduplicated,
            },
          },
        });
      },
      { client: this.prisma },
    );

    return dispatch;
  }

  async sendReceiptMessage(
    tenantId: string,
    input: SendWhatsappReceiptInput,
    actor: BillingActor,
  ) {
    if (!this.whatsappService) {
      throw new AppError(500, ERROR_CODES.INTERNAL_ERROR, 'WhatsApp service unavailable');
    }

    const prep = await withTenantContext(
      tenantId,
      async (tx) => {
        const [setting, payment] = await Promise.all([
          tx.librarySetting.findFirst({ where: { tenantId } }),
          tx.payment.findFirst({
            where: { id: input.paymentId, tenantId },
            include: {
              student: true,
              receipt: true,
              invoice: true,
            },
          }),
        ]);

        if (!payment) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Payment record not found');
        }
        if (payment.status !== 'SUCCESS') {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Cannot send WhatsApp receipt for an unrecorded or failed payment.',
          );
        }
        if (!payment.invoice || payment.invoice.status === 'VOID') {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Cannot send receipt for a void invoice.',
          );
        }
        const mode = resolveWhatsappMode(setting);
        if (mode !== 'AUTOMATIC') {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Automated receipt messages are disabled in Manual Mode. Use Send Receipt on WhatsApp manually.',
          );
        }
        if (!setting?.whatsappEnabled || !setting.whatsappPhoneId) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Automatic WhatsApp Cloud API is not configured by Super Admin for this library.',
          );
        }
        if ((setting as any).whatsappReceiptEnabled === false) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Payment Receipt WhatsApp messages are disabled in template settings.',
          );
        }
        const receiptTemplateName = (setting as any).whatsappReceiptTemplateName?.trim();
        if (
          (setting as any).whatsappReceiptAutoEnabled !== true ||
          (setting as any).whatsappReceiptTemplateApproved !== true ||
          !receiptTemplateName
        ) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Super Admin must enable and approve the automatic Payment Receipt Meta template before automatic sending.',
          );
        }
        if (payment.student?.whatsappOptIn === false) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Student has opted out of automated WhatsApp messages.',
          );
        }

        const totalAmount = Number(payment.invoice.totalAmount);
        const paidAmount = Number(payment.invoice.paidAmount);
        const remainingBalance = Math.max(0, Math.round((totalAmount - paidAmount) * 100) / 100);
        const receiptNumber = payment.receipt?.receiptNumber ?? payment.invoice.invoiceNumber;
        const paidDateText = formatDateOnly(payment.paidAt);
        const paidAmountNum = Number(payment.amount);
        const idempotencyKey =
          input.idempotencyKey ?? `receipt:${tenantId}:${payment.id}`;

        return {
          paymentId: payment.id,
          invoiceId: payment.invoiceId,
          studentId: payment.studentId,
          phoneNumberId: setting.whatsappPhoneId,
          recipient: payment.student.mobile,
          studentName: payment.student.fullName,
          libraryName: setting.libraryDisplayName,
          currency: setting.currency ?? 'INR',
          receiptNumber,
          amountPaidNum: paidAmountNum,
          amountPaidText: paidAmountNum.toFixed(2),
          paymentDateText: paidDateText,
          paymentMode: payment.method,
          remainingBalanceText: remainingBalance.toFixed(2),
          templateName: receiptTemplateName,
          idempotencyKey,
        };
      },
      { readOnly: true, client: this.prisma },
    );

    const dispatch = await this.whatsappService.sendReminderWithIdempotency({
      tenantId,
      studentId: prep.studentId,
      invoiceId: prep.invoiceId,
      paymentId: prep.paymentId,
      eventType: 'PAYMENT_RECEIPT',
      recipient: prep.recipient,
      phoneNumberId: prep.phoneNumberId,
      templateName: prep.templateName,
      idempotencyKey: prep.idempotencyKey,
      bodyVariables: [
        prep.studentName,
        prep.receiptNumber,
        `${prep.currency} ${prep.amountPaidText}`,
        prep.paymentDateText,
        prep.paymentMode,
        `${prep.currency} ${prep.remainingBalanceText}`,
        prep.libraryName,
      ],
    });

    await withTenantContext(
      tenantId,
      async (tx) => {
        if (typeof tx.notification?.create === 'function') {
          const dedupeKey = `notif:wa-receipt:${tenantId}:${prep.paymentId}`;
          const existingNotif =
            typeof tx.notification.findFirst === 'function'
              ? await tx.notification.findFirst({ where: { dedupeKey } })
              : null;
          if (!existingNotif) {
            await tx.notification.create({
              data: {
                tenantId,
                studentId: prep.studentId,
                invoiceId: prep.invoiceId,
                category: 'WHATSAPP',
                eventType:
                  dispatch.log.status === 'FAILED'
                    ? 'WHATSAPP_RECEIPT_FAILED'
                    : 'WHATSAPP_RECEIPT_SENT',
                dedupeKey,
                title:
                  dispatch.log.status === 'FAILED'
                    ? `Payment Receipt WhatsApp Failed — ${prep.studentName}`
                    : `Payment Receipt WhatsApp Sent — ${prep.studentName}`,
                body:
                  dispatch.log.status === 'FAILED'
                    ? `Receipt ${prep.receiptNumber} failed: ${dispatch.log.errorMessage ?? 'Delivery failed'}.`
                    : `Receipt ${prep.receiptNumber} (${prep.currency} ${prep.amountPaidText}) accepted by WhatsApp Cloud API.`,
                actionPath: '/owner/billing',
                whatsappStatus: dispatch.log.status,
                metadata: {
                  studentName: prep.studentName,
                  receiptNumber: prep.receiptNumber,
                  feeAmount: prep.amountPaidNum,
                  messageCategory: 'PAYMENT_RECEIPT',
                } as Prisma.InputJsonValue,
              },
            });
          } else if (typeof tx.notification.updateMany === 'function') {
            await tx.notification.updateMany({
              where: { id: existingNotif.id, tenantId },
              data: { whatsappStatus: dispatch.log.status },
            });
          }
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'WHATSAPP_RECEIPT_DISPATCHED',
            entityType: 'WhatsappLog',
            entityId: dispatch.log.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              paymentId: prep.paymentId,
              receiptNumber: prep.receiptNumber,
              status: dispatch.log.status,
              deduplicated: dispatch.deduplicated,
            },
          },
        });
      },
      { client: this.prisma },
    );

    return dispatch;
  }
}
