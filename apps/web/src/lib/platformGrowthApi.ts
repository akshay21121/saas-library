import type {
  AddCustomDomainInput,
  CreateEnquiryInput,
  LeadStatus,
  UpdateWebsiteSettingsInput,
  WebsiteTemplateKey,
} from '@librarypilot/shared';
import { apiRequest, uploadFormDataWithProgress } from './api';

export const ALLOWED_WEBSITE_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export const MAX_WEBSITE_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_WEBSITE_FAVICON_BYTES = 2 * 1024 * 1024;

export const ALLOWED_WEBSITE_FAVICON_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
]);

export function validateWebsiteFaviconFile(
  file: File,
): { valid: true } | { valid: false; error: string } {
  const extOk = /\.(png|jpe?g|ico|webp)$/i.test(file.name);
  const typeOk = file.type ? ALLOWED_WEBSITE_FAVICON_TYPES.has(file.type.toLowerCase()) : extOk;
  if (!typeOk && !extOk) {
    return {
      valid: false,
      error: `"${file.name}" is not a supported favicon. Use PNG, JPG, JPEG, ICO, or WebP.`,
    };
  }
  if (file.size > MAX_WEBSITE_FAVICON_BYTES) {
    return {
      valid: false,
      error: `"${file.name}" exceeds the 2 MB favicon size limit.`,
    };
  }
  return { valid: true };
}

export function validateWebsiteImageFile(
  file: File,
): { valid: true } | { valid: false; error: string } {
  const extOk = /\.(jpe?g|png|webp)$/i.test(file.name);
  const typeOk = file.type ? ALLOWED_WEBSITE_IMAGE_TYPES.has(file.type.toLowerCase()) : extOk;
  if (!typeOk && !extOk) {
    return {
      valid: false,
      error: `"${file.name}" is not a supported image. Please choose JPG, JPEG, PNG, or WebP.`,
    };
  }
  if (file.size > MAX_WEBSITE_IMAGE_BYTES) {
    return {
      valid: false,
      error: `"${file.name}" exceeds the 5 MB upload limit.`,
    };
  }
  return { valid: true };
}

export interface WebsiteWorkspaceDto {
  setting: {
    id: string;
    templateKey: WebsiteTemplateKey;
    primaryColor: string;
    accentColor: string;
    tagline: string | null;
    aboutText: string | null;
    facilities: string[];
    openingHours: string | null;
    googleMapsUrl: string | null;
    whatsappNumber: string | null;
    seoTitle: string | null;
    seoDescription: string | null;
    socialImageUrl?: string | null;
    faviconUrl?: string | null;
    updatedAt?: string;
    isPublished: boolean;
  } | null;
  sections: Array<{
    id: string;
    type: string;
    title: string | null;
    content?: Record<string, unknown>;
    sortOrder: number;
    isEnabled: boolean;
  }>;
  sliders: Array<{
    id: string;
    title: string;
    subtitle: string | null;
    imageUrl: string;
    ctaLabel?: string | null;
    ctaUrl?: string | null;
    sortOrder?: number;
    isActive?: boolean;
  }>;
  offers: Array<{
    id: string;
    title: string;
    description: string | null;
    badgeText: string | null;
    startsAt: string | null;
    expiresAt: string | null;
  }>;
  faqs: Array<{ id: string; question: string; answer: string }>;
  gallery: Array<{ id: string; title: string | null; imageUrl: string; sortOrder?: number }>;
  testimonials: Array<{ id: string; author: string; role: string | null; quote: string; rating: number }>;
  announcements?: Array<{
    id: string;
    title: string;
    body: string;
    badgeText: string | null;
    isActive: boolean;
    createdAt: string;
  }>;
  tenantDomains: Array<{ id: string; hostname: string; isPrimary: boolean }>;
  customDomains: Array<{
    id: string;
    hostname: string;
    verificationToken: string;
    verificationStatus: string;
    sslStatus: string;
    isPrimary: boolean;
    lastError: string | null;
    dnsInstructions: {
      txtRecordHost: string;
      txtRecordValue: string;
      cnameHost: string;
      cnameTarget: string;
    };
  }>;
  mainDomain: string;
}

