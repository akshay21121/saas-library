import {
  ArrowLeft,
  ArrowRight,
  GripVertical,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiClientError } from '@/lib/api';
import {
  deleteWebsiteGalleryItemApi,
  reorderWebsiteGalleryApi,
  replaceGalleryItemApi,
  uploadGalleryImageApi,
  validateWebsiteImageFile,
  type WebsiteWorkspaceDto,
} from '@/lib/platformGrowthApi';

interface Props {
  gallery: WebsiteWorkspaceDto['gallery'];
  isReadOnly: boolean;
  onRefresh: () => void;
}

const IMAGE_ACCEPT = '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp';

function errMsg(e: unknown, fallback: string): string {
  if (e instanceof ApiClientError) return e.message;
  if (e instanceof Error) return e.message;
  return fallback;
}

export function GalleryManager({ gallery, isReadOnly, onRefresh }: Props) {
  const batchInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const [captionPrefix, setCaptionPrefix] = useState('');
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);

  async function handleBatchUpload(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    setSuccess(null);

    const files = Array.from(fileList);
    const validFiles: File[] = [];
    const invalidErrors: string[] = [];

    for (const file of files) {
      const check = validateWebsiteImageFile(file);
      if (check.valid) {
        validFiles.push(file);
      } else {
        invalidErrors.push(check.error);
      }
    }

    if (invalidErrors.length > 0) {
      setError(invalidErrors.join(' '));
    }
    if (validFiles.length === 0) {
      if (batchInputRef.current) batchInputRef.current.value = '';
      return;
    }

    setIsUploading(true);
    let uploadedCount = 0;

    try {
      for (let i = 0; i < validFiles.length; i++) {
        const file = validFiles[i];
        if (!file) continue;
        setProgressText(`Uploading photo ${i + 1} of ${validFiles.length}...`);
        const baseCaption = captionPrefix.trim();
        const title = baseCaption
          ? validFiles.length > 1
            ? `${baseCaption} (${i + 1})`
            : baseCaption
          : file.name.replace(/\.[^.]+$/, '');

        await uploadGalleryImageApi(file, title, (filePct) => {
          const overall = Math.round(((i + filePct / 100) / validFiles.length) * 100);
          setProgressPct(overall);
        });
        uploadedCount += 1;
      }

      setCaptionPrefix('');
      setSuccess(
        `Uploaded ${uploadedCount} gallery ${uploadedCount === 1 ? 'photo' : 'photos'}.`,
      );
      onRefresh();
    } catch (e) {
      setError(errMsg(e, 'Gallery upload failed'));
    } finally {
      setIsUploading(false);
      setProgressText(null);
      setProgressPct(0);
      if (batchInputRef.current) batchInputRef.current.value = '';
    }
  }

  async function handleReplaceFile(file: File | undefined) {
    if (!file || !replacingId) return;
    setError(null);
    setSuccess(null);

    const check = validateWebsiteImageFile(file);
    if (!check.valid) {
      setError(check.error);
      setReplacingId(null);
      return;
    }

    setIsUploading(true);
    setProgressText('Replacing gallery photo...');
    setProgressPct(0);

    try {
      await replaceGalleryItemApi(
        replacingId,
        { file },
        (pct) => setProgressPct(pct),
      );
      setSuccess('Gallery photo replaced.');
      onRefresh();
    } catch (e) {
      setError(errMsg(e, 'Failed to replace photo'));
    } finally {
      setIsUploading(false);
      setReplacingId(null);
      setProgressText(null);
      setProgressPct(0);
      if (replaceInputRef.current) replaceInputRef.current.value = '';
    }
  }

  async function handleReorder(nextIds: string[]) {
    setError(null);
    try {
      await reorderWebsiteGalleryApi(nextIds);
      onRefresh();
    } catch (e) {
      setError(errMsg(e, 'Failed to reorder gallery photos'));
    }
  }

  async function movePhoto(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= gallery.length) return;
    const ids = gallery.map((g) => g.id);
    const a = ids[index];
    const b = ids[target];
    if (!a || !b) return;
    ids[index] = b;
    ids[target] = a;
    await handleReorder(ids);
  }

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-sm">Photo Gallery ({gallery.length})</span>
      </div>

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

      <input
        ref={batchInputRef}
        type="file"
        aria-label="Upload gallery photos"
        accept={IMAGE_ACCEPT}
        multiple
        className="hidden"
        disabled={isReadOnly || isUploading}
        onChange={(e) => void handleBatchUpload(e.target.files)}
      />

      <input
        ref={replaceInputRef}
        type="file"
        aria-label="Replace gallery photo"
        accept={IMAGE_ACCEPT}
        className="hidden"
        disabled={isReadOnly || isUploading}
        onChange={(e) => void handleReplaceFile(e.target.files?.[0])}
      />

      <div className="flex flex-wrap gap-2">
        <Input
          placeholder="Optional caption for uploaded photos"
          value={captionPrefix}
          onChange={(e) => setCaptionPrefix(e.target.value)}
          disabled={isReadOnly || isUploading}
          className="min-w-0 flex-1"
        />
        <Button
          type="button"
          size="sm"
          className="shrink-0"
          disabled={isReadOnly || isUploading}
          onClick={() => batchInputRef.current?.click()}
        >
          <Upload className="mr-1.5 h-3.5 w-3.5" />
          Upload Photos
        </Button>
      </div>

      {isUploading && progressText && (
        <div className="space-y-1">
          <div className="flex justify-between text-[11px] text-muted-foreground">
            <span>{progressText}</span>
            <span>{progressPct}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full bg-primary transition-all"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {gallery.length === 0 ? (
        <div className="rounded-lg border border-dashed py-6 text-center text-muted-foreground">
          No gallery images yet. Select one or multiple JPG, PNG, or WebP photos from your device.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
          {gallery.map((item, idx) => (
            <div
              key={item.id}
              draggable={!isReadOnly}
              onDragStart={() => setDraggedId(item.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (!draggedId || draggedId === item.id) return;
                const ids = gallery.map((g) => g.id).filter((id) => id !== draggedId);
                const targetIdx = ids.indexOf(item.id);
                ids.splice(targetIdx >= 0 ? targetIdx : ids.length, 0, draggedId);
                setDraggedId(null);
                void handleReorder(ids);
              }}
              className="min-w-0 overflow-hidden rounded-lg border bg-white"
            >
              <div className="relative h-28 w-full bg-muted">
                <img
                  src={item.imageUrl}
                  alt={item.title || `Gallery photo ${idx + 1}`}
                  className="h-full w-full object-cover"
                />
                <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-0.5 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
                  <GripVertical className="h-3 w-3" />#{idx + 1}
                </span>
              </div>
              <div className="space-y-1.5 p-2">
                <p className="truncate font-medium text-foreground">
                  {item.title || 'Untitled Photo'}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <div className="flex gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Move photo ${idx + 1} earlier`}
                      disabled={isReadOnly || idx === 0}
                      onClick={() => void movePhoto(idx, -1)}
                    >
                      <ArrowLeft className="h-3 w-3" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Move photo ${idx + 1} later`}
                      disabled={isReadOnly || idx === gallery.length - 1}
                      onClick={() => void movePhoto(idx, 1)}
                    >
                      <ArrowRight className="h-3 w-3" />
                    </Button>
                  </div>
                  <div className="flex gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Replace photo ${idx + 1}`}
                      disabled={isReadOnly || isUploading}
                      onClick={() => {
                        setReplacingId(item.id);
                        replaceInputRef.current?.click();
                      }}
                    >
                      <RefreshCw className="h-3 w-3" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Delete photo ${idx + 1}`}
                      disabled={isReadOnly || isUploading}
                      onClick={() =>
                        void deleteWebsiteGalleryItemApi(item.id)
                          .then(onRefresh)
                          .catch((e) => setError(errMsg(e, 'Failed to delete photo')))
                      }
                    >
                      <Trash2 className="h-3 w-3 text-destructive" />
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
