import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { applyDocumentFavicon, DEFAULT_FAVICON_URL } from '@/lib/favicon';
import { getClientHostClassification } from '@/lib/host';
import { fetchPublicTenantSiteApi } from '@/lib/platformGrowthApi';
import { scrollToWebsiteSection } from '@/lib/sliderLinks';
import { buildPublicWebsiteTheme } from '@/lib/tenantTheme';
import {
  WebsiteAboutFacilitiesSection,
  WebsiteAnnouncementsSection,
  WebsiteStatsSection,
} from './website/WebsiteCoreSections';
import {
  PUBLIC_SITE_CONTAINER_CLASS,
  WebsiteFooter,
  WebsiteHeader,
} from './website/WebsiteHeaderFooter';
import { WebsiteHeroSection } from './website/WebsiteHeroSection';
import {
  WebsiteAvailabilitySection,
  WebsiteContactSection,
  WebsiteFaqSection,
  WebsiteGallerySection,
  WebsiteOffersSection,
  WebsitePricingSection,
  WebsiteTestimonialsSection,
} from './website/WebsiteShowcaseSections';

export function TenantPublicWebsitePage() {
  const { slug } = useParams<{ slug: string }>();
  const location = useLocation();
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

  useEffect(() => {
    if (!data || !location.hash) return;
    const rawHash = location.hash.slice(1);
    const frame = window.requestAnimationFrame(() => {
      scrollToWebsiteSection(rawHash, false);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [data, location.hash]);

  if (siteQuery.isLoading) {
    return (
      <div className="md-app-canvas flex min-h-screen items-center justify-center text-sm font-medium text-slate-500">
        Loading library website...
      </div>
    );
  }

  if (siteQuery.isError || !data) {
    return (
      <div className="md-app-canvas flex min-h-screen items-center justify-center px-4 py-16">
        <Card className="w-full max-w-xl overflow-hidden text-center shadow-lg">
          <div className="h-1.5 w-full bg-gradient-to-r from-[#123B60] via-blue-600 to-[#F28C28]" />
          <CardHeader>
            <CardTitle className="font-display text-[#123B60]">
              Library Website Not Available
            </CardTitle>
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

  const theme = buildPublicWebsiteTheme(
    website?.primaryColor,
    website?.accentColor,
    website?.templateKey,
  );
  const whatsappClean = website?.whatsappNumber?.replace(/[^\d]/g, '') ?? '';
  const ownerLoginUrl = isDedicatedTenantHost ? '/login' : `/login?slug=${library.subdomainSlug}`;
  const activeSlide =
    sliders.length > 0 ? (sliders[sliderIndex % sliders.length] ?? null) : null;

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
      render: () => (
        <WebsiteAnnouncementsSection
          key="announcements"
          announcements={announcements}
          title={sectionTitle('ANNOUNCEMENTS', 'Notice Board & Announcements')}
          theme={theme}
        />
      ),
    },
    {
      key: 'STATS',
      order: sectionOrder('STATS'),
      render: () =>
        stats ? <WebsiteStatsSection key="stats" stats={stats} theme={theme} /> : null,
    },
    {
      key: 'ABOUT',
      order: sectionOrder('ABOUT'),
      render: () => (
        <WebsiteAboutFacilitiesSection
          key="about"
          library={library}
          website={website}
          aboutTitle={sectionTitle('ABOUT', `About ${library.name}`)}
          facilitiesTitle={sectionTitle('FACILITIES', 'Facilities & Amenities')}
          showFacilities={isSectionEnabled('FACILITIES')}
          theme={theme}
        />
      ),
    },
    {
      key: 'SEAT_AVAILABILITY',
      order: sectionOrder('SEAT_AVAILABILITY'),
      render: () => (
        <WebsiteAvailabilitySection
          key="availability"
          seatAvailability={seatAvailability}
          title={sectionTitle('SEAT_AVAILABILITY', 'Live Seat Availability')}
          whatsappClean={whatsappClean}
          theme={theme}
        />
      ),
    },
    {
      key: 'PRICING',
      order: sectionOrder('PRICING'),
      render: () => (
        <WebsitePricingSection
          key="pricing"
          pricing={pricing}
          currency={library.currency}
          title={sectionTitle('PRICING', 'Membership Plans & Fees')}
          whatsappClean={whatsappClean}
          theme={theme}
        />
      ),
    },
    {
      key: 'OFFERS',
      order: sectionOrder('OFFERS'),
      render: () => <WebsiteOffersSection key="offers" offers={offers} theme={theme} />,
    },
    {
      key: 'GALLERY',
      order: sectionOrder('GALLERY'),
      render: () => (
        <WebsiteGallerySection
          key="gallery"
          gallery={gallery}
          libraryName={library.name}
          title={sectionTitle('GALLERY', 'Library Photo Gallery')}
        />
      ),
    },
    {
      key: 'TESTIMONIALS',
      order: sectionOrder('TESTIMONIALS'),
      render: () => (
        <WebsiteTestimonialsSection
          key="testimonials"
          testimonials={testimonials}
          title={sectionTitle('TESTIMONIALS', 'What Students Say')}
          theme={theme}
        />
      ),
    },
    {
      key: 'FAQ',
      order: sectionOrder('FAQ'),
      render: () => (
        <WebsiteFaqSection
          key="faq"
          faqs={faqs}
          title={sectionTitle('FAQ', 'Frequently Asked Questions')}
          openFaqIdx={openFaqIdx}
          onToggleFaq={setOpenFaqIdx}
          theme={theme}
        />
      ),
    },
    {
      key: 'CONTACT',
      order: sectionOrder('CONTACT'),
      render: () => (
        <WebsiteContactSection
          key="contact"
          library={library}
          website={website}
          title={sectionTitle('CONTACT', 'Visit Us & Contact Details')}
          whatsappClean={whatsappClean}
          theme={theme}
        />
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
  ]
    .filter((item) => item.show)
    .map(({ href, label }) => ({ href, label }));

  return (
    <div
      className="font-body flex min-h-screen flex-col"
      style={{ ...theme.cssVariables, backgroundColor: theme.pageBackground }}
    >
      <WebsiteHeader
        library={library}
        theme={theme}
        navItems={navItems}
        whatsappClean={whatsappClean}
        mobileNavOpen={mobileNavOpen}
        onToggleMobileNav={() => setMobileNavOpen((prev) => !prev)}
        onCloseMobileNav={() => setMobileNavOpen(false)}
      />

      {isSectionEnabled('HERO') && (
        <WebsiteHeroSection
          library={library}
          website={website}
          sliders={sliders}
          activeSlide={activeSlide}
          sliderIndex={sliderIndex}
          onSelectSlide={setSliderIndex}
          onPrevSlide={() =>
            setSliderIndex((prev) => (prev - 1 + sliders.length) % sliders.length)
          }
          onNextSlide={() => setSliderIndex((prev) => (prev + 1) % sliders.length)}
          whatsappClean={whatsappClean}
          isPreview={isPreview}
          theme={theme}
        />
      )}

      <main className={`${PUBLIC_SITE_CONTAINER_CLASS} flex-1 space-y-5 py-5 sm:space-y-6 sm:py-7`}>
        {sortedRenderableBlocks.map((b) => b.render())}
      </main>

      <WebsiteFooter
        library={library}
        website={website}
        theme={theme}
        navItems={navItems}
        whatsappClean={whatsappClean}
        ownerLoginUrl={ownerLoginUrl}
      />
    </div>
  );
}
