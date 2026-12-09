import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { hashPassword } from '../modules/auth/password.js';
import { signAccessToken } from '../modules/auth/tokens.js';
import type { EmailTransport } from '../modules/email/email.service.js';
import type { DnsResolver } from '../modules/website/website.service.js';
import { LocalTenantFileStorage } from '../utils/uploads.js';

const TEST_UPLOAD_DIR = path.join(os.tmpdir(), 'librarypilot-growth-test-uploads');

const testEnv = loadEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  MAIN_SAAS_DOMAIN: 'library.masterdesk.in',
  TRUST_PROXY_HOPS: '1',
  JWT_ACCESS_SECRET: 'test-jwt-secret-with-at-least-32-characters-12345',
  UPLOAD_DIR: TEST_UPLOAD_DIR,
});

function createInMemoryGrowthPrisma() {
  const tenants = new Map<string, any>();
  const users = new Map<string, any>();
  const sessions = new Map<string, any>();
  const librarySettings = new Map<string, any>();
  const tenantDomains = new Map<string, any>();
  const customDomains = new Map<string, any>();
  const websiteSettings = new Map<string, any>();
  const websitePages = new Map<string, any>();
  const websiteSections = new Map<string, any>();
  const websiteSliders = new Map<string, any>();
  const websiteOffers = new Map<string, any>();
  const websiteFaqs = new Map<string, any>();
  const websiteGallery = new Map<string, any>();
  const websiteTestimonials = new Map<string, any>();
  const websiteAnnouncements = new Map<string, any>();
  const floors = new Map<string, any>();
  const seats = new Map<string, any>();
  const shifts = new Map<string, any>();
  const bookings = new Map<string, any>();
  const feeStructures = new Map<string, any>();
  const payments = new Map<string, any>();
  const expenses = new Map<string, any>();
  const invoices = new Map<string, any>();
  const attendance = new Map<string, any>();
  const plans = new Map<string, any>();
  const subscriptions = new Map<string, any>();
  const cmsPages = new Map<string, any>();
  const blogPosts = new Map<string, any>();
  const enquiries = new Map<string, any>();
  const enquiryNotes = new Map<string, any>();
  const notifications = new Map<string, any>();
  const emailLogs = new Map<string, any>();
  const auditLogs: any[] = [];

  const tx = {
    $executeRaw: async () => 1,
    $executeRawUnsafe: async () => 0,
    tenant: {
      findUnique: async ({ where }: any) => tenants.get(where.id) ?? null,
      findFirst: async ({ where }: any) =>
        [...tenants.values()].find(
          (t) => !where.subdomainSlug || t.subdomainSlug === where.subdomainSlug,
        ) ?? null,
      findMany: async ({ where }: any = {}) =>
        [...tenants.values()]
          .filter((t) => !where?.status || t.status === where.status)
          .map((t) => ({
            ...t,
            librarySetting:
              [...librarySettings.values()].find((s) => s.tenantId === t.id) ?? null,
            websiteSetting:
              [...websiteSettings.values()].find((s) => s.tenantId === t.id) ?? null,
            tenantDomains: [...tenantDomains.values()].filter((d) => d.tenantId === t.id),
            customDomains: [...customDomains.values()].filter((d) => d.tenantId === t.id),
            seats: [...seats.values()].filter((s) => s.tenantId === t.id && s.status === 'ACTIVE'),
          })),
      update: async ({ where, data }: any) => {
        const updated = { ...tenants.get(where.id), ...data };
        tenants.set(where.id, updated);
        return updated;
      },
    },
    user: {
      findUnique: async ({ where, include }: any) => {
        const u = where.id
          ? users.get(where.id)
          : [...users.values()].find((item) => item.email === where.email);
        if (!u) return null;
        return {
          ...u,
          ...(include?.tenant ? { tenant: u.tenantId ? tenants.get(u.tenantId) : null } : {}),
        };
      },
      findMany: async ({ where }: any) =>
        [...users.values()].filter(
          (u) => (!where?.role || u.role === where.role) && (where?.isActive === undefined || u.isActive === where.isActive),
        ),
      update: async ({ where, data }: any) => {
        const updated = { ...users.get(where.id), ...data };
        users.set(where.id, updated);
        return updated;
      },
    },
    authSession: {
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), revokedAt: null, replacedById: null, ...data };
        sessions.set(record.id, record);
        return record;
      },
      findUnique: async ({ where, include }: any) => {
        const s = sessions.get(where.id);
        if (!s) return null;
        if (!include?.user) return s;
        const user = users.get(s.userId);
        return {
          ...s,
          user: { ...user, tenant: user.tenantId ? tenants.get(user.tenantId) : null },
        };
      },
    },
    librarySetting: {
      findFirst: async ({ where }: any) =>
        [...librarySettings.values()].find((s) => s.tenantId === where.tenantId) ?? null,
      update: async ({ where, data }: any) => {
        const cur = [...librarySettings.values()].find((s) => s.tenantId === where.tenantId);
        const updated = { ...cur, ...data };
        librarySettings.set(updated.id, updated);
        return updated;
      },
    },
    tenantDomain: {
      findMany: async ({ where }: any) =>
        [...tenantDomains.values()].filter((d) => d.tenantId === where.tenantId),
    },
    customDomain: {
      findFirst: async ({ where }: any) =>
        [...customDomains.values()].find(
          (d) =>
            (!where.id || d.id === where.id) &&
            (!where.tenantId || d.tenantId === where.tenantId) &&
            (!where.hostname || d.hostname === where.hostname),
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...customDomains.values()].filter((d) => d.tenantId === where.tenantId),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        customDomains.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...customDomains.get(where.id), ...data, updatedAt: new Date() };
        customDomains.set(where.id, updated);
        return updated;
      },
      updateMany: async ({ where, data }: any) => {
        for (const [id, d] of customDomains.entries()) {
          if (d.tenantId === where.tenantId) customDomains.set(id, { ...d, ...data });
        }
        return { count: 1 };
      },
      delete: async ({ where }: any) => {
        customDomains.delete(where.id);
      },
    },
    websiteSetting: {
      findFirst: async ({ where }: any) =>
        [...websiteSettings.values()].find((s) => s.tenantId === where.tenantId) ?? null,
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        websiteSettings.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const cur = [...websiteSettings.values()].find((s) => s.tenantId === where.tenantId);
        const updated = { ...cur, ...data, updatedAt: new Date() };
        websiteSettings.set(updated.id, updated);
        return updated;
      },
    },
    websitePage: {
      findFirst: async ({ where }: any) =>
        [...websitePages.values()].find((p) => p.tenantId === where.tenantId) ?? null,
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), ...data };
        websitePages.set(record.id, record);
        return record;
      },
    },
    websiteSection: {
      findMany: async ({ where }: any) =>
        [...websiteSections.values()].filter(
          (s) => s.tenantId === where.tenantId && (where.isEnabled === undefined || s.isEnabled === where.isEnabled),
        ),
    },
    websiteSlider: {
      findFirst: async ({ where }: any) =>
        [...websiteSliders.values()].find(
          (s) => s.tenantId === where.tenantId && s.id === where.id,
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...websiteSliders.values()]
          .filter(
            (s) =>
              s.tenantId === where.tenantId &&
              (where.isActive === undefined || s.isActive === where.isActive),
          )
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        websiteSliders.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...websiteSliders.get(where.id), ...data, updatedAt: new Date() };
        websiteSliders.set(where.id, updated);
        return updated;
      },
      delete: async ({ where }: any) => {
        websiteSliders.delete(where.id);
      },
    },
    websiteOffer: {
      findMany: async ({ where }: any) =>
        [...websiteOffers.values()].filter(
          (o) => o.tenantId === where.tenantId && (where.isActive === undefined || o.isActive === where.isActive),
        ),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        websiteOffers.set(record.id, record);
        return record;
      },
    },
    websiteFaq: {
      findMany: async ({ where }: any) =>
        [...websiteFaqs.values()].filter((f) => f.tenantId === where.tenantId),
    },
    websiteGalleryItem: {
      findFirst: async ({ where }: any) =>
        [...websiteGallery.values()].find(
          (g) => g.tenantId === where.tenantId && g.id === where.id,
        ) ?? null,
      findMany: async ({ where }: any) =>
        [...websiteGallery.values()]
          .filter((g) => g.tenantId === where.tenantId)
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), ...data };
        websiteGallery.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...websiteGallery.get(where.id), ...data };
        websiteGallery.set(where.id, updated);
        return updated;
      },
      delete: async ({ where }: any) => {
        websiteGallery.delete(where.id);
      },
    },
    websiteTestimonial: {
      findMany: async ({ where }: any) =>
        [...websiteTestimonials.values()].filter((t) => t.tenantId === where.tenantId),
    },
    websiteAnnouncement: {
      findMany: async ({ where }: any) =>
        [...websiteAnnouncements.values()].filter(
          (a) => a.tenantId === where.tenantId && (where.isActive === undefined || a.isActive === where.isActive),
        ),
      findFirst: async ({ where }: any) =>
        [...websiteAnnouncements.values()].find((a) => a.id === where.id && a.tenantId === where.tenantId) ?? null,
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), ...data };
        websiteAnnouncements.set(record.id, record);
        return record;
      },
      delete: async ({ where }: any) => websiteAnnouncements.delete(where.id),
    },
    feeStructure: {
      findMany: async ({ where }: any) =>
        [...feeStructures.values()]
          .filter((f) => f.tenantId === where.tenantId)
          .map((f) => ({ ...f, shift: null })),
    },
    floor: {
      findMany: async ({ where }: any) =>
        [...floors.values()].filter((f) => f.tenantId === where.tenantId),
    },
    seat: {
      findMany: async ({ where }: any) =>
        [...seats.values()].filter(
          (s) => s.tenantId === where.tenantId && (!where.status || s.status === where.status),
        ),
    },
    shift: {
      findMany: async ({ where }: any) =>
        [...shifts.values()].filter((s) => s.tenantId === where.tenantId),
    },
    booking: {
      findMany: async ({ where }: any) =>
        [...bookings.values()].filter(
          (b) => b.tenantId === where.tenantId && (!where.status?.in || where.status.in.includes(b.status)),
        ),
    },
    payment: {
      findMany: async ({ where }: any) =>
        [...payments.values()].filter((p) => p.tenantId === where.tenantId),
    },
    expense: {
      findMany: async ({ where }: any) =>
        [...expenses.values()].filter((e) => e.tenantId === where.tenantId),
    },
    invoice: {
      findMany: async ({ where }: any) =>
        [...invoices.values()].filter((i) => i.tenantId === where.tenantId),
    },
    attendance: {
      findMany: async ({ where }: any) =>
        [...attendance.values()].filter((a) => a.tenantId === where.tenantId),
    },
    subscriptionPlan: {
      findUnique: async ({ where }: any) => plans.get(where.id) ?? null,
      findMany: async ({ where }: any = {}) =>
        [...plans.values()].filter((p) => where?.isActive === undefined || p.isActive === where.isActive),
    },
    subscription: {
      findFirst: async ({ where }: any) => {
        const sub = [...subscriptions.values()].find((s) => s.tenantId === where.tenantId);
        return sub ? { ...sub, plan: plans.get(sub.planId) } : null;
      },
      findMany: async () =>
        [...subscriptions.values()].map((s) => ({
          ...s,
          plan: plans.get(s.planId),
          tenant: tenants.get(s.tenantId),
        })),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        subscriptions.set(record.id, record);
        return { ...record, plan: plans.get(record.planId) };
      },
      update: async ({ where, data }: any) => {
        const updated = { ...subscriptions.get(where.id), ...data, updatedAt: new Date() };
        subscriptions.set(where.id, updated);
        return { ...updated, plan: plans.get(updated.planId) };
      },
    },
    saasCmsPage: {
      findUnique: async ({ where }: any) =>
        [...cmsPages.values()].find((p) => p.slug === where.slug) ?? null,
      findMany: async ({ where }: any = {}) =>
        [...cmsPages.values()].filter((p) => where?.isPublished === undefined || p.isPublished === where.isPublished),
      upsert: async ({ where, update, create }: any) => {
        const existing = [...cmsPages.values()].find((p) => p.slug === where.slug);
        if (existing) {
          const next = { ...existing, ...update };
          cmsPages.set(existing.id, next);
          return next;
        }
        const record = { id: randomUUID(), ...create };
        cmsPages.set(record.id, record);
        return record;
      },
    },
    saasBlogPost: {
      findUnique: async ({ where }: any) =>
        [...blogPosts.values()].find((p) => p.slug === where.slug || p.id === where.id) ?? null,
      findMany: async ({ where }: any = {}) =>
        [...blogPosts.values()].filter((p) => where?.isPublished === undefined || p.isPublished === where.isPublished),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), ...data };
        blogPosts.set(record.id, record);
        return record;
      },
    },
    enquiry: {
      findUnique: async ({ where }: any) => enquiries.get(where.id) ?? null,
      findFirst: async ({ where }: any) =>
        [...enquiries.values()].find(
          (e) =>
            (!where?.email || e.email === where.email) &&
            (!where?.createdAt?.gte || e.createdAt >= where.createdAt.gte),
        ) ?? null,
      findMany: async () =>
        [...enquiries.values()].map((e) => ({
          ...e,
          notes: [...enquiryNotes.values()].filter((n) => n.enquiryId === e.id),
        })),
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        enquiries.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...enquiries.get(where.id), ...data };
        enquiries.set(where.id, updated);
        return updated;
      },
    },
    enquiryNote: {
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), author: null, ...data };
        enquiryNotes.set(record.id, record);
        return record;
      },
    },
    notification: {
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), isRead: false, createdAt: new Date(), ...data };
        notifications.set(record.id, record);
        return record;
      },
    },
    emailLog: {
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), ...data };
        emailLogs.set(record.id, record);
        return record;
      },
      update: async ({ where, data }: any) => {
        const updated = { ...emailLogs.get(where.id), ...data };
        emailLogs.set(where.id, updated);
        return updated;
      },
    },
    auditLog: {
      create: async ({ data }: any) => {
        const record = { id: randomUUID(), createdAt: new Date(), ...data };
        auditLogs.push(record);
        return record;
      },
    },
  };

  const prisma = {
    $transaction: async <T>(cb: (clientTx: typeof tx) => Promise<T>) => cb(tx),
  } as unknown as PrismaClient;

  return {
    prisma,
    tenants,
    users,
    sessions,
    librarySettings,
    customDomains,
    seats,
    shifts,
    bookings,
    plans,
    subscriptions,
    notifications,
    enquiries,
  };
}

