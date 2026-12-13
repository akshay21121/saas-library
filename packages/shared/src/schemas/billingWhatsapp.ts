import { z } from 'zod';
import { PAYMENT_METHODS } from '../constants.js';

export const INVOICE_STATUSES = [
  'DRAFT',
  'UNPAID',
  'PARTIAL',
  'PAID',
  'OVERDUE',
  'VOID',
] as const;
export type InvoiceStatusValue = (typeof INVOICE_STATUSES)[number];

export const EXPENSE_CATEGORIES = [
  'Rent',
  'Electricity',
  'Internet',
  'Maintenance',
  'Cleaning',
  'Furniture',
  'Marketing',
  'Water',
  'Other',
] as const;

export const invoiceItemInputSchema = z.object({
  description: z.string().trim().min(1, 'Description is required').max(255),
  quantity: z.coerce.number().int().min(1).max(1000).default(1),
  unitPrice: z.coerce.number().min(0).max(10000000),
});

export const createInvoiceSchema = z.object({
  studentId: z.string().uuid('Select a student'),
  admissionId: z.string().uuid().nullable().optional(),
  dueDate: z.string().min(1, 'Due date is required'),
  discountTotal: z.coerce.number().min(0).max(10000000).default(0),
  lateFeeTotal: z.coerce.number().min(0).max(10000000).default(0),
  extraCharges: z.coerce.number().min(0).max(10000000).default(0),
  notes: z.string().trim().max(1000).optional(),
  items: z.array(invoiceItemInputSchema).min(1, 'Add at least one invoice line item').max(50),
});

export const listInvoicesQuerySchema = z.object({
  status: z.enum(INVOICE_STATUSES).optional(),
  studentId: z.string().uuid().optional(),
  search: z.string().trim().optional(),
});

export const recordPaymentSchema = z.object({
  invoiceId: z.string().uuid(),
  amount: z.coerce.number().positive('Payment amount must be greater than zero').max(10000000),
  method: z.enum(PAYMENT_METHODS),
  referenceNo: z.string().trim().max(120).optional(),
  paidAt: z.string().optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const createExpenseSchema = z.object({
  category: z.string().trim().min(1, 'Category is required').max(80),
  title: z.string().trim().min(2, 'Expense title is required').max(160),
  amount: z.coerce.number().positive('Amount must be greater than zero').max(10000000),
  expenseDate: z.string().min(1, 'Expense date is required'),
  method: z.enum(PAYMENT_METHODS).default('CASH'),
  notes: z.string().trim().max(1000).optional(),
});

export const updateExpenseSchema = createExpenseSchema.partial();

export const listExpensesQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  category: z.string().trim().optional(),
});

export const WHATSAPP_REMINDER_MODES = ['MANUAL', 'AUTOMATIC'] as const;
export type WhatsappReminderModeValue = (typeof WHATSAPP_REMINDER_MODES)[number];

export const whatsappReminderScheduleSchema = z.object({
  beforeDueEnabled: z.boolean().default(true),
  beforeDueDays: z.coerce
    .number()
    .int()
    .min(1, 'Days before must be between 1 and 30')
    .max(30, 'Days before must be between 1 and 30')
    .default(3),
  onDueEnabled: z.boolean().default(true),
  afterDueEnabled: z.boolean().default(true),
  afterDueDays: z.coerce
    .number()
    .int()
    .min(1, 'Days after must be between 1 and 30')
    .max(30, 'Days after must be between 1 and 30')
    .default(3),
  sendTime: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Preferred sending time must be in HH:MM 24-hour format')
    .default('09:00'),
});

export type WhatsappReminderSchedule = z.infer<typeof whatsappReminderScheduleSchema>;

export const DEFAULT_WHATSAPP_REMINDER_SCHEDULE: WhatsappReminderSchedule = {
  beforeDueEnabled: true,
  beforeDueDays: 3,
  onDueEnabled: true,
  afterDueEnabled: true,
  afterDueDays: 3,
  sendTime: '09:00',
};

