import {
  WEBSITE_TEMPLATES,
  addCustomDomainSchema,
  type WebsiteTemplateKey,
} from '@librarypilot/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ExternalLink,
  Globe,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError } from '@/lib/api';
import {
  addCustomDomainApi,
  addWebsiteAnnouncementApi,
  addWebsiteFaqApi,
  addWebsiteGalleryItemApi,
  addWebsiteOfferApi,
  addWebsiteSliderApi,
  addWebsiteTestimonialApi,
  createWebsiteSectionApi,
  deleteWebsiteAnnouncementApi,
  deleteWebsiteFaqApi,
  deleteWebsiteGalleryItemApi,
  deleteWebsiteOfferApi,
  deleteWebsiteSectionApi,
  deleteWebsiteSliderApi,
  deleteWebsiteTestimonialApi,
  fetchWebsiteWorkspaceApi,
  removeCustomDomainApi,
  reorderWebsiteSectionsApi,
  setPrimaryCustomDomainApi,
  updateWebsiteSectionApi,
  updateWebsiteSettingsApi,
  uploadWebsiteMediaApi,
  verifyCustomDomainApi,
} from '@/lib/platformGrowthApi';
import { WEBSITE_SECTION_TYPES } from '@librarypilot/shared';
import { useAuthStore } from '@/store/authStore';

function errMsg(e: unknown, fallback: string) {
  if (e instanceof ApiClientError) return e.message;
  if (e instanceof Error) return e.message;
  return fallback;
}

