import {
  DEFAULT_WHATSAPP_FEE_TEMPLATE,
  renderWhatsappMessageTemplate,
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

export function formatPhoneForWhatsApp(rawMobile: string, currency = 'INR'): string {
  const digits = rawMobile.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.length === 10 && currency.toUpperCase() === 'INR') {
    return `91${digits}`;
  }
  return digits;
}

export function buildManualWhatsappMessage(params: ManualWhatsappReminderParams): string {
  const amountText = `${params.currency} ${Number(params.balanceDue).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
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

export function formatScheduleDaysLabel(days: number, direction: 'before' | 'after'): string {
  const unit = days === 1 ? 'day' : 'days';
  return `${days} ${unit} ${direction} due date`;
}
