import type { LeadStatus } from '@librarypilot/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail, MessageSquarePlus, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  addAdminEnquiryNoteApi,
  createAdminBlogPostApi,
  fetchAdminCmsApi,
  fetchAdminEnquiriesApi,
  fetchAdminRevenueAnalyticsApi,
  sendAdminEnquiryEmailApi,
  updateAdminBlogPostApi,
  updateAdminEnquiryApi,
  upsertAdminCmsPageApi,
} from '@/lib/platformGrowthApi';

const LEAD_STATUS_OPTIONS: LeadStatus[] = [
  'NEW',
  'CONTACTED',
  'DEMO_SCHEDULED',
  'CONVERTED',
  'REJECTED',
];

export function AdminLeadsPanel() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<LeadStatus | ''>('');
  const [search, setSearch] = useState('');
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [emailStatus, setEmailStatus] = useState<string | null>(null);

  const leadsQuery = useQuery({
    queryKey: ['admin-enquiries', statusFilter, search],
    queryFn: () => fetchAdminEnquiriesApi({ status: statusFilter, search }),
  });

  const updateLeadMutation = useMutation({
    mutationFn: ({
      id,
      status,
      followUpDate,
    }: {
      id: string;
      status?: LeadStatus;
      followUpDate?: string | null;
    }) => updateAdminEnquiryApi(id, { status, followUpDate }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin-enquiries'] }),
  });

  const addNoteMutation = useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) =>
      addAdminEnquiryNoteApi(id, note),
    onSuccess: (_res, vars) => {
      setNoteById((p) => ({ ...p, [vars.id]: '' }));
      void queryClient.invalidateQueries({ queryKey: ['admin-enquiries'] });
    },
  });

  const sendEmailMutation = useMutation({
    mutationFn: ({ id, libraryName }: { id: string; libraryName: string }) =>
      sendAdminEnquiryEmailApi(id, {
        subject: `LibraryPilot Demo Follow-up for ${libraryName}`,
        message: `Hello,\n\nThank you for requesting a LibraryPilot demo for ${libraryName}. Let us know your preferred time slot for a walkthrough.`,
      }),
    onSuccess: (res) =>
      setEmailStatus(`Lead email status: ${res.delivery?.status ?? 'PROCESSED'}`),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Input
          placeholder="Search library, owner, city..."
          className="w-64"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          aria-label="Filter lead status"
          className="h-9 rounded-md border bg-background px-3 text-sm"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as LeadStatus | '')}
        >
          <option value="">All Statuses</option>
          {LEAD_STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {emailStatus && (
        <div className="rounded border bg-card px-4 py-2 text-xs text-muted-foreground">
          {emailStatus}
        </div>
      )}

      {(leadsQuery.data?.enquiries ?? []).length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            No demo enquiries recorded yet.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {(leadsQuery.data?.enquiries ?? []).map((enq) => (
            <Card key={enq.id}>
              <CardContent className="space-y-3 pt-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold">{enq.libraryName}</h3>
                      {enq.referenceNumber && (
                        <Badge variant="secondary">{enq.referenceNumber}</Badge>
                      )}
                      <Badge variant="outline">{enq.status}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {enq.ownerName} • {enq.mobile} • {enq.email} • {enq.city}
                      {enq.state ? `, ${enq.state}` : ''}, {enq.country} ({enq.seatCount} seats)
                    </p>
                    {enq.message && (
                      <p className="mt-1 text-xs text-slate-600">{enq.message}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="date"
                      aria-label="Follow-up date"
                      className="h-8 rounded border bg-background px-2 text-xs"
                      value={enq.followUpDate ? enq.followUpDate.slice(0, 10) : ''}
                      onChange={(e) =>
                        updateLeadMutation.mutate({
                          id: enq.id,
                          followUpDate: e.target.value ? new Date(e.target.value).toISOString() : null,
                        })
                      }
                    />
                    <select
                      className="h-8 rounded border bg-background px-2 text-xs"
                      value={enq.status}
                      onChange={(e) =>
                        updateLeadMutation.mutate({
                          id: enq.id,
                          status: e.target.value as LeadStatus,
                        })
                      }
                    >
                      {LEAD_STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        sendEmailMutation.mutate({
                          id: enq.id,
                          libraryName: enq.libraryName,
                        })
                      }
                    >
                      <Mail className="mr-1 h-3.5 w-3.5" />
                      Send Follow-up
                    </Button>
                  </div>
                </div>

                {enq.notes.length > 0 && (
                  <div className="space-y-1 rounded bg-muted/40 p-2 text-xs">
                    {enq.notes.map((n) => (
                      <p key={n.id}>• {n.note}</p>
                    ))}
                  </div>
                )}

                <div className="flex gap-2">
                  <Input
                    placeholder="Add follow-up note..."
                    className="h-8 text-xs"
                    value={noteById[enq.id] ?? ''}
                    onChange={(e) =>
                      setNoteById((p) => ({ ...p, [enq.id]: e.target.value }))
                    }
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!(noteById[enq.id] ?? '').trim()}
                    onClick={() =>
                      addNoteMutation.mutate({
                        id: enq.id,
                        note: (noteById[enq.id] ?? '').trim(),
                      })
                    }
                  >
                    <MessageSquarePlus className="mr-1 h-3.5 w-3.5" />
                    Note
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export function AdminCmsPanel() {
  const queryClient = useQueryClient();
  const [slug, setSlug] = useState('about-us');
  const [title, setTitle] = useState('About LibraryPilot');
  const [summary, setSummary] = useState('');
  const [pagePublished, setPagePublished] = useState(true);
  const [homeTitle, setHomeTitle] = useState('LibraryPilot — Study Library SaaS');
  const [heroHeadline, setHeroHeadline] = useState(
    'Run Every Seat, Shift, Fee & Library Website From One Unified SaaS Platform',
  );
  const [heroSubheadline, setHeroSubheadline] = useState(
    'Visual floor plans, multi-shift seat bookings, automated fee receipts, WhatsApp reminders, and a custom public portal.',
  );
  const [aboutTitle, setAboutTitle] = useState('Built for Serious Study Library Operators');
  const [aboutDescription, setAboutDescription] = useState('');
  const [seoTitle, setSeoTitle] = useState(
    'LibraryPilot — Multi-Tenant Study Library Management SaaS',
  );
  const [seoDescription, setSeoDescription] = useState('');
  const [contactEmail, setContactEmail] = useState('support@library.masterdesk.in');
  const [contactPhone, setContactPhone] = useState('');
  const [homePublished, setHomePublished] = useState(true);
  const [cmsFeedback, setCmsFeedback] = useState<string | null>(null);
  const [blogSlug, setBlogSlug] = useState('');
  const [blogTitle, setBlogTitle] = useState('');
  const [blogBody, setBlogBody] = useState('');

  const cmsQuery = useQuery({
    queryKey: ['admin-cms'],
    queryFn: fetchAdminCmsApi,
  });

  useEffect(() => {
    const homePage = (cmsQuery.data?.pages ?? []).find((p) => p.slug === 'home');
    if (!homePage) return;
    const c = (homePage.content ?? {}) as Record<string, any>;
    setHomeTitle(homePage.title);
    setHomePublished(homePage.isPublished);
    if (c.hero?.headline) setHeroHeadline(String(c.hero.headline));
    if (c.hero?.subheadline) setHeroSubheadline(String(c.hero.subheadline));
    if (c.about?.title) setAboutTitle(String(c.about.title));
    if (c.about?.description) setAboutDescription(String(c.about.description));
    if (c.seo?.title) setSeoTitle(String(c.seo.title));
    if (c.seo?.description) setSeoDescription(String(c.seo.description));
    if (c.contact?.email) setContactEmail(String(c.contact.email));
    if (c.contact?.phone) setContactPhone(String(c.contact.phone));
  }, [cmsQuery.data?.pages]);

  const saveHomeMutation = useMutation({
    mutationFn: () => {
      const existingHome = (cmsQuery.data?.pages ?? []).find((p) => p.slug === 'home');
      const existingContent = (existingHome?.content ?? {}) as Record<string, any>;
      return upsertAdminCmsPageApi({
        slug: 'home',
        title: homeTitle,
        pageType: 'HOME_CONFIG',
        sortOrder: 0,
        isPublished: homePublished,
        content: {
          ...existingContent,
          hero: {
            ...(existingContent.hero ?? {}),
            headline: heroHeadline,
            subheadline: heroSubheadline,
          },
          about: {
            ...(existingContent.about ?? {}),
            title: aboutTitle,
            description: aboutDescription || existingContent.about?.description,
          },
          seo: {
            ...(existingContent.seo ?? {}),
            title: seoTitle,
            description: seoDescription,
          },
          contact: {
            ...(existingContent.contact ?? {}),
            email: contactEmail,
            phone: contactPhone,
          },
        },
      });
    },
    onSuccess: () => {
      setCmsFeedback('Main SaaS website content updated.');
      void queryClient.invalidateQueries({ queryKey: ['admin-cms'] });
    },
  });

  const savePageMutation = useMutation({
    mutationFn: () =>
      upsertAdminCmsPageApi({
        slug,
        title,
        pageType: 'CUSTOM_PAGE',
        content: { summary },
        isPublished: pagePublished,
      }),
    onSuccess: () => {
      setCmsFeedback(`Page /${slug} saved.`);
      void queryClient.invalidateQueries({ queryKey: ['admin-cms'] });
    },
  });

  const createBlogMutation = useMutation({
    mutationFn: () =>
      createAdminBlogPostApi({
        slug: blogSlug,
        title: blogTitle,
        body: blogBody,
        isPublished: true,
      }),
    onSuccess: () => {
      setBlogSlug('');
      setBlogTitle('');
      setBlogBody('');
      setCmsFeedback('Blog post published.');
      void queryClient.invalidateQueries({ queryKey: ['admin-cms'] });
    },
  });

  return (
    <div className="space-y-6">
      {cmsFeedback && (
        <div className="rounded border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-700">
          {cmsFeedback}
        </div>
      )}

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base">
                Main SaaS Website (library.masterdesk.in) Content Manager
              </CardTitle>
              <CardDescription>
                Manage Hero messaging, About Us, Contact info, and SEO for the public home page.
              </CardDescription>
            </div>
            <Badge variant={homePublished ? 'success' : 'secondary'}>
              {homePublished ? 'Published' : 'Draft'}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 md:grid-cols-2">
            <Input
              placeholder="Hero Headline"
              value={heroHeadline}
              onChange={(e) => setHeroHeadline(e.target.value)}
            />
            <Input
              placeholder="SEO Title"
              value={seoTitle}
              onChange={(e) => setSeoTitle(e.target.value)}
            />
            <Input
              placeholder="Hero Subheadline"
              value={heroSubheadline}
              onChange={(e) => setHeroSubheadline(e.target.value)}
            />
            <Input
              placeholder="About Section Title"
              value={aboutTitle}
              onChange={(e) => setAboutTitle(e.target.value)}
            />
            <Input
              placeholder="Sales / Support Email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
            />
            <Input
              placeholder="Sales Phone Number"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" size="sm" onClick={() => saveHomeMutation.mutate()}>
              Save Main Site Content
            </Button>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={homePublished}
                onChange={(e) => setHomePublished(e.target.checked)}
              />
              Published publicly
            </label>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Main SaaS CMS Pages</CardTitle>
            <CardDescription>
              Publish or unpublish pages for library.masterdesk.in (About, Features, Terms, Privacy).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <Input
                placeholder="Slug (e.g. terms)"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
              />
              <Input
                placeholder="Page Title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <Input
              placeholder="Page summary / body text"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
            <div className="flex items-center gap-3">
              <Button type="button" size="sm" onClick={() => savePageMutation.mutate()}>
                Publish CMS Page
              </Button>
              <label className="flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={pagePublished}
                  onChange={(e) => setPagePublished(e.target.checked)}
                />
                Published
              </label>
            </div>
            <div className="space-y-1.5 pt-2 text-xs">
              {(cmsQuery.data?.pages ?? []).map((pg) => (
                <div key={pg.id} className="flex items-center justify-between rounded border p-2">
                  <span>
                    <strong>/{pg.slug}</strong> — {pg.title}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void upsertAdminCmsPageApi({
                        slug: pg.slug,
                        title: pg.title,
                        pageType: pg.pageType,
                        content: pg.content ?? {},
                        isPublished: !pg.isPublished,
                      }).then(() => queryClient.invalidateQueries({ queryKey: ['admin-cms'] }))
                    }
                  >
                    <Badge variant={pg.isPublished ? 'success' : 'secondary'}>
                      {pg.isPublished ? 'Published' : 'Draft'}
                    </Badge>
                  </button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">SaaS Blog Posts</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Input
              placeholder="Slug (e.g. study-library-guide)"
              value={blogSlug}
              onChange={(e) => setBlogSlug(e.target.value)}
            />
            <Input
              placeholder="Article Title"
              value={blogTitle}
              onChange={(e) => setBlogTitle(e.target.value)}
            />
          </div>
          <textarea
            rows={3}
            className="w-full rounded border bg-background p-2 text-xs"
            placeholder="Article content..."
            value={blogBody}
            onChange={(e) => setBlogBody(e.target.value)}
          />
          <Button
            type="button"
            size="sm"
            disabled={!blogSlug || !blogTitle || blogBody.length < 10}
            onClick={() => createBlogMutation.mutate()}
          >
            Publish Blog Post
          </Button>
          <div className="space-y-1.5 pt-2 text-xs">
            {(cmsQuery.data?.posts ?? []).map((post) => (
              <div key={post.id} className="flex items-center justify-between rounded border p-2">
                <span>{post.title}</span>
                <button
                  type="button"
                  onClick={() =>
                    void updateAdminBlogPostApi(post.id, {
                      isPublished: !post.isPublished,
                    }).then(() => queryClient.invalidateQueries({ queryKey: ['admin-cms'] }))
                  }
                >
                  <Badge variant={post.isPublished ? 'success' : 'secondary'}>
                    {post.isPublished ? 'Published' : 'Draft'}
                  </Badge>
                </button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
      </div>
    </div>
  );
}

export function AdminRevenuePanel() {
  const analyticsQuery = useQuery({
    queryKey: ['admin-revenue-analytics'],
    queryFn: fetchAdminRevenueAnalyticsApi,
  });

  const data = analyticsQuery.data;
  if (!data) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          Loading SaaS revenue analytics...
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="py-4">
            <p className="text-xs text-muted-foreground">Monthly Recurring Revenue</p>
            <p className="text-2xl font-bold text-emerald-600">
              ₹{data.kpis.mrr.toLocaleString('en-IN')}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="py-4">
            <p className="text-xs text-muted-foreground">Annualized Run Rate (ARR)</p>
            <p className="text-2xl font-bold">
              ₹{data.kpis.arr.toLocaleString('en-IN')}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="py-4">
            <p className="text-xs text-muted-foreground">Open Demo Leads</p>
            <p className="text-2xl font-bold">{data.kpis.openLeads}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="py-4">
            <p className="text-xs text-muted-foreground">Converted Libraries</p>
            <p className="text-2xl font-bold">{data.kpis.convertedLeads}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <TrendingUp className="h-4 w-4" />
            Revenue Breakdown by Plan
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {data.revenueByPlan.map((row) => (
            <div
              key={row.planName}
              className="flex items-center justify-between rounded border px-3 py-2"
            >
              <span className="font-medium">{row.planName}</span>
              <span className="text-xs text-muted-foreground">
                {row.count} active subscriptions • ₹{row.mrr.toLocaleString('en-IN')}/mo
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
