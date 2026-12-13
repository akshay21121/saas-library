import { z } from 'zod';

export const BROADCAST_AUDIENCE_MODES = [
  'ALL_ACTIVE',
  'SELECTED_SHIFTS',
  'FULL_DAY',
] as const;
export type BroadcastAudienceMode = (typeof BROADCAST_AUDIENCE_MODES)[number];

export const BROADCAST_STATUSES = [
  'DRAFT',
  'PENDING',
  'IN_PROGRESS',
  'COMPLETED',
  'PARTIALLY_FAILED',
  'FAILED',
  'CANCELLED',
] as const;
export type BroadcastStatus = (typeof BROADCAST_STATUSES)[number];

export const BROADCAST_RECIPIENT_STATUSES = [
  'PENDING',
  'PROCESSING',
  'MANUALLY_OPENED',
  'SENT',
  'DELIVERED',
  'READ',
  'FAILED',
  'SKIPPED',
] as const;
export type BroadcastRecipientStatus = (typeof BROADCAST_RECIPIENT_STATUSES)[number];

export const WHATSAPP_BROADCAST_PLACEHOLDERS = [
  '{{student_name}}',
  '{{library_name}}',
  '{{library_contact}}',
] as const;
export type WhatsappBroadcastPlaceholder = (typeof WHATSAPP_BROADCAST_PLACEHOLDERS)[number];

export const MAX_BROADCAST_TITLE_LENGTH = 160;
export const MIN_BROADCAST_TITLE_LENGTH = 2;
export const MAX_BROADCAST_MESSAGE_LENGTH = 1000;
export const MIN_BROADCAST_MESSAGE_LENGTH = 10;

export const DEFAULT_WHATSAPP_BROADCAST_TITLE = 'Emergency Library Closure';
export const DEFAULT_WHATSAPP_BROADCAST_MESSAGE =
  'Hello {{student_name}},\n\n' +
  'Important announcement from {{library_name}}.\n\n' +
  'Due to an emergency, the library will remain closed today.\n\n' +
  'We apologize for the inconvenience.\n\n' +
  'Regards,\n' +
  '{{library_name}}\n' +
  '{{library_contact}}';

export function validateWhatsappBroadcastMessage(
  raw: string | null | undefined,
): { valid: true } | { valid: false; error: string } {
  if (!raw || raw.trim().length < MIN_BROADCAST_MESSAGE_LENGTH) {
    return {
      valid: false,
      error: `Announcement message must be at least ${MIN_BROADCAST_MESSAGE_LENGTH} characters.`,
    };
  }

  const trimmed = raw.trim();
  if (trimmed.length > MAX_BROADCAST_MESSAGE_LENGTH) {
    return {
      valid: false,
      error: `Announcement message must be under ${MAX_BROADCAST_MESSAGE_LENGTH} characters.`,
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
      error: 'Executable script schemes are not allowed in announcement messages.',
    };
  }
  if (/\$\{|<%|%>|\[\[|\]\]|#\{/.test(trimmed)) {
    return {
      valid: false,
      error: 'Executable or server-side expressions are not allowed in announcement messages.',
    };
  }

  const matches = trimmed.match(/\{\{[^}]*\}\}/g) ?? [];
  for (const m of matches) {
    if (!WHATSAPP_BROADCAST_PLACEHOLDERS.includes(m as WhatsappBroadcastPlaceholder)) {
      return {
        valid: false,
        error: `Unsupported placeholder "${m}". Allowed placeholders: ${WHATSAPP_BROADCAST_PLACEHOLDERS.join(', ')}.`,
      };
    }
  }

  let remainder = trimmed;
  for (const placeholder of WHATSAPP_BROADCAST_PLACEHOLDERS) {
    remainder = remainder.split(placeholder).join('');
  }
  if (/[{}]/.test(remainder)) {
    return {
      valid: false,
      error: `Invalid brace syntax. Only use supported placeholders: ${WHATSAPP_BROADCAST_PLACEHOLDERS.join(', ')}.`,
    };
  }

  return { valid: true };
}

export interface WhatsappBroadcastRenderVars {
  studentName: string;
  libraryName: string;
  libraryContact?: string | null;
}

