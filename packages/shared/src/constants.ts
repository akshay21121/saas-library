export const APP_ROLES = ['SUPREME_ADMIN', 'LIBRARY_OWNER'] as const;
export type AppRole = (typeof APP_ROLES)[number];

export const MAIN_SAAS_DOMAIN = 'library.masterdesk.in';

export const RESERVED_SUBDOMAIN_SLUGS = new Set([
  'www',
  'api',
  'admin',
  'app',
  'mail',
  'smtp',
  'imap',
  'pop',
  'ftp',
  'cdn',
  'static',
  'assets',
  'media',
  'uploads',
  'billing',
  'payments',
  'support',
  'help',
  'docs',
  'status',
  'blog',
  'auth',
  'login',
  'register',
  'signup',
  'webhook',
  'webhooks',
  'ws',
  'ns1',
  'ns2',
  'masterdesk',
  'librarypilot',
  'dashboard',
  'portal',
  'owner',
  'supreme',
  'root',
  'system',
  'test',
  'staging',
  'dev',
  'localhost',
]);

export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  READ_ONLY_ACCESS_DENIED: 'READ_ONLY_ACCESS_DENIED',
  TENANT_SUSPENDED: 'TENANT_SUSPENDED',
  TENANT_NOT_FOUND: 'TENANT_NOT_FOUND',
  DOMAIN_NOT_VERIFIED: 'DOMAIN_NOT_VERIFIED',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export const TENANT_STATUSES = ['ACTIVE', 'TRIAL', 'SUSPENDED'] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];

export const SEAT_SHIFT_STATUSES = ['AVAILABLE', 'BOOKED', 'RESERVED', 'INACTIVE'] as const;
export type SeatShiftStatus = (typeof SEAT_SHIFT_STATUSES)[number];

export const SEAT_SHIFT_STATUS_COLORS: Record<SeatShiftStatus, string> = {
  AVAILABLE: '#22c55e',
  BOOKED: '#ef4444',
  RESERVED: '#f97316',
  INACTIVE: '#9ca3af',
};

export const DOMAIN_VERIFICATION_STATUSES = ['PENDING', 'VERIFIED', 'FAILED'] as const;
export type DomainVerificationStatus = (typeof DOMAIN_VERIFICATION_STATUSES)[number];

export const LEAD_STATUSES = [
  'NEW',
  'CONTACTED',
  'DEMO_SCHEDULED',
  'CONVERTED',
  'REJECTED',
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const PAYMENT_METHODS = ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'OTHER'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
