import { createEnquirySchema } from '@librarypilot/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Building2, CheckCircle2, Globe, Search, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { fetchApiHealth } from '@/lib/api';
import { getClientHostClassification } from '@/lib/host';
import {
  fetchPublicDirectoryApi,
  fetchPublicSaasHomeApi,
  submitPublicEnquiryApi,
} from '@/lib/platformGrowthApi';

export function SaasMarketingSitePage() {
  const hostInfo = getClientHostClassification();
  const [section, setSection] = useState<'overview' | 'pricing' | 'directory' | 'blog' | 'demo'>(
    'overview',
  );
  const [dirSearch, setDirSearch] = useState('');
  const [dirCity, setDirCity] = useState('');

  // Book a Demo Enquiry form
  const [ownerName, setOwnerName] = useState('');
  const [libraryName, setLibraryName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('India');
  const [seatCount, setSeatCount] = useState('60');
  const [message, setMessage] = useState('');
  const [demoFeedback, setDemoFeedback] = useState<string | null>(null);
  const [demoError, setDemoError] = useState<string | null>(null);

  const healthQuery = useQuery({
    queryKey: ['api-health'],
    queryFn: fetchApiHealth,
    retry: false,
  });

  const saasQuery = useQuery({
    queryKey: ['public-saas-home'],
    queryFn: fetchPublicSaasHomeApi,
    retry: false,
  });

  const directoryQuery = useQuery({
    queryKey: ['public-directory', dirSearch, dirCity],
    queryFn: () =>
      fetchPublicDirectoryApi({
        search: dirSearch || undefined,
        city: dirCity || undefined,
      }),
    enabled: section === 'directory',
  });

  const enquiryMutation = useMutation({
    mutationFn: async () => {
      const parsed = createEnquirySchema.safeParse({
        ownerName,
        libraryName,
        mobile,
        email,
        city,
        country,
        seatCount: Number(seatCount || 50),
        message: message || undefined,
      });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Invalid enquiry details');
      }
      return submitPublicEnquiryApi(parsed.data);
    },
    onSuccess: () => {
      setDemoError(null);
      setDemoFeedback('Demo request submitted! Our onboarding team will reach out shortly.');
      setOwnerName('');
      setLibraryName('');
      setMobile('');
      setEmail('');
      setCity('');
      setMessage('');
    },
    onError: (e) =>
      setDemoError(e instanceof Error ? e.message : 'Unable to submit enquiry'),
  });

  const plans = saasQuery.data?.plans ?? [];
  const posts = saasQuery.data?.posts ?? [];
  const cmsPages = saasQuery.data?.pages ?? [];

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <span className="text-lg font-bold tracking-tight">LibraryPilot</span>
              <p className="text-xs text-muted-foreground">
                Multi-Tenant Study Library SaaS
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['overview', 'Home & Features'],
                ['pricing', 'Pricing'],
                ['directory', 'Libraries Directory'],
                ['blog', 'Blog & CMS'],
                ['demo', 'Book a Demo'],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                type="button"
                size="sm"
                variant={section === key ? 'default' : 'ghost'}
                onClick={() => setSection(key)}
              >
                {label}
              </Button>
            ))}
          </div>

          <nav className="flex items-center gap-2">
            <Link to="/login">
              <Button variant="outline" size="sm">
                Sign In
              </Button>
            </Link>
            <Link to="/admin">
              <Button variant="outline" size="sm">
                Supreme Admin
              </Button>
            </Link>
            <Link to="/owner">
              <Button size="sm">Library Owner</Button>
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-10 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">
            <Globe className="mr-1.5 h-3.5 w-3.5" />
            Host Mode: {hostInfo.kind}
            {hostInfo.slug ? ` (${hostInfo.slug})` : ''}
          </Badge>
          {healthQuery.isSuccess ? (
            <Badge variant="success">
              <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
              API Online ({healthQuery.data.environment})
            </Badge>
          ) : (
            <Badge variant="outline">API Status Checking...</Badge>
          )}
        </div>

        {section === 'overview' && (
          <div className="space-y-6">
            <Card className="bg-white">
              <CardContent className="space-y-4 py-8">
                <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
                  Run Every Study Library Seat, Shift, Fee &amp; Microsite on LibraryPilot
                </h1>
                <p className="max-w-2xl text-muted-foreground">
                  Visual Konva floor plans, dynamic N-shift seat bookings, automated PDF
                  invoices &amp; WhatsApp reminders, student attendance, and branded library
                  websites with custom domains.
                </p>
                <div className="flex flex-wrap gap-3">
                  <Button type="button" onClick={() => setSection('demo')}>
                    Book a Live Demo
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setSection('directory')}
                  >
                    Explore Public Libraries
                  </Button>
                </div>
              </CardContent>
            </Card>

            <div className="grid gap-6 md:grid-cols-3">
              <Card>
                <CardHeader>
                  <CardTitle>Visual Floor Plan Studio</CardTitle>
                  <CardDescription>23 architectural elements + live shift colors</CardDescription>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">
                  Design multi-floor reading rooms and synchronize every seat with real-time
                  shift occupancy.
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>Fees, GST PDFs &amp; WhatsApp</CardTitle>
                  <CardDescription>Complete finance &amp; P&amp;L control</CardDescription>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">
                  Track invoices, receipts, expenses, and Meta WhatsApp Cloud API due reminders
                  with webhook delivery tracking.
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>White-Label Websites</CardTitle>
                  <CardDescription>Subdomain + DNS-verified custom domains</CardDescription>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">
                  Publish your study library website in minutes with live open seat counters,
                  offers, FAQs, and WhatsApp lead capture.
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {section === 'pricing' && (
          <div className="grid gap-6 md:grid-cols-3">
            {plans.length === 0 ? (
              <Card className="md:col-span-3">
                <CardContent className="py-8 text-center text-sm text-muted-foreground">
                  Pricing plans load dynamically once API database is connected.
                </CardContent>
              </Card>
            ) : (
              plans.map((plan) => (
                <Card key={plan.id}>
                  <CardHeader>
                    <CardTitle>{plan.name}</CardTitle>
                    <CardDescription>{plan.description}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <p className="text-3xl font-bold">
                      {plan.currency} {plan.monthlyPrice}
                      <span className="text-sm font-normal text-muted-foreground">/mo</span>
                    </p>
                    <ul className="space-y-1.5 text-xs text-muted-foreground">
                      <li className="flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        Up to {plan.maxSeats} seats • {plan.maxFloors} floors
                      </li>
                      {(Array.isArray(plan.features) ? plan.features : []).map((f) => (
                        <li key={String(f)} className="flex items-center gap-1.5">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          {String(f)}
                        </li>
                      ))}
                    </ul>
                    <Button
                      type="button"
                      className="w-full"
                      onClick={() => setSection('demo')}
                    >
                      Get Started
                    </Button>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        )}

        {section === 'directory' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3">
              <div className="relative w-64">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search study libraries..."
                  className="pl-8"
                  value={dirSearch}
                  onChange={(e) => setDirSearch(e.target.value)}
                />
              </div>
              <Input
                placeholder="Filter by city..."
                className="w-48"
                value={dirCity}
                onChange={(e) => setDirCity(e.target.value)}
              />
            </div>

            {(directoryQuery.data?.libraries ?? []).length === 0 ? (
              <Card>
                <CardContent className="py-10 text-center text-sm text-muted-foreground">
                  No public opt-in libraries found matching your filter.
                </CardContent>
              </Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {(directoryQuery.data?.libraries ?? []).map((lib) => (
                  <Card key={lib.id}>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-base">{lib.name}</CardTitle>
                      <CardDescription>
                        {lib.city ? `${lib.city}, ` : ''}
                        {lib.country} • {lib.seatCount} active seats
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-2 text-xs">
                      {lib.tagline && <p className="text-muted-foreground">{lib.tagline}</p>}
                      <a
                        href={`/site/${lib.subdomainSlug}`}
                        className="font-medium text-primary hover:underline"
                      >
                        Visit Library Website →
                      </a>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}

        {section === 'blog' && (
          <div className="space-y-6">
            {cmsPages.length > 0 && (
              <div className="grid gap-4 md:grid-cols-2">
                {cmsPages.map((pg) => (
                  <Card key={pg.id}>
                    <CardHeader>
                      <CardTitle className="text-base">{pg.title}</CardTitle>
                      <CardDescription>/{pg.slug}</CardDescription>
                    </CardHeader>
                    <CardContent className="text-xs text-muted-foreground">
                      {typeof pg.content?.summary === 'string'
                        ? pg.content.summary
                        : 'Managed via Supreme Admin CMS'}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              {posts.length === 0 ? (
                <Card className="md:col-span-2">
                  <CardContent className="py-8 text-center text-sm text-muted-foreground">
                    No blog articles published yet.
                  </CardContent>
                </Card>
              ) : (
                posts.map((post) => (
                  <Card key={post.id}>
                    <CardHeader>
                      <CardTitle className="text-base">{post.title}</CardTitle>
                      {post.excerpt && <CardDescription>{post.excerpt}</CardDescription>}
                    </CardHeader>
                    <CardContent className="line-clamp-3 text-xs text-muted-foreground">
                      {post.body}
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          </div>
        )}

        {section === 'demo' && (
          <Card className="max-w-xl">
            <CardHeader>
              <CardTitle>Book a LibraryPilot Demo</CardTitle>
              <CardDescription>
                Tell us about your study library and our team will schedule a walkthrough.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {demoError && (
                <div className="mb-3 rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {demoError}
                </div>
              )}
              {demoFeedback && (
                <div className="mb-3 rounded border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700">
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
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="enq-owner">Owner Name</Label>
                    <Input
                      id="enq-owner"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="enq-lib">Library Name</Label>
                    <Input
                      id="enq-lib"
                      value={libraryName}
                      onChange={(e) => setLibraryName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="enq-mobile">Mobile Number</Label>
                    <Input
                      id="enq-mobile"
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value)}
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
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="enq-city">City</Label>
                    <Input
                      id="enq-city"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="enq-seats">Seat Count</Label>
                    <Input
                      id="enq-seats"
                      type="number"
                      min="1"
                      value={seatCount}
                      onChange={(e) => setSeatCount(e.target.value)}
                      required
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="enq-msg">Message</Label>
                  <Input
                    id="enq-msg"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                  />
                </div>
                <Button type="submit" disabled={enquiryMutation.isPending}>
                  {enquiryMutation.isPending ? 'Submitting...' : 'Request Demo'}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  );
}
