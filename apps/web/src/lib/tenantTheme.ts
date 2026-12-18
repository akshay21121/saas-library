import { createContext, useContext, type CSSProperties } from 'react';

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface TenantThemeTokens {
  primary: string;
  accent: string;
  secondaryBlue: string;
  pageBg: string;
  sidebarBg: string;
  sidebarSurface: string;
  sidebarBorder: string;
  cardBorder: string;
  primaryContrast: string;
  accentContrast: string;
  primarySoft: string;
  primaryBorder: string;
  accentSoft: string;
  accentBorder: string;
  gradient: string;
  gradientContrast: string;
  chartPalette: string[];
  cssVariables: CSSProperties;
}

const DEFAULT_PRIMARY = '#123b60';
const DEFAULT_ACCENT = '#f28c28';
const MASTERDESK_SECONDARY_BLUE = '#2563eb';
const MASTERDESK_LIGHT_BG = '#f4f7fc';

export function normalizeHex(raw: string | undefined | null, fallback: string): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  const six = /^#([0-9a-f]{6})$/i.exec(trimmed);
  if (six) return `#${six[1]!.toLowerCase()}`;
  const three = /^#([0-9a-f]{3})$/i.exec(trimmed);
  if (three) {
    const [a, b, c] = three[1]!.split('');
    return `#${a}${a}${b}${b}${c}${c}`.toLowerCase();
  }
  return fallback;
}

