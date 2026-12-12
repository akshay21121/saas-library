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
  beforeDueDays: z.coerce.number().int().min(1, 'Days before must be at least 1').max(30).default(3),
  onDueEnabled: z.boolean().default(true),
  afterDueEnabled: z.boolean().default(true),
  afterDueDays: z.coerce.number().int().min(1, 'Days after must be at least 1').max(30).default(3),
});

export type WhatsappReminderSchedule = z.infer<typeof whatsappReminderScheduleSchema>;

export const DEFAULT_WHATSAPP_REMINDER_SCHEDULE: WhatsappReminderSchedule = {
  beforeDueEnabled: true,
  beforeDueDays: 3,
  onDueEnabled: true,
  afterDueEnabled: true,
  afterDueDays: 3,
};

export const adminUpdateLibraryWhatsappSchema = z.object({
  whatsappReminderMode: z.enum(WHATSAPP_REMINDER_MODES),
  whatsappEnabled: z.boolean().optional(),
  whatsappPhoneId: z.string().trim().max(120).nullable().optional(),
  whatsappTemplateName: z.string().trim().min(2).max(120).optional(),
  whatsappSchedule: whatsappReminderScheduleSchema.optional(),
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

export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;
export type ListInvoicesQuery = z.infer<typeof listInvoicesQuerySchema>;
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export type UpdateExpenseInput = z.infer<typeof updateExpenseSchema>;
export type ListExpensesQuery = z.infer<typeof listExpensesQuerySchema>;
export type AdminUpdateLibraryWhatsappInput = z.infer<typeof adminUpdateLibraryWhatsappSchema>;
export type UpdateOwnerManualWhatsappInput = z.infer<typeof updateOwnerManualWhatsappSchema>;
export type UpdateWhatsappSettingsInput = z.infer<typeof updateWhatsappSettingsSchema>;
export type SendWhatsappReminderInput = z.infer<typeof sendWhatsappReminderSchema>;
