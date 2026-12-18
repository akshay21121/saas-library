import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BarChart3,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Globe,
  Layers,
  LayoutDashboard,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Search,
  Sparkles,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError } from '@/lib/api';
import {
  fetchPublicDirectoryApi,
  fetchPublicSaasHomeApi,
  submitPublicEnquiryApi,
} from '@/lib/platformGrowthApi';

interface HomeFaqItem {
  question: string;
  answer: string;
}

interface HomeFeatureItem {
  title: string;
  description: string;
  tag?: string;
}

interface HomeStepItem {
  step: string;
  title: string;
  description: string;
}

interface HomeTestimonialItem {
  author: string;
  library: string;
  quote: string;
  rating?: number;
}

interface HomeOfferItem {
  title: string;
  badge?: string;
  description: string;
}

export function SaasMarketingSitePage() {
  const [dirSearch, setDirSearch] = useState('');
  const [dirCity, setDirCity] = useState('');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [selectedBlogSlug, setSelectedBlogSlug] = useState<string | null>(null);

  const [ownerName, setOwnerName] = useState('');
  const [libraryName, setLibraryName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [country, setCountry] = useState('India');
  const [stateName, setStateName] = useState('');
  const [city, setCity] = useState('');
  const [seatCount, setSeatCount] = useState('80');
  const [message, setMessage] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [demoFeedback, setDemoFeedback] = useState<string | null>(null);
  const [demoError, setDemoError] = useState<string | null>(null);

  const homeQuery = useQuery({
    queryKey: ['public-saas-home'],
    queryFn: fetchPublicSaasHomeApi,
  });

  const directoryQuery = useQuery({
    queryKey: ['public-directory', dirSearch, dirCity],
    queryFn: () => fetchPublicDirectoryApi({ search: dirSearch, city: dirCity }),
  });

  const seo = homeQuery.data?.seo;
  useEffect(() => {
    if (seo?.title) {
      document.title = seo.title;
    } else {
      document.title = 'LibraryPilot — Complete SaaS Platform for Study Libraries & Reading Rooms';
    }
  }, [seo?.title]);

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const enquiryMutation = useMutation({
    mutationFn: () =>
      submitPublicEnquiryApi({
        ownerName,
        libraryName,
        mobile,
        email,
        country,
        state: stateName || undefined,
        city,
        seatCount: Number(seatCount) || 50,
        message: message || undefined,
        honeypot: honeypot || undefined,
      }),
    onSuccess: (res) => {
      const refCode = res.enquiry?.referenceNumber;
      setDemoError(null);
      setDemoFeedback(
        refCode
          ? `Thank you! Your enquiry (${refCode}) has been received. Our onboarding team will contact you shortly.`
          : 'Thank you! Your enquiry has been received. Our onboarding team will contact you shortly.',
      );
      setOwnerName('');
      setLibraryName('');
      setEmail('');
      setMobile('');
      setStateName('');
      setCity('');
      setSeatCount('80');
      setMessage('');
      setHoneypot('');
    },
    onError: (err) => {
      setDemoFeedback(null);
      setDemoError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to submit your enquiry. Please check all fields and try again.',
      );
    },
  });

  const plans = homeQuery.data?.plans ?? [];
  const cmsPages = (homeQuery.data?.pages ?? []).filter(
    (p) => p.slug !== 'home' && p.isPublished !== false,
  );
  const posts = homeQuery.data?.posts ?? [];
  const homeContent = homeQuery.data?.homeContent ?? {};
  const directoryLibraries =
    directoryQuery.data?.libraries ?? homeQuery.data?.featuredLibraries ?? [];

  const hero = (homeContent.hero ?? {}) as Record<string, string>;
  const about = (homeContent.about ?? {}) as Record<string, unknown>;
  const whatsappSection = (homeContent.whatsapp ?? {}) as Record<string, unknown>;
  const analyticsSection = (homeContent.analytics ?? {}) as Record<string, unknown>;
  const websiteBuilder = (homeContent.websiteBuilder ?? {}) as Record<string, unknown>;
  const contactInfo = (homeContent.contact ?? {}) as Record<string, string>;
  const footerInfo = (homeContent.footer ?? {}) as Record<string, string>;

  const banners = (
    Array.isArray(homeContent.banners) ? homeContent.banners : []
  ) as Array<{ badge?: string; text?: string }>;
  const features = (
    Array.isArray(homeContent.features) && homeContent.features.length > 0
      ? homeContent.features
      : [
          {
            title: 'Visual Floor Plan & Seat Allocation',
            description:
              'Design multi-floor seat maps, track live shift occupancy, lock reserved seats, and resolve transfers in seconds.',
            tag: 'Floor Plan Engine',
          },
          {
            title: 'Multi-Shift Billing & GST-Ready Receipts',
            description:
              'Automate morning, afternoon, evening, and full-day shift invoices with instant downloadable receipts.',
            tag: 'Billing',
          },
          {
            title: 'Student Admissions & Attendance Logs',
            description:
              'Maintain complete KYC documents, seat history, renewal alerts, and daily check-in tracking per study member.',
            tag: 'Operations',
          },
          {
            title: 'Automated WhatsApp Reminders',
            description:
              'Dispatch renewal notices, overdue follow-ups, admission confirmations, and fee receipts directly to members.',
            tag: 'WhatsApp API',
          },
          {
            title: 'Dedicated Subdomain & Custom Domain Website',
            description:
              'Launch your public study library portal at yourname.library.masterdesk.in or connect your custom domain.',
            tag: 'Site Builder',
          },
          {
            title: 'Revenue, Expense & Profit Ledger',
            description:
              'Track monthly collections, electricity and staff expenses, pending dues, and shift-level seat utilization.',
            tag: 'Analytics',
          },
        ]
  ) as HomeFeatureItem[];

  const howItWorks = (
    Array.isArray(homeContent.howItWorks) && homeContent.howItWorks.length > 0
      ? homeContent.howItWorks
      : [
          {
            step: '01',
            title: 'Create Your Library Workspace',
            description:
              'Get your dedicated subdomain, configure study floors, shifts, and membership plans in minutes.',
          },
          {
            step: '02',
            title: 'Assign Seats on the Visual Map',
            description:
              'Onboard students onto exact seat numbers and shifts with automatic conflict detection.',
          },
          {
            step: '03',
            title: 'Automate Fees & WhatsApp Alerts',
            description:
              'Collect recurring fees, issue branded receipts, and trigger WhatsApp reminders automatically.',
          },
          {
            step: '04',
            title: 'Publish Your Library Website',
            description:
              'Showcase facilities, live seat availability, announcements, and pricing on your own website.',
          },
        ]
  ) as HomeStepItem[];

  const offers = (
    Array.isArray(homeContent.offers) && homeContent.offers.length > 0
      ? homeContent.offers
      : [
          {
            title: 'Annual Growth Onboarding Offer',
            badge: 'Save 2 Months',
            description:
              'Free data import for existing Excel registers plus zero setup fee on yearly subscriptions.',
          },
          {
            title: 'Multi-Branch Reading Room Bundle',
            badge: 'Custom Domain Included',
            description:
              'Launch dedicated portals for multiple library branches with unified analytics and priority support.',
          },
        ]
  ) as HomeOfferItem[];

  const testimonials = (
    Array.isArray(homeContent.testimonials) && homeContent.testimonials.length > 0
      ? homeContent.testimonials
      : [
          {
            author: 'Rajesh Sharma',
            library: 'Apex Study Library, New Delhi',
            quote:
              'Moving 180 seats from Excel sheets to LibraryPilot cut our monthly fee follow-ups by half.',
            rating: 5,
          },
          {
            author: 'Priya Nair',
            library: 'Sankalp Reading Hall, Pune',
            quote:
              'Students check real-time evening seat availability directly on our library website before visiting.',
            rating: 5,
          },
          {
            author: 'Ankit Verma',
            library: 'Focus Zone Library, Jaipur',
            quote:
              'Visual floor maps and instant WhatsApp renewal reminders improved our on-time collections immediately.',
            rating: 5,
          },
        ]
  ) as HomeTestimonialItem[];

  const faqs = (
    Array.isArray(homeContent.faqs) && homeContent.faqs.length > 0
      ? homeContent.faqs
      : [
          {
            question: 'Does every library receive its own login URL and public website?',
            answer:
              'Yes. Each library gets https://{slug}.library.masterdesk.in for its public website and {slug}.library.masterdesk.in/login for isolated Owner login, with custom domain support.',
          },
          {
            question: 'How does Email OTP security protect library owner accounts?',
            answer:
              'Every sign-in requires valid credentials followed by a single-use 6-digit OTP emailed directly to the verified owner email address.',
          },
          {
            question: 'Can we manage morning, afternoon, evening, and 24-hour shifts on the same seat?',
            answer:
              'Yes. Shifts are tracked per seat independently, so you never lose track of open time slots or double-book a seat.',
          },
          {
            question: 'Do you help migrate student records from Excel or register books?',
            answer:
              'Yes, our onboarding team assists you in importing student rosters, active shift memberships, and fee histories.',
          },
        ]
  ) as HomeFaqItem[];

  const floorPreviewSeats = [
    { num: 'A1', status: 'occupied' },
    { num: 'A2', status: 'occupied' },
    { num: 'A3', status: 'available' },
    { num: 'A4', status: 'occupied' },
    { num: 'A5', status: 'partial' },
    { num: 'A6', status: 'available' },
    { num: 'B1', status: 'occupied' },
    { num: 'B2', status: 'available' },
    { num: 'B3', status: 'partial' },
    { num: 'B4', status: 'occupied' },
    { num: 'B5', status: 'occupied' },
    { num: 'B6', status: 'available' },
  ];

  const mainDomain = homeQuery.data?.domain || 'library.masterdesk.in';
  const supportEmail = contactInfo.email || homeQuery.data?.supportEmail || 'support@library.masterdesk.in';

  return (
    <div id="top" className="font-body min-h-screen bg-white text-slate-900">
      {/* 1. Header & Navigation */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <a href="#top" className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#123B60] via-blue-600 to-[#F28C28] text-white shadow-sm">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <div className="font-display text-base font-bold tracking-tight text-[#123B60]">
                LibraryPilot
              </div>
              <div className="text-[11px] font-medium text-slate-500">
                Multi-Tenant Library SaaS
              </div>
            </div>
          </a>

          <nav aria-label="Primary Navigation" className="hidden items-center gap-6 text-sm font-medium text-slate-600 lg:flex">
            <button type="button" onClick={() => scrollToSection('top')} className="hover:text-blue-600">
              Home
            </button>
            <button type="button" onClick={() => scrollToSection('features')} className="hover:text-blue-600">
              Features
            </button>
            <button type="button" onClick={() => scrollToSection('how-it-works')} className="hover:text-blue-600">
              How It Works
            </button>
            <button type="button" onClick={() => scrollToSection('pricing')} className="hover:text-blue-600">
              Pricing
            </button>
            <button type="button" onClick={() => scrollToSection('directory')} className="hover:text-blue-600">
              Libraries Directory
            </button>
            <button type="button" onClick={() => scrollToSection('about')} className="hover:text-blue-600">
              About
            </button>
            <button type="button" onClick={() => scrollToSection('contact')} className="hover:text-blue-600">
              Contact
            </button>
          </nav>

          <div className="flex items-center gap-2">
            <Link to="/login">
              <Button variant="outline" size="sm">
                Owner Login
              </Button>
            </Link>
            <Button
              type="button"
              size="sm"
              variant="orange"
              onClick={() => scrollToSection('contact')}
            >
              Book a Demo
            </Button>
          </div>
        </div>
      </header>

      {/* Promotional Announcement Ribbon */}
      {banners.length > 0 && banners[0] && (
        <div className="bg-slate-900 px-4 py-2 text-center text-xs text-slate-100">
          <span className="mr-2 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
            {banners[0].badge || 'LibraryPilot SaaS'}
          </span>
          <span>{banners[0].text}</span>
        </div>
      )}

      {/* 2. Hero Section */}
      <section className="relative overflow-hidden bg-gradient-to-b from-slate-950 via-slate-900 to-blue-950 px-4 py-16 text-white sm:px-6 lg:py-24">
        <div className="mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-blue-400/30 bg-blue-500/10 px-3.5 py-1 text-xs font-semibold text-blue-200">
              <Sparkles className="h-3.5 w-3.5" />
              {hero.badge || 'Built Specifically for Modern Study Libraries & Reading Rooms'}
            </div>
            <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl lg:leading-[1.12]">
              {hero.headline ||
                'Run Every Seat, Shift, Fee & Library Website From One Unified SaaS Platform'}
            </h1>
            <p className="max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
              {hero.subheadline ||
                'Visual floor plans, multi-shift seat bookings, automated fee receipts, WhatsApp reminders, and an instant public website on your own subdomain or custom domain.'}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                type="button"
                size="lg"
                className="bg-blue-600 text-white hover:bg-blue-500"
                onClick={() => scrollToSection('contact')}
              >
                {hero.primaryCtaLabel || 'Book a Free Demo'}
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
              <Button
                type="button"
                size="lg"
                variant="outline"
                className="border-slate-600 bg-white/5 text-white hover:bg-white/10"
                onClick={() => scrollToSection('dashboard-preview')}
              >
                {hero.secondaryCtaLabel || 'Explore Live Product'}
              </Button>
            </div>
            <div className="grid grid-cols-3 gap-4 border-t border-white/10 pt-6 text-sm">
              <div>
                <div className="text-xl font-bold text-white">Multi-Floor</div>
                <div className="text-xs text-slate-400">Interactive Seat Maps</div>
              </div>
              <div>
                <div className="text-xl font-bold text-white">Shift-Wise</div>
                <div className="text-xs text-slate-400">Zero Double Bookings</div>
              </div>
              <div>
                <div className="text-xl font-bold text-white">Custom Domain</div>
                <div className="text-xs text-slate-400">Instant Public Portal</div>
              </div>
            </div>
          </div>

          {/* 3. Product Dashboard Preview */}
          <div id="dashboard-preview" className="lg:col-span-5">
            <Card className="overflow-hidden border-slate-700 bg-slate-900/90 text-white shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                  <LayoutDashboard className="h-4 w-4 text-blue-400" />
                  Product Dashboard Preview
                </div>
                <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                  Live SaaS Console
                </span>
              </div>
              <CardContent className="space-y-4 p-5">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                    <div className="text-[11px] text-slate-400">Monthly Fee Collections</div>
                    <div className="mt-1 text-lg font-bold text-emerald-400">INR 2,48,500</div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                    <div className="text-[11px] text-slate-400">Seat Occupancy</div>
                    <div className="mt-1 text-lg font-bold text-blue-400">91.4% Active</div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                    <div className="text-[11px] text-slate-400">Renewals Due (7d)</div>
                    <div className="mt-1 text-lg font-bold text-amber-400">14 Students</div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                    <div className="text-[11px] text-slate-400">WhatsApp Receipts</div>
                    <div className="mt-1 text-lg font-bold text-white">186 Sent</div>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
                  <div className="mb-2 flex items-center justify-between font-medium text-white">
                    <span>Shift Capacity Overview</span>
                    <span className="text-blue-400">120 Seats</span>
                  </div>
                  <div className="space-y-2">
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Morning Shift (06:00 - 12:00)</span>
                        <span>112 / 120</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-800">
                        <div className="h-1.5 w-[93%] rounded-full bg-blue-500" />
                      </div>
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Afternoon Shift (12:00 - 18:00)</span>
                        <span>104 / 120</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-800">
                        <div className="h-1.5 w-[86%] rounded-full bg-emerald-500" />
                      </div>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* 4. Visual Floor Plan Preview */}
      <section id="floor-plan-preview" className="border-b bg-slate-50 px-4 py-16 sm:px-6">
        <div className="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-700">
              <Layers className="h-3.5 w-3.5" />
              Visual Floor Plan Preview
            </span>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Manage Every Cabin & Seat Visually Across Floors
            </h2>
            <p className="text-sm leading-relaxed text-slate-600">
              See which cabins are occupied for morning, afternoon, or full-day shifts at a glance.
              Assign seats, handle transfers, and prevent conflicts without spreadsheets.
            </p>
            <div className="flex flex-wrap gap-3 text-xs font-medium">
              <span className="inline-flex items-center gap-1.5 rounded-md border bg-white px-2.5 py-1">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Available Slot
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-md border bg-white px-2.5 py-1">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> Occupied
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-md border bg-white px-2.5 py-1">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Partial Shift Open
              </span>
            </div>
          </div>

          <div className="lg:col-span-7">
            <Card className="border-slate-200 bg-white shadow-sm">
              <CardHeader className="border-b pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">Floor 1 — Silent Reading Zone</CardTitle>
                    <CardDescription>Interactive seat allocation preview</CardDescription>
                  </div>
                  <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                    Shift: All Active Shifts
                  </span>
                </div>
              </CardHeader>
              <CardContent className="p-5">
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                  {floorPreviewSeats.map((seat) => {
                    const cls =
                      seat.status === 'available'
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                        : seat.status === 'partial'
                          ? 'border-amber-300 bg-amber-50 text-amber-900'
                          : 'border-blue-200 bg-blue-50 text-blue-900';
                    return (
                      <div
                        key={seat.num}
                        className={`rounded-lg border p-3 text-center transition ${cls}`}
                      >
                        <div className="text-sm font-bold">{seat.num}</div>
                        <div className="mt-0.5 text-[10px] font-medium capitalize">
                          {seat.status}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* 5. Library Management Features */}
      <section id="features" className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Purpose-Built Library Management Features
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Every workflow study libraries actually need — engineered into a clean multi-tenant
            platform.
          </p>
        </div>

        <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {features.map((feat) => (
            <Card key={feat.title} className="border-slate-200 transition hover:shadow-md">
              <CardHeader className="pb-2">
                {feat.tag && (
                  <span className="mb-1 inline-block w-fit rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                    {feat.tag}
                  </span>
                )}
                <CardTitle className="text-base">{feat.title}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm leading-relaxed text-slate-600">
                {feat.description}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* 6. How It Works */}
      <section id="how-it-works" className="bg-slate-900 px-4 py-16 text-white sm:px-6">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              How LibraryPilot Works
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              Go live with seat management, automated billing, and your public library portal in a
              single afternoon.
            </p>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {howItWorks.map((item) => (
              <div
                key={item.step}
                className="rounded-xl border border-slate-800 bg-slate-950/70 p-5"
              >
                <div className="text-xs font-bold tracking-widest text-blue-400">
                  STEP {item.step}
                </div>
                <h3 className="mt-2 text-base font-semibold text-white">{item.title}</h3>
                <p className="mt-2 text-sm text-slate-400">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 7, 8, 9. Website Builder + WhatsApp Automation + Analytics Showcase */}
      <section className="mx-auto max-w-7xl space-y-8 px-4 py-16 sm:px-6">
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="border-slate-200">
            <CardHeader>
              <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <Globe className="h-5 w-5" />
              </div>
              <CardTitle className="text-lg">
                {(websiteBuilder.title as string) || 'Library Website Builder'}
              </CardTitle>
              <CardDescription>
                Every tenant gets {`{slug}.${mainDomain}`} + custom domain support
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-slate-600">
              <p>
                {(websiteBuilder.description as string) ||
                  'Publish your hero banners, reading facilities, real-time seat availability, announcements, gallery, FAQs, and WhatsApp lead button without hiring a web agency.'}
              </p>
            </CardContent>
          </Card>

          <Card className="border-slate-200">
            <CardHeader>
              <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                <MessageSquare className="h-5 w-5" />
              </div>
              <CardTitle className="text-lg">
                {(whatsappSection.title as string) || 'WhatsApp Automation'}
              </CardTitle>
              <CardDescription>
                Automated fee reminders, renewal alerts & payment receipts
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-slate-600">
              <p>
                {(whatsappSection.description as string) ||
                  'Send timely renewal reminders before expiry, deliver instant PDF fee receipts, and cut pending fee dues automatically.'}
              </p>
            </CardContent>
          </Card>

          <Card className="border-slate-200">
            <CardHeader>
              <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                <BarChart3 className="h-5 w-5" />
              </div>
              <CardTitle className="text-lg">
                {(analyticsSection.title as string) || 'Analytics & Financial Reports'}
              </CardTitle>
              <CardDescription>
                Live occupancy, revenue vs expenses, and dues collection tracking
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-slate-600">
              <p>
                {(analyticsSection.description as string) ||
                  'Monitor shift utilization, monthly net surplus, pending fee follow-ups, and branch growth with downloadable reports.'}
              </p>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* 10. About Us */}
      <section id="about" className="border-y bg-slate-50 px-4 py-16 sm:px-6">
        <div className="mx-auto grid max-w-7xl items-center gap-8 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {(about.title as string) || 'Built for Serious Study Library Operators'}
            </h2>
            <p className="text-sm leading-relaxed text-slate-600 sm:text-base">
              {(about.description as string) ||
                'LibraryPilot powers reading rooms, UPSC/JEE/NEET study halls, and co-study spaces with multi-tenant data isolation, accurate shift-based seat mapping, reliable invoicing, and modern student-facing websites.'}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-4 lg:col-span-5">
            <Card>
              <CardContent className="p-5">
                <Users className="h-5 w-5 text-blue-600" />
                <div className="mt-2 text-2xl font-bold text-slate-900">100% Isolated</div>
                <div className="text-xs text-slate-500">PostgreSQL tenant isolation</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                <div className="mt-2 text-2xl font-bold text-slate-900">OTP Secured</div>
                <div className="text-xs text-slate-500">Email OTP verified logins</div>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* 11. Pricing & Promotional Offers */}
      <section id="pricing" className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Transparent SaaS Pricing Plans
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Start with your current seat capacity and scale effortlessly as you expand.
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`rounded-md px-3 py-1.5 ${
                billingCycle === 'monthly' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('yearly')}
              className={`rounded-md px-3 py-1.5 ${
                billingCycle === 'yearly' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Yearly (Save More)
            </button>
          </div>
        </div>

        {/* Promotional Offers */}
        {offers.length > 0 && (
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {offers.map((offer) => (
              <div
                key={offer.title}
                className="flex items-start justify-between gap-4 rounded-xl border border-blue-200 bg-blue-50/70 p-4"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">{offer.title}</span>
                    {offer.badge && (
                      <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                        {offer.badge}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-600">{offer.description}</p>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mt-8 grid gap-5 md:grid-cols-3">
          {plans.length === 0 ? (
            <Card className="md:col-span-3">
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                Pricing plans are configurable via the Supreme Admin platform settings.
              </CardContent>
            </Card>
          ) : (
            plans.map((plan) => (
              <Card key={plan.id} className="flex flex-col justify-between border-slate-200 shadow-sm">
                <CardHeader>
                  <CardTitle>{plan.name}</CardTitle>
                  <CardDescription>{plan.description || 'Complete SaaS workspace'}</CardDescription>
                  <div className="pt-2 text-3xl font-bold text-slate-900">
                    {plan.currency}{' '}
                    {(billingCycle === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice).toLocaleString()}
                    <span className="text-xs font-normal text-muted-foreground">
                      /{billingCycle === 'yearly' ? 'year' : 'month'}
                    </span>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <ul className="space-y-2 text-xs text-slate-600">
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      Up to {plan.maxSeats} seats • {plan.maxFloors} floors
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      Dedicated Subdomain Website ({`slug.${mainDomain}`})
                    </li>
                    {plan.customDomain && (
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        Custom Domain Mapping Included
                      </li>
                    )}
                    {plan.whatsappApi && (
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        WhatsApp Automation Integration
                      </li>
                    )}
                    {(Array.isArray(plan.features) ? plan.features : []).map((f) => (
                      <li key={String(f)} className="flex items-center gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        {String(f)}
                      </li>
                    ))}
                  </ul>
                  <Button
                    type="button"
                    className="w-full"
                    onClick={() => scrollToSection('contact')}
                  >
                    Get Started with {plan.name}
                  </Button>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      </section>

      {/* 12. Libraries Showcase & Public Directory */}
      <section id="directory" className="border-t bg-slate-50 px-4 py-16 sm:px-6">
        <div className="mx-auto max-w-7xl space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                Libraries Powered by LibraryPilot
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Explore live public portals created with our Website Builder or filter by city.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <div className="relative w-64">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search study libraries..."
                  className="bg-white pl-8"
                  value={dirSearch}
                  onChange={(e) => setDirSearch(e.target.value)}
                />
              </div>
              <Input
                placeholder="Filter by city..."
                className="w-44 bg-white"
                value={dirCity}
                onChange={(e) => setDirCity(e.target.value)}
              />
            </div>
          </div>

          {directoryLibraries.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                No public opt-in libraries found matching your filter.
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {directoryLibraries.map((lib) => (
                <Card key={lib.id} className="border-slate-200 bg-white">
                  <CardHeader className="pb-2">
                    <div className="flex items-center gap-3">
                      {lib.logoUrl ? (
                        <img
                          src={lib.logoUrl}
                          alt={lib.name}
                          className="h-10 w-10 rounded-lg border object-contain p-1"
                        />
                      ) : (
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                          <Building2 className="h-5 w-5" />
                        </div>
                      )}
                      <div>
                        <CardTitle className="text-base">{lib.name}</CardTitle>
                        <CardDescription>
                          {lib.city ? `${lib.city}, ` : ''}
                          {lib.country} • {lib.seatCount} active seats
                        </CardDescription>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3 text-xs">
                    {lib.tagline && <p className="text-muted-foreground">{lib.tagline}</p>}
                    <div className="flex items-center justify-between pt-1">
                      <a
                        href={`/site/${lib.subdomainSlug}`}
                        className="font-semibold text-blue-600 hover:underline"
                      >
                        Visit Library Website →
                      </a>
                      <a
                        href={`/login?slug=${lib.subdomainSlug}`}
                        className="text-slate-500 hover:text-slate-800 hover:underline"
                      >
                        Owner Portal
                      </a>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 13. Testimonials */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <h2 className="text-center text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Trusted by Study Library Founders
        </h2>
        <div className="mt-8 grid gap-5 md:grid-cols-3">
          {testimonials.map((t) => (
            <Card key={t.author} className="border-slate-200">
              <CardContent className="space-y-3 p-6">
                <p className="text-sm italic leading-relaxed text-slate-700">“{t.quote}”</p>
                <div className="pt-2">
                  <div className="text-sm font-semibold text-slate-900">{t.author}</div>
                  <div className="text-xs text-slate-500">{t.library}</div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* Published CMS Pages & Blog Guides */}
      {(cmsPages.length > 0 || posts.length > 0) && (
        <section className="border-t bg-slate-50 px-4 py-14 sm:px-6">
          <div className="mx-auto max-w-7xl space-y-6">
            <h2 className="text-xl font-bold text-slate-900">Resources & Platform Guides</h2>
            <div className="grid gap-4 md:grid-cols-3">
              {cmsPages.map((pg) => (
                <Card key={pg.id} className="bg-white">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">{pg.title}</CardTitle>
                    <CardDescription>/{pg.slug}</CardDescription>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    {typeof pg.content?.summary === 'string'
                      ? pg.content.summary
                      : typeof pg.content?.description === 'string'
                        ? pg.content.description
                        : 'Platform resource page'}
                  </CardContent>
                </Card>
              ))}
              {posts.map((post) => (
                <Card key={post.id} className="bg-white">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">{post.title}</CardTitle>
                    {post.excerpt && <CardDescription>{post.excerpt}</CardDescription>}
                  </CardHeader>
                  <CardContent className="space-y-2 text-xs text-muted-foreground">
                    <p className={selectedBlogSlug === post.slug ? '' : 'line-clamp-3'}>
                      {post.body}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedBlogSlug(selectedBlogSlug === post.slug ? null : post.slug)
                      }
                      className="font-medium text-blue-600 hover:underline"
                    >
                      {selectedBlogSlug === post.slug ? 'Show less' : 'Read full article'}
                    </button>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 14. FAQs */}
      <section className="mx-auto max-w-4xl px-4 py-16 sm:px-6">
        <h2 className="text-center text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Frequently Asked Questions
        </h2>
        <div className="mt-8 space-y-3">
          {faqs.map((item, idx) => {
            const isOpen = openFaqIdx === idx;
            return (
              <div key={item.question} className="rounded-lg border border-slate-200 bg-white">
                <button
                  type="button"
                  onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                  className="flex w-full items-center justify-between px-5 py-4 text-left text-sm font-semibold text-slate-900"
                >
                  <span>{item.question}</span>
                  {isOpen ? (
                    <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                  )}
                </button>
                {isOpen && (
                  <div className="border-t border-slate-100 px-5 py-3 text-sm text-slate-600">
                    {item.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 15. Contact Us & Demo Request Form */}
      <section id="contact" className="border-t bg-slate-900 px-4 py-16 text-white sm:px-6">
        <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <span className="inline-block rounded-full bg-blue-600/20 px-3 py-1 text-xs font-semibold text-blue-300">
              Schedule Your Walkthrough
            </span>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Book a LibraryPilot Demo & Launch Today
            </h2>
            <p className="text-sm leading-relaxed text-slate-300">
              Share your library details below. Every enquiry gets a tracked reference ID and sends
              an instant alert to our platform onboarding specialists.
            </p>
            <div className="space-y-3 pt-2 text-sm text-slate-300">
              <div className="flex items-center gap-2.5">
                <Mail className="h-4 w-4 text-blue-400" />
                <span>{supportEmail}</span>
              </div>
              {contactInfo.phone && (
                <div className="flex items-center gap-2.5">
                  <Phone className="h-4 w-4 text-blue-400" />
                  <span>{contactInfo.phone}</span>
                </div>
              )}
              <div className="flex items-center gap-2.5">
                <MapPin className="h-4 w-4 text-blue-400" />
                <span>{contactInfo.address || 'Serving Study Libraries Worldwide'}</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <Card className="border-slate-800 bg-white text-slate-900 shadow-xl">
              <CardHeader>
                <CardTitle>Contact Sales / Request Demo</CardTitle>
                <CardDescription>
                  Complete this form and receive your tracking reference number immediately.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {demoError && (
                  <div
                    role="alert"
                    className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                  >
                    {demoError}
                  </div>
                )}
                {demoFeedback && (
                  <div
                    role="status"
                    className="mb-4 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2.5 text-sm font-medium text-emerald-800"
                  >
                    {demoFeedback}
                  </div>
                )}
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    enquiryMutation.mutate();
                  }}
                >
                  {/* Honeypot field for bot filtering */}
                  <div className="hidden" aria-hidden="true">
                    <label htmlFor="enq-website">Website</label>
                    <input
                      id="enq-website"
                      type="text"
                      tabIndex={-1}
                      autoComplete="off"
                      value={honeypot}
                      onChange={(e) => setHoneypot(e.target.value)}
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="enq-owner">Full Name / Owner Name</Label>
                      <Input
                        id="enq-owner"
                        value={ownerName}
                        onChange={(e) => setOwnerName(e.target.value)}
                        placeholder="e.g. Rohan Sharma"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="enq-lib">Library Name</Label>
                      <Input
                        id="enq-lib"
                        value={libraryName}
                        onChange={(e) => setLibraryName(e.target.value)}
                        placeholder="e.g. Apex Study Library"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="enq-email">Email Address</Label>
                      <Input
                        id="enq-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="owner@yourlibrary.com"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="enq-mobile">Mobile Number</Label>
                      <Input
                        id="enq-mobile"
                        value={mobile}
                        onChange={(e) => setMobile(e.target.value)}
                        placeholder="+91 98765 43210"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="enq-country">Country</Label>
                      <Input
                        id="enq-country"
                        value={country}
                        onChange={(e) => setCountry(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="enq-state">State</Label>
                      <Input
                        id="enq-state"
                        value={stateName}
                        onChange={(e) => setStateName(e.target.value)}
                        placeholder="e.g. Delhi / Maharashtra"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="enq-city">City</Label>
                      <Input
                        id="enq-city"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="e.g. New Delhi"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="enq-seats">Number of Seats</Label>
                      <Input
                        id="enq-seats"
                        type="number"
                        min={1}
                        value={seatCount}
                        onChange={(e) => setSeatCount(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="enq-msg">Message</Label>
                    <textarea
                      id="enq-msg"
                      rows={3}
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder="Tell us about your floors, shifts, or custom domain needs..."
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="orange"
                    className="w-full"
                    disabled={enquiryMutation.isPending}
                  >
                    {enquiryMutation.isPending ? 'Submitting Enquiry...' : 'Request Demo'}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* 16. Footer (Strictly ZERO Super Admin links) */}
      <footer className="border-t bg-slate-950 px-4 py-10 text-slate-400 sm:px-6">
        <div className="mx-auto grid max-w-7xl gap-8 md:grid-cols-3">
          <div className="space-y-2">
            <div className="text-base font-bold text-white">LibraryPilot</div>
            <p className="text-xs leading-relaxed">
              {footerInfo.tagline ||
                'Multi-tenant Study Library Management SaaS — Floor Plans, Shift Seats, Billing, WhatsApp & Public Library Websites.'}
            </p>
          </div>
          <div className="space-y-2 text-xs">
            <div className="font-semibold text-white">Platform</div>
            <ul className="space-y-1">
              <li>
                <a href="#features" className="hover:text-white">
                  Features
                </a>
              </li>
              <li>
                <a href="#pricing" className="hover:text-white">
                  Pricing Plans
                </a>
              </li>
              <li>
                <a href="#directory" className="hover:text-white">
                  Libraries Directory
                </a>
              </li>
              <li>
                <a href="#contact" className="hover:text-white">
                  Contact Sales
                </a>
              </li>
            </ul>
          </div>
          <div className="space-y-2 text-xs">
            <div className="font-semibold text-white">Library Portals</div>
            <ul className="space-y-1">
              <li>
                <Link to="/login" className="hover:text-white">
                  Library Owner Login
                </Link>
              </li>
              <li>
                <span>Domain: {mainDomain}</span>
              </li>
              <li>
                <span>Support: {supportEmail}</span>
              </li>
            </ul>
          </div>
        </div>
        <div className="mx-auto mt-8 max-w-7xl border-t border-slate-800 pt-6 text-center text-xs text-slate-500">
          {footerInfo.copyright || `© ${new Date().getFullYear()} LibraryPilot. All rights reserved.`}
        </div>
      </footer>
    </div>
  );
}