export const WHATSAPP_META_TEMPLATE_STATUSES = [
  'APPROVED',
  'PENDING_APPROVAL',
  'REJECTED',
] as const;
export type WhatsappMetaTemplateStatus = (typeof WHATSAPP_META_TEMPLATE_STATUSES)[number];

export const WHATSAPP_MESSAGE_CATEGORIES = [
  'FEE_REMINDER',
  'ADMISSION_WELCOME',
  'PAYMENT_RECEIPT',
] as const;
export type WhatsappMessageCategory = (typeof WHATSAPP_MESSAGE_CATEGORIES)[number];

export const WHATSAPP_TEMPLATE_PLACEHOLDERS = [
  '{{student_name}}',
  '{{library_name}}',
  '{{pending_amount}}',
  '{{due_date}}',
  '{{seat_number}}',
  '{{owner_phone}}',
] as const;
export type WhatsappTemplatePlaceholder = (typeof WHATSAPP_TEMPLATE_PLACEHOLDERS)[number];

export const WHATSAPP_WELCOME_PLACEHOLDERS = [
  '{{student_name}}',
  '{{library_name}}',
  '{{seat_number}}',
  '{{shift_name}}',
  '{{start_date}}',
  '{{end_date}}',
  '{{library_contact}}',
] as const;
export type WhatsappWelcomePlaceholder = (typeof WHATSAPP_WELCOME_PLACEHOLDERS)[number];

export const WHATSAPP_RECEIPT_PLACEHOLDERS = [
  '{{student_name}}',
  '{{library_name}}',
  '{{receipt_number}}',
  '{{amount_paid}}',
  '{{payment_date}}',
  '{{payment_mode}}',
  '{{remaining_balance}}',
  '{{library_contact}}',
] as const;
export type WhatsappReceiptPlaceholder = (typeof WHATSAPP_RECEIPT_PLACEHOLDERS)[number];

export const MAX_WHATSAPP_TEMPLATE_LENGTH = 1000;
export const MIN_WHATSAPP_TEMPLATE_LENGTH = 10;

export const DEFAULT_WHATSAPP_FEE_TEMPLATE =
  'Hello {{student_name}},\n' +
  'This is a fee reminder from {{library_name}}.\n' +
  'Seat: {{seat_number}}\n' +
  'Pending Amount: {{pending_amount}}\n' +
  'Due Date: {{due_date}}\n' +
  'For assistance, contact: {{owner_phone}}\n' +
  'Kindly complete the payment at your earliest convenience.';

export const DEFAULT_WHATSAPP_WELCOME_TEMPLATE =
  'Hello {{student_name}},\n\n' +
  'Welcome to {{library_name}}!\n\n' +
  'Your admission has been successfully confirmed.\n\n' +
  'Seat Number: {{seat_number}}\n' +
  'Shift: {{shift_name}}\n' +
  'Membership Start: {{start_date}}\n' +
  'Membership Expiry: {{end_date}}\n\n' +
  'We wish you a productive learning experience.\n\n' +
  'Regards,\n' +
  '{{library_name}}\n' +
  'Contact: {{library_contact}}';

export const DEFAULT_WHATSAPP_RECEIPT_TEMPLATE =
  'Hello {{student_name}},\n\n' +
  'We have received your payment at {{library_name}}.\n\n' +
  'Receipt Number: {{receipt_number}}\n' +
  'Amount Paid: ₹{{amount_paid}}\n' +
  'Payment Date: {{payment_date}}\n' +
  'Payment Mode: {{payment_mode}}\n' +
  'Remaining Balance: ₹{{remaining_balance}}\n\n' +
  'Thank you for your payment.\n\n' +
  'Regards,\n' +
  '{{library_name}}\n' +
  'Contact: {{library_contact}}';

export interface WhatsappTemplateVariables {
  studentName: string;
  libraryName: string;
  pendingAmount: string;
  dueDate: string;
  seatNumber?: string | null;
  ownerPhone?: string | null;
}

export interface WhatsappWelcomeVariables {
  studentName: string;
  libraryName: string;
  seatNumber?: string | null;
  shiftName?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  libraryContact?: string | null;
}

