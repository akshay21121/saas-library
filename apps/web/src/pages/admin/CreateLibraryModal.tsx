import { zodResolver } from '@hookform/resolvers/zod';
import {
  DEFAULT_WHATSAPP_REMINDER_SCHEDULE,
  createLibrarySchema,
  MAIN_SAAS_DOMAIN,
  type CreateLibraryInput,
  type WhatsappReminderModeValue,
  type WhatsappReminderSchedule,
} from '@librarypilot/shared';
import { AlertTriangle, CheckCircle2, Loader2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError } from '@/lib/api';
import {
  checkSlugApi,
  createLibraryApi,
  type EmailDeliveryDto,
  type SubscriptionPlanDto,
} from '@/lib/adminApi';
import { AdminWhatsappConfigFields } from './AdminWhatsappConfigFields';

interface CreateLibraryModalProps {
  plans: SubscriptionPlanDto[];
  onClose: () => void;
  onCreated: (result: {
    libraryId: string;
    libraryName: string;
    emailDelivery: EmailDeliveryDto;
  }) => void;
}

function slugifyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 40);
}

export function CreateLibraryModal({
  plans,
  onClose,
  onCreated,
}: CreateLibraryModalProps) {
  const [slugEditedManually, setSlugEditedManually] = useState(false);
  const [slugCheck, setSlugCheck] = useState<{
    checking: boolean;
    available?: boolean;
    reason?: string;
  }>({ checking: false });
  const [serverError, setServerError] = useState<string | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);

  const form = useForm<CreateLibraryInput>({
    resolver: zodResolver(createLibrarySchema),
    defaultValues: {
      libraryName: '',
      ownerName: '',
      ownerEmail: '',
      ownerMobile: '',
      address: '',
      country: 'India',
      state: '',
      city: '',
      postalCode: '',
      subscriptionPlanId: plans[0]?.id ?? '',
      subdomainSlug: '',
      status: 'TRIAL',
      trialDays: 14,
      registrationDate: todayIso,
      whatsappReminderMode: 'MANUAL',
      whatsappEnabled: false,
      whatsappPhoneId: '',
      whatsappTemplateName: 'fee_due_reminder',
      whatsappSchedule: { ...DEFAULT_WHATSAPP_REMINDER_SCHEDULE },
    },
  });

  const libraryName = form.watch('libraryName');
  const subdomainSlug = form.watch('subdomainSlug');
  const waMode = (form.watch('whatsappReminderMode') ?? 'MANUAL') as WhatsappReminderModeValue;
  const waEnabled = form.watch('whatsappEnabled') ?? false;
  const waPhoneId = form.watch('whatsappPhoneId') ?? '';
  const waTemplateName = form.watch('whatsappTemplateName') ?? 'fee_due_reminder';
  const waSchedule = (form.watch('whatsappSchedule') ??
    DEFAULT_WHATSAPP_REMINDER_SCHEDULE) as WhatsappReminderSchedule;

  useEffect(() => {
    if (!slugEditedManually) {
      form.setValue('subdomainSlug', slugifyName(libraryName), { shouldValidate: false });
    }
  }, [libraryName, slugEditedManually, form]);

  useEffect(() => {
    if (!form.getValues('subscriptionPlanId') && plans[0]?.id) {
      form.setValue('subscriptionPlanId', plans[0].id);
    }
  }, [plans, form]);

  const handleCheckSlug = async () => {
    const slug = form.getValues('subdomainSlug');
    if (!slug) return;
    setSlugCheck({ checking: true });
    try {
      const res = await checkSlugApi(slug);
      setSlugCheck({ checking: false, available: res.available, reason: res.reason });
    } catch {
      setSlugCheck({ checking: false, available: false, reason: 'Unable to check slug' });
    }
  };

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      const res = await createLibraryApi(values);
      onCreated({
        libraryId: res.library.id,
        libraryName: res.library.name,
        emailDelivery: res.emailDelivery,
      });
    } catch (err) {
      setServerError(
        err instanceof ApiClientError ? err.message : 'Failed to create library.',
      );
    }
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between border-b px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold">Create New Library Tenant</h2>
            <p className="text-xs text-muted-foreground">
              Automatically provisions tenant workspace, owner activation invite, subdomain, and
              starter defaults.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close modal">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <form onSubmit={onSubmit} className="flex flex-1 flex-col overflow-hidden" noValidate>
          <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {serverError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{serverError}</span>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="libraryName">Library Name *</Label>
              <Input id="libraryName" placeholder="Apex Study Library" {...form.register('libraryName')} />
              {form.formState.errors.libraryName && (
                <p className="text-xs text-red-600">{form.formState.errors.libraryName.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="subdomainSlug">Subdomain Slug * (slug only, e.g. apex)</Label>
              <div className="flex gap-2">
                <div className="flex flex-1 items-center rounded-md border border-input focus-within:ring-2 focus-within:ring-ring">
                  <Input
                    id="subdomainSlug"
                    placeholder="apex"
                    className="border-0 shadow-none focus-visible:ring-0"
                    {...form.register('subdomainSlug', {
                      onChange: () => {
                        setSlugEditedManually(true);
                        setSlugCheck({ checking: false });
                      },
                    })}
                  />
                  <span className="shrink-0 border-l bg-slate-50 px-2.5 py-2 text-xs text-muted-foreground">
                    .{MAIN_SAAS_DOMAIN}
                  </span>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={handleCheckSlug}>
                  {slugCheck.checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Check'}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                URL: https://{subdomainSlug || 'slug'}.{MAIN_SAAS_DOMAIN}/
              </p>
              {slugCheck.available === true && (
                <p className="flex items-center gap-1 text-xs text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Available
                </p>
              )}
              {form.formState.errors.subdomainSlug ? (
                <p className="text-xs text-red-600">{form.formState.errors.subdomainSlug.message}</p>
              ) : (
                slugCheck.available === false && (
                  <p className="text-xs text-red-600">{slugCheck.reason}</p>
                )
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ownerName">Owner Name *</Label>
              <Input id="ownerName" placeholder="Rahul Sharma" {...form.register('ownerName')} />
              {form.formState.errors.ownerName && (
                <p className="text-xs text-red-600">{form.formState.errors.ownerName.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ownerEmail">Owner Email *</Label>
              <Input
                id="ownerEmail"
                type="email"
                placeholder="owner@apexlibrary.com"
                {...form.register('ownerEmail')}
              />
              {form.formState.errors.ownerEmail && (
                <p className="text-xs text-red-600">{form.formState.errors.ownerEmail.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ownerMobile">Owner Mobile Number *</Label>
              <Input id="ownerMobile" placeholder="+91 9876543210" {...form.register('ownerMobile')} />
              {form.formState.errors.ownerMobile && (
                <p className="text-xs text-red-600">{form.formState.errors.ownerMobile.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="subscriptionPlanId">Subscription Plan *</Label>
              <select
                id="subscriptionPlanId"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm"
                {...form.register('subscriptionPlanId')}
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.currency} {p.monthlyPrice}/mo — up to {p.maxSeats} seats)
                  </option>
                ))}
              </select>
              {form.formState.errors.subscriptionPlanId && (
                <p className="text-xs text-red-600">
                  {form.formState.errors.subscriptionPlanId.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="address">Address</Label>
              <Input id="address" placeholder="Street, Area, Landmark" {...form.register('address')} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="country">Country *</Label>
              <Input id="country" {...form.register('country')} />
              {form.formState.errors.country && (
                <p className="text-xs text-red-600">{form.formState.errors.country.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="state">State</Label>
              <Input id="state" placeholder="Maharashtra" {...form.register('state')} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="city">City</Label>
              <Input id="city" placeholder="Pune" {...form.register('city')} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="postalCode">Postal Code</Label>
              <Input id="postalCode" placeholder="411001" {...form.register('postalCode')} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="status">Account Status *</Label>
              <select
                id="status"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm"
                {...form.register('status')}
              >
                <option value="TRIAL">TRIAL</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="SUSPENDED">SUSPENDED</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="trialDays">Trial Period (Days)</Label>
              <Input id="trialDays" type="number" min={0} max={365} {...form.register('trialDays')} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="registrationDate">Registration Date *</Label>
              <Input id="registrationDate" type="date" {...form.register('registrationDate')} />
              {form.formState.errors.registrationDate && (
                <p className="text-xs text-red-600">
                  {form.formState.errors.registrationDate.message}
                </p>
              )}
            </div>

            <AdminWhatsappConfigFields
              idPrefix="create"
              mode={waMode}
              onModeChange={(nextMode) => form.setValue('whatsappReminderMode', nextMode)}
              whatsappEnabled={waEnabled}
              onWhatsappEnabledChange={(next) => form.setValue('whatsappEnabled', next)}
              whatsappPhoneId={waPhoneId}
              onWhatsappPhoneIdChange={(next) => form.setValue('whatsappPhoneId', next)}
              whatsappTemplateName={waTemplateName}
              onWhatsappTemplateNameChange={(next) =>
                form.setValue('whatsappTemplateName', next)
              }
              schedule={waSchedule}
              onScheduleChange={(next) => form.setValue('whatsappSchedule', next)}
            />
          </div>
          </div>

          <div className="flex shrink-0 justify-end gap-2 border-t bg-slate-50 px-6 py-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Create Library & Send Invite
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