export interface PublicTenantSiteDto {
  library: {
    id: string;
    name: string;
    subdomainSlug: string;
    logoUrl: string | null;
    address: string | null;
    city: string | null;
    country: string;
    contactNumber: string | null;
    email: string | null;
    currency: string;
  };
  website: WebsiteWorkspaceDto['setting'];
  sections: WebsiteWorkspaceDto['sections'];
  sliders: WebsiteWorkspaceDto['sliders'];
  offers: WebsiteWorkspaceDto['offers'];
  faqs: WebsiteWorkspaceDto['faqs'];
  gallery: WebsiteWorkspaceDto['gallery'];
  testimonials: WebsiteWorkspaceDto['testimonials'];
  announcements?: WebsiteWorkspaceDto['announcements'];
  stats?: {
    totalSeats: number;
    totalShifts: number;
    activeMembersCount: number;
    openSlotsAcrossShifts: number;
  };
  pricing: Array<{
    id: string;
    name: string;
    durationType: string;
    durationDays: number | null;
    baseAmount: number;
    admissionFee: number;
    securityDeposit: number;
    shiftName: string;
  }>;
  seatAvailability: Array<{
    shiftId: string;
    name: string;
    shortLabel: string;
    startTime: string;
    endTime: string;
    totalSeats: number;
    availableSeats: number;
  }>;
}

export interface OwnerSubscriptionReportsDto {
  month: string;
  subscription: {
    id: string;
    planId: string;
    planName: string;
    status: string;
    billingCycle: string;
    amount: number;
    endsAt: string | null;
    trialEndsAt: string | null;
    maxSeats: number;
    maxFloors: number;
    customDomain: boolean;
    whatsappApi: boolean;
  } | null;
  usage: { seatsUsed: number; floorsUsed: number };
  availablePlans: Array<{
    id: string;
    name: string;
    slug: string;
    monthlyPrice: number;
    yearlyPrice: number;
    maxSeats: number;
    maxFloors: number;
    customDomain: boolean;
    whatsappApi: boolean;
    features: string[];
  }>;
  reports: {
    totalCollections: number;
    totalExpenses: number;
    netSurplus: number;
    pendingDues: number;
    pendingInvoicesCount: number;
    attendanceRate: number;
    occupancyByShift: Array<{
      shiftId: string;
      name: string;
      shortLabel: string;
      booked: number;
      capacity: number;
      occupancyPercent: number;
    }>;
  };
}

export interface PublicSaasHomeDto {
  domain: string;
  supportEmail: string;
  homeContent?: Record<string, any>;
  seo?: {
    title?: string;
    description?: string;
    socialImageUrl?: string | null;
  };
  featuredLibraries?: PublicDirectoryLibraryDto[];
  pages: Array<{
    id: string;
    slug: string;
    title: string;
    pageType?: string;
    sortOrder?: number;
    content: Record<string, unknown>;
    isPublished: boolean;
  }>;
  posts: Array<{
    id: string;
    slug: string;
    title: string;
    excerpt: string | null;
    body: string;
    publishedAt: string | null;
  }>;
  plans: Array<{
    id: string;
    name: string;
    slug: string;
    description: string | null;
    monthlyPrice: number;
    yearlyPrice: number;
    currency: string;
    maxSeats: number;
    maxFloors: number;
    customDomain: boolean;
    whatsappApi: boolean;
    features: string[];
  }>;
}

export interface PublicDirectoryLibraryDto {
  id: string;
  name: string;
  subdomainSlug: string;
  city: string | null;
  state: string | null;
  country: string;
  logoUrl: string | null;
  tagline: string | null;
  facilities: string[];
  seatCount: number;
  websiteUrl: string;
}

export interface AdminEnquiryDto {
  id: string;
  referenceNumber?: string;
  ownerName: string;
  libraryName: string;
  mobile: string;
  email: string;
  state?: string | null;
  city: string;
  country: string;
  seatCount: number;
  message: string | null;
  status: LeadStatus;
  followUpDate: string | null;
  createdAt: string;
  notes: Array<{
    id: string;
    note: string;
    createdAt: string;
    author: { name: string; email: string } | null;
  }>;
}