export interface WhatsappReceiptVariables {
  studentName: string;
  libraryName: string;
  receiptNumber: string;
  amountPaid: string;
  paymentDate: string;
  paymentMode: string;
  remainingBalance: string;
  libraryContact?: string | null;
}

function validatePlainTextTemplateWithPlaceholders(
  raw: string | null | undefined,
  allowedPlaceholders: readonly string[],
): { valid: true } | { valid: false; error: string } {
  if (raw === null || raw === undefined || raw.trim() === '') {
    return { valid: true };
  }

  const trimmed = raw.trim();
  if (trimmed.length < MIN_WHATSAPP_TEMPLATE_LENGTH) {
    return {
      valid: false,
      error: `Message template must be at least ${MIN_WHATSAPP_TEMPLATE_LENGTH} characters.`,
    };
  }
  if (trimmed.length > MAX_WHATSAPP_TEMPLATE_LENGTH) {
    return {
      valid: false,
      error: `Message template must be under ${MAX_WHATSAPP_TEMPLATE_LENGTH} characters.`,
    };
  }
  if (/[<>]/.test(trimmed)) {
    return {
      valid: false,
      error: 'HTML tags or angle brackets (< or >) are not allowed. Use plain text only.',
    };
  }
  if (/^\s*(javascript|data|vbscript):/i.test(trimmed) || /(javascript|vbscript):/i.test(trimmed)) {
    return {
      valid: false,
      error: 'Executable script schemes are not allowed in message templates.',
    };
  }
  if (/\$\{|<%|%>|\[\[|\]\]|#\{/.test(trimmed)) {
    return {
      valid: false,
      error: 'Executable or server-side template expressions are not allowed.',
    };
  }

  const placeholderMatches = trimmed.match(/\{\{[^}]*\}\}/g) ?? [];
  for (const match of placeholderMatches) {
    if (!allowedPlaceholders.includes(match)) {
      return {
        valid: false,
        error: `Unsupported placeholder "${match}". Allowed placeholders: ${allowedPlaceholders.join(', ')}.`,
      };
    }
  }

  let remainder = trimmed;
  for (const placeholder of allowedPlaceholders) {
    remainder = remainder.split(placeholder).join('');
  }
  if (/[{}]/.test(remainder)) {
    return {
      valid: false,
      error: `Invalid brace syntax. Only use supported placeholders: ${allowedPlaceholders.join(', ')}.`,
    };
  }

  return { valid: true };
}

export function validateWhatsappMessageTemplate(
  raw: string | null | undefined,
): { valid: true } | { valid: false; error: string } {
  return validatePlainTextTemplateWithPlaceholders(raw, WHATSAPP_TEMPLATE_PLACEHOLDERS);
}

export function validateWhatsappWelcomeTemplate(
  raw: string | null | undefined,
): { valid: true } | { valid: false; error: string } {
  return validatePlainTextTemplateWithPlaceholders(raw, WHATSAPP_WELCOME_PLACEHOLDERS);
}

export function validateWhatsappReceiptTemplate(
  raw: string | null | undefined,
): { valid: true } | { valid: false; error: string } {
  return validatePlainTextTemplateWithPlaceholders(raw, WHATSAPP_RECEIPT_PLACEHOLDERS);
}

export function validateWhatsappCategoryTemplate(
  category: WhatsappMessageCategory,
  raw: string | null | undefined,
): { valid: true } | { valid: false; error: string } {
  if (category === 'ADMISSION_WELCOME') return validateWhatsappWelcomeTemplate(raw);
  if (category === 'PAYMENT_RECEIPT') return validateWhatsappReceiptTemplate(raw);
  return validateWhatsappMessageTemplate(raw);
}

