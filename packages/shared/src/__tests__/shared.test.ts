import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WHATSAPP_FEE_TEMPLATE,
  classifyHost,
  customDomainSchema,
  isReservedSubdomainSlug,
  isValidSliderCtaUrl,
  renderWhatsappMessageTemplate,
  subdomainSlugSchema,
  validateWhatsappMessageTemplate,
  websiteSliderSchema,
} from '../index.js';

describe('subdomainSlugSchema', () => {
  it('accepts valid tenant slugs', () => {
    expect(subdomainSlugSchema.parse('apex')).toBe('apex');
    expect(subdomainSlugSchema.parse('Bright-Study-1')).toBe('bright-study-1');
  });

  it('rejects reserved platform slugs', () => {
    expect(isReservedSubdomainSlug('admin')).toBe(true);
    expect(() => subdomainSlugSchema.parse('admin')).toThrow();
    expect(() => subdomainSlugSchema.parse('www')).toThrow();
    expect(() => subdomainSlugSchema.parse('api')).toThrow();
  });

  it('rejects consecutive hyphens or invalid characters', () => {
    expect(() => subdomainSlugSchema.parse('ap--ex')).toThrow();
    expect(() => subdomainSlugSchema.parse('-apex')).toThrow();
    expect(() => subdomainSlugSchema.parse('ab')).toThrow();
  });
});

describe('customDomainSchema', () => {
  it('accepts valid external custom domains', () => {
    expect(customDomainSchema.parse('www.apexlibrary.com')).toBe('www.apexlibrary.com');
  });

  it('rejects platform subdomains', () => {
    expect(() => customDomainSchema.parse('apex.library.masterdesk.in')).toThrow();
  });
});

describe('classifyHost', () => {
  it('classifies main SaaS domain and www variant', () => {
    expect(classifyHost('library.masterdesk.in')).toEqual({
      kind: 'SAAS_MAIN',
      host: 'library.masterdesk.in',
      slug: null,
    });
    expect(classifyHost('www.library.masterdesk.in:443')).toEqual({
      kind: 'SAAS_MAIN',
      host: 'www.library.masterdesk.in',
      slug: null,
    });
  });

  it('classifies tenant wildcard subdomains', () => {
    expect(classifyHost('apex.library.masterdesk.in')).toEqual({
      kind: 'TENANT_SUBDOMAIN',
      host: 'apex.library.masterdesk.in',
      slug: 'apex',
    });
    expect(classifyHost('bright.localhost:5173')).toEqual({
      kind: 'TENANT_SUBDOMAIN',
      host: 'bright.localhost',
      slug: 'bright',
    });
  });

  it('classifies custom domains and localhost', () => {
    expect(classifyHost('www.apexlibrary.com')).toEqual({
      kind: 'CUSTOM_DOMAIN',
      host: 'www.apexlibrary.com',
      slug: null,
    });
    expect(classifyHost('localhost:4000')).toEqual({
      kind: 'LOCAL_DEV',
      host: 'localhost',
      slug: null,
    });
    expect(classifyHost('100.53.134.35:5173')).toEqual({
      kind: 'LOCAL_DEV',
      host: '100.53.134.35',
      slug: null,
    });
  });
});

describe('websiteSliderSchema & isValidSliderCtaUrl', () => {
  it('accepts hash sections, internal paths, and full HTTP/HTTPS URLs', () => {
    expect(isValidSliderCtaUrl('#contact')).toBe(true);
    expect(isValidSliderCtaUrl('#fees')).toBe(true);
    expect(isValidSliderCtaUrl('#seats')).toBe(true);
    expect(isValidSliderCtaUrl('/site/test5')).toBe(true);
    expect(isValidSliderCtaUrl('https://google.com')).toBe(true);
    expect(isValidSliderCtaUrl('https://test5.library.masterdesk.in/#contact')).toBe(true);
    expect(
      websiteSliderSchema.parse({
        title: 'Contact Slide',
        imageUrl: '/uploads/t1/slide.jpg',
        ctaLabel: 'Contact Us Today',
        ctaUrl: 'https://test5.library.masterdesk.in/#contact',
      }).ctaUrl,
    ).toBe('https://test5.library.masterdesk.in/#contact');
  });

  it('rejects literal template expressions, encoded braces, and dangerous URL schemes', () => {
    expect(isValidSliderCtaUrl('{slides[2].link}')).toBe(false);
    expect(isValidSliderCtaUrl('%7Bslides[2].link%7D')).toBe(false);
    expect(isValidSliderCtaUrl('javascript:alert(1)')).toBe(false);
    expect(() =>
      websiteSliderSchema.parse({
        title: 'Broken Slide',
        imageUrl: '/uploads/t1/slide.jpg',
        ctaLabel: 'Broken Link',
        ctaUrl: '{slides[2].link}',
      }),
    ).toThrow();
  });
});

describe('validateWhatsappMessageTemplate & renderWhatsappMessageTemplate', () => {
  it('validates supported plain-text placeholders and rejects unsafe or unknown expressions', () => {
    expect(
      validateWhatsappMessageTemplate(
        'Hi {{student_name}}, seat {{seat_number}} due {{pending_amount}} on {{due_date}} at {{library_name}}. Call {{owner_phone}}.',
      ),
    ).toEqual({ valid: true });

    expect(validateWhatsappMessageTemplate('')).toEqual({ valid: true });
    expect(validateWhatsappMessageTemplate('Short')).toEqual(
      expect.objectContaining({ valid: false }),
    );
    expect(validateWhatsappMessageTemplate('<script>alert(1)</script>')).toEqual(
      expect.objectContaining({ valid: false }),
    );
    expect(validateWhatsappMessageTemplate('Hi ${student_name} please pay')).toEqual(
      expect.objectContaining({ valid: false }),
    );
    expect(validateWhatsappMessageTemplate('Hi {{unknown_var}} please pay')).toEqual(
      expect.objectContaining({ valid: false }),
    );
    expect(validateWhatsappMessageTemplate('Hi {student_name} please pay')).toEqual(
      expect.objectContaining({ valid: false }),
    );
  });

  it('replaces all 6 dynamic placeholders and falls back to default template when empty', () => {
    const renderedDefault = renderWhatsappMessageTemplate(null, {
      studentName: 'Aarav',
      libraryName: 'Apex Library',
      pendingAmount: 'INR 1,200',
      dueDate: '2026-12-20T00:00:00.000Z',
      seatNumber: 'Seat #7',
      ownerPhone: '+91 9999999999',
    });
    expect(renderedDefault).toContain('Aarav');
    expect(renderedDefault).toContain('Apex Library');
    expect(renderedDefault).toContain('Seat #7');
    expect(renderedDefault).toContain('INR 1,200');
    expect(renderedDefault).toContain('2026-12-20');
    expect(renderedDefault).toContain('+91 9999999999');
    expect(DEFAULT_WHATSAPP_FEE_TEMPLATE).toContain('{{student_name}}');
  });
});
