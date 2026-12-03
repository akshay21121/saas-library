import type { LeadStatus } from '@librarypilot/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail, MessageSquarePlus, TrendingUp } from 'lucide-react';
import { useState } from 'react';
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
    mutationFn: ({ id, status }: { id: string; status: LeadStatus }) =>
      updateAdminEnquiryApi(id, { status }),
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
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold">{enq.libraryName}</h3>
                      <Badge variant="outline">{enq.status}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {enq.ownerName} • {enq.mobile} • {enq.email} • {enq.city},{' '}
                      {enq.country} ({enq.seatCount} seats)
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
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
  const [blogSlug, setBlogSlug] = useState('');
  const [blogTitle, setBlogTitle] = useState('');
  const [blogBody, setBlogBody] = useState('');

  const cmsQuery = useQuery({
    queryKey: ['admin-cms'],
    queryFn: fetchAdminCmsApi,
  });

  const savePageMutation = useMutation({
    mutationFn: () =>
      upsertAdminCmsPageApi({
        slug,
        title,
        content: { summary },
        isPublished: true,
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin-cms'] }),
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
      void queryClient.invalidateQueries({ queryKey: ['admin-cms'] });
    },
  });

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Main SaaS CMS Pages</CardTitle>
          <CardDescription>
            Publish pages for library.masterdesk.in (About, Features, Terms, Privacy, FAQ).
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
          <Button type="button" size="sm" onClick={() => savePageMutation.mutate()}>
            Publish CMS Page
          </Button>
          <div className="space-y-1.5 pt-2 text-xs">
            {(cmsQuery.data?.pages ?? []).map((pg) => (
              <div key={pg.id} className="flex justify-between rounded border p-2">
                <span>
                  <strong>/{pg.slug}</strong> — {pg.title}
                </span>
                <Badge variant={pg.isPublished ? 'success' : 'secondary'}>
                  {pg.isPublished ? 'Published' : 'Draft'}
                </Badge>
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
              <div key={post.id} className="flex justify-between rounded border p-2">
                <span>{post.title}</span>
                <Badge variant={post.isPublished ? 'success' : 'secondary'}>
                  {post.isPublished ? 'Published' : 'Draft'}
                </Badge>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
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
