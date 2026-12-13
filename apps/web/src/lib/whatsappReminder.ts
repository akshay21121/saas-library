import {
  DEFAULT_WHATSAPP_FEE_TEMPLATE,
  DEFAULT_WHATSAPP_RECEIPT_TEMPLATE,
  DEFAULT_WHATSAPP_WELCOME_TEMPLATE,
  renderWhatsappMessageTemplate,
  renderWhatsappReceiptTemplate,
  renderWhatsappWelcomeTemplate,
} from '@librarypilot/shared';

export interface ManualWhatsappReminderParams {
  studentName: string;
  studentMobile: string;
  libraryName: string;
  currency: string;
  balanceDue: number;
  dueDate: string;
  seatNumber?: string | null;
  invoiceNumber?: string | null;
  ownerWhatsappNumber?: string | null;
  customTemplate?: string | null;
}

export interface ManualWhatsappWelcomeParams {
  studentName: string;
  studentMobile: string;
  libraryName: string;
  seatNumber?: string | null;
  shiftName?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  libraryContact?: string | null;
  customTemplate?: string | null;
  currency?: string;
}

export interface ManualWhatsappReceiptParams {
  studentName: string;
  studentMobile: string;
  libraryName: string;
  receiptNumber: string;
  amountPaid: number;
  paymentDate: string;
  paymentMode: string;
  remainingBalance: number;
  libraryContact?: string | null;
  customTemplate?: string | null;
  currency?: string;
}

export function formatPhoneForWhatsApp(rawMobile: string, currency = 'INR'): string {
  const digits = rawMobile.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.length === 10 && currency.toUpperCase() === 'INR') {
    return `91${digits}`;
  }
  return digits;
}

function formatPlainAmount(val: number): string {
  return Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function buildManualWhatsappMessage(params: ManualWhatsappReminderParams): string {
  const amountText = `${params.currency} ${formatPlainAmount(params.balanceDue)}`;
  const dueDateText = params.dueDate ? params.dueDate.slice(0, 10) : 'Soon';
  const rendered = renderWhatsappMessageTemplate(
    params.customTemplate?.trim() ? params.customTemplate : DEFAULT_WHATSAPP_FEE_TEMPLATE,
    {
      studentName: params.studentName,
      libraryName: params.libraryName,
      pendingAmount: amountText,
      dueDate: dueDateText,
      seatNumber: params.seatNumber,
      ownerPhone: params.ownerWhatsappNumber,
    },
  );

  // For default template (when owner hasn't overridden it), also retain invoice ref when available
  if (!params.customTemplate?.trim() && params.invoiceNumber) {
    return `${rendered}\nInvoice/Ref: ${params.invoiceNumber}`;
  }
  return rendered;
}

export function buildManualWhatsappReminderUrl(params: ManualWhatsappReminderParams): string {
  const phone = formatPhoneForWhatsApp(params.studentMobile, params.currency);
  const message = encodeURIComponent(buildManualWhatsappMessage(params));
  return phone ? `https://wa.me/${phone}?text=${message}` : `https://wa.me/?text=${message}`;
}

export function buildManualWhatsappWelcomeMessage(params: ManualWhatsappWelcomeParams): string {
  return renderWhatsappWelcomeTemplate(
    params.customTemplate?.trim() ? params.customTemplate : DEFAULT_WHATSAPP_WELCOME_TEMPLATE,
    {
      studentName: params.studentName,
      libraryName: params.libraryName,
      seatNumber: params.seatNumber,
      shiftName: params.shiftName,
      startDate: params.startDate,
      endDate: params.endDate,
      libraryContact: params.libraryContact,
    },
  );
}

export function buildManualWhatsappWelcomeUrl(params: ManualWhatsappWelcomeParams): string {
  const phone = formatPhoneForWhatsApp(params.studentMobile, params.currency ?? 'INR');
  const message = encodeURIComponent(buildManualWhatsappWelcomeMessage(params));
  return phone ? `https://wa.me/${phone}?text=${message}` : `https://wa.me/?text=${message}`;
}

export function buildManualWhatsappReceiptMessage(params: ManualWhatsappReceiptParams): string {
  return renderWhatsappReceiptTemplate(
    params.customTemplate?.trim() ? params.customTemplate : DEFAULT_WHATSAPP_RECEIPT_TEMPLATE,
    {
      studentName: params.studentName,
      libraryName: params.libraryName,
      receiptNumber: params.receiptNumber,
      amountPaid: formatPlainAmount(params.amountPaid),
      paymentDate: params.paymentDate ? params.paymentDate.slice(0, 10) : '',
      paymentMode: params.paymentMode,
      remainingBalance: formatPlainAmount(params.remainingBalance),
      libraryContact: params.libraryContact,
    },
  );
}

export function buildManualWhatsappReceiptUrl(params: ManualWhatsappReceiptParams): string {
  const phone = formatPhoneForWhatsApp(params.studentMobile, params.currency ?? 'INR');
  const message = encodeURIComponent(buildManualWhatsappReceiptMessage(params));
  return phone ? `https://wa.me/${phone}?text=${message}` : `https://wa.me/?text=${message}`;
}

export function formatScheduleDaysLabel(days: number, direction: 'before' | 'after'): string {
  const unit = days === 1 ? 'day' : 'days';
  return `${days} ${unit} ${direction} due date`;
}
