import { MAIN_SAAS_DOMAIN } from '../constants.js';

export type HostClassification =
  | { kind: 'SAAS_MAIN'; host: string; slug: null }
  | { kind: 'TENANT_SUBDOMAIN'; host: string; slug: string }
  | { kind: 'CUSTOM_DOMAIN'; host: string; slug: null }
  | { kind: 'LOCAL_DEV'; host: string; slug: null };

export function normalizeHostname(rawHost: string | undefined | null): string {
  if (!rawHost) return '';
  const first = rawHost.split(',')[0]?.trim() ?? '';
  // Strip IPv6 brackets if any, then port
  const withoutPort = first.startsWith('[')
    ? first.replace(/^\[([^\]]+)\](?::\d+)?$/, '$1')
    : first.replace(/:\d+$/, '');
  return withoutPort.toLowerCase().replace(/\.+$/, '');
}

const IPV4_REGEX = /^\d{1,3}(?:\.\d{1,3}){3}$/;

export function classifyHost(
  rawHost: string | undefined | null,
  mainDomain: string = MAIN_SAAS_DOMAIN,
): HostClassification {
  const host = normalizeHostname(rawHost);
  const normalizedMain = normalizeHostname(mainDomain);

  if (!host || host === 'localhost' || host === '127.0.0.1' || host === '::1' || IPV4_REGEX.test(host)) {
    return { kind: 'LOCAL_DEV', host: host || 'localhost', slug: null };
  }

  // Local subdomain development support: e.g. apex.localhost
  if (host.endsWith('.localhost')) {
    const slug = host.slice(0, -'.localhost'.length);
    if (slug && !slug.includes('.')) {
      return { kind: 'TENANT_SUBDOMAIN', host, slug };
    }
  }

  if (host === normalizedMain || host === `www.${normalizedMain}`) {
    return { kind: 'SAAS_MAIN', host, slug: null };
  }

  const suffix = `.${normalizedMain}`;
  if (host.endsWith(suffix)) {
    const slug = host.slice(0, -suffix.length);
    if (slug && !slug.includes('.')) {
      return { kind: 'TENANT_SUBDOMAIN', host, slug };
    }
  }

  return { kind: 'CUSTOM_DOMAIN', host, slug: null };
}
