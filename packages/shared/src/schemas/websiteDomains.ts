import { z } from 'zod';

export const WEBSITE_TEMPLATES = ['modern', 'classic', 'minimal'] as const;
export type WebsiteTemplateKey = (typeof WEBSITE_TEMPLATES)[number];

export const WEBSITE_SECTION_TYPES = [
  'HERO',
  'ABOUT',
  'FACILITIES',
  'SEAT_AVAILABILITY',
  'PRICING',
  'OFFERS',
  'ANNOUNCEMENTS',
  'GALLERY',
  'STATS',
  'TESTIMONIALS',
  'FAQ',
  'CONTACT',
] as const;

export const CUSTOM_DOMAIN_REGEX =
  /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

export const updateWebsiteSettingsSchema = z.object({
  templateKey: z.enum(WEBSITE_TEMPLATES).default('modern'),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#2563eb'),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#0f172a'),
  tagline: z.string().trim().max(200).nullable().optional(),
  aboutText: z.string().trim().max(4000).nullable().optional(),
  facilities: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
  openingHours: z.string().trim().max(200).nullable().optional(),
  googleMapsUrl: z.string().trim().url('Enter a valid URL').or(z.literal('')).nullable().optional(),
  whatsappNumber: z.string().trim().max(30).nullable().optional(),
  seoTitle: z.string().trim().max(160).nullable().optional(),
  seoDescription: z.string().trim().max(500).nullable().optional(),
  socialImageUrl: z.string().trim().max(512).nullable().optional(),
  faviconUrl: z.string().trim().max(512).nullable().optional(),
  isPublished: z.boolean().optional(),
});

export const websiteAnnouncementSchema = z.object({
  title: z.string().trim().min(2).max(160),
  body: z.string().trim().min(2).max(1500),
  badgeText: z.string().trim().max(40).nullable().optional(),
  isActive: z.boolean().default(true),
});

const TEMPLATE_EXPR_PATTERN = /(\{|\}|%7b|%7d)/i;
const DANGEROUS_SCHEME_PATTERN = /^\s*(javascript|data|vbscript):/i;
const SAFE_HASH_LINK_PATTERN = /^#[a-zA-Z0-9_-]{1,80}$/;
const SAFE_RELATIVE_PATH_PATTERN = /^\/(?!\/)[^\s<>]*$/;

export function isValidSliderCtaUrl(raw?: string | null): boolean {
  if (raw === null || raw === undefined) return true;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (TEMPLATE_EXPR_PATTERN.test(trimmed)) return false;
  if (DANGEROUS_SCHEME_PATTERN.test(trimmed)) return false;
  if (SAFE_HASH_LINK_PATTERN.test(trimmed)) return true;
  if (SAFE_RELATIVE_PATH_PATTERN.test(trimmed)) return true;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return Boolean(parsed.hostname) && !TEMPLATE_EXPR_PATTERN.test(parsed.pathname + parsed.search + parsed.hash);
    }
    return parsed.protocol === 'mailto:' || parsed.protocol === 'tel:';
  } catch {
    return false;
  }
}

export const SLIDER_CTA_URL_ERROR =
  'Enter a valid section link (#contact, #availability, #plans), internal path (/site/...), or full URL (https://...).';

export const websiteSliderSchema = z.object({
  title: z.string().trim().min(2, 'Slider headline must be at least 2 characters').max(160),
  subtitle: z.string().trim().max(255).nullable().optional(),
  imageUrl: z.string().trim().min(1, 'Slider image is required').max(512),
  ctaLabel: z.string().trim().max(60).nullable().optional(),
  ctaUrl: z
    .string()
    .trim()
    .max(512)
    .nullable()
    .optional()
    .refine((val) => isValidSliderCtaUrl(val), SLIDER_CTA_URL_ERROR),
  sortOrder: z.coerce.number().int().min(0).max(500).default(0),
  isActive: z.boolean().default(true),
});

export const updateWebsiteSliderSchema = websiteSliderSchema.partial();

export const reorderWebsiteSlidersSchema = z.object({
  sliderIds: z.array(z.string().uuid()).min(1),
});

export const updateWebsiteGalleryItemSchema = z.object({
  title: z.string().trim().max(120).nullable().optional(),
  imageUrl: z.string().trim().min(1).max(512).optional(),
  sortOrder: z.coerce.number().int().min(0).max(500).optional(),
});

export const reorderWebsiteGallerySchema = z.object({
  galleryIds: z.array(z.string().uuid()).min(1),
});

export const websiteOfferSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).nullable().optional(),
  badgeText: z.string().trim().max(40).nullable().optional(),
  startsAt: z.string().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
  isActive: z.boolean().default(true),
});

export const websiteFaqSchema = z.object({
  question: z.string().trim().min(3).max(255),
  answer: z.string().trim().min(2).max(2000),
  sortOrder: z.coerce.number().int().min(0).max(100).default(0),
  isActive: z.boolean().default(true),
});

export const websiteTestimonialSchema = z.object({
  author: z.string().trim().min(2).max(120),
  role: z.string().trim().max(120).nullable().optional(),
  quote: z.string().trim().min(4).max(1500),
  rating: z.coerce.number().int().min(1).max(5).default(5),
  isActive: z.boolean().default(true),
});

export const websiteSectionSchema = z.object({
  type: z.enum(WEBSITE_SECTION_TYPES),
  title: z.string().trim().max(160).nullable().optional(),
  content: z.record(z.unknown()).default({}),
  sortOrder: z.coerce.number().int().min(0).max(100).default(0),
  isEnabled: z.boolean().default(true),
});

export const updateWebsiteSectionSchema = websiteSectionSchema.partial();

export const reorderWebsiteSectionsSchema = z.object({
  sectionIds: z.array(z.string().uuid()).min(1),
});

export const addCustomDomainSchema = z.object({
  hostname: z
    .string()
    .trim()
    .toLowerCase()
    .regex(CUSTOM_DOMAIN_REGEX, 'Enter a valid domain such as study.mydomain.com'),
});

export type UpdateWebsiteSettingsInput = z.infer<typeof updateWebsiteSettingsSchema>;
export type WebsiteSliderInput = z.infer<typeof websiteSliderSchema>;
export type UpdateWebsiteSliderInput = z.infer<typeof updateWebsiteSliderSchema>;
export type WebsiteOfferInput = z.infer<typeof websiteOfferSchema>;
export type WebsiteFaqInput = z.infer<typeof websiteFaqSchema>;
export type WebsiteTestimonialInput = z.infer<typeof websiteTestimonialSchema>;
export type WebsiteAnnouncementInput = z.infer<typeof websiteAnnouncementSchema>;
export type WebsiteSectionInput = z.infer<typeof websiteSectionSchema>;
export type UpdateWebsiteSectionInput = z.infer<typeof updateWebsiteSectionSchema>;
export type UpdateWebsiteGalleryItemInput = z.infer<typeof updateWebsiteGalleryItemSchema>;
export type AddCustomDomainInput = z.infer<typeof addCustomDomainSchema>;
