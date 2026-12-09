import { useQuery } from '@tanstack/react-query';
import {
  Bell,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  MapPin,
  Menu,
  MessageCircle,
  Phone,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { applyDocumentFavicon, DEFAULT_FAVICON_URL } from '@/lib/favicon';
import { getClientHostClassification } from '@/lib/host';
import { fetchPublicTenantSiteApi } from '@/lib/platformGrowthApi';

const SITE_CONTAINER_CLASS =
  'mx-auto w-full max-w-[1680px] px-3.5 sm:px-5 lg:px-6 xl:px-8 2xl:px-12';

export function TenantPublicWebsitePage() {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams] = useSearchParams();
  const isPreview = searchParams.get('preview') === 'true';
  const [sliderIndex, setSliderIndex] = useState(0);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const siteQuery = useQuery({
    queryKey: ['public-tenant-site', slug ?? 'host', isPreview],
    queryFn: () => fetchPublicTenantSiteApi({ slug, preview: isPreview }),
    retry: false,
  });

  const data = siteQuery.data;
  const hostInfo = getClientHostClassification();
  const isDedicatedTenantHost =
    hostInfo.kind === 'TENANT_SUBDOMAIN' || hostInfo.kind === 'CUSTOM_DOMAIN';

  const sliders = data?.sliders ?? [];
  useEffect(() => {
    if (sliders.length <= 1) return;
    const timer = window.setInterval(() => {
      setSliderIndex((prev) => (prev + 1) % sliders.length);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [sliders.length]);

  useEffect(() => {
    if (!data) return;
    document.title = data.website?.seoTitle || `${data.library.name} — Study Library`;
    const versionTag = data.website?.updatedAt
      ? new Date(data.website.updatedAt).getTime()
      : data.library.id;
    applyDocumentFavicon(data.website?.faviconUrl, versionTag);
    return () => {
      applyDocumentFavicon(DEFAULT_FAVICON_URL);
    };
  }, [data]);

  if (siteQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-muted-foreground">
        Loading library website...
      </div>
    );
  }

  if (siteQuery.isError || !data) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <Card>
          <CardHeader>
            <CardTitle>Library Website Not Available</CardTitle>
            <CardDescription>
              This study library website has not been published yet or the domain is not mapped.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link to="/">
              <Button variant="outline">Back to LibraryPilot</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const {
    library,
    website,
    offers,
    faqs,
    gallery,
    testimonials,
    announcements = [],
    stats,
    pricing,
    seatAvailability,
    sections = [],
  } = data;

  const primary = website?.primaryColor ?? '#1e3a8a';
  const accent = website?.accentColor ?? '#0f172a';
  const whatsappClean = website?.whatsappNumber?.replace(/[^\d]/g, '') ?? '';
  const ownerLoginUrl = isDedicatedTenantHost ? '/login' : `/login?slug=${library.subdomainSlug}`;

  const activeSlide = sliders.length > 0 ? sliders[sliderIndex % sliders.length] : null;

  const isSectionEnabled = (type: string) => {
    if (sections.length === 0) return true;
    const match = sections.find((s) => s.type === type);
    return match ? match.isEnabled : true;
  };

  const sectionOrder = (type: string) => {
    const match = sections.find((s) => s.type === type);
    return match ? match.sortOrder : 999;
  };

  const sectionTitle = (type: string, fallback: string) => {
    const match = sections.find((s) => s.type === type);
    return match?.title?.trim() || fallback;
  };

  const orderedBlocks: Array<{ key: string; order: number; render: () => ReactNode }> = [
    {
      key: 'ANNOUNCEMENTS',
      order: sectionOrder('ANNOUNCEMENTS'),
      render: () =>
        announcements.length > 0 ? (
          <section key="announcements" className="min-w-0">
            <Card className="border-amber-200 bg-amber-50/70">
              <CardHeader className="px-4 pt-3.5 pb-2 sm:px-5">
                <CardTitle className="flex items-center gap-2 text-base text-amber-950">
                  <Bell className="h-4 w-4 shrink-0 text-amber-700" />
                  {sectionTitle('ANNOUNCEMENTS', 'Notice Board & Announcements')}
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-2.5 px-4 pb-4 pt-0 sm:px-5 md:grid-cols-2">
                {announcements.map((a) => (
                  <div key={a.id} className="min-w-0 rounded-lg border border-amber-200 bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      {a.badgeText && <Badge variant="warning">{a.badgeText}</Badge>}
                      <span className="break-words font-semibold text-slate-900">{a.title}</span>
                    </div>
                    <p className="mt-1 break-words text-xs text-slate-600">{a.body}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          </section>
        ) : null,
    },
    {
      key: 'STATS',
      order: sectionOrder('STATS'),
      render: () =>
        stats ? (
          <section key="stats" className="min-w-0">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Card>
                <CardContent className="flex items-center gap-3 px-4 py-3">
                  <Building2 className="h-7 w-7 shrink-0" style={{ color: primary }} />
                  <div className="min-w-0">
                    <div className="text-xl font-bold sm:text-2xl">{stats.totalSeats}</div>
                    <div className="text-xs text-muted-foreground">Total Study Seats</div>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex items-center gap-3 px-4 py-3">
                  <Clock className="h-7 w-7 shrink-0" style={{ color: primary }} />
                  <div className="min-w-0">
                    <div className="text-xl font-bold sm:text-2xl">{stats.totalShifts}</div>
                    <div className="text-xs text-muted-foreground">Flexible Study Shifts</div>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex items-center gap-3 px-4 py-3">
                  <Users className="h-7 w-7 shrink-0" style={{ color: primary }} />
                  <div className="min-w-0">
                    <div className="text-xl font-bold sm:text-2xl">{stats.activeMembersCount}</div>
                    <div className="text-xs text-muted-foreground">Active Members</div>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex items-center gap-3 px-4 py-3">
                  <CheckCircle2 className="h-7 w-7 shrink-0 text-emerald-600" />
                  <div className="min-w-0">
                    <div className="text-xl font-bold text-emerald-700 sm:text-2xl">
                      {stats.openSlotsAcrossShifts}
                    </div>
                    <div className="text-xs text-muted-foreground">Open Shift Slots</div>
                  </div>
                </CardContent>
              </Card>
            </div>
          </section>
        ) : null,
    },
    {
      key: 'ABOUT',
      order: sectionOrder('ABOUT'),
      render: () => (
        <section key="about" id="about" className="min-w-0 scroll-mt-16">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader className="px-4 pt-4 pb-2 sm:px-5">
                <CardTitle className="text-lg">
                  {sectionTitle('ABOUT', `About ${library.name}`)}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5 px-4 pb-4 pt-0 text-sm text-muted-foreground sm:px-5">
                <p className="max-w-prose break-words leading-relaxed">
                  {website?.aboutText ||
                    `${library.name} provides a peaceful, distraction-free study environment with dedicated seats and flexible shifts.`}
                </p>
                {website?.openingHours && (
                  <p className="flex items-center gap-2 font-medium text-foreground">
                    <Clock className="h-4 w-4 shrink-0 text-primary" />
                    <span>Opening Hours: {website.openingHours}</span>
                  </p>
                )}
              </CardContent>
            </Card>

            {isSectionEnabled('FACILITIES') && (
              <Card id="facilities" className="scroll-mt-16">
                <CardHeader className="px-4 pt-4 pb-2 sm:px-5">
                  <CardTitle className="text-lg">
                    {sectionTitle('FACILITIES', 'Facilities & Amenities')}
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2 px-4 pb-4 pt-0 sm:px-5">
                  {(website?.facilities ?? []).length === 0 ? (
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      High-speed WiFi, Quiet Reading Hall, Dedicated Cabins, CCTV Security, Filtered
                      Drinking Water.
                    </p>
                  ) : (
                    website?.facilities.map((f) => (
                      <Badge key={f} variant="outline" className="gap-1 px-2.5 py-1">
                        <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-600" />
                        {f}
                      </Badge>
                    ))
                  )}
                </CardContent>
              </Card>
            )}
          </div>
        </section>
      ),
    },
    {
      key: 'SEAT_AVAILABILITY',
      order: sectionOrder('SEAT_AVAILABILITY'),
      render: () => (
        <section key="availability" id="availability" className="min-w-0 scroll-mt-16">
          <Card>
            <CardHeader className="px-4 pt-4 pb-2.5 sm:px-5">
              <CardTitle className="text-lg">
                {sectionTitle('SEAT_AVAILABILITY', 'Live Seat Availability')}
              </CardTitle>
              <CardDescription>Updated dynamically from our floor seat allocations</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 px-4 pb-4 pt-0 sm:grid-cols-2 sm:px-5 lg:grid-cols-3">
              {seatAvailability.map((slot) => (
                <div key={slot.shiftId} className="min-w-0 rounded-lg border bg-white p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-slate-900">{slot.name}</span>
                    <Badge variant={slot.availableSeats > 0 ? 'success' : 'secondary'} className="shrink-0">
                      {slot.availableSeats} Available
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {slot.startTime} – {slot.endTime} • Total {slot.totalSeats} seats
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>
        </section>
      ),
    },
    {
      key: 'PRICING',
      order: sectionOrder('PRICING'),
      render: () => (
        <section key="pricing" id="plans" className="min-w-0 scroll-mt-16">
          <Card>
            <CardHeader className="px-4 pt-4 pb-2.5 sm:px-5">
              <CardTitle className="text-lg">
                {sectionTitle('PRICING', 'Membership Plans & Fees')}
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 px-4 pb-4 pt-0 sm:grid-cols-2 sm:px-5 lg:grid-cols-3">
              {pricing.map((plan) => (
                <div key={plan.id} className="min-w-0 rounded-lg border bg-white p-3.5 shadow-xs">
                  <h3 className="font-semibold text-slate-900">{plan.name}</h3>
                  <p className="text-xs text-muted-foreground">{plan.shiftName}</p>
                  <p className="mt-1.5 text-xl font-bold sm:text-2xl" style={{ color: primary }}>
                    {library.currency} {Number(plan.baseAmount).toLocaleString()}
                  </p>
                  {Number(plan.admissionFee) > 0 && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      + {library.currency} {Number(plan.admissionFee).toLocaleString()} one-time admission
                    </p>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        </section>
      ),
    },
    {
      key: 'OFFERS',
      order: sectionOrder('OFFERS'),
      render: () =>
        offers.length > 0 ? (
          <section key="offers" className="min-w-0">
            <div className="grid gap-3 md:grid-cols-2">
              {offers.map((offer) => (
                <Card key={offer.id} className="border-amber-300 bg-amber-50/50">
                  <CardContent className="flex items-start justify-between gap-2 px-4 py-3.5 sm:px-5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 font-semibold text-slate-900">
                        <Sparkles className="h-4 w-4 shrink-0 text-amber-600" />
                        <span className="break-words">{offer.title}</span>
                      </div>
                      {offer.description && (
                        <p className="mt-1 break-words text-xs text-muted-foreground">{offer.description}</p>
                      )}
                    </div>
                    {offer.badgeText && (
                      <Badge variant="warning" className="shrink-0">
                        {offer.badgeText}
                      </Badge>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>
        ) : null,
    },
    {
      key: 'GALLERY',
      order: sectionOrder('GALLERY'),
      render: () =>
        gallery.length > 0 ? (
          <section key="gallery" id="gallery" className="min-w-0 scroll-mt-16">
            <Card>
              <CardHeader className="px-4 pt-4 pb-2.5 sm:px-5">
                <CardTitle className="text-lg">
                  {sectionTitle('GALLERY', 'Library Photo Gallery')}
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 px-4 pb-4 pt-0 sm:grid-cols-2 sm:px-5 lg:grid-cols-3">
                {gallery.map((item) => (
                  <div key={item.id} className="min-w-0 overflow-hidden rounded-lg border bg-white">
                    <img
                      src={item.imageUrl}
                      alt={item.title || library.name}
                      className="aspect-[16/10] w-full object-cover"
                    />
                    {item.title && (
                      <div className="truncate px-3 py-2 text-xs font-medium text-slate-700">
                        {item.title}
                      </div>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          </section>
        ) : null,
    },
    {
      key: 'TESTIMONIALS',
      order: sectionOrder('TESTIMONIALS'),
      render: () =>
        testimonials.length > 0 ? (
          <section key="testimonials" className="min-w-0">
            <Card>
              <CardHeader className="px-4 pt-4 pb-2.5 sm:px-5">
                <CardTitle className="text-lg">
                  {sectionTitle('TESTIMONIALS', 'What Students Say')}
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 px-4 pb-4 pt-0 sm:px-5 md:grid-cols-2">
                {testimonials.map((t) => (
                  <div key={t.id} className="min-w-0 rounded-lg border bg-white p-3.5">
                    <p className="break-words text-sm italic text-slate-700">“{t.quote}”</p>
                    <div className="mt-2 text-xs font-semibold text-slate-900">
                      {t.author}
                      {t.role ? <span className="font-normal text-slate-500"> • {t.role}</span> : ''}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </section>
        ) : null,
    },
    {
      key: 'FAQ',
      order: sectionOrder('FAQ'),
      render: () =>
        faqs.length > 0 ? (
          <section key="faq" id="faq" className="min-w-0 scroll-mt-16">
            <Card>
              <CardHeader className="px-4 pt-4 pb-2.5 sm:px-5">
                <CardTitle className="text-lg">
                  {sectionTitle('FAQ', 'Frequently Asked Questions')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 px-4 pb-4 pt-0 sm:px-5">
                {faqs.map((faq, idx) => {
                  const open = openFaqIdx === idx;
                  return (
                    <div key={faq.id} className="rounded-lg border bg-white">
                      <button
                        type="button"
                        onClick={() => setOpenFaqIdx(open ? null : idx)}
                        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-sm font-medium text-slate-900"
                      >
                        <span className="min-w-0 break-words">{faq.question}</span>
                        {open ? (
                          <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
                        ) : (
                          <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                        )}
                      </button>
                      {open && (
                        <div className="border-t px-3.5 py-2 text-xs leading-relaxed text-muted-foreground">
                          {faq.answer}
                        </div>
                      )}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </section>
        ) : null,
    },
    {
      key: 'CONTACT',
      order: sectionOrder('CONTACT'),
      render: () => (
        <section key="contact" id="contact" className="min-w-0 scroll-mt-16">
          <Card>
            <CardHeader className="px-4 pt-4 pb-2 sm:px-5">
              <CardTitle className="text-lg">
                {sectionTitle('CONTACT', 'Visit Us & Contact Details')}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center justify-between gap-4 px-4 pb-4 pt-0 text-sm sm:px-5">
              <div className="min-w-0 space-y-1">
                {library.address && (
                  <p className="flex items-start gap-2 break-words text-slate-700">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <span>
                      {library.address}
                      {library.city ? `, ${library.city}` : ''}
                    </span>
                  </p>
                )}
                {library.contactNumber && (
                  <p className="flex items-center gap-2 text-slate-700">
                    <Phone className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span>{library.contactNumber}</span>
                  </p>
                )}
                {library.email && (
                  <p className="break-all text-xs text-muted-foreground">{library.email}</p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {website?.googleMapsUrl && (
                  <a href={website.googleMapsUrl} target="_blank" rel="noreferrer">
                    <Button size="sm" variant="outline">
                      Open Google Maps
                    </Button>
                  </a>
                )}
                {whatsappClean && (
                  <a
                    href={`https://wa.me/${whatsappClean}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Button size="sm" className="gap-2" style={{ backgroundColor: primary }}>
                      <MessageCircle className="h-4 w-4" />
                      Talk on WhatsApp
                    </Button>
                  </a>
                )}
              </div>
            </CardContent>
          </Card>
        </section>
      ),
    },
  ];

  const sortedRenderableBlocks = orderedBlocks
    .filter((block) => isSectionEnabled(block.key))
    .sort((a, b) => a.order - b.order);

  const navItems = [
    { href: '#about', label: 'About', show: true },
    { href: '#facilities', label: 'Facilities', show: isSectionEnabled('FACILITIES') },
    { href: '#availability', label: 'Seats', show: true },
    { href: '#plans', label: 'Fees', show: true },
    { href: '#gallery', label: 'Gallery', show: gallery.length > 0 },
    { href: '#faq', label: 'FAQ', show: faqs.length > 0 },
    { href: '#contact', label: 'Contact', show: true },
  ].filter((item) => item.show);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      {/* Top Library Navigation Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className={`${SITE_CONTAINER_CLASS} flex items-center justify-between gap-4 py-2.5`}>
          <div className="flex min-w-0 items-center gap-2.5">
            {library.logoUrl ? (
              <img
                src={library.logoUrl}
                alt={library.name}
                className="h-9 w-9 shrink-0 rounded-lg border object-contain p-0.5"
              />
            ) : (
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-bold text-white"
                style={{ backgroundColor: primary }}
              >
                {library.name.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-slate-900">{library.name}</div>
              {library.city && <div className="truncate text-[11px] text-slate-500">{library.city}</div>}
            </div>
          </div>

          <nav aria-label="Library navigation" className="hidden items-center gap-5 text-xs font-medium text-slate-600 md:flex">
            {navItems.map((item) => (
              <a key={item.href} href={item.href} className="whitespace-nowrap transition-colors hover:text-slate-900">
                {item.label}
              </a>
            ))}
          </nav>

          <button
            type="button"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen((prev) => !prev)}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 md:hidden"
          >
            {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>

        {mobileNavOpen && (
          <nav
            aria-label="Mobile library navigation"
            className="border-t border-slate-200 bg-white py-2.5 md:hidden"
          >
            <div className={`${SITE_CONTAINER_CLASS} flex flex-wrap gap-x-4 gap-y-2 text-xs font-medium text-slate-700`}>
              {navItems.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileNavOpen(false)}
                  className="py-1 hover:text-slate-900"
                >
                  {item.label}
                </a>
              ))}
            </div>
          </nav>
        )}
      </header>

      {/* Hero / Slider Banner */}
      {isSectionEnabled('HERO') && (
        <section
          className="relative py-6 text-white sm:py-8 lg:py-9"
          style={{
            background: `linear-gradient(135deg, ${primary} 0%, ${accent} 100%)`,
          }}
        >
          <div
            className={`${SITE_CONTAINER_CLASS} grid items-center gap-6 ${
              activeSlide?.imageUrl ? 'md:grid-cols-2 lg:gap-10' : ''
            }`}
          >
            <div className={`min-w-0 space-y-2.5 ${activeSlide?.imageUrl ? '' : 'max-w-2xl'}`}>
              {(isPreview || library.city) && (
                <div className="flex flex-wrap items-center gap-2">
                  {isPreview && <Badge variant="warning">Owner Preview Mode</Badge>}
                  {library.city && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-xs">
                      <MapPin className="h-3 w-3 shrink-0" /> {library.city}, {library.country}
                    </span>
                  )}
                </div>
              )}
              <h1 className="break-words text-2xl font-bold tracking-tight sm:text-3xl lg:text-4xl">
                {activeSlide ? activeSlide.title : library.name}
              </h1>
              <p className="max-w-prose break-words text-sm leading-relaxed text-white/90 sm:text-base">
                {activeSlide?.subtitle ||
                  website?.tagline ||
                  'Quiet, comfortable study library with flexible shift timings and reserved seats.'}
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                {whatsappClean && (
                  <a
                    href={`https://wa.me/${whatsappClean}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Button size="sm" variant="secondary" className="gap-2">
                      <MessageCircle className="h-4 w-4" />
                      Book a Seat on WhatsApp
                    </Button>
                  </a>
                )}
                <a href="#availability">
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-white/40 bg-white/10 text-white hover:bg-white/20"
                  >
                    Check Live Availability
                  </Button>
                </a>
                {activeSlide?.ctaLabel && activeSlide.ctaUrl && (
                  <a href={activeSlide.ctaUrl} target="_blank" rel="noreferrer">
                    <Button size="sm" variant="secondary">
                      {activeSlide.ctaLabel}
                    </Button>
                  </a>
                )}
              </div>
            </div>

            {activeSlide?.imageUrl && (
              <div className="relative min-w-0">
                <div className="relative overflow-hidden rounded-xl border border-white/20 bg-white/10 shadow-lg">
                  <img
                    src={activeSlide.imageUrl}
                    alt={activeSlide.title}
                    className="aspect-[16/10] max-h-64 w-full object-cover sm:max-h-72 lg:max-h-[320px]"
                  />
                  {sliders.length > 1 && (
                    <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5 rounded-lg bg-slate-900/60 p-1 backdrop-blur-xs">
                      <span className="px-1.5 text-[11px] font-medium text-white/90">
                        {(sliderIndex % sliders.length) + 1}/{sliders.length}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        aria-label="Previous slide"
                        className="h-7 w-7 p-0"
                        onClick={() =>
                          setSliderIndex((prev) => (prev - 1 + sliders.length) % sliders.length)
                        }
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        aria-label="Next slide"
                        className="h-7 w-7 p-0"
                        onClick={() => setSliderIndex((prev) => (prev + 1) % sliders.length)}
                      >
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Dynamic Sections */}
      <main className={`${SITE_CONTAINER_CLASS} flex-1 space-y-4 py-4 sm:space-y-5 sm:py-5`}>
        {sortedRenderableBlocks.map((b) => b.render())}
      </main>

      {/* Branded Footer */}
      <footer className="border-t bg-slate-900 py-5 text-xs text-slate-400">
        <div className={`${SITE_CONTAINER_CLASS} flex flex-wrap items-center justify-between gap-3`}>
          <div>
            <span className="font-semibold text-white">{library.name}</span>
            {library.city ? ` • ${library.city}, ${library.country}` : ''}
          </div>
          <div className="flex items-center gap-4">
            <Link to={ownerLoginUrl} className="hover:text-white">
              Library Owner Portal
            </Link>
            <span>Powered by LibraryPilot</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
