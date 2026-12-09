import { isValidSliderCtaUrl, MAIN_SAAS_DOMAIN } from '@librarypilot/shared';

export type ResolvedSliderLink =
  | { kind: 'none' }
  | { kind: 'invalid' }
  | { kind: 'hash'; sectionId: string; href: string }
  | { kind: 'internal'; to: string; href: string }
  | { kind: 'external'; href: string; sameTab?: boolean };

const SECTION_ID_ALIASES: Record<string, string> = {
  fees: 'plans',
  pricing: 'plans',
  seats: 'availability',
  notice: 'announcements',
  notices: 'announcements',
};

export function resolveWebsiteSectionId(rawId: string): string {
  const clean = rawId.trim().replace(/^#/, '');
  return SECTION_ID_ALIASES[clean.toLowerCase()] ?? clean;
}

export function scrollToWebsiteSection(rawId: string, updateHash = true): boolean {
  const sectionId = resolveWebsiteSectionId(rawId);
  if (!sectionId) return false;
  const el = document.getElementById(sectionId);
  if (!el) return false;

  el.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  if (updateHash && typeof window !== 'undefined' && window.history?.replaceState) {
    const nextHash = `#${sectionId}`;
    if (window.location.hash !== nextHash) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}${nextHash}`,
      );
    }
  }
  return true;
}

export interface SliderLinkContext {
  origin?: string;
  pathname?: string;
  subdomainSlug?: string;
}

export function resolveSliderCtaLink(
  rawUrl?: string | null,
  ctx?: SliderLinkContext,
): ResolvedSliderLink {
  if (!rawUrl || !rawUrl.trim()) {
    return { kind: 'none' };
  }

  const trimmed = rawUrl.trim();
  if (!isValidSliderCtaUrl(trimmed)) {
    return { kind: 'invalid' };
  }

  if (trimmed.startsWith('#')) {
    const sectionId = resolveWebsiteSectionId(trimmed);
    return {
      kind: 'hash',
      sectionId,
      href: `#${sectionId}`,
    };
  }

  const currentOrigin =
    ctx?.origin ?? (typeof window !== 'undefined' ? window.location.origin : 'https://localhost');
  const currentPathname =
    ctx?.pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/');

  if (trimmed.startsWith('/')) {
    try {
      const parsed = new URL(trimmed, currentOrigin);
      if (parsed.pathname === currentPathname && parsed.hash) {
        const sectionId = resolveWebsiteSectionId(parsed.hash);
        return {
          kind: 'hash',
          sectionId,
          href: `#${sectionId}`,
        };
      }
      const target = `${parsed.pathname}${parsed.search}${parsed.hash}`;
      return { kind: 'internal', to: target, href: target };
    } catch {
      return { kind: 'invalid' };
    }
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'mailto:' || parsed.protocol === 'tel:') {
      return { kind: 'external', href: parsed.toString(), sameTab: true };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { kind: 'invalid' };
    }

    const expectedSubdomainHost = ctx?.subdomainSlug
      ? `${ctx.subdomainSlug.toLowerCase()}.${MAIN_SAAS_DOMAIN.toLowerCase()}`
      : null;
    const isSameOrigin = parsed.origin.toLowerCase() === currentOrigin.toLowerCase();
    const isCurrentTenantHost =
      expectedSubdomainHost !== null && parsed.hostname.toLowerCase() === expectedSubdomainHost;

    if ((isSameOrigin || isCurrentTenantHost) && parsed.hash && parsed.pathname === '/') {
      if (isSameOrigin ? parsed.pathname === currentPathname : true) {
        const sectionId = resolveWebsiteSectionId(parsed.hash);
        return {
          kind: 'hash',
          sectionId,
          href: `#${sectionId}`,
        };
      }
    }

    if (isSameOrigin) {
      if (parsed.pathname === currentPathname && parsed.hash) {
        const sectionId = resolveWebsiteSectionId(parsed.hash);
        return {
          kind: 'hash',
          sectionId,
          href: `#${sectionId}`,
        };
      }
      const target = `${parsed.pathname}${parsed.search}${parsed.hash}`;
      return { kind: 'internal', to: target, href: target };
    }

    return { kind: 'external', href: parsed.toString() };
  } catch {
    return { kind: 'invalid' };
  }
}
