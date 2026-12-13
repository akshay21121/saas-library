import { useEffect, useState } from 'react';
import {
  DEFAULT_WHATSAPP_REMINDER_SCHEDULE,
  whatsappReminderScheduleSchema,
  type UpdateOwnerWhatsappTemplateInput,
  type WhatsappReminderModeValue,
  type WhatsappReminderSchedule,
} from '@librarypilot/shared';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  MessageCircle,
  Save,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { WhatsappOverviewDto } from '@/lib/billingApi';
import { buildManualWhatsappReminderUrl } from '@/lib/whatsappReminder';
import { MessageTemplateEditor } from './MessageTemplateEditor';

interface WhatsappRemindersSectionProps {
  overview: WhatsappOverviewDto | undefined;
  mode: WhatsappReminderModeValue;
  manualNumber: string;
  onManualNumberChange: (val: string) => void;
  onSaveManualNumber: () => void;
  isSavingManualNumber: boolean;
  onSaveSchedule: (schedule: WhatsappReminderSchedule) => void;
  isSavingSchedule: boolean;
  onManualWhatsappOpen?: (params: { studentId: string; invoiceId: string }) => void;
  onSaveTemplate: (payload: Partial<UpdateOwnerWhatsappTemplateInput>) => void;
  isSavingTemplate: boolean;
  onSendCloudReminder: (params: { studentId: string; invoiceId: string }) => void;
  isSendingCloudReminder: boolean;
  libraryName: string;
  currency: string;
  isReadOnly: boolean;
}