export function renderWhatsappBroadcastMessage(
  template: string | null | undefined,
  vars: WhatsappBroadcastRenderVars,
): string {
  const source =
    template && template.trim().length > 0 ? template : DEFAULT_WHATSAPP_BROADCAST_MESSAGE;
  const replacements: Record<WhatsappBroadcastPlaceholder, string> = {
    '{{student_name}}': vars.studentName?.trim() || 'Student',
    '{{library_name}}': vars.libraryName?.trim() || 'Study Library',
    '{{library_contact}}': vars.libraryContact?.trim() || 'Library Office',
  };

  let out = source;
  for (const placeholder of WHATSAPP_BROADCAST_PLACEHOLDERS) {
    out = out.split(placeholder).join(replacements[placeholder]);
  }
  return out;
}

export function normalizeBroadcastPhoneNumber(rawMobile: string, defaultCountry = '91'): string | null {
  const digits = rawMobile.replace(/[^\d]/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  if (digits.length === 10 && defaultCountry) {
    return `${defaultCountry}${digits}`;
  }
  return digits;
}

export const broadcastAudienceSchema = z
  .object({
    audienceMode: z.enum(BROADCAST_AUDIENCE_MODES),
    targetShiftIds: z.array(z.string().uuid()).max(50).optional().default([]),
  })
  .superRefine((val, ctx) => {
    if (val.audienceMode === 'SELECTED_SHIFTS' && (!val.targetShiftIds || val.targetShiftIds.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetShiftIds'],
        message: 'Select at least one shift when targeting specific shifts.',
      });
    }
  });

export const saveBroadcastDraftSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(MIN_BROADCAST_TITLE_LENGTH, `Title must be at least ${MIN_BROADCAST_TITLE_LENGTH} characters`)
      .max(MAX_BROADCAST_TITLE_LENGTH, `Title cannot exceed ${MAX_BROADCAST_TITLE_LENGTH} characters`),
    message: z
      .string()
      .trim()
      .max(MAX_BROADCAST_MESSAGE_LENGTH, `Message cannot exceed ${MAX_BROADCAST_MESSAGE_LENGTH} characters`)
      .superRefine((val, ctx) => {
        const res = validateWhatsappBroadcastMessage(val);
        if (!res.valid) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: res.error,
          });
        }
      }),
    audienceMode: z.enum(BROADCAST_AUDIENCE_MODES),
    targetShiftIds: z.array(z.string().uuid()).max(50).optional().default([]),
    publishToWebsite: z.boolean().optional().default(false),
  })
  .superRefine((val, ctx) => {
    if (val.audienceMode === 'SELECTED_SHIFTS' && (!val.targetShiftIds || val.targetShiftIds.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetShiftIds'],
        message: 'Select at least one shift when targeting specific shifts.',
      });
    }
  });

export const sendBroadcastSchema = z.object({
  draftId: z.string().uuid().optional(),
  title: z
    .string()
    .trim()
    .min(MIN_BROADCAST_TITLE_LENGTH)
    .max(MAX_BROADCAST_TITLE_LENGTH),
  message: z
    .string()
    .trim()
    .max(MAX_BROADCAST_MESSAGE_LENGTH)
    .superRefine((val, ctx) => {
      const res = validateWhatsappBroadcastMessage(val);
      if (!res.valid) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: res.error });
      }
    }),
  audienceMode: z.enum(BROADCAST_AUDIENCE_MODES),
  targetShiftIds: z.array(z.string().uuid()).max(50).optional().default([]),
  publishToWebsite: z.boolean().optional().default(false),
  confirmed: z.literal(true, {
    errorMap: () => ({ message: 'Explicit confirmation is required before sending a broadcast.' }),
  }),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
}).superRefine((val, ctx) => {
  if (val.audienceMode === 'SELECTED_SHIFTS' && (!val.targetShiftIds || val.targetShiftIds.length === 0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['targetShiftIds'],
      message: 'Select at least one shift when targeting specific shifts.',
    });
  }
});

export const listBroadcastsQuerySchema = z.object({
  status: z.enum(BROADCAST_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
});

export type BroadcastAudienceInput = z.infer<typeof broadcastAudienceSchema>;
export type SaveBroadcastDraftInput = z.infer<typeof saveBroadcastDraftSchema>;
export type SendBroadcastInput = z.infer<typeof sendBroadcastSchema>;
export type ListBroadcastsQuery = z.infer<typeof listBroadcastsQuerySchema>;
