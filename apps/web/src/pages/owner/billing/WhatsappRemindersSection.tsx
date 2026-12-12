import {
  DEFAULT_WHATSAPP_REMINDER_SCHEDULE,
  type WhatsappReminderModeValue,
} from '@librarypilot/shared';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  MessageCircle,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { WhatsappOverviewDto } from '@/lib/billingApi';
import {
  buildManualWhatsappReminderUrl,
  formatScheduleDaysLabel,
} from '@/lib/whatsappReminder';
import { MessageTemplateEditor } from './MessageTemplateEditor';

interface WhatsappRemindersSectionProps {
  overview: WhatsappOverviewDto | undefined;
  mode: WhatsappReminderModeValue;
  manualNumber: string;
  onManualNumberChange: (val: string) => void;
  onSaveManualNumber: () => void;
  isSavingManualNumber: boolean;
  onSaveTemplate: (payload: {
    whatsappCustomMessage: string;
    pendingMetaTemplateName?: string | null;
  }) => void;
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
  onSaveTemplate,
  isSavingTemplate,
  onSendCloudReminder,
  isSendingCloudReminder,
  libraryName,
  currency,
  isReadOnly,
}: WhatsappRemindersSectionProps) {
  const schedule = overview?.config.whatsappSchedule ?? DEFAULT_WHATSAPP_REMINDER_SCHEDULE;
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

  const scheduleRows = [
    {
      label: 'First Reminder',
      timing: formatScheduleDaysLabel(schedule.beforeDueDays, 'before'),
      enabled: schedule.beforeDueEnabled,
    },
    {
      label: 'Second Reminder',
      timing: 'On due date',
      enabled: schedule.onDueEnabled,
    },
    {
      label: 'Third Reminder',
      timing: formatScheduleDaysLabel(schedule.afterDueDays, 'after'),
      enabled: schedule.afterDueEnabled,
    },
  ];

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
          Mode &amp; reminder settings are controlled by Super Admin.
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
                WhatsApp Fee Reminder Schedule
              </CardTitle>
              <CardDescription>
                Read-only schedule configured by Super Admin. Automatic reminders run only for unpaid
                fees to opted-in students and stop once payment is confirmed.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="overflow-hidden rounded-lg border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-slate-50 text-[11px] uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Reminder</th>
                      <th className="px-3 py-2">Scheduled Timing</th>
                      <th className="px-3 py-2 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y bg-white">
                    {scheduleRows.map((row) => (
                      <tr key={row.label}>
                        <td className="px-3 py-2.5 font-medium text-slate-900">{row.label}</td>
                        <td className="px-3 py-2.5 text-slate-600">{row.timing}</td>
                        <td className="px-3 py-2.5 text-right">
                          <Badge variant={row.enabled ? 'success' : 'secondary'}>
                            {row.enabled ? 'Enabled' : 'Disabled'}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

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
