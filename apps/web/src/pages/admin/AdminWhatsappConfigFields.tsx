import type {
  WhatsappReminderModeValue,
  WhatsappReminderSchedule,
} from '@librarypilot/shared';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface AdminWhatsappConfigFieldsProps {
  idPrefix: string;
  mode: WhatsappReminderModeValue;
  onModeChange: (mode: WhatsappReminderModeValue) => void;
  whatsappEnabled: boolean;
  onWhatsappEnabledChange: (enabled: boolean) => void;
  whatsappPhoneId: string;
  onWhatsappPhoneIdChange: (phoneId: string) => void;
  whatsappTemplateName: string;
  onWhatsappTemplateNameChange: (templateName: string) => void;
  whatsappTemplateApproved?: boolean;
  onWhatsappTemplateApprovedChange?: (approved: boolean) => void;
  pendingMetaTemplateName?: string;
  approvePendingTemplate?: boolean;
  onApprovePendingTemplateChange?: (approve: boolean) => void;
  schedule: WhatsappReminderSchedule;
  onScheduleChange: (next: WhatsappReminderSchedule) => void;
  welcomeAutoEnabled?: boolean;
  onWelcomeAutoEnabledChange?: (enabled: boolean) => void;
  welcomeTemplateName?: string;
  onWelcomeTemplateNameChange?: (name: string) => void;
  welcomeTemplateApproved?: boolean;
  onWelcomeTemplateApprovedChange?: (approved: boolean) => void;
  receiptAutoEnabled?: boolean;
  onReceiptAutoEnabledChange?: (enabled: boolean) => void;
  receiptTemplateName?: string;
  onReceiptTemplateNameChange?: (name: string) => void;
  receiptTemplateApproved?: boolean;
  onReceiptTemplateApprovedChange?: (approved: boolean) => void;
  broadcastAutoEnabled?: boolean;
  onBroadcastAutoEnabledChange?: (enabled: boolean) => void;
  broadcastTemplateName?: string;
  onBroadcastTemplateNameChange?: (name: string) => void;
  broadcastTemplateApproved?: boolean;
  onBroadcastTemplateApprovedChange?: (approved: boolean) => void;
}

