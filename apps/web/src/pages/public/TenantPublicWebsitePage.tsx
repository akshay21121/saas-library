import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock, Globe, MapPin, MessageCircle, Sparkles } from 'lucide-react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { fetchPublicTenantSiteApi } from '@/lib/platformGrowthApi';

export function TenantPublicWebsitePage() {
  const { slug: routeSlug } = useParams();
  const [searchParams] = useSearchParams();
  const slug = routeSlug ?? searchParams.get('slug') ?? undefined;
  const preview = searchParams.get('preview') === 'true';

  const siteQuery = useQuery({
    queryKey: ['public-tenant-site', slug, preview],
    queryFn: () => fetchPublicTenantSiteApi({ slug, preview }),
    retry: false,
  });

  if (siteQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        Loading library website...
      </div>
    );
  }

  if (siteQuery.isError || !siteQuery.data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-2 p-6 text-center">
        <Globe className="h-10 w-10 text-muted-foreground" />
        <h1 className="text-xl font-bold">Library Website Unavailable</h1>
        <p className="text-sm text-muted-foreground">
          This study library microsite is not published yet or its domain is not verified.
        </p>
      </div>
    );
  }

  const { library, website, offers, faqs, pricing, seatAvailability } = siteQuery.data;
  const primary = website?.primaryColor ?? '#2563eb';
  const facilities = Array.isArray(website?.facilities) ? website.facilities : [];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            {library.logoUrl && (
              <img
                src={library.logoUrl}
                alt={library.name}
                className="h-10 w-10 rounded object-contain"
              />
            )}
            <div>
              <h1 className="text-lg font-bold">{library.name}</h1>
              {library.city && (
                <p className="text-xs text-slate-500">
                  {library.city}, {library.country}
                </p>
              )}
            </div>
          </div>
          {website?.openingHours && (
            <Badge variant="outline">
              <Clock className="mr-1.5 h-3.5 w-3.5" />
              {website.openingHours}
            </Badge>
          )}
        </div>
      </header>

      <section
        className="px-4 py-12 text-white sm:px-6"
        style={{ backgroundColor: primary }}
      >
        <div className="mx-auto max-w-6xl space-y-3">
          <h2 className="text-3xl font-bold sm:text-4xl">{library.name}</h2>
          <p className="max-w-2xl text-base text-white/90">
            {website?.tagline ??
              'Focused, quiet study spaces built for competitive exam preparation.'}
          </p>
          {library.address && (
            <p className="flex items-center gap-1.5 text-sm text-white/85">
              <MapPin className="h-4 w-4" />
              {library.address}
            </p>
          )}
        </div>
      </section>

      <main className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6">
        {offers.length > 0 && (
          <section className="space-y-3">
            <h3 className="flex items-center gap-2 text-lg font-bold">
              <Sparkles className="h-5 w-5 text-amber-500" />
              Active Offers
            </h3>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {offers.map((offer) => (
                <Card key={offer.id} className="border-amber-200 bg-amber-50/40">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle className="text-base">{offer.title}</CardTitle>
                      {offer.badgeText && <Badge variant="warning">{offer.badgeText}</Badge>}
                    </div>
                  </CardHeader>
                  {offer.description && (
                    <CardContent className="text-xs text-slate-600">
                      {offer.description}
                    </CardContent>
                  )}
                </Card>
              ))}
            </div>
          </section>
        )}

        <section className="space-y-3">
          <h3 className="text-lg font-bold">Live Seat Availability</h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {seatAvailability.map((shift) => (
              <Card key={shift.shiftId}>
                <CardContent className="pt-5">
                  <p className="text-sm font-semibold">
                    {shift.shortLabel} — {shift.name}
                  </p>
                  <p className="text-xs text-slate-500">
                    {shift.startTime} – {shift.endTime}
                  </p>
                  <p className="mt-2 text-xl font-bold text-emerald-600">
                    {shift.availableSeats} / {shift.totalSeats} seats open
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {(website?.aboutText || facilities.length > 0) && (
          <section className="grid gap-6 md:grid-cols-2">
            {website?.aboutText && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">About Us</CardTitle>
                </CardHeader>
                <CardContent className="whitespace-pre-line text-sm text-slate-600">
                  {website.aboutText}
                </CardContent>
              </Card>
            )}
            {facilities.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Facilities</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                  {facilities.map((fac) => (
                    <Badge key={fac} variant="outline" className="gap-1">
                      <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                      {fac}
                    </Badge>
                  ))}
                </CardContent>
              </Card>
            )}
          </section>
        )}

        {pricing.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-lg font-bold">Membership Plans &amp; Fees</h3>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {pricing.map((plan) => (
                <Card key={plan.id}>
                  <CardContent className="pt-5">
                    <p className="font-semibold">{plan.name}</p>
                    <p className="text-xs text-slate-500">
                      {plan.shiftName} • {plan.durationType}
                    </p>
                    <p className="mt-2 text-2xl font-bold">
                      {library.currency} {plan.baseAmount}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>
        )}

        {faqs.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-lg font-bold">Frequently Asked Questions</h3>
            <div className="space-y-2">
              {faqs.map((faq) => (
                <Card key={faq.id}>
                  <CardContent className="pt-4">
                    <p className="text-sm font-semibold">{faq.question}</p>
                    <p className="mt-1 text-xs text-slate-600">{faq.answer}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>
        )}
      </main>

      {website?.whatsappNumber && (
        <a
          href={`https://wa.me/${website.whatsappNumber.replace(/[^\d]/g, '')}`}
          target="_blank"
          rel="noreferrer"
          className="fixed bottom-5 right-5 flex items-center gap-2 rounded-full bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-lg hover:bg-emerald-700"
        >
          <MessageCircle className="h-4 w-4" />
          WhatsApp Us
        </a>
      )}
    </div>
  );
}
