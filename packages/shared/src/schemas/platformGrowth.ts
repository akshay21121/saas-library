import { z } from 'zod';
import { LEAD_STATUSES } from '../constants.js';

export const BILLING_CYCLES = ['MONTHLY', 'QUARTERLY', 'YEARLY'] as const;
export const SUBSCRIPTION_STATUSES = [
  'TRIALING',
  'ACTIVE',
  'PAST_DUE',
  'CANCELLED',
  'EXPIRED',
] as const;

export const upsertCmsPageSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, 'Slug must be lowercase letters, numbers, or hyphens')
    .min(1)
    .max(120),
  title: z.string().trim().min(2).max(160),
  pageType: z.enum(['HOME_CONFIG', 'SECTION', 'CUSTOM_PAGE']).default('CUSTOM_PAGE'),
  sortOrder: z.coerce.number().int().min(0).max(500).default(0),
  content: z.record(z.unknown()).default({}),
  seoTitle: z.string().trim().max(160).nullable().optional(),
  seoDesc: z.string().trim().max(500).nullable().optional(),
  isPublished: z.boolean().default(false),
});

export const createBlogPostSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, 'Slug must be lowercase letters, numbers, or hyphens')
    .min(2)
    .max(160),
  title: z.string().trim().min(3).max(200),
  excerpt: z.string().trim().max(600).nullable().optional(),
  body: z.string().trim().min(10, 'Article body is required').max(30000),
  coverUrl: z.string().trim().max(512).nullable().optional(),
  isPublished: z.boolean().default(false),
});

export const updateBlogPostSchema = createBlogPostSchema.partial();

export const publicDirectoryQuerySchema = z.object({
  search: z.string().trim().optional(),
  city: z.string().trim().optional(),
  facility: z.string().trim().optional(),
});

export const createEnquirySchema = z.object({
  ownerName: z.string().trim().min(2, 'Your name is required').max(120),
  libraryName: z.string().trim().min(2, 'Library name is required').max(160),
  mobile: z.string().trim().min(7, 'Valid mobile is required').max(30),
  email: z.string().trim().email('Valid email is required'),
  state: z.string().trim().max(80).optional(),
  city: z.string().trim().min(2, 'City is required').max(80),
  country: z.string().trim().min(2).max(80).default('India'),
  seatCount: z.coerce.number().int().min(1).max(10000).default(50),
  message: z.string().trim().max(2000).optional(),
  honeypot: z.string().max(0, 'Invalid submission').optional(),
});

export const listEnquiriesQuerySchema = z.object({
  status: z.enum(LEAD_STATUSES).optional(),
  search: z.string().trim().optional(),
});

export const updateEnquirySchema = z.object({
  status: z.enum(LEAD_STATUSES).optional(),
  followUpDate: z.string().nullable().optional(),
});

export const addEnquiryNoteSchema = z.object({
  note: z.string().trim().min(2, 'Note cannot be empty').max(2000),
});

export const sendEnquiryEmailSchema = z.object({
  subject: z.string().trim().min(2).max(200),
  message: z.string().trim().min(5).max(5000),
});

export const updateTenantSubscriptionSchema = z.object({
  planId: z.string().uuid(),
  billingCycle: z.enum(BILLING_CYCLES).default('MONTHLY'),
  status: z.enum(SUBSCRIPTION_STATUSES).default('ACTIVE'),
  extendDays: z.coerce.number().int().min(1).max(1095).default(30),
  suspendIfExpired: z.boolean().default(false),
});

export const ownerChangePlanSchema = z.object({
  planId: z.string().uuid(),
  billingCycle: z.enum(BILLING_CYCLES).default('MONTHLY'),
});

export type UpsertCmsPageInput = z.infer<typeof upsertCmsPageSchema>;
export type CreateBlogPostInput = z.infer<typeof createBlogPostSchema>;
export type UpdateBlogPostInput = z.infer<typeof updateBlogPostSchema>;
export type CreateEnquiryInput = z.infer<typeof createEnquirySchema>;
export type UpdateEnquiryInput = z.infer<typeof updateEnquirySchema>;
export type UpdateTenantSubscriptionInput = z.infer<typeof updateTenantSubscriptionSchema>;
export type OwnerChangePlanInput = z.infer<typeof ownerChangePlanSchema>;