export interface AdminRevenueAnalyticsDto {
  kpis: {
    mrr: number;
    arr: number;
    totalLibraries: number;
    activeLibraries: number;
    trialLibraries: number;
    suspendedLibraries: number;
    openLeads: number;
    convertedLeads: number;
  };
  revenueByPlan: Array<{ planName: string; count: number; mrr: number }>;
  subscriptions: Array<{
    id: string;
    tenantId: string;
    tenantName: string;
    tenantStatus: string;
    planName: string;
    billingCycle: string;
    status: string;
    amount: number;
    endsAt: string | null;
  }>;
}

export async function fetchWebsiteWorkspaceApi(): Promise<WebsiteWorkspaceDto> {
  return apiRequest<WebsiteWorkspaceDto>('/owner/website');
}

export async function updateWebsiteSettingsApi(input: UpdateWebsiteSettingsInput) {
  return apiRequest('/owner/website/settings', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function addWebsiteOfferApi(input: {
  title: string;
  description?: string;
  badgeText?: string;
  expiresAt?: string;
}) {
  return apiRequest('/owner/website/offers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function deleteWebsiteOfferApi(id: string) {
  return apiRequest(`/owner/website/offers/${id}`, { method: 'DELETE' });
}

export async function addWebsiteFaqApi(input: { question: string; answer: string }) {
  return apiRequest('/owner/website/faqs', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function deleteWebsiteFaqApi(id: string) {
  return apiRequest(`/owner/website/faqs/${id}`, { method: 'DELETE' });
}

export async function addWebsiteSliderApi(input: {
  title: string;
  subtitle?: string;
  imageUrl: string;
  ctaLabel?: string;
  ctaUrl?: string;
  sortOrder?: number;
  isActive?: boolean;
}) {
  return apiRequest<{ slider: WebsiteWorkspaceDto['sliders'][number] }>(
    '/owner/website/sliders',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function updateWebsiteSliderApi(
  id: string,
  input: {
    title?: string;
    subtitle?: string | null;
    imageUrl?: string;
    ctaLabel?: string | null;
    ctaUrl?: string | null;
    sortOrder?: number;
    isActive?: boolean;
  },
) {
  return apiRequest<{ slider: WebsiteWorkspaceDto['sliders'][number] }>(
    `/owner/website/sliders/${id}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
}

export async function reorderWebsiteSlidersApi(sliderIds: string[]) {
  return apiRequest<{ sliders: WebsiteWorkspaceDto['sliders'] }>(
    '/owner/website/sliders/reorder',
    {
      method: 'POST',
      body: JSON.stringify({ sliderIds }),
    },
  );
}

export async function deleteWebsiteSliderApi(id: string) {
  return apiRequest(`/owner/website/sliders/${id}`, { method: 'DELETE' });
}

export async function addWebsiteAnnouncementApi(input: {
  title: string;
  body: string;
  badgeText?: string;
  isActive?: boolean;
}) {
  return apiRequest('/owner/website/announcements', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function deleteWebsiteAnnouncementApi(id: string) {
  return apiRequest(`/owner/website/announcements/${id}`, { method: 'DELETE' });
}

export async function uploadGalleryImageApi(
  file: File,
  title?: string,
  onProgress?: (percent: number) => void,
) {
  const formData = new FormData();
  formData.append('file', file);
  if (title?.trim()) {
    formData.append('title', title.trim());
  }
  return uploadFormDataWithProgress<{ item: WebsiteWorkspaceDto['gallery'][number] }>(
    '/owner/website/gallery',
    'POST',
    formData,
    onProgress,
  );
}

export async function replaceGalleryItemApi(
  id: string,
  params: { file?: File; title?: string | null },
  onProgress?: (percent: number) => void,
) {
  const formData = new FormData();
  if (params.file) {
    formData.append('file', params.file);
  }
  if (params.title !== undefined) {
    formData.append('title', params.title ?? '');
  }
  return uploadFormDataWithProgress<{ item: WebsiteWorkspaceDto['gallery'][number] }>(
    `/owner/website/gallery/${id}`,
    'PATCH',
    formData,
    onProgress,
  );
}

export async function reorderWebsiteGalleryApi(galleryIds: string[]) {
  return apiRequest<{ gallery: WebsiteWorkspaceDto['gallery'] }>(
    '/owner/website/gallery/reorder',
    {
      method: 'POST',
      body: JSON.stringify({ galleryIds }),
    },
  );
}

export async function deleteWebsiteGalleryItemApi(id: string) {
  return apiRequest(`/owner/website/gallery/${id}`, { method: 'DELETE' });
}

export async function addWebsiteTestimonialApi(input: {
  author: string;
  role?: string;
  quote: string;
  rating?: number;
}) {
  return apiRequest('/owner/website/testimonials', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function deleteWebsiteTestimonialApi(id: string) {
  return apiRequest(`/owner/website/testimonials/${id}`, { method: 'DELETE' });
}

export async function createWebsiteSectionApi(input: {
  type: string;
  title?: string;
  content?: Record<string, unknown>;
  sortOrder?: number;
  isEnabled?: boolean;
}) {
  return apiRequest('/owner/website/sections', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateWebsiteSectionApi(
  id: string,
  input: {
    type?: string;
    title?: string | null;
    content?: Record<string, unknown>;
    sortOrder?: number;
    isEnabled?: boolean;
  },
) {
  return apiRequest(`/owner/website/sections/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteWebsiteSectionApi(id: string) {
  return apiRequest(`/owner/website/sections/${id}`, { method: 'DELETE' });
}

export async function reorderWebsiteSectionsApi(sectionIds: string[]) {
  return apiRequest('/owner/website/sections/reorder', {
    method: 'POST',
    body: JSON.stringify({ sectionIds }),
  });
}

export async function uploadWebsiteMediaApi(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<{ imageUrl: string }> {
  const formData = new FormData();
  formData.append('file', file);
  return uploadFormDataWithProgress<{ imageUrl: string }>(
    '/owner/website/media',
    'POST',
    formData,
    onProgress,
  );
}

export async function uploadWebsiteFaviconApi(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<{ faviconUrl: string; mime: string; sizeBytes: number }> {
  const formData = new FormData();
  formData.append('file', file);
  return uploadFormDataWithProgress<{ faviconUrl: string; mime: string; sizeBytes: number }>(
    '/owner/website/favicon',
    'POST',
    formData,
    onProgress,
  );
}

export async function addCustomDomainApi(input: AddCustomDomainInput) {
  return apiRequest('/owner/domains', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function verifyCustomDomainApi(domainId: string) {
  return apiRequest(`/owner/domains/${domainId}/verify`, { method: 'POST' });
}

export async function setPrimaryCustomDomainApi(domainId: string) {
  return apiRequest(`/owner/domains/${domainId}/primary`, { method: 'POST' });
}

export async function removeCustomDomainApi(domainId: string) {
  return apiRequest(`/owner/domains/${domainId}`, { method: 'DELETE' });
}

export async function fetchOwnerSubscriptionReportsApi(
  month: string,
): Promise<OwnerSubscriptionReportsDto> {
  return apiRequest<OwnerSubscriptionReportsDto>(
    `/owner/subscription-reports?month=${encodeURIComponent(month)}`,
  );
}

export async function ownerChangePlanApi(input: {
  planId: string;
  billingCycle: 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
}) {
  return apiRequest('/owner/subscription/change-plan', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchPublicTenantSiteApi(params: {
  slug?: string;
  preview?: boolean;
}): Promise<PublicTenantSiteDto> {
  const qs = new URLSearchParams();
  if (params.slug) qs.set('slug', params.slug);
  if (params.preview) qs.set('preview', 'true');
  const q = qs.toString();
  return apiRequest<PublicTenantSiteDto>(`/public/site${q ? `?${q}` : ''}`);
}

export async function fetchPublicSaasHomeApi(): Promise<PublicSaasHomeDto> {
  return apiRequest<PublicSaasHomeDto>('/public/saas/home');
}

export async function fetchPublicDirectoryApi(params: {
  search?: string;
  city?: string;
}): Promise<{ libraries: PublicDirectoryLibraryDto[] }> {
  const qs = new URLSearchParams();
  if (params.search) qs.set('search', params.search);
  if (params.city) qs.set('city', params.city);
  const q = qs.toString();
  return apiRequest<{ libraries: PublicDirectoryLibraryDto[] }>(
    `/public/directory${q ? `?${q}` : ''}`,
  );
}

export async function submitPublicEnquiryApi(
  input: CreateEnquiryInput,
): Promise<{ enquiry: AdminEnquiryDto & { referenceNumber?: string } }> {
  return apiRequest('/public/enquiries', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchAdminEnquiriesApi(params: {
  status?: LeadStatus | '';
  search?: string;
}): Promise<{ enquiries: AdminEnquiryDto[] }> {
  const qs = new URLSearchParams();
  if (params.status) qs.set('status', params.status);
  if (params.search) qs.set('search', params.search);
  const q = qs.toString();
  return apiRequest<{ enquiries: AdminEnquiryDto[] }>(
    `/admin/enquiries${q ? `?${q}` : ''}`,
  );
}

export async function updateAdminEnquiryApi(
  id: string,
  input: { status?: LeadStatus; followUpDate?: string | null },
) {
  return apiRequest(`/admin/enquiries/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function addAdminEnquiryNoteApi(id: string, note: string) {
  return apiRequest(`/admin/enquiries/${id}/notes`, {
    method: 'POST',
    body: JSON.stringify({ note }),
  });
}

export async function sendAdminEnquiryEmailApi(
  id: string,
  input: { subject: string; message: string },
): Promise<{ delivery: { logId: string; status: string; errorMessage: string | null } }> {
  return apiRequest<{ delivery: { logId: string; status: string; errorMessage: string | null } }>(
    `/admin/enquiries/${id}/email`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function fetchAdminCmsApi(): Promise<{
  pages: Array<{
    id: string;
    slug: string;
    title: string;
    pageType?: string;
    sortOrder?: number;
    isPublished: boolean;
    content: Record<string, unknown>;
  }>;
  posts: Array<{
    id: string;
    slug: string;
    title: string;
    excerpt: string | null;
    body: string;
    isPublished: boolean;
  }>;
}> {
  const [pagesRes, postsRes] = await Promise.all([
    apiRequest<{
      pages: Array<{
        id: string;
        slug: string;
        title: string;
        pageType?: string;
        sortOrder?: number;
        isPublished: boolean;
        content: Record<string, unknown>;
      }>;
    }>('/admin/cms/pages'),
    apiRequest<{
      posts: Array<{
        id: string;
        slug: string;
        title: string;
        excerpt: string | null;
        body: string;
        isPublished: boolean;
      }>;
    }>('/admin/cms/blog'),
  ]);
  return { pages: pagesRes.pages, posts: postsRes.posts };
}

export async function upsertAdminCmsPageApi(input: {
  slug: string;
  title: string;
  pageType?: string;
  sortOrder?: number;
  content: Record<string, unknown>;
  isPublished: boolean;
}) {
  return apiRequest('/admin/cms/pages', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function createAdminBlogPostApi(input: {
  slug: string;
  title: string;
  excerpt?: string;
  body: string;
  isPublished: boolean;
}) {
  return apiRequest('/admin/cms/blog', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateAdminBlogPostApi(
  id: string,
  input: {
    slug?: string;
    title?: string;
    excerpt?: string | null;
    body?: string;
    isPublished?: boolean;
  },
) {
  return apiRequest(`/admin/cms/blog/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function fetchAdminRevenueAnalyticsApi(): Promise<AdminRevenueAnalyticsDto> {
  return apiRequest<AdminRevenueAnalyticsDto>('/admin/analytics/revenue');
}
