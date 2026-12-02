import { z } from 'zod';
import { MAIN_SAAS_DOMAIN, RESERVED_SUBDOMAIN_SLUGS } from '../constants.js';

const SUBDOMAIN_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
const HOSTNAME_REGEX =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function isReservedSubdomainSlug(slug: string): boolean {
  return RESERVED_SUBDOMAIN_SLUGS.has(slug.toLowerCase());
}

export const subdomainSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Subdomain must be at least 3 characters')
  .max(40, 'Subdomain must be at most 40 characters')
  .regex(
    SUBDOMAIN_REGEX,
    'Subdomain must contain only lowercase letters, numbers, and single hyphens',
  )
  .refine((val) => !val.includes('--'), 'Subdomain cannot contain consecutive hyphens')
  .refine((val) => !isReservedSubdomainSlug(val), 'This subdomain is reserved by the platform');

export const customDomainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(HOSTNAME_REGEX, 'Enter a valid domain name (e.g. www.apexlibrary.com)')
  .refine(
    (val) => !val.endsWith(`.${MAIN_SAAS_DOMAIN}`) && val !== MAIN_SAAS_DOMAIN,
    'Use a domain you own rather than a platform subdomain',
  );

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string(),
  timestamp: z.string(),
  environment: z.string(),
  hostContext: z.object({
    kind: z.enum(['SAAS_MAIN', 'TENANT_SUBDOMAIN', 'CUSTOM_DOMAIN', 'LOCAL_DEV']),
    host: z.string(),
    slug: z.string().nullable(),
  }),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