export function AdminWhatsappConfigFields({
  idPrefix,
  mode,
  onModeChange,
  whatsappEnabled,
  onWhatsappEnabledChange,
  whatsappPhoneId,
  onWhatsappPhoneIdChange,
  whatsappTemplateName,
  onWhatsappTemplateNameChange,
  whatsappTemplateApproved = true,
  onWhatsappTemplateApprovedChange,
  pendingMetaTemplateName,
  approvePendingTemplate = false,
  onApprovePendingTemplateChange,
  schedule,
  onScheduleChange,
  welcomeAutoEnabled = false,
  onWelcomeAutoEnabledChange,
  welcomeTemplateName = 'admission_welcome',
  onWelcomeTemplateNameChange,
  welcomeTemplateApproved = false,
  onWelcomeTemplateApprovedChange,
  receiptAutoEnabled = false,
  onReceiptAutoEnabledChange,
  receiptTemplateName = 'payment_receipt',
  onReceiptTemplateNameChange,
  receiptTemplateApproved = false,
  onReceiptTemplateApprovedChange,
  broadcastAutoEnabled = false,
  onBroadcastAutoEnabledChange,
  broadcastTemplateName = 'library_announcement',
  onBroadcastTemplateNameChange,
  broadcastTemplateApproved = false,
  onBroadcastTemplateApprovedChange,
}: AdminWhatsappConfigFieldsProps) {
  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 sm:col-span-2">
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-whatsappReminderMode`}>WhatsApp Fee Reminder Mode *</Label>
        <select
          id={`${idPrefix}-whatsappReminderMode`}
          className="flex h-9 w-full rounded-md border border-input bg-white px-3 py-1 text-sm shadow-sm"
          value={mode}
          onChange={(e) => onModeChange(e.target.value as WhatsappReminderModeValue)}
        >
          <option value="MANUAL">Manual WhatsApp Reminder</option>
          <option value="AUTOMATIC">Automatic WhatsApp Reminder</option>
        </select>
        <p className="text-[11px] text-muted-foreground">
          {mode === 'MANUAL'
            ? 'Library Owner adds their own WhatsApp mobile number and opens pre-filled fee reminder messages manually. No Cloud API credentials required.'
            : 'Backend sends scheduled fee reminders automatically via Meta WhatsApp Cloud API according to the timings below.'}
        </p>
      </div>

      {mode === 'AUTOMATIC' && (
        <div className="space-y-3 border-t border-slate-200 pt-3">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-800">
            <input
              type="checkbox"
              checked={whatsappEnabled}
              onChange={(e) => onWhatsappEnabledChange(e.target.checked)}
            />
            Enable Automated Meta Cloud API Dispatch
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-whatsappPhoneId`} className="text-xs">
                Meta Phone Number ID
              </Label>
              <Input
                id={`${idPrefix}-whatsappPhoneId`}
                placeholder="e.g. 102938475610"
                className="bg-white"
                value={whatsappPhoneId}
                onChange={(e) => onWhatsappPhoneIdChange(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-whatsappTemplateName`} className="text-xs">
                Approved WhatsApp Template
              </Label>
              <Input
                id={`${idPrefix}-whatsappTemplateName`}
                placeholder="fee_due_reminder"
                className="bg-white"
                value={whatsappTemplateName}
                onChange={(e) => onWhatsappTemplateNameChange(e.target.value)}
              />
            </div>
          </div>

          {onWhatsappTemplateApprovedChange && (
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={whatsappTemplateApproved}
                onChange={(e) => onWhatsappTemplateApprovedChange(e.target.checked)}
              />
              Active Meta template is approved &amp; enabled for automated dispatch
            </label>
          )}

          {pendingMetaTemplateName && onApprovePendingTemplateChange && (
            <label className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
              <input
                type="checkbox"
                checked={approvePendingTemplate}
                onChange={(e) => onApprovePendingTemplateChange(e.target.checked)}
              />
              <span>
                Approve &amp; activate pending replacement template:{' '}
                <strong>{pendingMetaTemplateName}</strong>
              </span>
            </label>
          )}

          <div className="space-y-2 rounded-md border bg-white p-3">
            <div className="text-xs font-semibold text-slate-800">
              Automatic Reminder Schedule
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={schedule.beforeDueEnabled}
                  onChange={(e) =>
                    onScheduleChange({ ...schedule, beforeDueEnabled: e.target.checked })
                  }
                />
                <span>First Reminder (Before Due Date)</span>
              </label>
              <div className="flex items-center gap-1.5">
                <Input
                  type="number"
                  aria-label="Days before due date"
                  min={1}
                  max={30}
                  className="h-7 w-16 text-xs"
                  disabled={!schedule.beforeDueEnabled}
                  value={schedule.beforeDueDays}
                  onChange={(e) =>
                    onScheduleChange({
                      ...schedule,
                      beforeDueDays: Math.min(30, Math.max(1, Number(e.target.value) || 1)),
                    })
                  }
                />
                <span className="text-muted-foreground">days before</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={schedule.onDueEnabled}
                  onChange={(e) =>
                    onScheduleChange({ ...schedule, onDueEnabled: e.target.checked })
                  }
                />
                <span>Second Reminder (On Due Date)</span>
              </label>
              <span className="text-muted-foreground">Sent on due date</span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={schedule.afterDueEnabled}
                  onChange={(e) =>
                    onScheduleChange({ ...schedule, afterDueEnabled: e.target.checked })
                  }
                />
                <span>Third Reminder (After Due Date)</span>
              </label>
              <div className="flex items-center gap-1.5">
                <Input
                  type="number"
                  aria-label="Days after due date"
                  min={1}
                  max={30}
                  className="h-7 w-16 text-xs"
                  disabled={!schedule.afterDueEnabled}
                  value={schedule.afterDueDays}
                  onChange={(e) =>
                    onScheduleChange({
                      ...schedule,
                      afterDueDays: Math.min(30, Math.max(1, Number(e.target.value) || 1)),
                    })
                  }
                />
                <span className="text-muted-foreground">days after</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs">
              <label htmlFor={`${idPrefix}-whatsappSendTime`} className="font-medium text-slate-700">
                Preferred Sending Time
              </label>
              <div className="flex items-center gap-1.5">
                <Input
                  id={`${idPrefix}-whatsappSendTime`}
                  type="time"
                  className="h-7 w-28 text-xs"
                  value={schedule.sendTime ?? '09:00'}
                  onChange={(e) =>
                    onScheduleChange({
                      ...schedule,
                      sendTime: e.target.value || '09:00',
                    })
                  }
                />
                <span className="text-[11px] text-muted-foreground">Library timezone</span>
              </div>
            </div>
          </div>

          {(onWelcomeAutoEnabledChange || onReceiptAutoEnabledChange) && (
            <div className="space-y-2 rounded-md border bg-white p-3">
              <div className="text-xs font-semibold text-slate-800">
                Additional Automatic Templates (Disabled by Default)
              </div>
              {onWelcomeAutoEnabledChange && (
                <div className="space-y-1.5 border-t pt-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={welcomeAutoEnabled}
                        onChange={(e) => onWelcomeAutoEnabledChange(e.target.checked)}
                      />
                      <span>Enable Automatic Admission Welcome</span>
                    </label>
                    {onWelcomeTemplateApprovedChange && (
                      <label className="flex items-center gap-1.5 text-slate-600">
                        <input
                          type="checkbox"
                          checked={welcomeTemplateApproved}
                          onChange={(e) => onWelcomeTemplateApprovedChange(e.target.checked)}
                        />
                        <span>Meta Template Approved</span>
                      </label>
                    )}
                  </div>
                  {onWelcomeTemplateNameChange && (
                    <Input
                      placeholder="admission_welcome"
                      className="h-7 text-xs"
                      value={welcomeTemplateName}
                      onChange={(e) => onWelcomeTemplateNameChange(e.target.value)}
                    />
                  )}
                </div>
              )}
              {onReceiptAutoEnabledChange && (
                <div className="space-y-1.5 border-t pt-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={receiptAutoEnabled}
                        onChange={(e) => onReceiptAutoEnabledChange(e.target.checked)}
                      />
                      <span>Enable Automatic Payment Receipt</span>
                    </label>
                    {onReceiptTemplateApprovedChange && (
                      <label className="flex items-center gap-1.5 text-slate-600">
                        <input
                          type="checkbox"
                          checked={receiptTemplateApproved}
                          onChange={(e) => onReceiptTemplateApprovedChange(e.target.checked)}
                        />
                        <span>Meta Template Approved</span>
                      </label>
                    )}
                  </div>
                  {onReceiptTemplateNameChange && (
                    <Input
                      placeholder="payment_receipt"
                      className="h-7 text-xs"
                      value={receiptTemplateName}
                      onChange={(e) => onReceiptTemplateNameChange(e.target.value)}
                    />
                  )}
                </div>
              )}
              {onBroadcastAutoEnabledChange && (
                <div className="space-y-1.5 border-t pt-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={broadcastAutoEnabled}
                        onChange={(e) => onBroadcastAutoEnabledChange(e.target.checked)}
                      />
                      <span>Enable Automatic Bulk Broadcast</span>
                    </label>
                    {onBroadcastTemplateApprovedChange && (
                      <label className="flex items-center gap-1.5 text-slate-600">
                        <input
                          type="checkbox"
                          checked={broadcastTemplateApproved}
                          onChange={(e) => onBroadcastTemplateApprovedChange(e.target.checked)}
                        />
                        <span>Meta Template Approved</span>
                      </label>
                    )}
                  </div>
                  {onBroadcastTemplateNameChange && (
                    <Input
                      placeholder="library_announcement"
                      className="h-7 text-xs"
                      value={broadcastTemplateName}
                      onChange={(e) => onBroadcastTemplateNameChange(e.target.value)}
                    />
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