describe('Phases 11-14 Websites, Custom Domains, CMS, Directory, Leads & Revenue', () => {
  let db: ReturnType<typeof createInMemoryGrowthPrisma>;
  let dnsResolver: DnsResolver;
  let emailTransport: EmailTransport;
  let app: ReturnType<typeof createApp>;
  let ownerToken: string;
  let adminToken: string;
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const planStarter = randomUUID();
  const planGrowth = randomUUID();

  beforeEach(async () => {
    db = createInMemoryGrowthPrisma();
    dnsResolver = {
      resolveTxt: vi.fn(async () => []),
      resolveCname: vi.fn(async () => []),
    };
    emailTransport = {
      sendMail: vi.fn(async () => ({ messageId: 'lead-email-1' })),
    };

    app = createApp(
      testEnv,
      db.prisma,
      emailTransport,
      new LocalTenantFileStorage(TEST_UPLOAD_DIR),
      undefined,
      dnsResolver,
    );

    db.plans.set(planStarter, {
      id: planStarter,
      name: 'Starter',
      slug: 'starter',
      description: 'Starter plan',
      monthlyPrice: 999,
      yearlyPrice: 9990,
      currency: 'INR',
      maxSeats: 60,
      maxFloors: 1,
      customDomain: false,
      whatsappApi: false,
      features: [],
      isActive: true,
    });
    db.plans.set(planGrowth, {
      id: planGrowth,
      name: 'Growth',
      slug: 'growth',
      description: 'Growth plan',
      monthlyPrice: 1999,
      yearlyPrice: 19990,
      currency: 'INR',
      maxSeats: 250,
      maxFloors: 4,
      customDomain: true,
      whatsappApi: true,
      features: [],
      isActive: true,
    });

    db.tenants.set(tenantA, {
      id: tenantA,
      name: 'Apex Study Library',
      subdomainSlug: 'apex',
      city: 'Jaipur',
      country: 'India',
      status: 'ACTIVE',
      registrationDate: new Date(),
    });
    db.tenants.set(tenantB, {
      id: tenantB,
      name: 'Private Study Hall',
      subdomainSlug: 'privatehall',
      city: 'Delhi',
      country: 'India',
      status: 'ACTIVE',
      registrationDate: new Date(),
    });

    db.librarySettings.set('ls-a', {
      id: 'ls-a',
      tenantId: tenantA,
      libraryDisplayName: 'Apex Study Library',
      directoryListed: true,
      adminDirectoryAllow: true,
      currency: 'INR',
    });
    db.librarySettings.set('ls-b', {
      id: 'ls-b',
      tenantId: tenantB,
      libraryDisplayName: 'Private Study Hall',
      directoryListed: false,
      adminDirectoryAllow: true,
      currency: 'INR',
    });

    const shiftId = randomUUID();
    db.shifts.set(shiftId, {
      id: shiftId,
      tenantId: tenantA,
      name: 'Morning',
      shortLabel: 'M',
      startTime: '06:00',
      endTime: '12:00',
      isActive: true,
    });
    db.seats.set('seat-1', { id: 'seat-1', tenantId: tenantA, seatNumber: 1, status: 'ACTIVE' });
    db.seats.set('seat-2', { id: 'seat-2', tenantId: tenantA, seatNumber: 2, status: 'ACTIVE' });
    db.bookings.set('bk-1', { id: 'bk-1', tenantId: tenantA, seatId: 'seat-1', shiftId, status: 'BOOKED' });

    const ownerId = randomUUID();
    const adminId = randomUUID();
    db.users.set(ownerId, {
      id: ownerId,
      tenantId: tenantA,
      name: 'Owner',
      email: 'owner@apex.com',
      passwordHash: await hashPassword('OwnerPass123!'),
      role: 'LIBRARY_OWNER',
      isActive: true,
    });
    db.users.set(adminId, {
      id: adminId,
      tenantId: null,
      name: 'Supreme Admin',
      email: 'supreme@librarypilot.in',
      passwordHash: await hashPassword('AdminPass123!'),
      role: 'SUPREME_ADMIN',
      isActive: true,
    });

    const ownerSid = randomUUID();
    db.sessions.set(ownerSid, {
      id: ownerSid,
      userId: ownerId,
      tokenFamily: randomUUID(),
      refreshTokenHash: ownerSid,
      expiresAt: new Date(Date.now() + 86_400_000),
      revokedAt: null,
      replacedById: null,
    });
    ownerToken = await signAccessToken(
      { sub: ownerId, role: 'LIBRARY_OWNER', tenantId: tenantA, sid: ownerSid },
      testEnv,
    );

    const adminSid = randomUUID();
    db.sessions.set(adminSid, {
      id: adminSid,
      userId: adminId,
      tokenFamily: randomUUID(),
      refreshTokenHash: adminSid,
      expiresAt: new Date(Date.now() + 86_400_000),
      revokedAt: null,
      replacedById: null,
    });
    adminToken = await signAccessToken(
      { sub: adminId, role: 'SUPREME_ADMIN', tenantId: null, sid: adminSid },
      testEnv,
    );
  });

  it('Phase 11: publishes tenant website with non-expired offers, live seats, and DNS custom domain verification', async () => {
    await request(app)
      .patch('/api/v1/owner/website/settings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        templateKey: 'modern',
        tagline: 'Quiet Study Sanctuary',
        facilities: ['AC Hall', 'WiFi'],
        isPublished: true,
      });

    // Active offer & expired offer
    await request(app)
      .post('/api/v1/owner/website/offers')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'Early Bird 15% Off', badgeText: 'NEW' });
    await request(app)
      .post('/api/v1/owner/website/offers')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'Expired Deal', expiresAt: '2020-01-01T00:00:00.000Z' });
    await request(app)
      .post('/api/v1/owner/website/announcements')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'UPSC Batch Admissions Open', body: 'Extended night hours active.', badgeText: 'NOTICE' });

    // Add custom domain
    const addDom = await request(app)
      .post('/api/v1/owner/domains')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ hostname: 'study.apexlibrary.in' });
    expect(addDom.status).toBe(201);
    const domainId = addDom.body.domain.id as string;
    const token = addDom.body.domain.verificationToken as string;

    // Unverified custom domain host is blocked 403
    const unverifiedHostRes = await request(app)
      .get('/api/v1/public/site')
      .set('Host', 'study.apexlibrary.in');
    expect(unverifiedHostRes.status).toBe(403);

    // DNS verifies TXT + CNAME -> VERIFIED
    vi.mocked(dnsResolver.resolveTxt).mockResolvedValueOnce([[token]]);
    vi.mocked(dnsResolver.resolveCname).mockResolvedValueOnce(['library.masterdesk.in']);

    const verifyRes = await request(app)
      .post(`/api/v1/owner/domains/${domainId}/verify`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.domain.verificationStatus).toBe('VERIFIED');

    // Verified custom domain & subdomain serve site with 1/2 seats available and only non-expired offer
    const publicRes = await request(app)
      .get('/api/v1/public/site')
      .set('Host', 'study.apexlibrary.in');
    expect(publicRes.status).toBe(200);
    expect(publicRes.body.offers).toHaveLength(1);
    expect(publicRes.body.offers[0].title).toBe('Early Bird 15% Off');
    expect(publicRes.body.announcements).toHaveLength(1);
    expect(publicRes.body.stats.totalSeats).toBe(2);
    expect(publicRes.body.seatAvailability[0].availableSeats).toBe(1);
    expect(publicRes.body.seatAvailability[0].totalSeats).toBe(2);
  });

  it('Phases 12-14: manages SaaS CMS, opt-in public directory, leads lifecycle, and subscription analytics', async () => {
    // Phase 12: Admin publishes Home CMS & feature pages & blog
    const homeCmsRes = await request(app)
      .post('/api/v1/admin/cms/pages')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        slug: 'home',
        title: 'LibraryPilot Home',
        pageType: 'HOME_CONFIG',
        content: { hero: { headline: 'Custom Admin Headline' } },
        isPublished: true,
      });
    expect(homeCmsRes.status).toBe(200);
    await request(app)
      .post('/api/v1/admin/cms/pages')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        slug: 'features',
        title: 'Features',
        content: { summary: 'All library tools' },
        isPublished: true,
      });
    await request(app)
      .post('/api/v1/admin/cms/blog')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        slug: 'launch-guide',
        title: 'How to Launch a Study Library',
        body: 'Complete checklist for modern library owners.',
        isPublished: true,
      });

    const saasHome = await request(app).get('/api/v1/public/saas/home');
    expect(saasHome.status).toBe(200);
    expect(saasHome.body.homeContent.hero.headline).toBe('Custom Admin Headline');
    expect(saasHome.body.pages).toHaveLength(1);
    expect(saasHome.body.posts).toHaveLength(1);
    expect(saasHome.body.plans).toHaveLength(2);

    // Phase 13: Directory shows ONLY Apex (opt-in) and hides Private Study Hall
    const dirRes = await request(app).get('/api/v1/public/directory');
    expect(dirRes.status).toBe(200);
    expect(dirRes.body.libraries).toHaveLength(1);
    expect(dirRes.body.libraries[0].name).toBe('Apex Study Library');

    // Honeypot spam is rejected cleanly with 400 without polluting DB/notifications
    const spamRes = await request(app).post('/api/v1/public/enquiries').send({
      ownerName: 'Bot User',
      libraryName: 'Spam Library',
      mobile: '9999999999',
      email: 'spam@bot.invalid',
      city: 'Delhi',
      seatCount: 10,
      honeypot: 'http://spam.example.com',
    });
    expect(spamRes.status).toBe(400);
    expect(db.enquiries.size).toBe(0);

    // Book a Demo enquiry -> generates referenceNumber, notifies Supreme Admin & emails alert
    const enqRes = await request(app).post('/api/v1/public/enquiries').send({
      ownerName: 'Vikram Singh',
      libraryName: 'Vikram Reading Hub',
      mobile: '9876500000',
      email: 'vikram@readinghub.in',
      state: 'Rajasthan',
      city: 'Kota',
      seatCount: 120,
    });
    expect(enqRes.status).toBe(201);
    expect(enqRes.body.enquiry.referenceNumber).toMatch(/^ENQ-/);
    expect(enqRes.body.enquiry.state).toBe('Rajasthan');
    const enquiryId = enqRes.body.enquiry.id as string;
    expect(db.notifications.size).toBe(1);

    // Rapid duplicate submission from same email is blocked (429)
    const dupEnqRes = await request(app).post('/api/v1/public/enquiries').send({
      ownerName: 'Vikram Singh',
      libraryName: 'Vikram Reading Hub',
      mobile: '9876500000',
      email: 'vikram@readinghub.in',
      city: 'Kota',
      seatCount: 120,
    });
    expect(dupEnqRes.status).toBe(429);

    await request(app)
      .patch(`/api/v1/admin/enquiries/${enquiryId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'DEMO_SCHEDULED' });

    const emailRes = await request(app)
      .post(`/api/v1/admin/enquiries/${enquiryId}/email`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ subject: 'Demo Confirmed', message: 'See you tomorrow at 4 PM.' });
    expect(emailRes.status).toBe(200);
    expect(emailRes.body.delivery.status).toBe('SENT');

    // Phase 14: Subscription upgrade + SaaS MRR & Owner Reports
    const changePlan = await request(app)
      .post('/api/v1/owner/subscription/change-plan')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ planId: planGrowth, billingCycle: 'MONTHLY' });
    expect(changePlan.status).toBe(200);

    const revRes = await request(app)
      .get('/api/v1/admin/analytics/revenue')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(revRes.status).toBe(200);
    expect(revRes.body.kpis.mrr).toBe(1999);
    expect(revRes.body.kpis.openLeads).toBe(1);

    const ownerReports = await request(app)
      .get('/api/v1/owner/subscription-reports')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(ownerReports.status).toBe(200);
    expect(ownerReports.body.subscription.planName).toBe('Growth');
    expect(ownerReports.body.usage.seatsUsed).toBe(2);
  });

  it('Website Media Upload: directly uploads, replaces, and reorders Hero Sliders and Gallery photos', async () => {
    const validPng = Buffer.from(
      '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de',
      'hex',
    );
    const validJpg = Buffer.from('ffd8ffe000104a46494600010101006000600000', 'hex');

    await request(app)
      .patch('/api/v1/owner/website/settings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ templateKey: 'modern', isPublished: true });

    // Reject invalid binary disguised as image
    const badMedia = await request(app)
      .post('/api/v1/owner/website/media')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('not-an-image'), 'fake.png');
    expect(badMedia.status).toBe(400);

    // Upload two slider images directly
    const media1 = await request(app)
      .post('/api/v1/owner/website/media')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', validPng, 'slide1.png');
    expect(media1.status).toBe(201);
    expect(media1.body.imageUrl).toContain(`/api/v1/uploads/tenants/${tenantA}/gallery/`);

    const media2 = await request(app)
      .post('/api/v1/owner/website/media')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', validJpg, 'slide2.jpg');
    expect(media2.status).toBe(201);

    const badSliderUrl = await request(app)
      .post('/api/v1/owner/website/sliders')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'Broken Slider URL',
        ctaLabel: 'Contact',
        ctaUrl: '{slides[2].link}',
        imageUrl: media1.body.imageUrl,
      });
    expect(badSliderUrl.status).toBe(400);

    const sl1 = await request(app)
      .post('/api/v1/owner/website/sliders')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'First Slide',
        subtitle: 'AC Hall',
        ctaLabel: 'Join Now',
        ctaUrl: '#plans',
        imageUrl: media1.body.imageUrl,
      });
    const sl2 = await request(app)
      .post('/api/v1/owner/website/sliders')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'Second Slide',
        imageUrl: media2.body.imageUrl,
      });
    expect(sl1.status).toBe(201);
    expect(sl2.status).toBe(201);

    // Replace first slider image & CTA label and reorder (Second before First)
    const slUpdate = await request(app)
      .patch(`/api/v1/owner/website/sliders/${sl1.body.slider.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ imageUrl: media2.body.imageUrl, ctaLabel: 'Reserve Seat' });
    expect(slUpdate.status).toBe(200);
    expect(slUpdate.body.slider.ctaLabel).toBe('Reserve Seat');

    const slReorder = await request(app)
      .post('/api/v1/owner/website/sliders/reorder')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ sliderIds: [sl2.body.slider.id, sl1.body.slider.id] });
    expect(slReorder.status).toBe(200);
    expect(slReorder.body.sliders[0].title).toBe('Second Slide');

    // Upload Gallery photos, replace first photo with JPEG, and reorder
    const g1 = await request(app)
      .post('/api/v1/owner/website/gallery')
      .set('Authorization', `Bearer ${ownerToken}`)
      .field('title', 'Reading Hall')
      .attach('file', validPng, 'hall.png');
    const g2 = await request(app)
      .post('/api/v1/owner/website/gallery')
      .set('Authorization', `Bearer ${ownerToken}`)
      .field('title', 'Cabin Desk')
      .attach('file', validPng, 'desk.png');
    expect(g1.status).toBe(201);
    expect(g2.status).toBe(201);

    const gReplace = await request(app)
      .patch(`/api/v1/owner/website/gallery/${g1.body.item.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .field('title', 'Quiet Reading Hall')
      .attach('file', validJpg, 'hall-new.jpg');
    expect(gReplace.status).toBe(200);
    expect(gReplace.body.item.title).toBe('Quiet Reading Hall');
    expect(gReplace.body.item.imageUrl).toMatch(/\.jpg$/);

    const gReorder = await request(app)
      .post('/api/v1/owner/website/gallery/reorder')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ galleryIds: [g2.body.item.id, g1.body.item.id] });
    expect(gReorder.status).toBe(200);
    expect(gReorder.body.gallery[0].title).toBe('Cabin Desk');

    // Public website reflects reordered sliders & gallery
    const publicSite = await request(app)
      .get('/api/v1/public/site')
      .set('Host', 'apex.library.masterdesk.in');
    expect(publicSite.status).toBe(200);
    expect(publicSite.body.sliders[0].title).toBe('Second Slide');
    expect(publicSite.body.gallery[0].title).toBe('Cabin Desk');
  });

  it('Website Favicon: uploads ICO/PNG favicons with 2MB & magic-byte checks, isolates tenants, and exposes on public site', async () => {
    const validIco = Buffer.from([0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x10, 0x10, 0x00, 0x00]);
    const validPng = Buffer.from(
      '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de',
      'hex',
    );

    // Reject disguised non-image favicon
    const badFavicon = await request(app)
      .post('/api/v1/owner/website/favicon')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('<script>alert(1)</script>'), 'bad.ico');
    expect(badFavicon.status).toBe(400);

    // Reject > 2MB file
    const oversized = Buffer.alloc(2 * 1024 * 1024 + 64, 0x00);
    const bigRes = await request(app)
      .post('/api/v1/owner/website/favicon')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', oversized, 'huge.ico');
    expect(bigRes.status).toBeGreaterThanOrEqual(400);

    // Upload valid ICO favicon and save website settings
    const icoUpload = await request(app)
      .post('/api/v1/owner/website/favicon')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', validIco, 'favicon.ico');
    expect(icoUpload.status).toBe(201);
    expect(icoUpload.body.faviconUrl).toMatch(
      new RegExp(`^/api/v1/uploads/tenants/${tenantA}/favicon/.+\\.ico$`),
    );

    const saveFav = await request(app)
      .patch('/api/v1/owner/website/settings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        templateKey: 'modern',
        faviconUrl: icoUpload.body.faviconUrl,
        isPublished: true,
      });
    expect(saveFav.status).toBe(200);
    expect(saveFav.body.setting.faviconUrl).toBe(icoUpload.body.faviconUrl);

    // Serve uploaded favicon file cleanly
    const served = await request(app).get(icoUpload.body.faviconUrl);
    expect(served.status).toBe(200);
    expect(served.headers['x-content-type-options']).toBe('nosniff');

    // Replace with PNG and verify public website (subdomain + preview) returns updated faviconUrl
    const pngUpload = await request(app)
      .post('/api/v1/owner/website/favicon')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', validPng, 'favicon.png');
    expect(pngUpload.status).toBe(201);

    await request(app)
      .patch('/api/v1/owner/website/settings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ templateKey: 'modern', faviconUrl: pngUpload.body.faviconUrl, isPublished: true });

    const pubSite = await request(app)
      .get('/api/v1/public/site')
      .set('Host', 'apex.library.masterdesk.in');
    expect(pubSite.status).toBe(200);
    expect(pubSite.body.website.faviconUrl).toBe(pngUpload.body.faviconUrl);
    // Website logo remains independent
    expect(pubSite.body.library.logoUrl).toBeNull();

    // Remove favicon restores null
    const cleared = await request(app)
      .patch('/api/v1/owner/website/settings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ templateKey: 'modern', faviconUrl: null, isPublished: true });
    expect(cleared.status).toBe(200);
    expect(cleared.body.setting.faviconUrl).toBeNull();
  });
});
