export interface ManualWhatsappReminderParams {
  studentName: string;
  studentMobile: string;
  libraryName: string;
  currency: string;
  balanceDue: number;
  dueDate: string;
  invoiceNumber?: string | null;
  ownerWhatsappNumber?: string | null;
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
  const dueDateText = params.dueDate ? params.dueDate.slice(0, 10) : 'Soon';
  const amountText = `${params.currency} ${Number(params.balanceDue).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
  const refLine = params.invoiceNumber ? `Invoice/Ref: ${params.invoiceNumber}\n` : '';
  const contactLine = params.ownerWhatsappNumber?.trim()
    ? `\nFor assistance, reply on WhatsApp: ${params.ownerWhatsappNumber.trim()}`
    : '';

  return (
    `Hello ${params.studentName},\n` +
    `This is a fee reminder from ${params.libraryName}.\n` +
    `${refLine}` +
    `Pending Amount: ${amountText}\n` +
    `Due Date: ${dueDateText}\n` +
    `Kindly complete the payment at your earliest convenience.${contactLine}`
  );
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
