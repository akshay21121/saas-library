import { describe, expect, it } from 'vitest';
import {
  classifyHost,
  customDomainSchema,
  isReservedSubdomainSlug,
  subdomainSlugSchema,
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
