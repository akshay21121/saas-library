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
  Lock,
  MapPin,
  MessageCircle,
  Phone,
  Sparkles,
  Users,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getClientHostClassification } from '@/lib/host';
import { fetchPublicTenantSiteApi } from '@/lib/platformGrowthApi';

export function TenantPublicWebsitePage() {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams] = useSearchParams();
  const isPreview = searchParams.get('preview') === 'true';
  const [sliderIndex, setSliderIndex] = useState(0);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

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
          <section key="announcements" className="mx-auto max-w-6xl px-4 pt-8">
            <Card className="border-amber-200 bg-amber-50/70">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base text-amber-950">
                  <Bell className="h-4 w-4 text-amber-700" />
                  {sectionTitle('ANNOUNCEMENTS', 'Notice Board & Announcements')}
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 md:grid-cols-2">
                {announcements.map((a) => (
                  <div key={a.id} className="rounded-lg border border-amber-200 bg-white p-3 text-sm">
                    <div className="flex items-center gap-2">
                      {a.badgeText && <Badge variant="warning">{a.badgeText}</Badge>}
                      <span className="font-semibold text-slate-900">{a.title}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">{a.body}</p>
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
          <section key="stats" className="mx-auto max-w-6xl px-4 pt-8">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardContent className="flex items-center gap-3 py-4">
                  <Building2 className="h-8 w-8" style={{ color: primary }} />
                  <div>
                    <div className="text-2xl font-bold">{stats.totalSeats}</div>
                    <div className="text-xs text-muted-foreground">Total Study Seats</div>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex items-center gap-3 py-4">
                  <Clock className="h-8 w-8" style={{ color: primary }} />
                  <div>
                    <div className="text-2xl font-bold">{stats.totalShifts}</div>
                    <div className="text-xs text-muted-foreground">Flexible Study Shifts</div>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex items-center gap-3 py-4">
                  <Users className="h-8 w-8" style={{ color: primary }} />
                  <div>
                    <div className="text-2xl font-bold">{stats.activeMembersCount}</div>
                    <div className="text-xs text-muted-foreground">Active Members</div>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex items-center gap-3 py-4">
                  <CheckCircle2 className="h-8 w-8 text-emerald-600" />
                  <div>
                    <div className="text-2xl font-bold text-emerald-700">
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
        <section key="about" id="about" className="mx-auto max-w-6xl px-4 pt-10">
          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>{sectionTitle('ABOUT', `About ${library.name}`)}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm text-muted-foreground">
                <p>
                  {website?.aboutText ||
                    `${library.name} provides a peaceful, distraction-free study environment with dedicated seats and flexible shifts.`}
                </p>
                {website?.openingHours && (
                  <p className="flex items-center gap-2 font-medium text-foreground">
                    <Clock className="h-4 w-4 text-primary" />
                    Opening Hours: {website.openingHours}
                  </p>
                )}
              </CardContent>
            </Card>

            {isSectionEnabled('FACILITIES') && (
              <Card id="facilities">
                <CardHeader>
                  <CardTitle>{sectionTitle('FACILITIES', 'Facilities & Amenities')}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                  {(website?.facilities ?? []).length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      High-speed WiFi, Quiet Reading Hall, Dedicated Cabins, CCTV Security, Filtered
                      Drinking Water.
                    </p>
                  ) : (
                    website?.facilities.map((f) => (
                      <Badge key={f} variant="outline" className="gap-1 px-3 py-1">
                        <CheckCircle2 className="h-3 w-3 text-emerald-600" />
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
        <section key="availability" id="availability" className="mx-auto max-w-6xl px-4 pt-10">
          <Card>
            <CardHeader>
              <CardTitle>{sectionTitle('SEAT_AVAILABILITY', 'Live Seat Availability')}</CardTitle>
              <CardDescription>Updated dynamically from our floor seat allocations</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-3">
              {seatAvailability.map((slot) => (
                <div key={slot.shiftId} className="rounded-lg border bg-white p-4">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">{slot.name}</span>
                    <Badge variant={slot.availableSeats > 0 ? 'success' : 'secondary'}>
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
        <section key="pricing" id="plans" className="mx-auto max-w-6xl px-4 pt-10">
          <Card>
            <CardHeader>
              <CardTitle>{sectionTitle('PRICING', 'Membership Plans & Fees')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-3">
              {pricing.map((plan) => (
                <div key={plan.id} className="rounded-lg border bg-white p-4 shadow-xs">
                  <h3 className="font-semibold text-slate-900">{plan.name}</h3>
                  <p className="text-xs text-muted-foreground">{plan.shiftName}</p>
                  <p className="mt-2 text-2xl font-bold" style={{ color: primary }}>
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
          <section key="offers" className="mx-auto max-w-6xl px-4 pt-10">
            <div className="grid gap-4 md:grid-cols-2">
              {offers.map((offer) => (
                <Card key={offer.id} className="border-amber-300 bg-amber-50/50">
                  <CardContent className="flex items-start justify-between py-5">
                    <div>
                      <div className="flex items-center gap-2 font-semibold text-slate-900">
                        <Sparkles className="h-4 w-4 text-amber-600" />
                        {offer.title}
                      </div>
                      {offer.description && (
                        <p className="mt-1 text-xs text-muted-foreground">{offer.description}</p>
                      )}
                    </div>
                    {offer.badgeText && <Badge variant="warning">{offer.badgeText}</Badge>}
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
          <section key="gallery" id="gallery" className="mx-auto max-w-6xl px-4 pt-10">
            <Card>
              <CardHeader>
                <CardTitle>{sectionTitle('GALLERY', 'Library Photo Gallery')}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {gallery.map((item) => (
                  <div key={item.id} className="overflow-hidden rounded-lg border bg-white">
                    <img
                      src={item.imageUrl}
                      alt={item.title || library.name}
                      className="h-44 w-full object-cover"
                    />
                    {item.title && (
                      <div className="px-3 py-2 text-xs font-medium text-slate-700">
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
          <section key="testimonials" className="mx-auto max-w-6xl px-4 pt-10">
            <Card>
              <CardHeader>
                <CardTitle>{sectionTitle('TESTIMONIALS', 'What Students Say')}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-2">
                {testimonials.map((t) => (
                  <div key={t.id} className="rounded-lg border bg-white p-4">
                    <p className="text-sm italic text-slate-700">“{t.quote}”</p>
                    <div className="mt-3 text-xs font-semibold text-slate-900">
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
          <section key="faq" id="faq" className="mx-auto max-w-6xl px-4 pt-10">
            <Card>
              <CardHeader>
                <CardTitle>{sectionTitle('FAQ', 'Frequently Asked Questions')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {faqs.map((faq, idx) => {
                  const open = openFaqIdx === idx;
                  return (
                    <div key={faq.id} className="rounded-lg border bg-white">
                      <button
                        type="button"
                        onClick={() => setOpenFaqIdx(open ? null : idx)}
                        className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-slate-900"
                      >
                        <span>{faq.question}</span>
                        {open ? (
                          <ChevronUp className="h-4 w-4 text-slate-500" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-slate-500" />
                        )}
                      </button>
                      {open && (
                        <div className="border-t px-4 py-2.5 text-xs text-muted-foreground">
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
        <section key="contact" id="contact" className="mx-auto max-w-6xl px-4 pt-10 pb-12">
          <Card>
            <CardHeader>
              <CardTitle>{sectionTitle('CONTACT', 'Visit Us & Contact Details')}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center justify-between gap-4 text-sm">
              <div className="space-y-1.5">
                {library.address && (
                  <p className="flex items-center gap-2 text-slate-700">
                    <MapPin className="h-4 w-4 text-muted-foreground" />
                    {library.address}, {library.city}
                  </p>
                )}
                {library.contactNumber && (
                  <p className="flex items-center gap-2 text-slate-700">
                    <Phone className="h-4 w-4 text-muted-foreground" />
                    {library.contactNumber}
                  </p>
                )}
                {library.email && (
                  <p className="text-xs text-muted-foreground">{library.email}</p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {website?.googleMapsUrl && (
                  <a href={website.googleMapsUrl} target="_blank" rel="noreferrer">
                    <Button variant="outline">Open Google Maps</Button>
                  </a>
                )}
                {whatsappClean && (
                  <a
                    href={`https://wa.me/${whatsappClean}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Button className="gap-2" style={{ backgroundColor: primary }}>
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

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top Library Navigation Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3">
          <div className="flex items-center gap-3">
            {library.logoUrl ? (
              <img
                src={library.logoUrl}
                alt={library.name}
                className="h-9 w-9 rounded-lg border object-contain p-0.5"
              />
            ) : (
              <div
                className="flex h-9 w-9 items-center justify-center rounded-lg text-sm font-bold text-white"
                style={{ backgroundColor: primary }}
              >
                {library.name.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div>
              <div className="text-sm font-bold text-slate-900">{library.name}</div>
              {library.city && <div className="text-[11px] text-slate-500">{library.city}</div>}
            </div>
          </div>

          <nav className="hidden items-center gap-5 text-xs font-medium text-slate-600 md:flex">
            <a href="#about" className="hover:text-slate-900">
              About
            </a>
            <a href="#facilities" className="hover:text-slate-900">
              Facilities
            </a>
            <a href="#availability" className="hover:text-slate-900">
              Seats
            </a>
            <a href="#plans" className="hover:text-slate-900">
              Fees
            </a>
            {gallery.length > 0 && (
              <a href="#gallery" className="hover:text-slate-900">
                Gallery
              </a>
            )}
            {faqs.length > 0 && (
              <a href="#faq" className="hover:text-slate-900">
                FAQ
              </a>
            )}
            <a href="#contact" className="hover:text-slate-900">
              Contact
            </a>
          </nav>

          <Link to={ownerLoginUrl}>
            <Button size="sm" variant="outline" className="gap-1.5 text-xs">
              <Lock className="h-3.5 w-3.5" />
              Owner Login
            </Button>
          </Link>
        </div>
      </header>

      {/* Hero / Slider Banner */}
      {isSectionEnabled('HERO') && (
        <section
          className="relative overflow-hidden px-4 py-14 text-white"
          style={{
            background: `linear-gradient(135deg, ${primary} 0%, ${accent} 100%)`,
          }}
        >
          <div className="mx-auto grid max-w-6xl items-center gap-8 md:grid-cols-12">
            <div className="space-y-4 md:col-span-7">
              <div className="flex flex-wrap items-center gap-2">
                {isPreview && <Badge variant="warning">Owner Preview Mode</Badge>}
                {library.city && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-0.5 text-xs">
                    <MapPin className="h-3 w-3" /> {library.city}, {library.country}
                  </span>
                )}
              </div>
              <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
                {activeSlide ? activeSlide.title : library.name}
              </h1>
              <p className="max-w-2xl text-sm text-white/90 sm:text-base">
                {activeSlide?.subtitle ||
                  website?.tagline ||
                  'Quiet, comfortable study library with flexible shift timings and reserved seats.'}
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                {whatsappClean && (
                  <a
                    href={`https://wa.me/${whatsappClean}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Button variant="secondary" className="gap-2">
                      <MessageCircle className="h-4 w-4" />
                      Book a Seat on WhatsApp
                    </Button>
                  </a>
                )}
                <a href="#availability">
                  <Button
                    variant="outline"
                    className="border-white/40 bg-white/10 text-white hover:bg-white/20"
                  >
                    Check Live Availability
                  </Button>
                </a>
                {activeSlide?.ctaLabel && activeSlide.ctaUrl && (
                  <a href={activeSlide.ctaUrl} target="_blank" rel="noreferrer">
                    <Button variant="secondary">{activeSlide.ctaLabel}</Button>
                  </a>
                )}
              </div>
            </div>

            {activeSlide?.imageUrl && (
              <div className="relative md:col-span-5">
                <img
                  src={activeSlide.imageUrl}
                  alt={activeSlide.title}
                  className="h-64 w-full rounded-xl border border-white/20 object-cover shadow-xl"
                />
                {sliders.length > 1 && (
                  <div className="mt-2 flex items-center justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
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
                      onClick={() => setSliderIndex((prev) => (prev + 1) % sliders.length)}
                    >
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Dynamic Sections */}
      <div>{sortedRenderableBlocks.map((b) => b.render())}</div>

      {/* Branded Footer */}
      <footer className="border-t bg-slate-900 px-4 py-8 text-xs text-slate-400">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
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
