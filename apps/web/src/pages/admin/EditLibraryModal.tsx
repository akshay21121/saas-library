import { zodResolver } from '@hookform/resolvers/zod';
import {
  DEFAULT_WHATSAPP_REMINDER_SCHEDULE,
  updateLibrarySchema,
  type UpdateLibraryInput,
  type WhatsappReminderModeValue,
  type WhatsappReminderSchedule,
} from '@librarypilot/shared';
import { Building2, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { AlertBanner } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ModalBody, ModalFooter, ModalHeader, ModalShell } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { ApiClientError } from '@/lib/api';
import {
  updateLibraryApi,
  updateLibraryWhatsappApi,
  type LibraryListItemDto,
  type SubscriptionPlanDto,
} from '@/lib/adminApi';
import { AdminWhatsappConfigFields } from './AdminWhatsappConfigFields';

interface EditLibraryModalProps {
  library: LibraryListItemDto;
  plans: SubscriptionPlanDto[];
  onClose: () => void;
  onSaved: () => void;
}

export function EditLibraryModal({
  library,
  plans,
  onClose,
  onSaved,
}: EditLibraryModalProps) {
  const [error, setError] = useState<string | null>(null);
  const initialWa = library.whatsappConfig;
  const [waMode, setWaMode] = useState<WhatsappReminderModeValue>(
    initialWa?.whatsappReminderMode ?? 'MANUAL',
  );
  const [waEnabled, setWaEnabled] = useState<boolean>(initialWa?.whatsappEnabled ?? false);
  const [waPhoneId, setWaPhoneId] = useState<string>(initialWa?.whatsappPhoneId ?? '');
  const [waTemplateName, setWaTemplateName] = useState<string>(
    initialWa?.whatsappTemplateName || 'fee_due_reminder',
  );
  const [waTemplateApproved, setWaTemplateApproved] = useState<boolean>(
    initialWa?.whatsappTemplateApproved ?? true,
  );
  const [approvePendingTemplate, setApprovePendingTemplate] = useState<boolean>(false);
  const [waSchedule, setWaSchedule] = useState<WhatsappReminderSchedule>(
    initialWa?.whatsappSchedule ?? { ...DEFAULT_WHATSAPP_REMINDER_SCHEDULE },
  );
  const [welcomeAutoEnabled, setWelcomeAutoEnabled] = useState<boolean>(
    initialWa?.whatsappWelcomeAutoEnabled ?? false,
  );
  const [welcomeTemplateName, setWelcomeTemplateName] = useState<string>(
    initialWa?.whatsappWelcomeTemplateName || 'admission_welcome',
  );
  const [welcomeTemplateApproved, setWelcomeTemplateApproved] = useState<boolean>(
    initialWa?.whatsappWelcomeTemplateApproved ?? false,
  );
  const [receiptAutoEnabled, setReceiptAutoEnabled] = useState<boolean>(
    initialWa?.whatsappReceiptAutoEnabled ?? false,
  );
  const [receiptTemplateName, setReceiptTemplateName] = useState<string>(
    initialWa?.whatsappReceiptTemplateName || 'payment_receipt',
  );
  const [receiptTemplateApproved, setReceiptTemplateApproved] = useState<boolean>(
    initialWa?.whatsappReceiptTemplateApproved ?? false,
  );
  const [broadcastAutoEnabled, setBroadcastAutoEnabled] = useState<boolean>(
    initialWa?.whatsappBroadcastAutoEnabled ?? false,
  );
  const [broadcastTemplateName, setBroadcastTemplateName] = useState<string>(
    initialWa?.whatsappBroadcastTemplateName || 'library_announcement',
  );
  const [broadcastTemplateApproved, setBroadcastTemplateApproved] = useState<boolean>(
    initialWa?.whatsappBroadcastTemplateApproved ?? false,
  );

  const form = useForm<UpdateLibraryInput>({
    resolver: zodResolver(updateLibrarySchema),
    defaultValues: {
      libraryName: library.name,
      ownerName: library.ownerName,
      ownerMobile: library.ownerMobile,
      address: library.address ?? '',
      country: library.country,
      state: library.state ?? '',
      city: library.city ?? '',
      postalCode: library.postalCode ?? '',
      subscriptionPlanId: library.subscription?.planId,
    },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      await updateLibraryApi(library.id, values);
      await updateLibraryWhatsappApi(library.id, {
        whatsappReminderMode: waMode,
        whatsappEnabled: waMode === 'AUTOMATIC' ? waEnabled : false,
        whatsappPhoneId: waPhoneId.trim() || null,
        whatsappTemplateName: waTemplateName.trim() || 'fee_due_reminder',
        whatsappTemplateApproved: waTemplateApproved,
        approvePendingTemplate,
        whatsappSchedule: waSchedule,
        whatsappWelcomeAutoEnabled: waMode === 'AUTOMATIC' ? welcomeAutoEnabled : false,
        whatsappWelcomeTemplateName: welcomeTemplateName.trim() || 'admission_welcome',
        whatsappWelcomeTemplateApproved: welcomeTemplateApproved,
        whatsappReceiptAutoEnabled: waMode === 'AUTOMATIC' ? receiptAutoEnabled : false,
        whatsappReceiptTemplateName: receiptTemplateName.trim() || 'payment_receipt',
        whatsappReceiptTemplateApproved: receiptTemplateApproved,
        whatsappBroadcastAutoEnabled: waMode === 'AUTOMATIC' ? broadcastAutoEnabled : false,
        whatsappBroadcastTemplateName: broadcastTemplateName.trim() || 'library_announcement',
        whatsappBroadcastTemplateApproved: broadcastTemplateApproved,
      });
      onSaved();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update library');
    }
  });

  return (
    <ModalShell size="2xl" ariaLabel={`Edit Library ${library.name}`} onClose={onClose}>
      <ModalHeader
        title={`Edit Library: ${library.name}`}
        description={`Subdomain: ${library.domainHostname}`}
        icon={<Building2 className="h-4 w-4" />}
        onClose={onClose}
      />
      <form onSubmit={onSubmit} className="flex flex-1 flex-col overflow-hidden">
        <ModalBody>
          {error && <AlertBanner tone="error">{error}</AlertBanner>}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-libraryName">Library Name</Label>
              <Input id="edit-libraryName" {...form.register('libraryName')} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-ownerName">Owner Name</Label>
              <Input id="edit-ownerName" {...form.register('ownerName')} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-ownerMobile">Owner Mobile</Label>
              <Input id="edit-ownerMobile" {...form.register('ownerMobile')} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-plan">Subscription Plan</Label>
              <Select
                id="edit-plan"
                {...form.register('subscriptionPlanId')}
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="edit-address">Address</Label>
              <Input id="edit-address" {...form.register('address')} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-country">Country</Label>
              <Input id="edit-country" {...form.register('country')} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-state">State</Label>
              <Input id="edit-state" {...form.register('state')} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-city">City</Label>
              <Input id="edit-city" {...form.register('city')} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-postalCode">Postal Code</Label>
              <Input id="edit-postalCode" {...form.register('postalCode')} />
            </div>

            <AdminWhatsappConfigFields
              idPrefix="edit"
              mode={waMode}
              onModeChange={setWaMode}
              whatsappEnabled={waEnabled}
              onWhatsappEnabledChange={setWaEnabled}
              whatsappPhoneId={waPhoneId}
              onWhatsappPhoneIdChange={setWaPhoneId}
              whatsappTemplateName={waTemplateName}
              onWhatsappTemplateNameChange={setWaTemplateName}
              whatsappTemplateApproved={waTemplateApproved}
              onWhatsappTemplateApprovedChange={setWaTemplateApproved}
              pendingMetaTemplateName={initialWa?.whatsappPendingMetaTemplateName}
              approvePendingTemplate={approvePendingTemplate}
              onApprovePendingTemplateChange={setApprovePendingTemplate}
              schedule={waSchedule}
              onScheduleChange={setWaSchedule}
              welcomeAutoEnabled={welcomeAutoEnabled}
              onWelcomeAutoEnabledChange={setWelcomeAutoEnabled}
              welcomeTemplateName={welcomeTemplateName}
              onWelcomeTemplateNameChange={setWelcomeTemplateName}
              welcomeTemplateApproved={welcomeTemplateApproved}
              onWelcomeTemplateApprovedChange={setWelcomeTemplateApproved}
              receiptAutoEnabled={receiptAutoEnabled}
              onReceiptAutoEnabledChange={setReceiptAutoEnabled}
              receiptTemplateName={receiptTemplateName}
              onReceiptTemplateNameChange={setReceiptTemplateName}
              receiptTemplateApproved={receiptTemplateApproved}
              onReceiptTemplateApprovedChange={setReceiptTemplateApproved}
              broadcastAutoEnabled={broadcastAutoEnabled}
              onBroadcastAutoEnabledChange={setBroadcastAutoEnabled}
              broadcastTemplateName={broadcastTemplateName}
              onBroadcastTemplateNameChange={setBroadcastTemplateName}
              broadcastTemplateApproved={broadcastTemplateApproved}
              onBroadcastTemplateApprovedChange={setBroadcastTemplateApproved}
            />
          </div>
        </ModalBody>
        <ModalFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save Changes
          </Button>
        </ModalFooter>
      </form>
    </ModalShell>
  );
}
