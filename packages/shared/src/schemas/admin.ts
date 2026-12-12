import { z } from 'zod';
import { TENANT_STATUSES } from '../constants.js';
import {
  WHATSAPP_REMINDER_MODES,
  whatsappReminderScheduleSchema,
} from './billingWhatsapp.js';
import { subdomainSlugSchema } from './common.js';

export const createLibrarySchema = z.object({
  libraryName: z.string().trim().min(2, 'Library name is required').max(160),
  ownerName: z.string().trim().min(2, 'Owner name is required').max(120),
  ownerEmail: z.string().trim().email('Valid owner email is required').toLowerCase(),
  ownerMobile: z
    .string()
    .trim()
    .min(7, 'Enter a valid mobile number')
    .max(30),
  address: z.string().trim().max(500).optional().default(''),
  country: z.string().trim().min(2, 'Country is required').max(80).default('India'),
  state: z.string().trim().max(80).optional().default(''),
  city: z.string().trim().max(80).optional().default(''),
  postalCode: z.string().trim().max(20).optional().default(''),
  subscriptionPlanId: z.string().uuid('Select a subscription plan'),
  subdomainSlug: subdomainSlugSchema,
  status: z.enum(TENANT_STATUSES).default('TRIAL'),
  trialDays: z.coerce.number().int().min(0).max(365).default(14),
  registrationDate: z.string().min(1, 'Registration date is required'),
  whatsappReminderMode: z.enum(WHATSAPP_REMINDER_MODES).default('MANUAL'),
  whatsappEnabled: z.boolean().optional(),
  whatsappPhoneId: z.string().trim().max(120).nullable().optional(),
  whatsappTemplateName: z.string().trim().min(2).max(120).optional(),
  whatsappSchedule: whatsappReminderScheduleSchema.optional(),
});

export const updateLibrarySchema = z.object({
  libraryName: z.string().trim().min(2).max(160).optional(),
  ownerName: z.string().trim().min(2).max(120).optional(),
  ownerMobile: z.string().trim().min(7).max(30).optional(),
  address: z.string().trim().max(500).optional(),
  country: z.string().trim().min(2).max(80).optional(),
  state: z.string().trim().max(80).optional(),
  city: z.string().trim().max(80).optional(),
  postalCode: z.string().trim().max(20).optional(),
  subscriptionPlanId: z.string().uuid().optional(),
  whatsappReminderMode: z.enum(WHATSAPP_REMINDER_MODES).optional(),
  whatsappEnabled: z.boolean().optional(),
  whatsappPhoneId: z.string().trim().max(120).nullable().optional(),
  whatsappTemplateName: z.string().trim().min(2).max(120).optional(),
  whatsappSchedule: whatsappReminderScheduleSchema.optional(),
});

export const updateLibraryStatusSchema = z.object({
  status: z.enum(TENANT_STATUSES),
  suspensionReason: z.string().trim().max(500).optional(),
});

export const listLibrariesQuerySchema = z.object({
  search: z.string().trim().optional(),
  status: z.enum(TENANT_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type CreateLibraryInput = z.infer<typeof createLibrarySchema>;
export type UpdateLibraryInput = z.infer<typeof updateLibrarySchema>;
export type UpdateLibraryStatusInput = z.infer<typeof updateLibraryStatusSchema>;
export type ListLibrariesQuery = z.infer<typeof listLibrariesQuerySchema>;
