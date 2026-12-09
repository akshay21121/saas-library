import { z } from 'zod';

export const OWNER_BRANDING_CATEGORIES = ['logo', 'signature', 'stamp'] as const;
export type OwnerBrandingCategory = (typeof OWNER_BRANDING_CATEGORIES)[number];

export const UPLOAD_CATEGORIES = [
  'logo',
  'signature',
  'stamp',
  'floor-bg',
  'gallery',
  'student-photo',
  'favicon',
] as const;
export type UploadCategory = (typeof UPLOAD_CATEGORIES)[number];

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

export const updateLibrarySettingsSchema = z.object({
  libraryDisplayName: z.string().trim().min(2, 'Display name is required').max(160),
  address: z.string().trim().max(500).optional().default(''),
  contactNumber: z.string().trim().max(30).optional().default(''),
  email: z
    .string()
    .trim()
    .email('Enter a valid email address')
    .or(z.literal(''))
    .optional()
    .default(''),
  gstin: z.string().trim().max(30).optional().default(''),
  receiptHeader: z.string().trim().max(500).optional().default(''),
  receiptFooter: z.string().trim().max(500).optional().default(''),
  currency: z.string().trim().min(2).max(10).default('INR'),
  timezone: z.string().trim().min(2).max(64).default('Asia/Kolkata'),
  directoryListed: z.boolean().default(false),
});

export type UpdateLibrarySettingsInput = z.infer<typeof updateLibrarySettingsSchema>;