export function WebsiteDomainsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const isReadOnly = user?.inspection?.readOnly === true;

  const [tab, setTab] = useState<'builder' | 'domains'>('builder');
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);

  const [templateKey, setTemplateKey] = useState<WebsiteTemplateKey>('modern');
  const [primaryColor, setPrimaryColor] = useState('#2563eb');
  const [accentColor, setAccentColor] = useState('#0f172a');
  const [tagline, setTagline] = useState('');
  const [aboutText, setAboutText] = useState('');
  const [facilitiesText, setFacilitiesText] = useState('');
  const [openingHours, setOpeningHours] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [googleMapsUrl, setGoogleMapsUrl] = useState('');
  const [seoTitle, setSeoTitle] = useState('');
  const [seoDescription, setSeoDescription] = useState('');
  const [socialImageUrl, setSocialImageUrl] = useState('');
  const [isPublished, setIsPublished] = useState(false);

  const [offerTitle, setOfferTitle] = useState('');
  const [offerBadge, setOfferBadge] = useState('');
  const [faqQuestion, setFaqQuestion] = useState('');
  const [faqAnswer, setFaqAnswer] = useState('');
  const [sliderTitle, setSliderTitle] = useState('');
  const [sliderSubtitle, setSliderSubtitle] = useState('');
  const [sliderImageUrl, setSliderImageUrl] = useState('');
  const [announcementTitle, setAnnouncementTitle] = useState('');
  const [announcementBody, setAnnouncementBody] = useState('');
  const [announcementBadge, setAnnouncementBadge] = useState('');
  const [galleryTitle, setGalleryTitle] = useState('');
  const [galleryImageUrl, setGalleryImageUrl] = useState('');
  const [testimonialAuthor, setTestimonialAuthor] = useState('');
  const [testimonialRole, setTestimonialRole] = useState('');
  const [testimonialQuote, setTestimonialQuote] = useState('');
  const [newSectionType, setNewSectionType] = useState<string>('ABOUT');
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [domainHostname, setDomainHostname] = useState('');

  const workspaceQuery = useQuery({
    queryKey: ['owner-website'],
    queryFn: fetchWebsiteWorkspaceApi,
  });

  useEffect(() => {
    const s = workspaceQuery.data?.setting;
    if (!s) return;
    setTemplateKey(s.templateKey);
    setPrimaryColor(s.primaryColor);
    setAccentColor(s.accentColor);
    setTagline(s.tagline ?? '');
    setAboutText(s.aboutText ?? '');
    setFacilitiesText(Array.isArray(s.facilities) ? s.facilities.join(', ') : '');
    setOpeningHours(s.openingHours ?? '');
    setWhatsappNumber(s.whatsappNumber ?? '');
    setGoogleMapsUrl(s.googleMapsUrl ?? '');
    setSeoTitle(s.seoTitle ?? '');
    setSeoDescription(s.seoDescription ?? '');
    setSocialImageUrl(s.socialImageUrl ?? '');
    setIsPublished(s.isPublished);
  }, [workspaceQuery.data?.setting]);

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['owner-website'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
  }

  const saveSettingsMutation = useMutation({
    mutationFn: (overridePublish?: boolean) =>
      updateWebsiteSettingsApi({
        templateKey,
        primaryColor,
        accentColor,
        tagline,
        aboutText,
        facilities: facilitiesText
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
        openingHours,
        whatsappNumber,
        googleMapsUrl,
        seoTitle,
        seoDescription,
        socialImageUrl: socialImageUrl || null,
        isPublished: overridePublish ?? isPublished,
      }),
    onSuccess: () => {
      setFeedbackError(null);
      setFeedbackSuccess('Website settings saved.');
      refresh();
    },
    onError: (e) => setFeedbackError(errMsg(e, 'Failed to save website settings')),
  });

  const addOfferMutation = useMutation({
    mutationFn: () =>
      addWebsiteOfferApi({ title: offerTitle, badgeText: offerBadge || undefined }),
    onSuccess: () => {
      setOfferTitle('');
      setOfferBadge('');
      refresh();
    },
    onError: (e) => setFeedbackError(errMsg(e, 'Failed to add offer')),
  });

  const addFaqMutation = useMutation({
    mutationFn: () => addWebsiteFaqApi({ question: faqQuestion, answer: faqAnswer }),
    onSuccess: () => {
      setFaqQuestion('');
      setFaqAnswer('');
      refresh();
    },
    onError: (e) => setFeedbackError(errMsg(e, 'Failed to add FAQ')),
  });

  const addDomainMutation = useMutation({
    mutationFn: async () => {
      const parsed = addCustomDomainSchema.safeParse({ hostname: domainHostname });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Invalid hostname');
      }
      return addCustomDomainApi(parsed.data);
    },
    onSuccess: () => {
      setDomainHostname('');
      setFeedbackError(null);
      setFeedbackSuccess('Custom domain added. Configure DNS TXT & CNAME then verify.');
      refresh();
    },
    onError: (e) => setFeedbackError(errMsg(e, 'Failed to add custom domain')),
  });

  const verifyMutation = useMutation({
    mutationFn: (id: string) => verifyCustomDomainApi(id),
    onSuccess: () => {
      setFeedbackError(null);
      setFeedbackSuccess('DNS lookup completed.');
      refresh();
    },
    onError: (e) => setFeedbackError(errMsg(e, 'Verification check failed')),
  });

  const primaryMutation = useMutation({
    mutationFn: (id: string) => setPrimaryCustomDomainApi(id),
    onSuccess: () => refresh(),
    onError: (e) => setFeedbackError(errMsg(e, 'Could not set primary domain')),
  });

  const removeDomainMutation = useMutation({
    mutationFn: (id: string) => removeCustomDomainApi(id),
    onSuccess: () => refresh(),
    onError: (e) => setFeedbackError(errMsg(e, 'Could not remove domain')),
  });

  const previewUrl = user?.subdomainSlug
    ? `/site/${user.subdomainSlug}?preview=true`
    : '/site?preview=true';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Public Website Builder &amp; Domains
          </h1>
          <p className="text-sm text-muted-foreground">
            Customize your library microsite with live seat availability and connect your own
            custom domain.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a href={previewUrl} target="_blank" rel="noreferrer">
            <Button type="button" variant="outline">
              <ExternalLink className="mr-2 h-4 w-4" />
              Preview Website
            </Button>
          </a>
          <Button
            type="button"
            variant={tab === 'builder' ? 'default' : 'outline'}
            onClick={() => setTab('builder')}
          >
            <Sparkles className="mr-2 h-4 w-4" />
            Website Builder
          </Button>
          <Button
            type="button"
            variant={tab === 'domains' ? 'default' : 'outline'}
            onClick={() => setTab('domains')}
          >
            <Globe className="mr-2 h-4 w-4" />
            Custom Domains
          </Button>
        </div>
      </div>

      {feedbackError && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {feedbackError}
        </div>
      )}
      {feedbackSuccess && (
        <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700">
          {feedbackSuccess}
        </div>
      )}

      {tab === 'builder' && (
        <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base">Design &amp; Content</CardTitle>
                  <CardDescription>
                    Updates reflect live on your subdomain and verified custom domain.
                  </CardDescription>
                </div>
                <Badge variant={isPublished ? 'success' : 'secondary'}>
                  {isPublished ? 'Published' : 'Draft'}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="wb-template">Template</Label>
                  <select
                    id="wb-template"
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    value={templateKey}
                    onChange={(e) => setTemplateKey(e.target.value as WebsiteTemplateKey)}
                    disabled={isReadOnly}
                  >
                    {WEBSITE_TEMPLATES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="wb-primary">Primary Color</Label>
                  <Input
                    id="wb-primary"
                    type="color"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    disabled={isReadOnly}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="wb-accent">Accent Color</Label>
                  <Input
                    id="wb-accent"
                    type="color"
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                    disabled={isReadOnly}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="wb-tagline">Hero Tagline</Label>
                <Input
                  id="wb-tagline"
                  placeholder="Silent AC Study Hall • 24/7 Reading Room"
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  disabled={isReadOnly}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="wb-about">About Your Library</Label>
                <textarea
                  id="wb-about"
                  rows={3}
                  className="w-full rounded-md border bg-background p-2.5 text-sm"
                  value={aboutText}
                  onChange={(e) => setAboutText(e.target.value)}
                  disabled={isReadOnly}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="wb-facilities">Facilities (Comma-Separated)</Label>
                <Input
                  id="wb-facilities"
                  placeholder="High-Speed WiFi, AC Hall, Locker, CCTV, RO Water"
                  value={facilitiesText}
                  onChange={(e) => setFacilitiesText(e.target.value)}
                  disabled={isReadOnly}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="wb-hours">Opening Hours</Label>
                  <Input
                    id="wb-hours"
                    placeholder="6:00 AM – 11:00 PM Daily"
                    value={openingHours}
                    onChange={(e) => setOpeningHours(e.target.value)}
                    disabled={isReadOnly}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="wb-wa">WhatsApp Contact Number</Label>
                  <Input
                    id="wb-wa"
                    placeholder="+919876543210"
                    value={whatsappNumber}
                    onChange={(e) => setWhatsappNumber(e.target.value)}
                    disabled={isReadOnly}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="wb-maps">Google Maps Link</Label>
                  <Input
                    id="wb-maps"
                    placeholder="https://maps.google.com/..."
                    value={googleMapsUrl}
                    onChange={(e) => setGoogleMapsUrl(e.target.value)}
                    disabled={isReadOnly}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="wb-seo">SEO Title</Label>
                  <Input
                    id="wb-seo"
                    value={seoTitle}
                    onChange={(e) => setSeoTitle(e.target.value)}
                    disabled={isReadOnly}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="wb-seo-desc">SEO Description</Label>
                  <Input
                    id="wb-seo-desc"
                    placeholder="Reserve your quiet study cabin today"
                    value={seoDescription}
                    onChange={(e) => setSeoDescription(e.target.value)}
                    disabled={isReadOnly}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="wb-og-img">Social Preview Image URL</Label>
                  <div className="flex gap-2">
                    <Input
                      id="wb-og-img"
                      placeholder="https://..."
                      value={socialImageUrl}
                      onChange={(e) => setSocialImageUrl(e.target.value)}
                      disabled={isReadOnly}
                    />
                    <label className="inline-flex cursor-pointer items-center rounded-md border px-2.5 text-xs font-medium hover:bg-slate-50">
                      Upload
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={isReadOnly}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          void uploadWebsiteMediaApi(file)
                            .then((res) => setSocialImageUrl(res.imageUrl))
                            .catch((err) => setFeedbackError(errMsg(err, 'Image upload failed')));
                        }}
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                <Button
                  type="button"
                  disabled={isReadOnly || saveSettingsMutation.isPending}
                  onClick={() => saveSettingsMutation.mutate(undefined)}
                >
                  Save Changes
                </Button>
                <Button
                  type="button"
                  variant={isPublished ? 'outline' : 'default'}
                  disabled={isReadOnly || saveSettingsMutation.isPending}
                  onClick={() => {
                    const next = !isPublished;
                    setIsPublished(next);
                    saveSettingsMutation.mutate(next);
                  }}
                >
                  <CheckCircle2 className="mr-1.5 h-4 w-4" />
                  {isPublished ? 'Unpublish' : 'Publish Website'}
                </Button>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Offers &amp; Promotions</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex gap-2">
                  <Input
                    placeholder="Offer title (e.g. 20% Off Annual)"
                    value={offerTitle}
                    onChange={(e) => setOfferTitle(e.target.value)}
                    disabled={isReadOnly}
                  />
                  <Input
                    placeholder="Badge"
                    className="w-24"
                    value={offerBadge}
                    onChange={(e) => setOfferBadge(e.target.value)}
                    disabled={isReadOnly}
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={isReadOnly || !offerTitle.trim()}
                    onClick={() => addOfferMutation.mutate()}
                  >
                    Add
                  </Button>
                </div>
                {(workspaceQuery.data?.offers ?? []).map((o) => (
                  <div
                    key={o.id}
                    className="flex items-center justify-between rounded border px-3 py-2 text-xs"
                  >
                    <span>
                      <strong>{o.title}</strong> {o.badgeText ? `(${o.badgeText})` : ''}
                    </span>
                    <button
                      type="button"
                      disabled={isReadOnly}
                      onClick={() => void deleteWebsiteOfferApi(o.id).then(refresh)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </button>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">FAQs</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <Input
                  placeholder="Question"
                  value={faqQuestion}
                  onChange={(e) => setFaqQuestion(e.target.value)}
                  disabled={isReadOnly}
                />
                <div className="flex gap-2">
                  <Input
                    placeholder="Answer"
                    value={faqAnswer}
                    onChange={(e) => setFaqAnswer(e.target.value)}
                    disabled={isReadOnly}
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={isReadOnly || !faqQuestion.trim() || !faqAnswer.trim()}
                    onClick={() => addFaqMutation.mutate()}
                  >
                    Add
                  </Button>
                </div>
                {(workspaceQuery.data?.faqs ?? []).map((f) => (
                  <div
                    key={f.id}
                    className="flex items-start justify-between gap-2 rounded border px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-medium">{f.question}</p>
                      <p className="text-muted-foreground">{f.answer}</p>
                    </div>
                    <button
                      type="button"
                      disabled={isReadOnly}
                      onClick={() => void deleteWebsiteFaqApi(f.id).then(refresh)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </button>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Hero Sliders</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                <Input
                  placeholder="Slider Headline"
                  value={sliderTitle}
                  onChange={(e) => setSliderTitle(e.target.value)}
                  disabled={isReadOnly}
                />
                <Input
                  placeholder="Subtitle"
                  value={sliderSubtitle}
                  onChange={(e) => setSliderSubtitle(e.target.value)}
                  disabled={isReadOnly}
                />
                <div className="flex gap-2">
                  <Input
                    placeholder="Image URL"
                    value={sliderImageUrl}
                    onChange={(e) => setSliderImageUrl(e.target.value)}
                    disabled={isReadOnly}
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={isReadOnly || !sliderTitle.trim() || !sliderImageUrl.trim()}
                    onClick={() =>
                      void addWebsiteSliderApi({
                        title: sliderTitle,
                        subtitle: sliderSubtitle || undefined,
                        imageUrl: sliderImageUrl,
                      })
                        .then(() => {
                          setSliderTitle('');
                          setSliderSubtitle('');
                          setSliderImageUrl('');
                          refresh();
                        })
                        .catch((e) => setFeedbackError(errMsg(e, 'Failed to add slider')))
                    }
                  >
                    Add
                  </Button>
                </div>
                {(workspaceQuery.data?.sliders ?? []).map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded border px-3 py-2 text-xs"
                  >
                    <span className="truncate font-medium">{s.title}</span>
                    <button
                      type="button"
                      disabled={isReadOnly}
                      onClick={() => void deleteWebsiteSliderApi(s.id).then(refresh)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </button>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Notice Board Announcements</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                <div className="flex gap-2">
                  <Input
                    placeholder="Announcement Title"
                    value={announcementTitle}
                    onChange={(e) => setAnnouncementTitle(e.target.value)}
                    disabled={isReadOnly}
                  />
                  <Input
                    placeholder="Badge"
                    className="w-24"
                    value={announcementBadge}
                    onChange={(e) => setAnnouncementBadge(e.target.value)}
                    disabled={isReadOnly}
                  />
                </div>
                <div className="flex gap-2">
                  <Input
                    placeholder="Announcement details..."
                    value={announcementBody}
                    onChange={(e) => setAnnouncementBody(e.target.value)}
                    disabled={isReadOnly}
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={isReadOnly || !announcementTitle.trim() || !announcementBody.trim()}
                    onClick={() =>
                      void addWebsiteAnnouncementApi({
                        title: announcementTitle,
                        body: announcementBody,
                        badgeText: announcementBadge || undefined,
                      })
                        .then(() => {
                          setAnnouncementTitle('');
                          setAnnouncementBody('');
                          setAnnouncementBadge('');
                          refresh();
                        })
                        .catch((e) => setFeedbackError(errMsg(e, 'Failed to add announcement')))
                    }
                  >
                    Add
                  </Button>
                </div>
                {(workspaceQuery.data?.announcements ?? []).map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between rounded border px-3 py-2 text-xs"
                  >
                    <span>
                      <strong>{a.title}</strong> — {a.body}
                    </span>
                    <button
                      type="button"
                      disabled={isReadOnly}
                      onClick={() => void deleteWebsiteAnnouncementApi(a.id).then(refresh)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </button>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Gallery &amp; Testimonials</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="flex gap-2">
                  <Input
                    placeholder="Photo Caption"
                    value={galleryTitle}
                    onChange={(e) => setGalleryTitle(e.target.value)}
                    disabled={isReadOnly}
                  />
                  <Input
                    placeholder="Photo URL"
                    value={galleryImageUrl}
                    onChange={(e) => setGalleryImageUrl(e.target.value)}
                    disabled={isReadOnly}
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={isReadOnly || !galleryTitle.trim() || !galleryImageUrl.trim()}
                    onClick={() =>
                      void addWebsiteGalleryItemApi({
                        title: galleryTitle,
                        imageUrl: galleryImageUrl,
                      })
                        .then(() => {
                          setGalleryTitle('');
                          setGalleryImageUrl('');
                          refresh();
                        })
                        .catch((e) => setFeedbackError(errMsg(e, 'Failed to add photo')))
                    }
                  >
                    Photo
                  </Button>
                </div>
                {(workspaceQuery.data?.gallery ?? []).map((g) => (
                  <div key={g.id} className="flex items-center justify-between rounded border px-2 py-1.5">
                    <span className="truncate">{g.title || g.imageUrl}</span>
                    <button
                      type="button"
                      disabled={isReadOnly}
                      onClick={() => void deleteWebsiteGalleryItemApi(g.id).then(refresh)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </button>
                  </div>
                ))}

                <div className="grid grid-cols-2 gap-2 border-t pt-2">
                  <Input
                    placeholder="Student Name"
                    value={testimonialAuthor}
                    onChange={(e) => setTestimonialAuthor(e.target.value)}
                    disabled={isReadOnly}
                  />
                  <Input
                    placeholder="Exam / Role (e.g. UPSC)"
                    value={testimonialRole}
                    onChange={(e) => setTestimonialRole(e.target.value)}
                    disabled={isReadOnly}
                  />
                </div>
                <div className="flex gap-2">
                  <Input
                    placeholder="Review quote..."
                    value={testimonialQuote}
                    onChange={(e) => setTestimonialQuote(e.target.value)}
                    disabled={isReadOnly}
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={isReadOnly || !testimonialAuthor.trim() || !testimonialQuote.trim()}
                    onClick={() =>
                      void addWebsiteTestimonialApi({
                        author: testimonialAuthor,
                        role: testimonialRole || undefined,
                        quote: testimonialQuote,
                      })
                        .then(() => {
                          setTestimonialAuthor('');
                          setTestimonialRole('');
                          setTestimonialQuote('');
                          refresh();
                        })
                        .catch((e) => setFeedbackError(errMsg(e, 'Failed to add testimonial')))
                    }
                  >
                    Review
                  </Button>
                </div>
                {(workspaceQuery.data?.testimonials ?? []).map((t) => (
                  <div key={t.id} className="flex items-center justify-between rounded border px-2 py-1.5">
                    <span className="truncate">
                      <strong>{t.author}</strong>: {t.quote}
                    </span>
                    <button
                      type="button"
                      disabled={isReadOnly}
                      onClick={() => void deleteWebsiteTestimonialApi(t.id).then(refresh)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </button>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Page Sections Order &amp; Visibility</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                <div className="flex gap-2">
                  <select
                    className="h-9 rounded-md border bg-background px-2 text-xs"
                    value={newSectionType}
                    onChange={(e) => setNewSectionType(e.target.value)}
                    disabled={isReadOnly}
                  >
                    {WEBSITE_SECTION_TYPES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  <Input
                    placeholder="Custom Section Heading"
                    value={newSectionTitle}
                    onChange={(e) => setNewSectionTitle(e.target.value)}
                    disabled={isReadOnly}
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={isReadOnly}
                    onClick={() =>
                      void createWebsiteSectionApi({
                        type: newSectionType,
                        title: newSectionTitle || undefined,
                        sortOrder: (workspaceQuery.data?.sections ?? []).length,
                      })
                        .then(() => {
                          setNewSectionTitle('');
                          refresh();
                        })
                        .catch((e) => setFeedbackError(errMsg(e, 'Failed to add section')))
                    }
                  >
                    Add
                  </Button>
                </div>

                {(workspaceQuery.data?.sections ?? []).map((sec, idx, arr) => (
                  <div
                    key={sec.id}
                    className="flex items-center justify-between gap-2 rounded border px-3 py-2"
                  >
                    <div>
                      <span className="font-semibold">{sec.type}</span>
                      {sec.title ? ` — ${sec.title}` : ''}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isReadOnly || idx === 0}
                        onClick={() => {
                          const ids = arr.map((x) => x.id);
                          const prevId = ids[idx - 1];
                          const currId = ids[idx];
                          if (!prevId || !currId) return;
                          ids[idx - 1] = currId;
                          ids[idx] = prevId;
                          void reorderWebsiteSectionsApi(ids).then(refresh);
                        }}
                      >
                        ↑
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isReadOnly || idx === arr.length - 1}
                        onClick={() => {
                          const ids = arr.map((x) => x.id);
                          const nextId = ids[idx + 1];
                          const currId = ids[idx];
                          if (!nextId || !currId) return;
                          ids[idx + 1] = currId;
                          ids[idx] = nextId;
                          void reorderWebsiteSectionsApi(ids).then(refresh);
                        }}
                      >
                        ↓
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={sec.isEnabled ? 'secondary' : 'outline'}
                        disabled={isReadOnly}
                        onClick={() =>
                          void updateWebsiteSectionApi(sec.id, {
                            isEnabled: !sec.isEnabled,
                          }).then(refresh)
                        }
                      >
                        {sec.isEnabled ? 'Visible' : 'Hidden'}
                      </Button>
                      <button
                        type="button"
                        disabled={isReadOnly}
                        onClick={() => void deleteWebsiteSectionApi(sec.id).then(refresh)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </button>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {tab === 'domains' && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Default Platform Subdomain</CardTitle>
            </CardHeader>
            <CardContent className="text-sm">
              {(workspaceQuery.data?.tenantDomains ?? []).map((td) => (
                <div key={td.id} className="flex items-center gap-2">
                  <Badge variant="success">Active</Badge>
                  <span className="font-mono">{td.hostname}</span>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Connect Custom Domain</CardTitle>
              <CardDescription>
                Requires live DNS TXT ownership verification and CNAME pointing to{' '}
                <code>{workspaceQuery.data?.mainDomain}</code>.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Input
                  placeholder="study.mydomain.com"
                  className="max-w-sm"
                  value={domainHostname}
                  onChange={(e) => setDomainHostname(e.target.value)}
                  disabled={isReadOnly}
                />
                <Button
                  type="button"
                  disabled={isReadOnly || addDomainMutation.isPending}
                  onClick={() => addDomainMutation.mutate()}
                >
                  Add Domain
                </Button>
              </div>

              {(workspaceQuery.data?.customDomains ?? []).map((cd) => (
                <div key={cd.id} className="space-y-2 rounded-lg border p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold">{cd.hostname}</span>
                      <Badge
                        variant={
                          cd.verificationStatus === 'VERIFIED'
                            ? 'success'
                            : cd.verificationStatus === 'FAILED'
                              ? 'warning'
                              : 'secondary'
                        }
                      >
                        DNS: {cd.verificationStatus}
                      </Badge>
                      <Badge variant="outline">SSL: {cd.sslStatus}</Badge>
                      {cd.isPrimary && <Badge variant="default">Primary</Badge>}
                    </div>
                    <div className="flex gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isReadOnly || verifyMutation.isPending}
                        onClick={() => verifyMutation.mutate(cd.id)}
                      >
                        <RefreshCw className="mr-1 h-3.5 w-3.5" />
                        Verify DNS
                      </Button>
                      {cd.verificationStatus === 'VERIFIED' && !cd.isPrimary && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isReadOnly || primaryMutation.isPending}
                          onClick={() => primaryMutation.mutate(cd.id)}
                        >
                          <ShieldCheck className="mr-1 h-3.5 w-3.5" />
                          Set Primary
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isReadOnly || removeDomainMutation.isPending}
                        onClick={() => removeDomainMutation.mutate(cd.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </div>
                  <div className="rounded bg-muted/50 p-2.5 font-mono">
                    <p>
                      TXT: <strong>{cd.dnsInstructions.txtRecordHost}</strong> →{' '}
                      {cd.dnsInstructions.txtRecordValue}
                    </p>
                    <p>
                      CNAME: <strong>{cd.dnsInstructions.cnameHost}</strong> →{' '}
                      {cd.dnsInstructions.cnameTarget}
                    </p>
                  </div>
                  {cd.lastError && <p className="text-destructive">{cd.lastError}</p>}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
