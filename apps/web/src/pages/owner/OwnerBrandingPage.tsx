import { zodResolver } from '@hookform/resolvers/zod';
import {
  updateLibrarySettingsSchema,
  type OwnerBrandingCategory,
  type UpdateLibrarySettingsInput,
} from '@librarypilot/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ImagePlus, Loader2, Save } from 'lucide-react';
import { useEffect, useState, type ChangeEvent } from 'react';
import { useForm } from 'react-hook-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError } from '@/lib/api';
import {
  fetchOwnerSettings,
  updateOwnerSettings,
  uploadBrandingAssetApi,
} from '@/lib/ownerApi';
import { useAuthStore } from '@/store/authStore';

export function OwnerBrandingPage() {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const isReadOnly = user?.inspection?.readOnly === true;

  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [uploadingCategory, setUploadingCategory] = useState<OwnerBrandingCategory | null>(null);

  const settingsQuery = useQuery({
    queryKey: ['owner-settings'],
    queryFn: fetchOwnerSettings,
  });

  const form = useForm<UpdateLibrarySettingsInput>({
    resolver: zodResolver(updateLibrarySettingsSchema),
    defaultValues: {
      libraryDisplayName: '',
      address: '',
      contactNumber: '',
      email: '',
      gstin: '',
      receiptHeader: '',
      receiptFooter: '',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      directoryListed: false,
    },
  });

  useEffect(() => {
    const s = settingsQuery.data?.setting;
    if (s) {
      form.reset({
        libraryDisplayName: s.libraryDisplayName,
        address: s.address ?? '',
        contactNumber: s.contactNumber ?? '',
        email: s.email ?? '',
        gstin: s.gstin ?? '',
        receiptHeader: s.receiptHeader ?? '',
        receiptFooter: s.receiptFooter ?? '',
        currency: s.currency,
        timezone: s.timezone,
        directoryListed: s.directoryListed,
      });
    }
  }, [settingsQuery.data, form]);

  const saveMutation = useMutation({
    mutationFn: (values: UpdateLibrarySettingsInput) => updateOwnerSettings(values),
    onSuccess: () => {
      setErrorMessage(null);
      setSaveMessage('Library branding and profile settings saved.');
      void queryClient.invalidateQueries({ queryKey: ['owner-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
    },
    onError: (err) => {
      setSaveMessage(null);
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Unable to save library settings.',
      );
    },
  });

  const handleFileChange = async (
    category: OwnerBrandingCategory,
    e: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setSaveMessage(null);
    setErrorMessage(null);
    setUploadingCategory(category);
    try {
      await uploadBrandingAssetApi(category, file);
      setSaveMessage(`${category.toUpperCase()} uploaded successfully.`);
      void queryClient.invalidateQueries({ queryKey: ['owner-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : `Failed to upload ${category}.`,
      );
    } finally {
      setUploadingCategory(null);
    }
  };

  if (settingsQuery.isLoading) {
    return (
      <div className="py-12 text-center text-sm text-muted-foreground">
        Loading library branding & profile...
      </div>
    );
  }

  const setting = settingsQuery.data?.setting;
  if (!setting) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Unable to load library settings.
      </div>
    );
  }

  const assetCards: Array<{
    category: OwnerBrandingCategory;
    title: string;
    description: string;
    url: string | null;
  }> = [
    {
      category: 'logo',
      title: 'Library Logo',
      description: 'Displayed on your dashboard, public website, and fee receipts.',
      url: setting.logoUrl,
    },
    {
      category: 'signature',
      title: 'Authorized Signature',
      description: 'Printed on invoices and fee payment receipts.',
      url: setting.signatureUrl,
    },
    {
      category: 'stamp',
      title: 'Official Stamp',
      description: 'Optional library seal/stamp for PDF documents.',
      url: setting.stampUrl,
    },
  ];

  return (
    <div className="space-y-6">
      {saveMessage && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{saveMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {errorMessage}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        {assetCards.map((asset) => (
          <Card key={asset.category}>
            <CardHeader>
              <CardTitle className="text-base">{asset.title}</CardTitle>
              <CardDescription>{asset.description}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex h-28 items-center justify-center overflow-hidden rounded-lg border border-dashed bg-slate-50 p-2">
                {asset.url ? (
                  <img
                    src={asset.url}
                    alt={asset.title}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-muted-foreground">No image uploaded</span>
                )}
              </div>
              <label className="block">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  disabled={isReadOnly || uploadingCategory === asset.category}
                  onChange={(e) => void handleFileChange(asset.category, e)}
                />
                <span
                  className={`inline-flex h-9 w-full items-center justify-center rounded-md border border-input bg-background px-3 text-xs font-medium shadow-sm ${
                    isReadOnly
                      ? 'cursor-not-allowed opacity-50'
                      : 'cursor-pointer hover:bg-accent'
                  }`}
                >
                  {uploadingCategory === asset.category ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ImagePlus className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Upload {asset.title}
                </span>
              </label>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Library Profile, GSTIN & Receipt Settings</CardTitle>
          <CardDescription>
            Each tenant&apos;s branding is strictly isolated and used exclusively on your own
            invoices, receipts, and website.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={form.handleSubmit((values) => saveMutation.mutate(values))}
            className="space-y-4"
            noValidate
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="libraryDisplayName">Library Display Name *</Label>
                <Input
                  id="libraryDisplayName"
                  disabled={isReadOnly}
                  {...form.register('libraryDisplayName')}
                />
                {form.formState.errors.libraryDisplayName && (
                  <p className="text-xs text-red-600">
                    {form.formState.errors.libraryDisplayName.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="contactNumber">Contact Number</Label>
                <Input
                  id="contactNumber"
                  disabled={isReadOnly}
                  {...form.register('contactNumber')}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="email">Official Email</Label>
                <Input id="email" type="email" disabled={isReadOnly} {...form.register('email')} />
                {form.formState.errors.email && (
                  <p className="text-xs text-red-600">{form.formState.errors.email.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="gstin">GSTIN / Tax ID</Label>
                <Input id="gstin" disabled={isReadOnly} {...form.register('gstin')} />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="address">Address</Label>
                <Input id="address" disabled={isReadOnly} {...form.register('address')} />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="receiptHeader">Receipt Header</Label>
                <Input
                  id="receiptHeader"
                  disabled={isReadOnly}
                  placeholder="Optional banner text above receipt table"
                  {...form.register('receiptHeader')}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="receiptFooter">Receipt Footer</Label>
                <Input
                  id="receiptFooter"
                  disabled={isReadOnly}
                  placeholder="Thank you for studying with us!"
                  {...form.register('receiptFooter')}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="currency">Currency</Label>
                <Input id="currency" disabled={isReadOnly} {...form.register('currency')} />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="timezone">Timezone</Label>
                <Input id="timezone" disabled={isReadOnly} {...form.register('timezone')} />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border bg-slate-50 px-4 py-3">
              <div>
                <p className="text-sm font-medium">Public Libraries Directory Visibility</p>
                <p className="text-xs text-muted-foreground">
                  Allow your library to appear in the public LibraryPilot directory (Phase 13).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="directoryListed"
                  type="checkbox"
                  disabled={isReadOnly}
                  className="h-4 w-4 rounded border-slate-300"
                  {...form.register('directoryListed')}
                />
                <Label htmlFor="directoryListed">
                  <Badge variant="outline">
                    {form.watch('directoryListed') ? 'Public' : 'Private'}
                  </Badge>
                </Label>
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={isReadOnly || saveMutation.isPending}>
                {saveMutation.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Save className="mr-2 h-4 w-4" />
                )}
                Save Branding & Settings
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
