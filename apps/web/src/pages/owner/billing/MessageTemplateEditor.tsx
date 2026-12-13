import {
  DEFAULT_WHATSAPP_FEE_TEMPLATE,
  DEFAULT_WHATSAPP_RECEIPT_TEMPLATE,
  DEFAULT_WHATSAPP_WELCOME_TEMPLATE,
  MAX_WHATSAPP_TEMPLATE_LENGTH,
  WHATSAPP_RECEIPT_PLACEHOLDERS,
  WHATSAPP_TEMPLATE_PLACEHOLDERS,
  WHATSAPP_WELCOME_PLACEHOLDERS,
  renderWhatsappMessageTemplate,
  renderWhatsappReceiptTemplate,
  renderWhatsappWelcomeTemplate,
  validateWhatsappCategoryTemplate,
  type WhatsappMessageCategory,
  type WhatsappMetaTemplateStatus,
  type WhatsappReminderModeValue,
} from '@librarypilot/shared';
import {
  BellRing,
  Eye,
  FileText,
  Receipt,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface MessageTemplateEditorProps {
  mode: WhatsappReminderModeValue;
  savedCustomMessage: string;
  approvedTemplateName: string;
  templateApproved: boolean;
  pendingMetaTemplateName: string;
  metaTemplateStatus: WhatsappMetaTemplateStatus;
  savedWelcomeEnabled?: boolean;
  savedWelcomeMessage?: string;
  welcomeAutoEnabled?: boolean;
  welcomeTemplateName?: string;
  welcomeTemplateApproved?: boolean;
  savedReceiptEnabled?: boolean;
  savedReceiptMessage?: string;
  receiptAutoEnabled?: boolean;
  receiptTemplateName?: string;
  receiptTemplateApproved?: boolean;
  libraryName: string;
  currency: string;
  ownerPhone: string;
  isReadOnly: boolean;
  isSaving: boolean;
  onSaveTemplate: (payload: {
    category?: WhatsappMessageCategory;
    enabled?: boolean;
    whatsappCustomMessage?: string;
    templateText?: string;
    pendingMetaTemplateName?: string | null;
  }) => void;
}

const TEMPLATE_TABS: Array<{
  id: WhatsappMessageCategory;
  label: string;
  icon: typeof BellRing;
}> = [
  { id: 'FEE_REMINDER', label: 'Fee Reminder', icon: BellRing },
  { id: 'ADMISSION_WELCOME', label: 'Welcome Message', icon: UserCheck },
  { id: 'PAYMENT_RECEIPT', label: 'Payment Receipt', icon: Receipt },
];

export function MessageTemplateEditor({
  mode,
  savedCustomMessage,
  approvedTemplateName,
  templateApproved,
  pendingMetaTemplateName,
  metaTemplateStatus,
  savedWelcomeEnabled = true,
  savedWelcomeMessage = '',
  welcomeAutoEnabled = false,
  welcomeTemplateName = 'admission_welcome',
  welcomeTemplateApproved = false,
  savedReceiptEnabled = true,
  savedReceiptMessage = '',
  receiptAutoEnabled = false,
  receiptTemplateName = 'payment_receipt',
  receiptTemplateApproved = false,
  libraryName,
  currency,
  ownerPhone,
  isReadOnly,
  isSaving,
  onSaveTemplate,
}: MessageTemplateEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [activeTab, setActiveTab] = useState<WhatsappMessageCategory>('FEE_REMINDER');

  const [feeDraft, setFeeDraft] = useState<string>(
    savedCustomMessage || DEFAULT_WHATSAPP_FEE_TEMPLATE,
  );
  const [pendingNameDraft, setPendingNameDraft] = useState<string>(pendingMetaTemplateName || '');

  const [welcomeDraft, setWelcomeDraft] = useState<string>(
    savedWelcomeMessage || DEFAULT_WHATSAPP_WELCOME_TEMPLATE,
  );
  const [welcomeEnabledDraft, setWelcomeEnabledDraft] = useState<boolean>(savedWelcomeEnabled);

  const [receiptDraft, setReceiptDraft] = useState<string>(
    savedReceiptMessage || DEFAULT_WHATSAPP_RECEIPT_TEMPLATE,
  );
  const [receiptEnabledDraft, setReceiptEnabledDraft] = useState<boolean>(savedReceiptEnabled);

  useEffect(() => {
    setFeeDraft(savedCustomMessage || DEFAULT_WHATSAPP_FEE_TEMPLATE);
  }, [savedCustomMessage]);

  useEffect(() => {
    setPendingNameDraft(pendingMetaTemplateName || '');
  }, [pendingMetaTemplateName]);

  useEffect(() => {
    setWelcomeDraft(savedWelcomeMessage || DEFAULT_WHATSAPP_WELCOME_TEMPLATE);
  }, [savedWelcomeMessage]);

  useEffect(() => {
    setWelcomeEnabledDraft(savedWelcomeEnabled);
  }, [savedWelcomeEnabled]);

  useEffect(() => {
    setReceiptDraft(savedReceiptMessage || DEFAULT_WHATSAPP_RECEIPT_TEMPLATE);
  }, [savedReceiptMessage]);

  useEffect(() => {
    setReceiptEnabledDraft(savedReceiptEnabled);
  }, [savedReceiptEnabled]);

  const activeDraft =
    activeTab === 'ADMISSION_WELCOME'
      ? welcomeDraft
      : activeTab === 'PAYMENT_RECEIPT'
        ? receiptDraft
        : feeDraft;

  function setActiveDraft(next: string) {
    if (activeTab === 'ADMISSION_WELCOME') setWelcomeDraft(next);
    else if (activeTab === 'PAYMENT_RECEIPT') setReceiptDraft(next);
    else setFeeDraft(next);
  }

  const activeDefaultTemplate =
    activeTab === 'ADMISSION_WELCOME'
      ? DEFAULT_WHATSAPP_WELCOME_TEMPLATE
      : activeTab === 'PAYMENT_RECEIPT'
        ? DEFAULT_WHATSAPP_RECEIPT_TEMPLATE
        : DEFAULT_WHATSAPP_FEE_TEMPLATE;

  const activePlaceholders: readonly string[] =
    activeTab === 'ADMISSION_WELCOME'
      ? WHATSAPP_WELCOME_PLACEHOLDERS
      : activeTab === 'PAYMENT_RECEIPT'
        ? WHATSAPP_RECEIPT_PLACEHOLDERS
        : WHATSAPP_TEMPLATE_PLACEHOLDERS;

  const validation = validateWhatsappCategoryTemplate(activeTab, activeDraft);
  const pendingNameError =
    activeTab === 'FEE_REMINDER' &&
    mode === 'AUTOMATIC' &&
    pendingNameDraft.trim() !== '' &&
    !/^[a-z0-9_]+$/.test(pendingNameDraft.trim())
      ? 'Meta template name must use lowercase letters, numbers, and underscores only.'
      : null;

  const sampleLibrary = libraryName || 'Apex Study Library';
  const sampleContact = ownerPhone || '+91 9876543210';

  const previewText =
    activeTab === 'ADMISSION_WELCOME'
      ? renderWhatsappWelcomeTemplate(activeDraft, {
          studentName: 'Aarav Sharma',
          libraryName: sampleLibrary,
          seatNumber: 'Seat #12',
          shiftName: 'Morning (06:00 - 12:00)',
          startDate: '2026-12-15',
          endDate: '2027-01-14',
          libraryContact: sampleContact,
        })
      : activeTab === 'PAYMENT_RECEIPT'
        ? renderWhatsappReceiptTemplate(activeDraft, {
            studentName: 'Aarav Sharma',
            libraryName: sampleLibrary,
            receiptNumber: 'RCP-2026-0042',
            amountPaid: '1,000',
            paymentDate: '2026-12-15',
            paymentMode: 'UPI',
            remainingBalance: '500',
            libraryContact: sampleContact,
          })
        : renderWhatsappMessageTemplate(activeDraft, {
            studentName: 'Aarav Sharma',
            libraryName: sampleLibrary,
            pendingAmount: `${currency} 1,500`,
            dueDate: '2026-12-20',
            seatNumber: 'Seat #12',
            ownerPhone: sampleContact,
          });

  function insertPlaceholder(token: string) {
    const el = textareaRef.current;
    if (!el) {
      setActiveDraft(
        `${activeDraft}${activeDraft.endsWith(' ') || activeDraft === '' ? '' : ' '}${token}`,
      );
      return;
    }
    const start = el.selectionStart ?? activeDraft.length;
    const end = el.selectionEnd ?? activeDraft.length;
    const next = `${activeDraft.slice(0, start)}${token}${activeDraft.slice(end)}`;
    setActiveDraft(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const cursor = start + token.length;
      el.setSelectionRange(cursor, cursor);
    });
  }

  const editorLabel =
    activeTab === 'ADMISSION_WELCOME'
      ? 'Welcome Message Editor (Plain Text)'
      : activeTab === 'PAYMENT_RECEIPT'
        ? 'Payment Receipt Message Editor (Plain Text)'
        : 'Fee Reminder Message Editor (Plain Text)';

  return (
    <Card className="border-blue-200/80 shadow-xs">
      <CardHeader className="border-b border-blue-100 bg-gradient-to-r from-blue-50/70 via-white to-orange-50/70 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base text-slate-900">
              <FileText className="h-4 w-4 text-blue-700" />
              Message Template
            </CardTitle>
            <CardDescription>
              {mode === 'MANUAL'
                ? 'Customize pre-filled WhatsApp messages for Fee Reminder, Welcome Message, and Payment Receipt in Manual Mode.'
                : 'Customize templates and review Super Admin Meta Cloud API authorization across Fee Reminder, Welcome Message, and Payment Receipt.'}
            </CardDescription>
          </div>
          {activeTab === 'FEE_REMINDER' && mode === 'AUTOMATIC' && (
            <Badge variant={templateApproved ? 'success' : 'warning'}>
              {templateApproved ? (
                <>
                  <ShieldCheck className="mr-1 h-3.5 w-3.5" />
                  Approved: {approvedTemplateName}
                </>
              ) : (
                <>
                  <ShieldAlert className="mr-1 h-3.5 w-3.5" />
                  Template Approval Required
                </>
              )}
            </Badge>
          )}
          {activeTab === 'ADMISSION_WELCOME' && mode === 'AUTOMATIC' && (
            <Badge
              variant={
                welcomeAutoEnabled && welcomeTemplateApproved ? 'success' : 'secondary'
              }
            >
              {welcomeAutoEnabled && welcomeTemplateApproved
                ? `Auto Active: ${welcomeTemplateName}`
                : 'Auto Send Disabled (Super Admin Controlled)'}
            </Badge>
          )}
          {activeTab === 'PAYMENT_RECEIPT' && mode === 'AUTOMATIC' && (
            <Badge
              variant={
                receiptAutoEnabled && receiptTemplateApproved ? 'success' : 'secondary'
              }
            >
              {receiptAutoEnabled && receiptTemplateApproved
                ? `Auto Active: ${receiptTemplateName}`
                : 'Auto Send Disabled (Super Admin Controlled)'}
            </Badge>
          )}
        </div>

        {/* Strictly 3 WhatsApp Template Tabs (Orange + Blue theme) */}
        <div role="tablist" aria-label="WhatsApp message template categories" className="mt-3 flex flex-wrap gap-2">
          {TEMPLATE_TABS.map((tab) => {
            const Icon = tab.icon;
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveTab(tab.id)}
                className={
                  isSelected
                    ? 'inline-flex items-center gap-1.5 rounded-lg border border-blue-700 bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition'
                    : 'inline-flex items-center gap-1.5 rounded-lg border border-orange-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-orange-400 hover:bg-orange-50'
                }
              >
                <Icon className={`h-3.5 w-3.5 ${isSelected ? 'text-orange-300' : 'text-orange-600'}`} />
                {tab.label}
              </button>
            );
          })}
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-5">
        {activeTab === 'ADMISSION_WELCOME' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/40 px-3.5 py-2.5 text-xs">
            <label className="flex items-center gap-2 font-medium text-slate-900">
              <input
                type="checkbox"
                checked={welcomeEnabledDraft}
                disabled={isReadOnly}
                onChange={(e) => setWelcomeEnabledDraft(e.target.checked)}
              />
              <span>Enable Welcome WhatsApp Message on Admissions &amp; Student Profile</span>
            </label>
            <Badge variant={welcomeEnabledDraft ? 'success' : 'secondary'}>
              {welcomeEnabledDraft ? 'Enabled' : 'Disabled'}
            </Badge>
          </div>
        )}

        {activeTab === 'PAYMENT_RECEIPT' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-orange-200 bg-orange-50/40 px-3.5 py-2.5 text-xs">
            <label className="flex items-center gap-2 font-medium text-slate-900">
              <input
                type="checkbox"
                checked={receiptEnabledDraft}
                disabled={isReadOnly}
                onChange={(e) => setReceiptEnabledDraft(e.target.checked)}
              />
              <span>Enable Payment Receipt WhatsApp on Payments &amp; Payment History</span>
            </label>
            <Badge variant={receiptEnabledDraft ? 'success' : 'secondary'}>
              {receiptEnabledDraft ? 'Enabled' : 'Disabled'}
            </Badge>
          </div>
        )}

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-slate-700">
            Insert Dynamic Placeholders (Click to insert)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {activePlaceholders.map((placeholder) => (
              <Button
                key={placeholder}
                type="button"
                size="sm"
                variant="outline"
                disabled={isReadOnly}
                onClick={() => insertPlaceholder(placeholder)}
                className="h-7 border-blue-200 px-2 font-mono text-[11px] hover:border-orange-300 hover:bg-orange-50"
              >
                {placeholder}
              </Button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="wa-message-template">{editorLabel}</Label>
              <span className="text-[11px] text-muted-foreground">
                {activeDraft.length} / {MAX_WHATSAPP_TEMPLATE_LENGTH}
              </span>
            </div>
            <textarea
              ref={textareaRef}
              id="wa-message-template"
              rows={9}
              maxLength={MAX_WHATSAPP_TEMPLATE_LENGTH}
              disabled={isReadOnly}
              value={activeDraft}
              onChange={(e) => setActiveDraft(e.target.value)}
              placeholder={activeDefaultTemplate}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            />
            {!validation.valid && (
              <p role="alert" className="text-xs font-medium text-destructive">
                {validation.error}
              </p>
            )}

            {activeTab === 'FEE_REMINDER' && mode === 'AUTOMATIC' && (
              <div className="space-y-1.5 rounded-md border bg-slate-50 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">Meta Approval Status</span>
                  <Badge
                    variant={
                      metaTemplateStatus === 'APPROVED'
                        ? 'success'
                        : metaTemplateStatus === 'PENDING_APPROVAL'
                          ? 'warning'
                          : 'secondary'
                    }
                  >
                    {metaTemplateStatus === 'PENDING_APPROVAL'
                      ? 'Pending Meta / Admin Approval'
                      : metaTemplateStatus === 'REJECTED'
                        ? 'Replacement Rejected (Active Template Preserved)'
                        : 'Approved & Active'}
                  </Badge>
                </div>
                <div className="space-y-1 pt-1">
                  <Label htmlFor="wa-pending-meta-template" className="text-xs">
                    Replacement Meta Template Name (Optional, for approval)
                  </Label>
                  <Input
                    id="wa-pending-meta-template"
                    placeholder="e.g. apex_fee_reminder_v2"
                    value={pendingNameDraft}
                    disabled={isReadOnly}
                    onChange={(e) => setPendingNameDraft(e.target.value)}
                    className="h-8 bg-white text-xs"
                  />
                  {pendingNameError && (
                    <p className="text-[11px] text-destructive">{pendingNameError}</p>
                  )}
                  <p className="text-[11px] text-muted-foreground">
                    Existing active template <strong>{approvedTemplateName}</strong> remains in use
                    until your replacement is approved and activated.
                  </p>
                </div>
              </div>
            )}

            {activeTab !== 'FEE_REMINDER' && mode === 'AUTOMATIC' && (
              <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-muted-foreground">
                In Automatic Mode, Cloud API automatic dispatch for{' '}
                <strong>
                  {activeTab === 'ADMISSION_WELCOME' ? 'Welcome Message' : 'Payment Receipt'}
                </strong>{' '}
                is disabled by default and requires explicit Super Admin authorization and an
                approved Meta template.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Eye className="h-3.5 w-3.5 text-orange-600" />
              Live Preview (Sample Student Data)
            </div>
            <div
              aria-label="WhatsApp template live preview"
              className="min-h-[210px] whitespace-pre-wrap rounded-lg border border-blue-200 bg-gradient-to-br from-blue-50/40 to-orange-50/40 p-3.5 text-xs leading-relaxed text-slate-800"
            >
              {previewText}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {activeTab === 'ADMISSION_WELCOME'
                ? `Sample values: Aarav Sharma • ${sampleLibrary} • Seat #12 • Morning • 2026-12-15`
                : activeTab === 'PAYMENT_RECEIPT'
                  ? `Sample values: Aarav Sharma • RCP-2026-0042 • Paid ₹1,000 (UPI) • Remaining ₹500`
                  : `Sample values shown: Aarav Sharma • ${sampleLibrary} • ${currency} 1,500 • Seat #12`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button
            type="button"
            disabled={isReadOnly || isSaving || !validation.valid || Boolean(pendingNameError)}
            onClick={() => {
              if (activeTab === 'ADMISSION_WELCOME') {
                onSaveTemplate({
                  category: 'ADMISSION_WELCOME',
                  enabled: welcomeEnabledDraft,
                  whatsappCustomMessage: welcomeDraft.trim(),
                  templateText: welcomeDraft.trim(),
                });
              } else if (activeTab === 'PAYMENT_RECEIPT') {
                onSaveTemplate({
                  category: 'PAYMENT_RECEIPT',
                  enabled: receiptEnabledDraft,
                  whatsappCustomMessage: receiptDraft.trim(),
                  templateText: receiptDraft.trim(),
                });
              } else {
                onSaveTemplate({
                  category: 'FEE_REMINDER',
                  whatsappCustomMessage: feeDraft.trim(),
                  pendingMetaTemplateName:
                    mode === 'AUTOMATIC' ? pendingNameDraft.trim() || null : undefined,
                });
              }
            }}
          >
            {isSaving ? 'Saving Template...' : 'Save Message Template'}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={isReadOnly || isSaving}
            onClick={() => {
              setActiveDraft(activeDefaultTemplate);
              if (activeTab === 'ADMISSION_WELCOME') {
                onSaveTemplate({
                  category: 'ADMISSION_WELCOME',
                  enabled: welcomeEnabledDraft,
                  whatsappCustomMessage: '',
                  templateText: '',
                });
              } else if (activeTab === 'PAYMENT_RECEIPT') {
                onSaveTemplate({
                  category: 'PAYMENT_RECEIPT',
                  enabled: receiptEnabledDraft,
                  whatsappCustomMessage: '',
                  templateText: '',
                });
              } else {
                setPendingNameDraft('');
                onSaveTemplate({ category: 'FEE_REMINDER', whatsappCustomMessage: '' });
              }
            }}
          >
            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
            Reset to Default
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