export function hexToRgb(hex: string): RgbColor {
  const clean = normalizeHex(hex, DEFAULT_PRIMARY).slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function rgbToHslString({ r, g, b }: RgbColor): string {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  return `${Math.round(h * 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}

function getRelativeLuminance({ r, g, b }: RgbColor): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function getContrastText(hex: string): '#ffffff' | '#0f172a' {
  const lum = getRelativeLuminance(hexToRgb(hex));
  return lum > 0.42 ? '#0f172a' : '#ffffff';
}

export function blendHex(hexA: string, hexB: string, weightB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.min(1, Math.max(0, weightB));
  const mix = (x: number, y: number) => Math.round(x * (1 - w) + y * w);
  const toHex = (v: number) => v.toString(16).padStart(2, '0');
  return `#${toHex(mix(a.r, b.r))}${toHex(mix(a.g, b.g))}${toHex(mix(a.b, b.b))}`;
}

export function buildTenantThemeTokens(
  rawPrimary?: string | null,
  rawAccent?: string | null,
): TenantThemeTokens {
  const primary = normalizeHex(rawPrimary, DEFAULT_PRIMARY);
  const accent = normalizeHex(rawAccent, DEFAULT_ACCENT);
  const pRgb = hexToRgb(primary);
  const aRgb = hexToRgb(accent);

  const primaryContrast = getContrastText(primary);
  const accentContrast = getContrastText(accent);
  const midBlend = blendHex(primary, accent, 0.5);
  const gradientContrast = getContrastText(midBlend);

  const primarySoft = `rgba(${pRgb.r}, ${pRgb.g}, ${pRgb.b}, 0.10)`;
  const primaryBorder = `rgba(${pRgb.r}, ${pRgb.g}, ${pRgb.b}, 0.24)`;
  const accentSoft = `rgba(${aRgb.r}, ${aRgb.g}, ${aRgb.b}, 0.12)`;
  const accentBorder = `rgba(${aRgb.r}, ${aRgb.g}, ${aRgb.b}, 0.28)`;
  const secondaryBlue = MASTERDESK_SECONDARY_BLUE;
  const gradient = `linear-gradient(135deg, ${primary} 0%, ${blendHex(primary, accent, 0.55)} 55%, ${accent} 100%)`;

  const pageBg = blendHex(primary, MASTERDESK_LIGHT_BG, 0.96);
  const sidebarDeep = blendHex(primary, '#0a2239', 0.52);
  const sidebarMid = blendHex(primary, '#123b60', 0.45);
  const sidebarBg = `linear-gradient(180deg, ${sidebarDeep} 0%, ${sidebarMid} 100%)`;
  const sidebarSurface = 'rgba(255, 255, 255, 0.08)';
  const sidebarBorder = 'rgba(255, 255, 255, 0.12)';
  const cardBorder = `rgba(${pRgb.r}, ${pRgb.g}, ${pRgb.b}, 0.12)`;

  const chartPalette = [
    primary,
    accent,
    secondaryBlue,
    blendHex(primary, '#16a34a', 0.45),
    blendHex(primary, '#ffffff', 0.35),
    blendHex(accent, '#ffffff', 0.35),
  ];

  const primaryHsl = rgbToHslString(pRgb);
  const primaryFgHsl = primaryContrast === '#ffffff' ? '210 40% 98%' : '222.2 47.4% 11.2%';

  const cssVariables = {
    '--primary': primaryHsl,
    '--primary-foreground': primaryFgHsl,
    '--ring': primaryHsl,
    '--tenant-primary': primary,
    '--tenant-accent': accent,
    '--tenant-secondary-blue': secondaryBlue,
    '--tenant-primary-soft': primarySoft,
    '--tenant-primary-border': primaryBorder,
    '--tenant-accent-soft': accentSoft,
    '--tenant-accent-border': accentBorder,
    '--owner-page-bg': pageBg,
    '--owner-card-border': cardBorder,
  } as CSSProperties;

  return {
    primary,
    accent,
    secondaryBlue,
    pageBg,
    sidebarBg,
    sidebarSurface,
    sidebarBorder,
    cardBorder,
    primaryContrast,
    accentContrast,
    primarySoft,
    primaryBorder,
    accentSoft,
    accentBorder,
    gradient,
    gradientContrast,
    chartPalette,
    cssVariables,
  };
}

export interface PublicWebsiteTheme extends TenantThemeTokens {
  templateKey: 'modern' | 'classic' | 'minimal';
  heroBackground: string;
  heroGlowPrimary: string;
  heroGlowAccent: string;
  heroHighlight: string;
  heroCtaBg: string;
  heroCtaText: string;
  pageBackground: string;
  sectionSurfaceAlt: string;
  sectionSurfaceWarm: string;
  footerBackground: string;
}

export function buildPublicWebsiteTheme(
  rawPrimary?: string | null,
  rawAccent?: string | null,
  rawTemplate?: string | null,
): PublicWebsiteTheme {
  const base = buildTenantThemeTokens(rawPrimary, rawAccent);
  const templateKey =
    rawTemplate === 'classic' || rawTemplate === 'minimal' ? rawTemplate : 'modern';

  const pRgb = hexToRgb(base.primary);
  const aRgb = hexToRgb(base.accent);
  const accentLum = getRelativeLuminance(aRgb);
  const darkPrimary = blendHex(base.primary, '#07111e', 0.32);

  let heroBackground = `linear-gradient(135deg, ${darkPrimary} 0%, ${base.primary} 48%, ${blendHex(base.primary, base.accent, 0.65)} 100%)`;
  if (templateKey === 'classic') {
    heroBackground = `linear-gradient(125deg, ${blendHex(base.primary, '#060c18', 0.45)} 0%, ${base.primary} 62%, ${blendHex(base.primary, base.accent, 0.42)} 100%)`;
  } else if (templateKey === 'minimal') {
    heroBackground = `linear-gradient(135deg, ${base.primary} 0%, ${blendHex(base.primary, base.accent, 0.35)} 100%)`;
  }

  const hasBrightAccent = accentLum >= 0.14;
  const heroHighlight = hasBrightAccent ? base.accent : blendHex(base.primary, '#ffffff', 0.72);
  const heroCtaBg = hasBrightAccent ? base.accent : '#ffffff';
  const heroCtaText = hasBrightAccent ? base.accentContrast : base.primary;

  return {
    ...base,
    templateKey,
    heroBackground,
    heroGlowPrimary: `rgba(${pRgb.r}, ${pRgb.g}, ${pRgb.b}, 0.35)`,
    heroGlowAccent: hasBrightAccent
      ? `rgba(${aRgb.r}, ${aRgb.g}, ${aRgb.b}, 0.28)`
      : 'rgba(255, 255, 255, 0.16)',
    heroHighlight,
    heroCtaBg,
    heroCtaText,
    pageBackground: blendHex(base.primary, '#f8fafc', 0.955),
    sectionSurfaceAlt: blendHex(base.primary, '#ffffff', 0.94),
    sectionSurfaceWarm: hasBrightAccent
      ? blendHex(base.accent, '#ffffff', 0.935)
      : blendHex(base.primary, '#fff7ed', 0.92),
    footerBackground: `linear-gradient(180deg, ${blendHex(base.primary, '#080e1a', 0.76)} 0%, #060a12 100%)`,
  };
}

const defaultTheme = buildTenantThemeTokens(DEFAULT_PRIMARY, DEFAULT_ACCENT);

export const TenantThemeContext = createContext<TenantThemeTokens>(defaultTheme);

export function useTenantTheme(): TenantThemeTokens {
  return useContext(TenantThemeContext);
}
