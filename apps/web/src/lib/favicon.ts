export const DEFAULT_FAVICON_URL = '/favicon.svg';

function detectFaviconMime(url: string): string {
  const clean = url.split('?')[0]?.split('#')[0]?.toLowerCase() ?? '';
  if (clean.endsWith('.ico')) return 'image/x-icon';
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.webp')) return 'image/webp';
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
  if (clean.endsWith('.svg')) return 'image/svg+xml';
  return 'image/png';
}

export function buildVersionedFaviconUrl(
  faviconUrl?: string | null,
  versionTag?: string | number | null,
): string {
  const raw = faviconUrl?.trim();
  if (!raw) return DEFAULT_FAVICON_URL;
  if (versionTag === undefined || versionTag === null || versionTag === '') {
    return raw;
  }
  const sep = raw.includes('?') ? '&' : '?';
  return `${raw}${sep}v=${encodeURIComponent(String(versionTag))}`;
}

function upsertHeadLink(rel: string, href: string, mimeType: string) {
  let link = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!link) {
    link = document.createElement('link');
    link.rel = rel;
    document.head.appendChild(link);
  }
  link.type = mimeType;
  link.href = href;
}

export function applyDocumentFavicon(
  faviconUrl?: string | null,
  versionTag?: string | number | null,
): string {
  const href = buildVersionedFaviconUrl(faviconUrl, versionTag);
  const mime = detectFaviconMime(href);
  upsertHeadLink('icon', href, mime);
  upsertHeadLink('shortcut icon', href, mime);
  upsertHeadLink('apple-touch-icon', href, mime);
  return href;
}
