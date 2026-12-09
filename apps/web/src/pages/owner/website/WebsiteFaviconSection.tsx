import { Globe, Loader2, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ApiClientError } from '@/lib/api';
import { DEFAULT_FAVICON_URL } from '@/lib/favicon';
import {
  uploadWebsiteFaviconApi,
  validateWebsiteFaviconFile,
} from '@/lib/platformGrowthApi';

interface WebsiteFaviconSectionProps {
  faviconUrl: string;
  siteTitle: string;
  isReadOnly: boolean;
  isSaving: boolean;
  onChangeFaviconUrl: (nextUrl: string) => void;
  onSaveChanges: () => void;
}

const FAVICON_ACCEPT =
  '.png,.jpg,.jpeg,.ico,.webp,image/png,image/jpeg,image/webp,image/x-icon,image/vnd.microsoft.icon';

export function WebsiteFaviconSection({
  faviconUrl,
  siteTitle,
  isReadOnly,
  isSaving,
  onChangeFaviconUrl,
  onSaveChanges,
}: WebsiteFaviconSectionProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleFileSelect(file: File | undefined) {
    if (!file) return;
    setError(null);
    setSuccess(null);

    const check = validateWebsiteFaviconFile(file);
    if (!check.valid) {
      setError(check.error);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setIsUploading(true);
    setUploadPct(0);
    try {
      const res = await uploadWebsiteFaviconApi(file, setUploadPct);
      onChangeFaviconUrl(res.faviconUrl);
      setSuccess('Favicon uploaded. Click Save Changes to apply it to your public website.');
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Failed to upload favicon.',
      );
    } finally {
      setIsUploading(false);
      setUploadPct(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  function handleRemove() {
    setError(null);
    onChangeFaviconUrl('');
    setSuccess('Custom favicon removed. Click Save Changes to restore the default favicon.');
  }

  return (
    <div className="space-y-3 rounded-lg border bg-slate-50/70 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Label className="text-sm font-semibold">Website Favicon</Label>
          <p className="text-xs text-muted-foreground">
            Appears in browser tabs on your subdomain and custom domain (independent of Website Logo).
          </p>
        </div>
        <div className="inline-flex max-w-full items-center gap-1.5 rounded-full border bg-white px-2.5 py-1 text-[11px] text-slate-600 shadow-2xs">
          <img
            src={faviconUrl || DEFAULT_FAVICON_URL}
            alt="Browser tab preview"
            className="h-3.5 w-3.5 shrink-0 rounded-xs object-contain"
          />
          <span className="max-w-[160px] truncate">{siteTitle || 'Study Library'}</span>
        </div>
      </div>

      {error && (
        <div className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs text-emerald-700">
          {success}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-4">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-white p-1.5 shadow-2xs">
          {faviconUrl ? (
            <img
              src={faviconUrl}
              alt="Current website favicon preview"
              className="h-full w-full object-contain"
            />
          ) : (
            <Globe className="h-6 w-6 text-slate-400" />
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <input
            ref={fileInputRef}
            type="file"
            aria-label="Upload website favicon"
            accept={FAVICON_ACCEPT}
            className="hidden"
            disabled={isReadOnly || isUploading}
            onChange={(e) => void handleFileSelect(e.target.files?.[0])}
          />

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isReadOnly || isUploading}
              onClick={() => fileInputRef.current?.click()}
            >
              {isUploading ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="mr-1.5 h-3.5 w-3.5" />
              )}
              {faviconUrl ? 'Change Favicon' : 'Upload Favicon'}
            </Button>

            {faviconUrl && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="text-destructive hover:bg-destructive/10"
                disabled={isReadOnly || isUploading || isSaving}
                onClick={handleRemove}
              >
                <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                Remove Favicon
              </Button>
            )}

            <Button
              type="button"
              size="sm"
              disabled={isReadOnly || isUploading || isSaving}
              onClick={onSaveChanges}
            >
              Save Changes
            </Button>
          </div>

          {uploadPct !== null && (
            <div className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-slate-200">
              <div className="h-full bg-primary transition-all" style={{ width: `${uploadPct}%` }} />
            </div>
          )}

          <p className="text-[11px] text-muted-foreground">
            Recommended: Square image (512 × 512 px) • Supported: PNG, JPG/JPEG, ICO, WebP (Max 2 MB)
          </p>
        </div>
      </div>
    </div>
  );
}