export function renderWhatsappMessageTemplate(
  template: string | null | undefined,
  vars: WhatsappTemplateVariables,
): string {
  const source = template && template.trim().length > 0 ? template : DEFAULT_WHATSAPP_FEE_TEMPLATE;
  const dueDateText = vars.dueDate ? vars.dueDate.slice(0, 10) : 'Soon';
  const replacements: Record<WhatsappTemplatePlaceholder, string> = {
    '{{student_name}}': vars.studentName?.trim() || 'Student',
    '{{library_name}}': vars.libraryName?.trim() || 'Study Library',
    '{{pending_amount}}': vars.pendingAmount?.trim() || 'Due',
    '{{due_date}}': dueDateText,
    '{{seat_number}}': vars.seatNumber?.trim() || 'Assigned Desk',
    '{{owner_phone}}': vars.ownerPhone?.trim() || 'Library Office',
  };

  let output = source;
  for (const placeholder of WHATSAPP_TEMPLATE_PLACEHOLDERS) {
    output = output.split(placeholder).join(replacements[placeholder]);
  }
  return output;
}

export function renderWhatsappWelcomeTemplate(
  template: string | null | undefined,
  vars: WhatsappWelcomeVariables,
): string {
  const source =
    template && template.trim().length > 0 ? template : DEFAULT_WHATSAPP_WELCOME_TEMPLATE;
  const replacements: Record<WhatsappWelcomePlaceholder, string> = {
    '{{student_name}}': vars.studentName?.trim() || 'Student',
    '{{library_name}}': vars.libraryName?.trim() || 'Study Library',
    '{{seat_number}}': vars.seatNumber?.trim() || 'To be assigned',
    '{{shift_name}}': vars.shiftName?.trim() || 'Standard Shift',
    '{{start_date}}': vars.startDate ? vars.startDate.slice(0, 10) : 'Immediate',
    '{{end_date}}': vars.endDate ? vars.endDate.slice(0, 10) : 'Ongoing',
    '{{library_contact}}': vars.libraryContact?.trim() || 'Library Office',
  };

  let output = source;
  for (const placeholder of WHATSAPP_WELCOME_PLACEHOLDERS) {
    output = output.split(placeholder).join(replacements[placeholder]);
  }
  return output;
}

export function renderWhatsappReceiptTemplate(
  template: string | null | undefined,
  vars: WhatsappReceiptVariables,
): string {
  const source =
    template && template.trim().length > 0 ? template : DEFAULT_WHATSAPP_RECEIPT_TEMPLATE;
  const replacements: Record<WhatsappReceiptPlaceholder, string> = {
    '{{student_name}}': vars.studentName?.trim() || 'Student',
    '{{library_name}}': vars.libraryName?.trim() || 'Study Library',
    '{{receipt_number}}': vars.receiptNumber?.trim() || 'RCP',
    '{{amount_paid}}': vars.amountPaid?.trim() || '0',
    '{{payment_date}}': vars.paymentDate ? vars.paymentDate.slice(0, 10) : 'Today',
    '{{payment_mode}}': vars.paymentMode?.trim() || 'CASH',
    '{{remaining_balance}}': vars.remainingBalance?.trim() || '0',
    '{{library_contact}}': vars.libraryContact?.trim() || 'Library Office',
  };

  let output = source;
  for (const placeholder of WHATSAPP_RECEIPT_PLACEHOLDERS) {
    output = output.split(placeholder).join(replacements[placeholder]);
  }
  return output;
}

export const adminUpdateLibraryWhatsappSchema = z.object({
  whatsappReminderMode: z.enum(WHATSAPP_REMINDER_MODES),
  whatsappEnabled: z.boolean().optional(),
  whatsappPhoneId: z.string().trim().max(120).nullable().optional(),
  whatsappTemplateName: z.string().trim().min(2).max(120).optional(),
  whatsappTemplateApproved: z.boolean().optional(),
  whatsappMetaTemplateStatus: z.enum(WHATSAPP_META_TEMPLATE_STATUSES).optional(),
  approvePendingTemplate: z.boolean().optional(),
  whatsappSchedule: whatsappReminderScheduleSchema.optional(),
  whatsappWelcomeAutoEnabled: z.boolean().optional(),
  whatsappWelcomeTemplateName: z.string().trim().min(2).max(120).optional(),
  whatsappWelcomeTemplateApproved: z.boolean().optional(),
  whatsappReceiptAutoEnabled: z.boolean().optional(),
  whatsappReceiptTemplateName: z.string().trim().min(2).max(120).optional(),
  whatsappReceiptTemplateApproved: z.boolean().optional(),
  whatsappBroadcastAutoEnabled: z.boolean().optional(),
  whatsappBroadcastTemplateName: z.string().trim().min(2).max(120).optional(),
  whatsappBroadcastTemplateApproved: z.boolean().optional(),
});

