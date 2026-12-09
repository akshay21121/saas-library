import { ArrowUpRight, Mail, MapPin, Menu, MessageCircle, Phone, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { PublicTenantSiteDto } from '@/lib/platformGrowthApi';
import { scrollToWebsiteSection } from '@/lib/sliderLinks';
import type { PublicWebsiteTheme } from '@/lib/tenantTheme';

export const PUBLIC_SITE_CONTAINER_CLASS =
  'mx-auto w-full max-w-[1680px] px-3.5 sm:px-5 lg:px-6 xl:px-8 2xl:px-12';

export interface PublicNavItem {
  href: string;
  label: string;
}

interface WebsiteHeaderProps {
  library: PublicTenantSiteDto['library'];
  theme: PublicWebsiteTheme;
  navItems: PublicNavItem[];
  whatsappClean: string;
  mobileNavOpen: boolean;
  onToggleMobileNav: () => void;
  onCloseMobileNav: () => void;
}

export function WebsiteHeader({
  library,
  theme,
  navItems,
  whatsappClean,
  mobileNavOpen,
  onToggleMobileNav,
  onCloseMobileNav,
}: WebsiteHeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 shadow-sm backdrop-blur-md">
      <div
        className="h-1 w-full"
        style={{ background: `linear-gradient(90deg, ${theme.primary}, ${theme.accent})` }}
      />
      <div className={`${PUBLIC_SITE_CONTAINER_CLASS} flex items-center justify-between gap-4 py-2.5`}>
        <a href="#" className="group flex min-w-0 items-center gap-3">
          {library.logoUrl ? (
            <img
              src={library.logoUrl}
              alt={library.name}
              className="h-10 w-10 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-1 shadow-xs transition-transform group-hover:scale-105"
            />
          ) : (
            <div
              className="font-display flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold shadow-sm transition-transform group-hover:scale-105"
              style={{ background: theme.gradient, color: theme.gradientContrast }}
            >
              {library.name.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <div className="font-display truncate text-sm font-bold tracking-tight text-slate-900 sm:text-base">
              {library.name}
            </div>
            {library.city && (
              <div className="flex items-center gap-1 truncate text-[11px] font-medium text-slate-500">
                <MapPin className="h-3 w-3 shrink-0" style={{ color: theme.accent }} />
                <span>
                  {library.city}
                  {library.country ? `, ${library.country}` : ''}
                </span>
              </div>
            )}
          </div>
        </a>

        <div className="hidden items-center gap-2 md:flex">
          <nav aria-label="Library navigation" className="flex items-center gap-1 text-xs font-semibold text-slate-600 lg:gap-1.5 lg:text-[13px]">
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={(e) => {
                  if (scrollToWebsiteSection(item.href)) e.preventDefault();
                }}
                className="whitespace-nowrap rounded-lg px-2.5 py-1.5 transition-colors hover:bg-slate-100 hover:text-slate-950"
              >
                {item.label}
              </a>
            ))}
          </nav>

          {whatsappClean && (
            <a
              href={`https://wa.me/${whatsappClean}`}
              target="_blank"
              rel="noreferrer"
              className="ml-2 inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold shadow-xs transition-transform hover:-translate-y-0.5"
              style={{ backgroundColor: theme.primary, color: theme.primaryContrast }}
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span>Enquire</span>
            </a>
          )}
        </div>

        <button
          type="button"
          aria-label="Toggle navigation menu"
          aria-expanded={mobileNavOpen}
          onClick={onToggleMobileNav}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 transition-colors hover:bg-slate-100 md:hidden"
        >
          {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </div>

      {mobileNavOpen && (
        <nav
          aria-label="Mobile library navigation"
          className="border-t border-slate-200 bg-white py-3 shadow-md md:hidden"
        >
          <div className={`${PUBLIC_SITE_CONTAINER_CLASS} flex flex-wrap gap-2 text-xs font-semibold text-slate-700`}>
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={(e) => {
                  if (scrollToWebsiteSection(item.href)) e.preventDefault();
                  onCloseMobileNav();
                }}
                className="rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-1.5 transition-colors hover:bg-slate-100 hover:text-slate-950"
              >
                {item.label}
              </a>
            ))}
          </div>
        </nav>
      )}
    </header>
  );
}

interface WebsiteFooterProps {
  library: PublicTenantSiteDto['library'];
  website: PublicTenantSiteDto['website'];
  theme: PublicWebsiteTheme;
  navItems: PublicNavItem[];
  whatsappClean: string;
  ownerLoginUrl: string;
}

export function WebsiteFooter({
  library,
  website,
  theme,
  navItems,
  whatsappClean,
  ownerLoginUrl,
}: WebsiteFooterProps) {
  return (
    <footer
      className="relative mt-auto border-t text-slate-300"
      style={{ background: theme.footerBackground, borderColor: theme.accentBorder }}
    >
      <div
        className="h-1 w-full opacity-90"
        style={{ background: `linear-gradient(90deg, ${theme.primary}, ${theme.accent})` }}
      />
      <div className={`${PUBLIC_SITE_CONTAINER_CLASS} py-7 sm:py-8`}>
        <div className="grid gap-6 md:grid-cols-3 md:items-start">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2.5">
              {library.logoUrl ? (
                <img
                  src={library.logoUrl}
                  alt={library.name}
                  className="h-9 w-9 rounded-lg bg-white object-contain p-0.5"
                />
              ) : (
                <div
                  className="font-display flex h-9 w-9 items-center justify-center rounded-lg text-xs font-extrabold"
                  style={{ backgroundColor: theme.heroCtaBg, color: theme.heroCtaText }}
                >
                  {library.name.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div>
                <div className="font-display text-sm font-bold text-white">{library.name}</div>
                {library.city && (
                  <div className="text-xs text-slate-400">
                    {library.city}
                    {library.country ? `, ${library.country}` : ''}
                  </div>
                )}
              </div>
            </div>
            {website?.tagline && (
              <p className="max-w-sm text-xs leading-relaxed text-slate-400">{website.tagline}</p>
            )}
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Quick Links
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
              {navItems.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="text-slate-300 transition-colors hover:text-white"
                >
                  {item.label}
                </a>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Connect
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {whatsappClean && (
                <a
                  href={`https://wa.me/${whatsappClean}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/20"
                >
                  <MessageCircle className="h-3.5 w-3.5" style={{ color: theme.heroHighlight }} />
                  WhatsApp
                </a>
              )}
              {website?.googleMapsUrl && (
                <a
                  href={website.googleMapsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/20"
                >
                  <MapPin className="h-3.5 w-3.5" style={{ color: theme.heroHighlight }} />
                  Directions
                  <ArrowUpRight className="h-3 w-3 opacity-70" />
                </a>
              )}
              {library.contactNumber && (
                <a
                  href={`tel:${library.contactNumber}`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/20"
                >
                  <Phone className="h-3.5 w-3.5" style={{ color: theme.heroHighlight }} />
                  Call
                </a>
              )}
              {library.email && (
                <a
                  href={`mailto:${library.email}`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/20"
                >
                  <Mail className="h-3.5 w-3.5" style={{ color: theme.heroHighlight }} />
                  Email
                </a>
              )}
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4 text-xs text-slate-400">
          <div>
            © {new Date().getFullYear()} <span className="font-medium text-slate-200">{library.name}</span>. All rights reserved.
          </div>
          <div className="flex items-center gap-4">
            <Link to={ownerLoginUrl} className="transition-colors hover:text-white">
              Library Owner Portal
            </Link>
            <span className="text-slate-500">Powered by LibraryPilot</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
