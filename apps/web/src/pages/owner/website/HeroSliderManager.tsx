import { isValidSliderCtaUrl, SLIDER_CTA_URL_ERROR } from '@librarypilot/shared';
import {
  ArrowDown,
  ArrowUp,
  Edit3,
  GripVertical,
  ImagePlus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError } from '@/lib/api';
import {
  addWebsiteSliderApi,
  deleteWebsiteSliderApi,
  reorderWebsiteSlidersApi,
  updateWebsiteSliderApi,
  uploadWebsiteMediaApi,
  validateWebsiteImageFile,
  type WebsiteWorkspaceDto,
} from '@/lib/platformGrowthApi';

interface Props {
  sliders: WebsiteWorkspaceDto['sliders'];
  isReadOnly: boolean;
  onRefresh: () => void;
}

const IMAGE_ACCEPT = '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp';

function errMsg(e: unknown, fallback: string): string {
  if (e instanceof ApiClientError) return e.message;
  if (e instanceof Error) return e.message;
  return fallback;
}

export function HeroSliderManager({ sliders, isReadOnly, onRefresh }: Props) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [ctaLabel, setCtaLabel] = useState('');
  const [ctaUrl, setCtaUrl] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [existingImageUrl, setExistingImageUrl] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function resetForm() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setEditingId(null);
    setTitle('');
    setSubtitle('');
    setCtaLabel('');
    setCtaUrl('');
    setSelectedFile(null);
    setPreviewUrl(null);
    setExistingImageUrl(null);
    setUploadProgress(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function handleSelectFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setSuccess(null);

    const validation = validateWebsiteImageFile(file);
    if (!validation.valid) {
      setError(validation.error);
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  }

  function startEditSlider(slide: WebsiteWorkspaceDto['sliders'][number]) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setEditingId(slide.id);
    setTitle(slide.title);
    setSubtitle(slide.subtitle ?? '');
    setCtaLabel(slide.ctaLabel ?? '');
    setCtaUrl(slide.ctaUrl ?? '');
    setSelectedFile(null);
    setPreviewUrl(null);
    setExistingImageUrl(slide.imageUrl);
    setError(null);
    setSuccess(null);
  }

  async function handleSaveSlider() {
    setError(null);
    setSuccess(null);

    if (title.trim().length < 2) {
      setError('Slider headline must be at least 2 characters.');
      return;
    }
    if (ctaUrl.trim() && !isValidSliderCtaUrl(ctaUrl.trim())) {
      setError(SLIDER_CTA_URL_ERROR);
      return;
    }
    if (!selectedFile && !existingImageUrl) {
      setError('Please upload a slider image (JPG, PNG, or WebP).');
      return;
    }

    setIsSaving(true);
    try {
      let imageUrl = existingImageUrl ?? '';
      if (selectedFile) {
        setUploadProgress(0);
        const uploaded = await uploadWebsiteMediaApi(selectedFile, (pct) =>
          setUploadProgress(pct),
        );
        imageUrl = uploaded.imageUrl;
      }

      if (editingId) {
        await updateWebsiteSliderApi(editingId, {
          title: title.trim(),
          subtitle: subtitle.trim() || null,
          imageUrl,
          ctaLabel: ctaLabel.trim() || null,
          ctaUrl: ctaUrl.trim() || null,
        });
        setSuccess('Hero slider updated.');
      } else {
        await addWebsiteSliderApi({
          title: title.trim(),
          subtitle: subtitle.trim() || undefined,
          imageUrl,
          ctaLabel: ctaLabel.trim() || undefined,
          ctaUrl: ctaUrl.trim() || undefined,
        });
        setSuccess('Hero slider uploaded and added.');
      }

      resetForm();
      onRefresh();
    } catch (e) {
      setError(errMsg(e, 'Failed to save hero slider'));
      setUploadProgress(null);
    } finally {
      setIsSaving(false);
    }
  }

  async function handleReorder(nextIds: string[]) {
    setError(null);
    try {
      await reorderWebsiteSlidersApi(nextIds);
      onRefresh();
    } catch (e) {
      setError(errMsg(e, 'Failed to reorder sliders'));
    }
  }

  async function moveSlider(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= sliders.length) return;
    const ids = sliders.map((s) => s.id);
    const a = ids[index];
    const b = ids[target];
    if (!a || !b) return;
    ids[index] = b;
    ids[target] = a;
    await handleReorder(ids);
  }

  const displayedPreview = previewUrl ?? existingImageUrl;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Hero Sliders ({sliders.length})</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        {error && (
          <div className="rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive">
            {error}
          </div>
        )}
        {success && (
          <div className="rounded border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-emerald-700">
            {success}
          </div>
        )}

        <div className="space-y-2.5 rounded-lg border bg-muted/20 p-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold">
              {editingId ? 'Edit / Replace Hero Slide' : 'Add Hero Slide'}
            </span>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
                Cancel Edit
              </button>
            )}
          </div>

          <div className="space-y-1">
            <Label htmlFor="slider-title">Slider Headline *</Label>
            <Input
              id="slider-title"
              placeholder="e.g. Silent AC Study Cabins Open 24/7"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={isReadOnly || isSaving}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="slider-subtitle">Subtitle</Label>
            <Input
              id="slider-subtitle"
              placeholder="Optional subtitle"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              disabled={isReadOnly || isSaving}
            />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="slider-cta-label">Button Text</Label>
              <Input
                id="slider-cta-label"
                placeholder="e.g. Book Tour"
                value={ctaLabel}
                onChange={(e) => setCtaLabel(e.target.value)}
                disabled={isReadOnly || isSaving}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="slider-cta-url">Button Link</Label>
              <Input
                id="slider-cta-url"
                placeholder="e.g. #contact, #plans, or https://..."
                value={ctaUrl}
                onChange={(e) => setCtaUrl(e.target.value)}
                disabled={isReadOnly || isSaving}
              />
              <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[10px] text-muted-foreground">
                <span>Quick links:</span>
                {['#contact', '#availability', '#plans', '#gallery'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={isReadOnly || isSaving}
                    onClick={() => setCtaUrl(preset)}
                    className="rounded border bg-white px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-100"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <Label>Slider Banner Image (JPG, PNG, WebP • Max 5 MB) *</Label>
            <input
              ref={fileInputRef}
              type="file"
              aria-label="Upload slider image"
              accept={IMAGE_ACCEPT}
              className="hidden"
              disabled={isReadOnly || isSaving}
              onChange={(e) => handleSelectFile(e.target.files?.[0])}
            />

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isReadOnly || isSaving}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="mr-1.5 h-3.5 w-3.5" />
                {displayedPreview ? 'Replace Image' : 'Upload Image'}
              </Button>
              {selectedFile && (
                <span className="min-w-0 max-w-full truncate text-[11px] text-muted-foreground">
                  {selectedFile.name} ({Math.round(selectedFile.size / 1024)} KB)
                </span>
              )}
            </div>

            {displayedPreview && (
              <div className="relative overflow-hidden rounded-md border bg-white">
                <img
                  src={displayedPreview}
                  alt={title || 'Slider preview'}
                  className="h-32 w-full object-cover"
                />
              </div>
            )}

            {uploadProgress !== null && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>Uploading slider image...</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary transition-all"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          <Button
            type="button"
            size="sm"
            disabled={isReadOnly || isSaving || !title.trim() || !displayedPreview}
            onClick={() => void handleSaveSlider()}
          >
            <ImagePlus className="mr-1.5 h-3.5 w-3.5" />
            {isSaving
              ? 'Uploading & Saving...'
              : editingId
                ? 'Save Slide Changes'
                : 'Save Hero Slide'}
          </Button>
        </div>

        {sliders.length === 0 ? (
          <p className="py-2 text-center text-muted-foreground">
            No slider banners uploaded yet.
          </p>
        ) : (
          <div className="space-y-2">
            {sliders.map((s, idx) => (
              <div
                key={s.id}
                draggable={!isReadOnly}
                onDragStart={() => setDraggedId(s.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (!draggedId || draggedId === s.id) return;
                  const ids = sliders.map((x) => x.id).filter((id) => id !== draggedId);
                  const targetIdx = ids.indexOf(s.id);
                  ids.splice(targetIdx >= 0 ? targetIdx : ids.length, 0, draggedId);
                  setDraggedId(null);
                  void handleReorder(ids);
                }}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-white p-2 sm:flex-nowrap"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground" />
                  <img
                    src={s.imageUrl}
                    alt={s.title}
                    className="h-10 w-16 shrink-0 rounded border object-cover"
                  />
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{s.title}</p>
                    {(s.subtitle || s.ctaLabel || s.ctaUrl) && (
                      <p className="truncate text-[11px] text-muted-foreground">
                        {s.subtitle || ''}
                        {s.ctaLabel ? ` • Button: ${s.ctaLabel}` : ''}
                        {s.ctaUrl ? ` (${s.ctaUrl})` : ''}
                      </p>
                    )}
                    {s.ctaUrl && !isValidSliderCtaUrl(s.ctaUrl) && (
                      <p className="text-[11px] font-medium text-destructive">
                        Invalid Button Link — click Edit to fix (use #contact, #plans, /path, or https://...)
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Move ${s.title} up`}
                    disabled={isReadOnly || idx === 0}
                    onClick={() => void moveSlider(idx, -1)}
                  >
                    <ArrowUp className="h-3 w-3" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Move ${s.title} down`}
                    disabled={isReadOnly || idx === sliders.length - 1}
                    onClick={() => void moveSlider(idx, 1)}
                  >
                    <ArrowDown className="h-3 w-3" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Edit slider ${s.title}`}
                    disabled={isReadOnly}
                    onClick={() => startEditSlider(s)}
                  >
                    <Edit3 className="h-3 w-3" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Delete slider ${s.title}`}
                    disabled={isReadOnly}
                    onClick={() =>
                      void deleteWebsiteSliderApi(s.id)
                        .then(() => {
                          if (editingId === s.id) resetForm();
                          onRefresh();
                        })
                        .catch((e) => setError(errMsg(e, 'Failed to delete slider')))
                    }
                  >
                    <Trash2 className="h-3 w-3 text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