export const updateOwnerWhatsappTemplateSchema = z
  .object({
    category: z.enum(WHATSAPP_MESSAGE_CATEGORIES).optional().default('FEE_REMINDER'),
    enabled: z.boolean().optional(),
    whatsappCustomMessage: z
      .string()
      .max(MAX_WHATSAPP_TEMPLATE_LENGTH, `Template cannot exceed ${MAX_WHATSAPP_TEMPLATE_LENGTH} characters`)
      .nullable()
      .optional()
      .transform((v) => (v === undefined ? undefined : v === null ? '' : v.trim())),
    templateText: z
      .string()
      .max(MAX_WHATSAPP_TEMPLATE_LENGTH, `Template cannot exceed ${MAX_WHATSAPP_TEMPLATE_LENGTH} characters`)
      .nullable()
      .optional()
      .transform((v) => (v === undefined ? undefined : v === null ? '' : v.trim())),
    pendingMetaTemplateName: z
      .string()
      .trim()
      .max(120)
      .regex(/^[a-z0-9_]*$/, 'Meta template name must use lowercase letters, numbers, and underscores only')
      .nullable()
      .optional(),
  })
  .superRefine((val, ctx) => {
    const raw = val.templateText !== undefined ? val.templateText : (val.whatsappCustomMessage ?? '');
    const check = validateWhatsappCategoryTemplate(val.category, raw);
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['whatsappCustomMessage'],
        message: check.error,
      });
    }
  });

export const updateOwnerManualWhatsappSchema = z.object({
  whatsappManualNumber: z
    .string()
    .trim()
    .max(30)
    .refine(
      (val) => val === '' || /^\+?[0-9\s-]{7,20}$/.test(val),
      'Enter a valid WhatsApp mobile number (7-20 digits)',
    ),
});

export const updateWhatsappSettingsSchema = z.object({
  whatsappManualNumber: z
    .string()
    .trim()
    .max(30)
    .refine(
      (val) => val === '' || /^\+?[0-9\s-]{7,20}$/.test(val),
      'Enter a valid WhatsApp mobile number (7-20 digits)',
    )
    .optional(),
  whatsappEnabled: z.boolean().optional(),
  whatsappPhoneId: z.string().trim().max(120).nullable().optional(),
});

export const sendWhatsappReminderSchema = z.object({
  studentId: z.string().uuid(),
  invoiceId: z.string().uuid().optional(),
  templateName: z.string().trim().min(2).max(120).default('fee_due_reminder'),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
});

export const sendWhatsappWelcomeSchema = z.object({
  studentId: z.string().uuid(),
  admissionId: z.string().uuid().optional(),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
});

export const sendWhatsappReceiptSchema = z.object({
  paymentId: z.string().uuid(),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
});

export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;
export type ListInvoicesQuery = z.infer<typeof listInvoicesQuerySchema>;
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export type UpdateExpenseInput = z.infer<typeof updateExpenseSchema>;
export type ListExpensesQuery = z.infer<typeof listExpensesQuerySchema>;
export type AdminUpdateLibraryWhatsappInput = z.infer<typeof adminUpdateLibraryWhatsappSchema>;
export type UpdateOwnerWhatsappTemplateInput = z.infer<typeof updateOwnerWhatsappTemplateSchema>;
export type UpdateOwnerManualWhatsappInput = z.infer<typeof updateOwnerManualWhatsappSchema>;
export type UpdateWhatsappSettingsInput = z.infer<typeof updateWhatsappSettingsSchema>;
export type SendWhatsappReminderInput = z.infer<typeof sendWhatsappReminderSchema>;
export type SendWhatsappWelcomeInput = z.infer<typeof sendWhatsappWelcomeSchema>;
export type SendWhatsappReceiptInput = z.infer<typeof sendWhatsappReceiptSchema>;
