import {
  ChevronDown,
  ChevronUp,
  Clock,
  HelpCircle,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Quote,
  Sparkles,
  Star,
  Tag,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { PublicTenantSiteDto } from '@/lib/platformGrowthApi';
import type { PublicWebsiteTheme } from '@/lib/tenantTheme';

export function WebsiteAvailabilitySection({
  seatAvailability,
  title,
  whatsappClean,
  theme,
}: {
  seatAvailability: PublicTenantSiteDto['seatAvailability'];
  title: string;
  whatsappClean: string;
  theme: PublicWebsiteTheme;
}) {
  return (
    <section
      id="availability"
      className="site-fade-up min-w-0 scroll-mt-20 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">{title}</h2>
          <p className="text-xs text-slate-500">
            Updated dynamically from our floor seat allocations
          </p>
        </div>
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
          style={{ backgroundColor: theme.primarySoft, color: theme.primary }}
        >
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          Live Capacity
        </span>
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {seatAvailability.map((slot) => {
          const total = Math.max(1, slot.totalSeats);
          const occupied = Math.max(0, total - slot.availableSeats);
          const occupancyPct = Math.min(100, Math.round((occupied / total) * 100));
          const isOpen = slot.availableSeats > 0;
          const isLow = isOpen && slot.availableSeats <= Math.max(3, Math.floor(total * 0.15));

          return (
            <div
              key={slot.shiftId}
              className="site-card-lift flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-slate-200/90 bg-slate-50/50 p-4 shadow-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div
                    className="font-display flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold"
                    style={{ backgroundColor: theme.primarySoft, color: theme.primary }}
                  >
                    {slot.shortLabel || slot.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="font-display truncate text-sm font-bold text-slate-900">
                      {slot.name}
                    </div>
                    <div className="flex items-center gap-1 text-xs text-slate-500">
                      <Clock className="h-3 w-3 shrink-0" />
                      <span>
                        {slot.startTime} – {slot.endTime}
                      </span>
                    </div>
                  </div>
                </div>

                <Badge
                  variant={isOpen ? (isLow ? 'warning' : 'success') : 'secondary'}
                  className="shrink-0"
                >
                  {slot.availableSeats} Available
                </Badge>
              </div>

              <div className="space-y-1.5">
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${occupancyPct}%`,
                      background: isOpen
                        ? `linear-gradient(90deg, ${theme.primary}, ${theme.accent})`
                        : '#94a3b8',
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>Total {slot.totalSeats} seats</span>
                  {whatsappClean && isOpen && (
                    <a
                      href={`https://wa.me/${whatsappClean}?text=${encodeURIComponent(
                        `Hi, I want to check seat availability for ${slot.name} (${slot.startTime} - ${slot.endTime}).`,
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold hover:underline"
                      style={{ color: theme.primary }}
                    >
                      Book slot →
                    </a>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function WebsitePricingSection({
  pricing,
  currency,
  title,
  whatsappClean,
  theme,
}: {
  pricing: PublicTenantSiteDto['pricing'];
  currency: string;
  title: string;
  whatsappClean: string;
  theme: PublicWebsiteTheme;
}) {
  const featuredIndex = Math.max(
    0,
    pricing.findIndex((p) => /full/i.test(p.name) || /full/i.test(p.shiftName)),
  );

  return (
    <section
      id="plans"
      className="site-fade-up min-w-0 scroll-mt-20 rounded-2xl border border-slate-200/80 p-5 shadow-sm sm:p-6"
      style={{ backgroundColor: theme.sectionSurfaceAlt }}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">{title}</h2>
          <p className="text-xs text-slate-500">Transparent shift-wise & duration-based fees</p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {pricing.map((plan, idx) => {
          const isFeatured = pricing.length > 1 && idx === featuredIndex;
          return (
            <div
              key={plan.id}
              className="site-card-lift relative flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl border bg-white p-5 shadow-xs"
              style={{
                borderColor: isFeatured ? theme.primary : '#e2e8f0',
                boxShadow: isFeatured ? `0 10px 24px -12px ${theme.primaryBorder}` : undefined,
              }}
            >
              <div
                className="absolute inset-x-0 top-0 h-1.5"
                style={{
                  background: isFeatured
                    ? `linear-gradient(90deg, ${theme.primary}, ${theme.accent})`
                    : theme.primarySoft,
                }}
              />

              <div>
                <div className="flex items-start justify-between gap-2 pt-1">
                  <div className="min-w-0">
                    <h3 className="font-display text-base font-bold text-slate-900">{plan.name}</h3>
                    <p className="mt-0.5 text-xs font-medium text-slate-500">{plan.shiftName}</p>
                  </div>
                  {plan.durationType && (
                    <Badge
                      variant="outline"
                      className="shrink-0 capitalize"
                      style={{
                        backgroundColor: theme.accentSoft,
                        borderColor: theme.accentBorder,
                        color: theme.primary,
                      }}
                    >
                      {plan.durationType.toLowerCase()}
                    </Badge>
                  )}
                </div>

                <div className="mt-4 flex items-baseline gap-1.5">
                  <span
                    className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl"
                    style={{ color: theme.primary }}
                  >
                    {currency} {Number(plan.baseAmount).toLocaleString()}
                  </span>
                </div>

                {(Number(plan.admissionFee) > 0 || Number(plan.securityDeposit) > 0) && (
                  <div className="mt-2 space-y-0.5 text-xs text-slate-500">
                    {Number(plan.admissionFee) > 0 && (
                      <p>+ {currency} {Number(plan.admissionFee).toLocaleString()} one-time admission</p>
                    )}
                    {Number(plan.securityDeposit) > 0 && (
                      <p>+ {currency} {Number(plan.securityDeposit).toLocaleString()} refundable deposit</p>
                    )}
                  </div>
                )}
              </div>

              {whatsappClean && (
                <a
                  href={`https://wa.me/${whatsappClean}?text=${encodeURIComponent(
                    `Hi, I am interested in the "${plan.name}" (${plan.shiftName}) plan.`,
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-4 block"
                >
                  <Button
                    size="sm"
                    variant={isFeatured ? 'default' : 'outline'}
                    className="w-full gap-1.5 rounded-xl font-semibold"
                    style={
                      isFeatured
                        ? { backgroundColor: theme.primary, color: theme.primaryContrast }
                        : { borderColor: theme.primaryBorder, color: theme.primary }
                    }
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    Choose Plan
                  </Button>
                </a>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function WebsiteOffersSection({
  offers,
  theme,
}: {
  offers: PublicTenantSiteDto['offers'];
  theme: PublicWebsiteTheme;
}) {
  if (offers.length === 0) return null;

  return (
    <section id="offers" className="site-fade-up min-w-0 scroll-mt-20">
      <div className="grid gap-3.5 md:grid-cols-2">
        {offers.map((offer) => (
          <div
            key={offer.id}
            className="site-card-lift relative flex items-start justify-between gap-3 overflow-hidden rounded-2xl border p-4 shadow-sm sm:p-5"
            style={{
              background: `linear-gradient(135deg, ${theme.sectionSurfaceWarm} 0%, #ffffff 100%)`,
              borderColor: theme.accentBorder,
            }}
          >
            <div className="flex min-w-0 items-start gap-3">
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl shadow-xs"
                style={{ backgroundColor: theme.accentSoft, color: theme.primary }}
              >
                <Sparkles className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="font-display break-words text-base font-bold text-slate-900">
                  {offer.title}
                </div>
                {offer.description && (
                  <p className="mt-1 break-words text-xs leading-relaxed text-slate-600">
                    {offer.description}
                  </p>
                )}
              </div>
            </div>
            {offer.badgeText && (
              <Badge variant="warning" className="shrink-0 gap-1">
                <Tag className="h-3 w-3" />
                {offer.badgeText}
              </Badge>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

export function WebsiteGallerySection({
  gallery,
  libraryName,
  title,
}: {
  gallery: PublicTenantSiteDto['gallery'];
  libraryName: string;
  title: string;
}) {
  const [lightboxItem, setLightboxItem] = useState<PublicTenantSiteDto['gallery'][number] | null>(
    null,
  );

  if (gallery.length === 0) return null;

  return (
    <section
      id="gallery"
      className="site-fade-up min-w-0 scroll-mt-20 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6"
    >
      <div className="mb-4">
        <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">{title}</h2>
        <p className="text-xs text-slate-500">Take a look inside our study spaces and seating zones</p>
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {gallery.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setLightboxItem(item)}
            className="site-card-lift group relative min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 text-left shadow-xs"
          >
            <img
              src={item.imageUrl}
              alt={item.title || libraryName}
              className="aspect-[16/10] w-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
            {item.title && (
              <div className="truncate bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800">
                {item.title}
              </div>
            )}
          </button>
        ))}
      </div>

      {lightboxItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
          onClick={() => setLightboxItem(null)}
        >
          <div
            className="relative max-w-4xl overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              aria-label="Close image preview"
              onClick={() => setLightboxItem(null)}
              className="absolute top-3 right-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-slate-900/75 text-white hover:bg-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={lightboxItem.imageUrl}
              alt={lightboxItem.title || libraryName}
              className="max-h-[80vh] w-full object-contain bg-slate-950"
            />
            {lightboxItem.title && (
              <div className="px-4 py-3 text-sm font-semibold text-slate-800">
                {lightboxItem.title}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export function WebsiteTestimonialsSection({
  testimonials,
  title,
  theme,
}: {
  testimonials: PublicTenantSiteDto['testimonials'];
  title: string;
  theme: PublicWebsiteTheme;
}) {
  if (testimonials.length === 0) return null;

  return (
    <section
      id="testimonials"
      className="site-fade-up min-w-0 scroll-mt-20 rounded-2xl border border-slate-200/80 p-5 shadow-sm sm:p-6"
      style={{ backgroundColor: theme.sectionSurfaceAlt }}
    >
      <div className="mb-4">
        <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">{title}</h2>
        <p className="text-xs text-slate-500">Feedback from students preparing in our halls</p>
      </div>

      <div className="grid gap-3.5 md:grid-cols-2 lg:grid-cols-3">
        {testimonials.map((t) => (
          <div
            key={t.id}
            className="site-card-lift flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs"
          >
            <div>
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div
                  className="flex h-8 w-8 items-center justify-center rounded-lg"
                  style={{ backgroundColor: theme.primarySoft, color: theme.primary }}
                >
                  <Quote className="h-4 w-4" />
                </div>
                {t.rating > 0 && (
                  <div className="flex items-center gap-0.5 text-amber-500" aria-label={`${t.rating} out of 5 stars`}>
                    {Array.from({ length: Math.min(5, Math.round(t.rating)) }).map((_, i) => (
                      <Star key={i} className="h-3.5 w-3.5 fill-current" />
                    ))}
                  </div>
                )}
              </div>
              <p className="break-words text-sm leading-relaxed text-slate-700">“{t.quote}”</p>
            </div>

            <div className="mt-4 flex items-center gap-2.5 border-t border-slate-100 pt-3">
              <div
                className="font-display flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                style={{ backgroundColor: theme.accentSoft, color: theme.primary }}
              >
                {t.author.slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0 text-xs">
                <div className="truncate font-semibold text-slate-900">{t.author}</div>
                {t.role && <div className="truncate text-slate-500">{t.role}</div>}
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function WebsiteFaqSection({
  faqs,
  title,
  openFaqIdx,
  onToggleFaq,
  theme,
}: {
  faqs: PublicTenantSiteDto['faqs'];
  title: string;
  openFaqIdx: number | null;
  onToggleFaq: (idx: number | null) => void;
  theme: PublicWebsiteTheme;
}) {
  if (faqs.length === 0) return null;

  return (
    <section
      id="faq"
      className="site-fade-up min-w-0 scroll-mt-20 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6"
    >
      <div className="mb-4 flex items-center gap-2.5">
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          style={{ backgroundColor: theme.primarySoft, color: theme.primary }}
        >
          <HelpCircle className="h-4 w-4" />
        </div>
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">{title}</h2>
          <p className="text-xs text-slate-500">Quick answers about timings, admissions & rules</p>
        </div>
      </div>

      <div className="space-y-2.5">
        {faqs.map((faq, idx) => {
          const open = openFaqIdx === idx;
          return (
            <div
              key={faq.id}
              className="overflow-hidden rounded-xl border bg-slate-50/40 transition-colors"
              style={{ borderColor: open ? theme.primaryBorder : '#e2e8f0' }}
            >
              <button
                type="button"
                onClick={() => onToggleFaq(open ? null : idx)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold text-slate-900 hover:bg-slate-50"
              >
                <span className="min-w-0 break-words">{faq.question}</span>
                {open ? (
                  <ChevronUp className="h-4 w-4 shrink-0" style={{ color: theme.primary }} />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                )}
              </button>
              {open && (
                <div className="border-t border-slate-200/80 bg-white px-4 py-3 text-xs leading-relaxed text-slate-600 sm:text-sm">
                  {faq.answer}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function WebsiteContactSection({
  library,
  website,
  title,
  whatsappClean,
  theme,
}: {
  library: PublicTenantSiteDto['library'];
  website: PublicTenantSiteDto['website'];
  title: string;
  whatsappClean: string;
  theme: PublicWebsiteTheme;
}) {
  return (
    <section
      id="contact"
      className="site-fade-up min-w-0 scroll-mt-20 overflow-hidden rounded-2xl border p-5 shadow-sm sm:p-6"
      style={{
        background: `linear-gradient(135deg, ${theme.sectionSurfaceAlt} 0%, #ffffff 55%, ${theme.sectionSurfaceWarm} 100%)`,
        borderColor: theme.primaryBorder,
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-5">
        <div className="min-w-0 space-y-2.5">
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">{title}</h2>
          <div className="flex flex-wrap gap-3 text-sm">
            {library.address && (
              <div className="inline-flex items-start gap-2 rounded-xl border border-slate-200/80 bg-white/90 px-3 py-2 text-slate-700 shadow-xs">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0" style={{ color: theme.primary }} />
                <span className="break-words">
                  {library.address}
                  {library.city ? `, ${library.city}` : ''}
                </span>
              </div>
            )}
            {library.contactNumber && (
              <a
                href={`tel:${library.contactNumber}`}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white/90 px-3 py-2 text-slate-700 shadow-xs transition-colors hover:border-slate-300"
              >
                <Phone className="h-4 w-4 shrink-0" style={{ color: theme.primary }} />
                <span>{library.contactNumber}</span>
              </a>
            )}
            {library.email && (
              <a
                href={`mailto:${library.email}`}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white/90 px-3 py-2 text-xs text-slate-700 shadow-xs transition-colors hover:border-slate-300"
              >
                <Mail className="h-4 w-4 shrink-0" style={{ color: theme.primary }} />
                <span className="break-all">{library.email}</span>
              </a>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5">
          {website?.googleMapsUrl && (
            <a href={website.googleMapsUrl} target="_blank" rel="noreferrer">
              <Button
                size="default"
                variant="outline"
                className="gap-2 rounded-xl border-slate-300 bg-white font-semibold hover:bg-slate-50"
              >
                <MapPin className="h-4 w-4" style={{ color: theme.primary }} />
                Open Google Maps
              </Button>
            </a>
          )}
          {whatsappClean && (
            <a href={`https://wa.me/${whatsappClean}`} target="_blank" rel="noreferrer">
              <Button
                size="default"
                className="gap-2 rounded-xl font-semibold shadow-md transition-transform hover:-translate-y-0.5"
                style={{ backgroundColor: theme.primary, color: theme.primaryContrast }}
              >
                <MessageCircle className="h-4 w-4" />
                Talk on WhatsApp
              </Button>
            </a>
          )}
        </div>
      </div>
    </section>
  );
}
