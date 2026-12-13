import { ERROR_CODES, type AppRole, type PaymentMethod } from '@librarypilot/shared';
import { AppError } from '../../utils/errors.js';

export interface PeriodInvoiceActor {
  userId: string;
  role: AppRole;
  ipAddress?: string;
}

export interface GeneratePeriodInvoiceParams {
  tenantId: string;
  studentId: string;
  admissionId: string;
  periodStartIso: string;
  periodEndIso: string;
  dueDateIso: string;
  subtotal: number;
  discountTotal: number;
  extraCharges: number;
  totalAmount: number;
  planLabel: string;
  itemPrefix: 'Student Admission' | 'Membership Renewal';
  notes?: string | null;
  reuseExistingForSameAdmission?: boolean;
}

function serializeInvoice(inv: any) {
  return {
    ...inv,
    subtotal: Number(inv.subtotal),
    discountTotal: Number(inv.discountTotal),
    lateFeeTotal: Number(inv.lateFeeTotal),
    extraCharges: Number(inv.extraCharges),
    totalAmount: Number(inv.totalAmount),
    paidAmount: Number(inv.paidAmount),
  };
}

/**
 * Generates one distinct non-VOID invoice for an admission or renewal period inside an active DB transaction.
 * Rejects duplicate invoices for the same billing period or admission.
 */
export async function generatePeriodInvoiceTx(tx: any, params: GeneratePeriodInvoiceParams) {
  const {
    tenantId,
    studentId,
    admissionId,
    periodStartIso,
    periodEndIso,
    dueDateIso,
    subtotal,
    discountTotal,
    extraCharges,
    totalAmount,
    planLabel,
    itemPrefix,
    notes,
    reuseExistingForSameAdmission = false,
  } = params;

  const periodTag = `(${periodStartIso} to ${periodEndIso})`;
  const existingStudentInvoices = await tx.invoice.findMany({
    where: { tenantId, studentId, status: { notIn: ['VOID'] } },
    select: {
      id: true,
      admissionId: true,
      invoiceNumber: true,
      subtotal: true,
      discountTotal: true,
      lateFeeTotal: true,
      extraCharges: true,
      totalAmount: true,
      paidAmount: true,
      status: true,
      dueDate: true,
      issueDate: true,
      notes: true,
    },
  });

  const existingSameAdm = existingStudentInvoices.find((i: any) => i.admissionId === admissionId);
  if (existingSameAdm) {
    if (reuseExistingForSameAdmission) {
      return { invoice: serializeInvoice(existingSameAdm), created: false };
    }
    throw new AppError(
      409,
      ERROR_CODES.CONFLICT,
      `An invoice (${existingSameAdm.invoiceNumber}) already exists for this admission.`,
    );
  }

  const existingPeriodInv = existingStudentInvoices.find(
    (i: any) => i.notes && i.notes.includes(periodTag),
  );
  if (existingPeriodInv) {
    throw new AppError(
      409,
      ERROR_CODES.CONFLICT,
      `An invoice (${existingPeriodInv.invoiceNumber}) already exists for billing period ${periodStartIso} to ${periodEndIso}.`,
    );
  }

  const allInvoices = await tx.invoice.findMany({
    where: { tenantId },
    select: { invoiceNumber: true },
  });
  const usedInv = new Set(allInvoices.map((i: any) => i.invoiceNumber));
  const year = new Date().getUTCFullYear();
  let invSeq = allInvoices.length + 1;
  let invoiceNumber = `INV-${year}-${String(invSeq).padStart(4, '0')}`;
  while (usedInv.has(invoiceNumber)) {
    invSeq += 1;
    invoiceNumber = `INV-${year}-${String(invSeq).padStart(4, '0')}`;
  }

  const dueDate = new Date(`${dueDateIso}T00:00:00.000Z`);
  if (Number.isNaN(dueDate.getTime())) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid invoice due date');
  }

  const created = await tx.invoice.create({
    data: {
      tenantId,
      studentId,
      admissionId,
      invoiceNumber,
      dueDate,
      subtotal,
      discountTotal,
      lateFeeTotal: 0,
      extraCharges,
      totalAmount,
      paidAmount: 0,
      status: totalAmount === 0 ? 'PAID' : 'UNPAID',
      notes: notes?.trim() || `${itemPrefix} (${periodStartIso} to ${periodEndIso})`,
    },
  });

  const itemDesc = `${itemPrefix} — ${planLabel} (${periodStartIso} to ${periodEndIso})`;
  await tx.invoiceItem.create({
    data: {
      tenantId,
      invoiceId: created.id,
      description: itemDesc,
      quantity: 1,
      unitPrice: subtotal,
      totalPrice: subtotal,
    },
  });

  return { invoice: serializeInvoice(created), created: true };
}