function formatMoney(currency: string, val: number): string {
  return `${currency} ${val.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function WhatsappRemindersSection({
  overview,
  mode,
  manualNumber,
  onManualNumberChange,
  onSaveManualNumber,
  isSavingManualNumber,
  onSaveSchedule,
  isSavingSchedule,
  onManualWhatsappOpen,
  onSaveTemplate,
  isSavingTemplate,
  onSendCloudReminder,
  isSendingCloudReminder,
  libraryName,
  currency,
  isReadOnly,
}: WhatsappRemindersSectionProps) {
  const savedSchedule = overview?.config.whatsappSchedule ?? DEFAULT_WHATSAPP_REMINDER_SCHEDULE;
  const timezone = overview?.config.timezone || 'Asia/Kolkata';
  const [scheduleDraft, setScheduleDraft] = useState<WhatsappReminderSchedule>(() => ({
    ...DEFAULT_WHATSAPP_REMINDER_SCHEDULE,
    ...savedSchedule,
  }));
  const [scheduleError, setScheduleError] = useState<string | null>(null);

  useEffect(() => {
    setScheduleDraft({
      ...DEFAULT_WHATSAPP_REMINDER_SCHEDULE,
      ...savedSchedule,
      sendTime: savedSchedule.sendTime || DEFAULT_WHATSAPP_REMINDER_SCHEDULE.sendTime,
    });
    setScheduleError(null);
  }, [
    savedSchedule.beforeDueEnabled,
    savedSchedule.beforeDueDays,
    savedSchedule.onDueEnabled,
    savedSchedule.afterDueEnabled,
    savedSchedule.afterDueDays,
    savedSchedule.sendTime,
  ]);

  const targets = overview?.unpaidTargets ?? [];
  const logs = overview?.logs ?? [];
  const cloudEnabled = Boolean(
    overview?.config.whatsappEnabled &&
      overview?.config.whatsappPhoneId &&
      overview?.config.whatsappTemplateApproved !== false &&
      overview?.config.whatsappTemplateName?.trim(),
  );
  const customTemplate = overview?.config.whatsappCustomMessage ?? '';
  const approvedTemplateName = overview?.config.whatsappTemplateName || 'fee_due_reminder';
  const templateApproved = overview?.config.whatsappTemplateApproved !== false;
  const pendingMetaTemplateName = overview?.config.whatsappPendingMetaTemplateName ?? '';
  const metaTemplateStatus = overview?.config.whatsappMetaTemplateStatus ?? 'APPROVED';
  const ownerPhoneForTemplate = manualNumber || overview?.config.contactNumber || '';

  function handleSaveScheduleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = whatsappReminderScheduleSchema.safeParse(scheduleDraft);
    if (!parsed.success) {
      setScheduleError(parsed.error.issues[0]?.message ?? 'Invalid schedule settings');
      return;
    }
    setScheduleError(null);
    onSaveSchedule(parsed.data);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-white px-4 py-3 text-sm shadow-xs">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-primary" />
          <span className="font-medium text-slate-900">WhatsApp Fee Reminder Mode:</span>
          <Badge variant={mode === 'AUTOMATIC' ? 'success' : 'outline'}>
            {mode === 'AUTOMATIC' ? 'Automatic WhatsApp Reminder' : 'Manual WhatsApp Reminder'}
          </Badge>
        </div>
        <span className="text-xs text-muted-foreground">
          Reminder mode &amp; Cloud API credentials are controlled by Super Admin.
        </span>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        {mode === 'MANUAL' ? (
          <Card className="h-fit">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <MessageCircle className="h-4 w-4 text-emerald-600" />
                Manual WhatsApp Setup
              </CardTitle>
              <CardDescription>
                Add your library WhatsApp mobile number. No Cloud API credentials are needed—clicking{' '}
                <strong>Send WhatsApp Reminder</strong> opens WhatsApp with a pre-filled fee
                reminder message for you to send manually.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="wa-manual-number">Your WhatsApp Mobile Number</Label>
                <Input
                  id="wa-manual-number"
                  placeholder="e.g. +91 9876543210"
                  value={manualNumber}
                  onChange={(e) => onManualNumberChange(e.target.value)}
                  disabled={isReadOnly}
                />
              </div>
              <Button
                type="button"
                disabled={isReadOnly || isSavingManualNumber}
                onClick={onSaveManualNumber}
              >
                Save WhatsApp Number
              </Button>
              <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-muted-foreground">
                Manual messages must be sent inside WhatsApp directly and are not automatically
                marked as delivered.
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card className="h-fit">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Clock className="h-4 w-4 text-primary" />
                Automatic Reminder Schedule
              </CardTitle>
              <CardDescription>
                Configure when automatic WhatsApp reminders are sent for unpaid fees to opted-in
                students. Reminders stop automatically once an invoice is paid.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={handleSaveScheduleSubmit} className="space-y-3">
                {scheduleError && (
                  <p
                    role="alert"
                    className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                  >
                    {scheduleError}
                  </p>
                )}

                <div className="space-y-2.5 rounded-lg border bg-slate-50/70 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-medium text-slate-900">
                      <input
                        type="checkbox"
                        aria-label="Enable Days Before Due Date reminder"
                        checked={scheduleDraft.beforeDueEnabled}
                        disabled={isReadOnly || isSavingSchedule}
                        onChange={(e) =>
                          setScheduleDraft((prev) => ({
                            ...prev,
                            beforeDueEnabled: e.target.checked,
                          }))
                        }
                      />
                      <Label htmlFor="owner-schedule-before-days" className="text-xs font-medium">
                        Days Before Due Date
                      </Label>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Input
                        id="owner-schedule-before-days"
                        type="number"
                        min={1}
                        max={30}
                        className="h-8 w-20 bg-white text-xs"
                        disabled={isReadOnly || isSavingSchedule || !scheduleDraft.beforeDueEnabled}
                        value={scheduleDraft.beforeDueDays}
                        onChange={(e) =>
                          setScheduleDraft((prev) => ({
                            ...prev,
                            beforeDueDays: Number(e.target.value) || 1,
                          }))
                        }
                      />
                      <span className="text-muted-foreground">days before</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
                    <div className="flex items-center gap-2 font-medium text-slate-900">
                      <input
                        id="owner-schedule-on-due"
                        type="checkbox"
                        checked={scheduleDraft.onDueEnabled}
                        disabled={isReadOnly || isSavingSchedule}
                        onChange={(e) =>
                          setScheduleDraft((prev) => ({
                            ...prev,
                            onDueEnabled: e.target.checked,
                          }))
                        }
                      />
                      <Label htmlFor="owner-schedule-on-due" className="text-xs font-medium">
                        Reminder on Due Date
                      </Label>
                    </div>
                    <Badge variant={scheduleDraft.onDueEnabled ? 'success' : 'secondary'}>
                      {scheduleDraft.onDueEnabled ? 'Enabled' : 'Disabled'}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
                    <div className="flex items-center gap-2 font-medium text-slate-900">
                      <input
                        type="checkbox"
                        aria-label="Enable Days After Due Date reminder"
                        checked={scheduleDraft.afterDueEnabled}
                        disabled={isReadOnly || isSavingSchedule}
                        onChange={(e) =>
                          setScheduleDraft((prev) => ({
                            ...prev,
                            afterDueEnabled: e.target.checked,
                          }))
                        }
                      />
                      <Label htmlFor="owner-schedule-after-days" className="text-xs font-medium">
                        Days After Due Date
                      </Label>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Input
                        id="owner-schedule-after-days"
                        type="number"
                        min={1}
                        max={30}
                        className="h-8 w-20 bg-white text-xs"
                        disabled={isReadOnly || isSavingSchedule || !scheduleDraft.afterDueEnabled}
                        value={scheduleDraft.afterDueDays}
                        onChange={(e) =>
                          setScheduleDraft((prev) => ({
                            ...prev,
                            afterDueDays: Number(e.target.value) || 1,
                          }))
                        }
                      />
                      <span className="text-muted-foreground">days after</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
                    <div>
                      <Label
                        htmlFor="owner-schedule-send-time"
                        className="text-xs font-medium text-slate-900"
                      >
                        Preferred Sending Time
                      </Label>
                      <p className="text-[11px] text-muted-foreground">Timezone: {timezone}</p>
                    </div>
                    <Input
                      id="owner-schedule-send-time"
                      type="time"
                      className="h-8 w-32 bg-white text-xs"
                      disabled={isReadOnly || isSavingSchedule}
                      value={scheduleDraft.sendTime}
                      onChange={(e) =>
                        setScheduleDraft((prev) => ({
                          ...prev,
                          sendTime: e.target.value,
                        }))
                      }
                    />
                  </div>
                </div>

                <Button
                  type="submit"
                  size="sm"
                  disabled={isReadOnly || isSavingSchedule}
                  className="gap-1.5"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save Changes
                </Button>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-slate-50 px-3 py-2 text-xs">
                <span className="font-medium text-slate-700">Cloud API Dispatch Status</span>
                <Badge variant={cloudEnabled ? 'success' : 'warning'}>
                  {cloudEnabled ? 'Active' : 'Awaiting Super Admin Cloud API Setup'}
                </Badge>
              </div>
              {overview?.config.whatsappTemplateName && (
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  Template: <strong>{overview.config.whatsappTemplateName}</strong>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Unpaid Dues Targets</CardTitle>
              <CardDescription>
                {mode === 'MANUAL'
                  ? 'Click Send WhatsApp Reminder to open WhatsApp with pre-filled student, fee, due date, and invoice details.'
                  : 'Unpaid fee invoices eligible for automated Super Admin-scheduled WhatsApp reminders.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="divide-y p-0">
              {targets.length === 0 ? (
                <p className="px-4 py-6 text-sm text-muted-foreground">
                  No unpaid invoices requiring reminders.
                </p>
              ) : (
                targets.map((target) => {
                  const optedOut = target.studentWhatsappOptIn === false;
                  const waHref = buildManualWhatsappReminderUrl({
                    studentName: target.studentName,
                    studentMobile: target.studentMobile,
                    libraryName,
                    currency,
                    balanceDue: target.balanceDue,
                    dueDate: target.dueDate,
                    seatNumber: target.studentSeatNumber,
                    invoiceNumber: target.invoiceNumber,
                    ownerWhatsappNumber: ownerPhoneForTemplate,
                    customTemplate,
                  });

                  return (
                    <div
                      key={target.invoiceId}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                    >
                      <div className="min-w-0 flex-1 break-words">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium">
                            {target.studentName} ({target.studentMobile})
                          </p>
                          {optedOut && <Badge variant="outline">Opted out</Badge>}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {target.invoiceNumber} • Due: {target.dueDate.slice(0, 10)} • Balance:{' '}
                          {formatMoney(currency, target.balanceDue)}
                        </p>
                      </div>

                      {mode === 'MANUAL' ? (
                        isReadOnly ? (
                          <Button type="button" size="sm" variant="outline" disabled>
                            Send WhatsApp Reminder
                          </Button>
                        ) : (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="shrink-0"
                            onClick={() =>
                              onManualWhatsappOpen?.({
                                studentId: target.studentId,
                                invoiceId: target.invoiceId,
                              })
                            }
                          >
                            <Button
                              type="button"
                              size="sm"
                              className="gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              Send WhatsApp Reminder
                              <ExternalLink className="h-3 w-3 opacity-80" />
                            </Button>
                          </a>
                        )
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          className="shrink-0"
                          disabled={
                            isReadOnly ||
                            isSendingCloudReminder ||
                            !cloudEnabled ||
                            optedOut
                          }
                          onClick={() =>
                            onSendCloudReminder({
                              studentId: target.studentId,
                              invoiceId: target.invoiceId,
                            })
                          }
                        >
                          <Send className="mr-1.5 h-3.5 w-3.5" />
                          Send Reminder
                        </Button>
                      )}
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          {mode === 'AUTOMATIC' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Delivery Logs</CardTitle>
              </CardHeader>
              <CardContent className="divide-y p-0">
                {logs.length === 0 ? (
                  <p className="px-4 py-6 text-sm text-muted-foreground">
                    No WhatsApp logs yet.
                  </p>
                ) : (
                  logs.map((log) => (
                    <div
                      key={log.id}
                      className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-medium">{log.recipient}</span> • {log.templateName}
                        {log.eventType ? ` • ${log.eventType}` : ''} (Attempts: {log.attempts})
                        {log.errorMessage && <p className="text-destructive">{log.errorMessage}</p>}
                      </div>
                      <Badge variant={log.status === 'FAILED' ? 'warning' : 'success'}>
                        {log.status}
                      </Badge>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <MessageTemplateEditor
        mode={mode}
        savedCustomMessage={customTemplate}
        approvedTemplateName={approvedTemplateName}
        templateApproved={templateApproved}
        pendingMetaTemplateName={pendingMetaTemplateName}
        metaTemplateStatus={metaTemplateStatus}
        savedWelcomeEnabled={overview?.config.whatsappWelcomeEnabled ?? true}
        savedWelcomeMessage={overview?.config.whatsappWelcomeMessage ?? ''}
        welcomeAutoEnabled={overview?.config.whatsappWelcomeAutoEnabled ?? false}
        welcomeTemplateName={overview?.config.whatsappWelcomeTemplateName ?? 'admission_welcome'}
        welcomeTemplateApproved={overview?.config.whatsappWelcomeTemplateApproved ?? false}
        savedReceiptEnabled={overview?.config.whatsappReceiptEnabled ?? true}
        savedReceiptMessage={overview?.config.whatsappReceiptMessage ?? ''}
        receiptAutoEnabled={overview?.config.whatsappReceiptAutoEnabled ?? false}
        receiptTemplateName={overview?.config.whatsappReceiptTemplateName ?? 'payment_receipt'}
        receiptTemplateApproved={overview?.config.whatsappReceiptTemplateApproved ?? false}
        libraryName={libraryName}
        currency={currency}
        ownerPhone={ownerPhoneForTemplate}
        isReadOnly={isReadOnly}
        isSaving={isSavingTemplate}
        onSaveTemplate={onSaveTemplate}
      />
    </div>
  );
}
