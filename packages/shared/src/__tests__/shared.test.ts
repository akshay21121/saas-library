import { describe, expect, it } from 'vitest';
import {
  classifyHost,
  customDomainSchema,
  isReservedSubdomainSlug,
  isValidSliderCtaUrl,
  subdomainSlugSchema,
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