/**
 * Records an initial or partial payment against a specific invoice inside the same transaction,
 * issuing a numbered Receipt and updating invoice paidAmount & status.
 */
export async function recordInvoicePaymentTx(
  tx: any,
  params: {
    tenantId: string;
    invoice: any;
    amount: number;
    method: PaymentMethod;
    referenceNo?: string;
    notes?: string;
    paidAt?: Date;
    actor: PeriodInvoiceActor;
  },
) {
  const { tenantId, invoice, amount, method, referenceNo, notes, actor } = params;
  const totalAmount = Number(invoice.totalAmount);
  const alreadyPaid = Number(invoice.paidAmount);
  const remaining = Math.max(0, Math.round((totalAmount - alreadyPaid) * 100) / 100);

  if (amount <= 0) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Payment amount must be greater than zero');
  }
  if (amount > remaining + 0.001) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      `Initial payment (${amount}) exceeds invoice balance (${remaining.toFixed(2)})`,
    );
  }

  const paidAt = params.paidAt ?? new Date();
  const payment = await tx.payment.create({
    data: {
      tenantId,
      invoiceId: invoice.id,
      studentId: invoice.studentId,
      amount,
      method,
      status: 'SUCCESS',
      referenceNo: referenceNo?.trim() || null,
      paidAt,
      notes: notes?.trim() || null,
    },
  });

  const existingReceipts = await tx.receipt.findMany({
    where: { tenantId },
    select: { receiptNumber: true },
  });
  const usedRcp = new Set(existingReceipts.map((r: any) => r.receiptNumber));
  const year = new Date().getUTCFullYear();
  let seq = existingReceipts.length + 1;
  let receiptNumber = `RCP-${year}-${String(seq).padStart(4, '0')}`;
  while (usedRcp.has(receiptNumber)) {
    seq += 1;
    receiptNumber = `RCP-${year}-${String(seq).padStart(4, '0')}`;
  }

  const receipt = await tx.receipt.create({
    data: {
      tenantId,
      paymentId: payment.id,
      receiptNumber,
      issuedAt: paidAt,
    },
  });

  const nextPaidAmount = Math.min(totalAmount, Math.round((alreadyPaid + amount) * 100) / 100);
  const nextStatus = nextPaidAmount >= totalAmount ? 'PAID' : 'PARTIAL';

  const updatedInvoice = await tx.invoice.update({
    where: { id: invoice.id },
    data: {
      paidAmount: nextPaidAmount,
      status: nextStatus,
    },
  });

  await tx.auditLog.create({
    data: {
      tenantId,
      actorId: actor.userId,
      actorRole: actor.role,
      action: 'PAYMENT_RECORDED',
      entityType: 'Payment',
      entityId: payment.id,
      ipAddress: actor.ipAddress?.slice(0, 64),
      metadata: {
        invoiceNumber: invoice.invoiceNumber,
        receiptNumber: receipt.receiptNumber,
        amount,
        method,
      },
    },
  });

  return {
    payment: { ...payment, amount: Number(payment.amount) },
    receipt,
    invoice: serializeInvoice(updatedInvoice),
  };
}
