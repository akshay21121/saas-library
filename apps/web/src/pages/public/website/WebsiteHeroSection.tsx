import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  MessageCircle,
  Sparkles,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { PublicTenantSiteDto } from '@/lib/platformGrowthApi';
import { resolveSliderCtaLink, scrollToWebsiteSection } from '@/lib/sliderLinks';
import type { PublicWebsiteTheme } from '@/lib/tenantTheme';
import { PUBLIC_SITE_CONTAINER_CLASS } from './WebsiteHeaderFooter';

interface WebsiteHeroSectionProps {
  library: PublicTenantSiteDto['library'];
  website: PublicTenantSiteDto['website'];
  sliders: PublicTenantSiteDto['sliders'];
  activeSlide: PublicTenantSiteDto['sliders'][number] | null;
  sliderIndex: number;
  onSelectSlide: (idx: number) => void;
  onPrevSlide: () => void;
  onNextSlide: () => void;
  whatsappClean: string;
  isPreview: boolean;
  theme: PublicWebsiteTheme;
}

export function WebsiteHeroSection({
  library,
  website,
  sliders,
  activeSlide,
  sliderIndex,
  onSelectSlide,
  onPrevSlide,
  onNextSlide,
  whatsappClean,
  isPreview,
  theme,
}: WebsiteHeroSectionProps) {
  const headline = activeSlide ? activeSlide.title : library.name;
  const subtitle =
    activeSlide?.subtitle ||
    website?.tagline ||
    'Quiet, comfortable study library with flexible shift timings and reserved seats.';
  const resolvedCta = activeSlide
    ? resolveSliderCtaLink(activeSlide.ctaUrl, { subdomainSlug: library.subdomainSlug })
    : { kind: 'none' as const };

  return (
    <section
      className="relative overflow-hidden py-7 text-white sm:py-9 lg:py-11"
      style={{ background: theme.heroBackground }}
    >
      {/* Subtle decorative glow shapes */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-24 h-72 w-72 rounded-full blur-3xl"
        style={{ backgroundColor: theme.heroGlowAccent }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -bottom-24 h-80 w-80 rounded-full blur-3xl"
        style={{ backgroundColor: theme.heroGlowPrimary }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: 'radial-gradient(circle at 1px 1px, #ffffff 1px, transparent 0)',
          backgroundSize: '24px 24px',
        }}
      />

      <div
        className={`${PUBLIC_SITE_CONTAINER_CLASS} relative z-10 grid items-center gap-6 ${
          activeSlide?.imageUrl ? 'md:grid-cols-2 lg:gap-10' : ''
        }`}
      >
        <div className={`site-fade-up min-w-0 space-y-3.5 ${activeSlide?.imageUrl ? '' : 'max-w-3xl'}`}>
          {(isPreview || library.city || website?.openingHours) && (
            <div className="flex flex-wrap items-center gap-2">
              {isPreview && <Badge variant="warning">Owner Preview Mode</Badge>}
              {library.city && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium backdrop-blur-xs">
                  <MapPin className="h-3.5 w-3.5 shrink-0" style={{ color: theme.heroHighlight }} />
                  {library.city}
                  {library.country ? `, ${library.country}` : ''}
                </span>
              )}
              {website?.openingHours && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium backdrop-blur-xs">
                  <Clock className="h-3.5 w-3.5 shrink-0" style={{ color: theme.heroHighlight }} />
                  {website.openingHours}
                </span>
              )}
            </div>
          )}

          <div className="space-y-2">
            <h1 className="font-display break-words text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl lg:text-[2.5rem] lg:leading-[1.15]">
              {headline}
            </h1>
            <div
              className="h-1.5 w-16 rounded-full"
              style={{ backgroundColor: theme.heroHighlight }}
            />
          </div>

          <p className="max-w-prose break-words text-sm leading-relaxed text-white/90 sm:text-base">
            {subtitle}
          </p>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {whatsappClean && (
              <a
                href={`https://wa.me/${whatsappClean}`}
                target="_blank"
                rel="noreferrer"
              >
                <Button
                  size="default"
                  className="gap-2 rounded-xl border-0 font-semibold shadow-lg transition-all hover:-translate-y-0.5 hover:shadow-xl"
                  style={{ backgroundColor: theme.heroCtaBg, color: theme.heroCtaText }}
                >
                  <MessageCircle className="h-4 w-4" />
                  Book a Seat on WhatsApp
                </Button>
              </a>
            )}
            <a
              href="#availability"
              onClick={(e) => {
                if (scrollToWebsiteSection('availability')) e.preventDefault();
              }}
            >
              <Button
                size="default"
                variant="outline"
                className="gap-1.5 rounded-xl border-white/35 bg-white/10 font-semibold text-white backdrop-blur-xs transition-all hover:-translate-y-0.5 hover:bg-white/20 hover:text-white"
              >
                <span>Check Live Availability</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </a>
            {activeSlide?.ctaLabel && resolvedCta.kind === 'hash' && (
              <a
                key={activeSlide.id}
                href={resolvedCta.href}
                onClick={(e) => {
                  if (scrollToWebsiteSection(resolvedCta.sectionId)) {
                    e.preventDefault();
                  }
                }}
              >
                <Button
                  size="default"
                  variant="secondary"
                  className="gap-1.5 rounded-xl font-semibold shadow-md transition-all hover:-translate-y-0.5"
                >
                  <Sparkles className="h-3.5 w-3.5" style={{ color: theme.primary }} />
                  {activeSlide.ctaLabel}
                </Button>
              </a>
            )}
            {activeSlide?.ctaLabel && resolvedCta.kind === 'internal' && (
              <Link key={activeSlide.id} to={resolvedCta.to}>
                <Button
                  size="default"
                  variant="secondary"
                  className="gap-1.5 rounded-xl font-semibold shadow-md transition-all hover:-translate-y-0.5"
                >
                  <Sparkles className="h-3.5 w-3.5" style={{ color: theme.primary }} />
                  {activeSlide.ctaLabel}
                </Button>
              </Link>
            )}
            {activeSlide?.ctaLabel && resolvedCta.kind === 'external' && (
              <a
                key={activeSlide.id}
                href={resolvedCta.href}
                target={resolvedCta.sameTab ? undefined : '_blank'}
                rel={resolvedCta.sameTab ? undefined : 'noopener noreferrer'}
              >
                <Button
                  size="default"
                  variant="secondary"
                  className="gap-1.5 rounded-xl font-semibold shadow-md transition-all hover:-translate-y-0.5"
                >
                  <Sparkles className="h-3.5 w-3.5" style={{ color: theme.primary }} />
                  {activeSlide.ctaLabel}
                </Button>
              </a>
            )}
          </div>
        </div>

        {activeSlide?.imageUrl && (
          <div className="site-fade-up relative min-w-0">
            <div className="group relative overflow-hidden rounded-2xl border border-white/25 bg-white/10 p-1.5 shadow-2xl backdrop-blur-xs">
              <div className="relative overflow-hidden rounded-xl">
                <img
                  src={activeSlide.imageUrl}
                  alt={activeSlide.title}
                  className="aspect-[16/10] max-h-64 w-full object-cover transition-transform duration-700 group-hover:scale-[1.03] sm:max-h-72 lg:max-h-[340px]"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-slate-950/65 via-slate-950/20 to-transparent" />

                {sliders.length > 1 && (
                  <>
                    <div className="absolute bottom-3 left-3 flex items-center gap-1.5">
                      {sliders.map((s, idx) => {
                        const active = idx === sliderIndex % sliders.length;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            aria-label={`Go to slide ${idx + 1}`}
                            onClick={() => onSelectSlide(idx)}
                            className={`h-2 rounded-full transition-all ${
                              active ? 'w-6' : 'w-2 bg-white/50 hover:bg-white/80'
                            }`}
                            style={active ? { backgroundColor: theme.heroHighlight } : undefined}
                          />
                        );
                      })}
                    </div>

                    <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5 rounded-xl bg-slate-950/65 p-1 backdrop-blur-md">
                      <span className="px-2 text-[11px] font-semibold text-white/90">
                        {(sliderIndex % sliders.length) + 1}/{sliders.length}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        aria-label="Previous slide"
                        className="h-7 w-7 rounded-lg p-0"
                        onClick={onPrevSlide}
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        aria-label="Next slide"
                        className="h-7 w-7 rounded-lg p-0"
                        onClick={onNextSlide}
                      >
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
