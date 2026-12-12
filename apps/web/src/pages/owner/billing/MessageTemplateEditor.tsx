import {
  DEFAULT_WHATSAPP_FEE_TEMPLATE,
  MAX_WHATSAPP_TEMPLATE_LENGTH,
  WHATSAPP_TEMPLATE_PLACEHOLDERS,
  renderWhatsappMessageTemplate,
  validateWhatsappMessageTemplate,
  type WhatsappMetaTemplateStatus,
  type WhatsappReminderModeValue,
} from '@librarypilot/shared';
import { Eye, FileText, RotateCcw, ShieldAlert, ShieldCheck } from 'lucide-react';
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
  libraryName: string;
  currency: string;
  ownerPhone: string;
  isReadOnly: boolean;
  isSaving: boolean;
  onSaveTemplate: (payload: {
    whatsappCustomMessage: string;
    pendingMetaTemplateName?: string | null;
  }) => void;
}

export function MessageTemplateEditor({
  mode,
  savedCustomMessage,
  approvedTemplateName,
  templateApproved,
  pendingMetaTemplateName,
  metaTemplateStatus,
  libraryName,
  currency,
  ownerPhone,
  isReadOnly,
  isSaving,
  onSaveTemplate,
}: MessageTemplateEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [draft, setDraft] = useState<string>(savedCustomMessage || DEFAULT_WHATSAPP_FEE_TEMPLATE);
  const [pendingNameDraft, setPendingNameDraft] = useState<string>(pendingMetaTemplateName || '');

  useEffect(() => {
    setDraft(savedCustomMessage || DEFAULT_WHATSAPP_FEE_TEMPLATE);
  }, [savedCustomMessage]);

  useEffect(() => {
    setPendingNameDraft(pendingMetaTemplateName || '');
  }, [pendingMetaTemplateName]);

  const validation = validateWhatsappMessageTemplate(draft);
  const pendingNameError =
    mode === 'AUTOMATIC' &&
    pendingNameDraft.trim() !== '' &&
    !/^[a-z0-9_]+$/.test(pendingNameDraft.trim())
      ? 'Meta template name must use lowercase letters, numbers, and underscores only.'
      : null;

  const previewText = renderWhatsappMessageTemplate(draft, {
    studentName: 'Aarav Sharma',
    libraryName: libraryName || 'Apex Study Library',
    pendingAmount: `${currency} 1,500`,
    dueDate: '2026-12-20',
    seatNumber: 'Seat #12',
    ownerPhone: ownerPhone || '+91 9876543210',
  });

  function insertPlaceholder(token: string) {
    const el = textareaRef.current;
    if (!el) {
      setDraft((prev) => `${prev}${prev.endsWith(' ') || prev === '' ? '' : ' '}${token}`);
      return;
    }
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? draft.length;
    const next = `${draft.slice(0, start)}${token}${draft.slice(end)}`;
    setDraft(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const cursor = start + token.length;
      el.setSelectionRange(cursor, cursor);
    });
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileText className="h-4 w-4 text-primary" />
              Message Template
            </CardTitle>
            <CardDescription>
              {mode === 'MANUAL'
                ? 'Customize the fee reminder message pre-filled when opening WhatsApp in Manual Mode.'
                : 'Draft message content and track Meta WhatsApp template approval. Your active approved Meta template stays active until any replacement is approved.'}
            </CardDescription>
          </div>
          {mode === 'AUTOMATIC' && (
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
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-slate-700">
            Insert Dynamic Placeholders (Click to insert)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {WHATSAPP_TEMPLATE_PLACEHOLDERS.map((placeholder) => (
              <Button
                key={placeholder}
                type="button"
                size="sm"
                variant="outline"
                disabled={isReadOnly}
                onClick={() => insertPlaceholder(placeholder)}
                className="h-7 px-2 font-mono text-[11px]"
              >
                {placeholder}
              </Button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="wa-message-template">Fee Reminder Message Editor (Plain Text)</Label>
              <span className="text-[11px] text-muted-foreground">
                {draft.length} / {MAX_WHATSAPP_TEMPLATE_LENGTH}
              </span>
            </div>
            <textarea
              ref={textareaRef}
              id="wa-message-template"
              rows={7}
              maxLength={MAX_WHATSAPP_TEMPLATE_LENGTH}
              disabled={isReadOnly}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={DEFAULT_WHATSAPP_FEE_TEMPLATE}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            />
            {!validation.valid && (
              <p role="alert" className="text-xs font-medium text-destructive">
                {validation.error}
              </p>
            )}

            {mode === 'AUTOMATIC' && (
              <div className="space-y-1.5 rounded-md border bg-slate-50 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">
                    Meta Approval Status
                  </span>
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
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Eye className="h-3.5 w-3.5 text-emerald-600" />
              Live Preview (Sample Student Data)
            </div>
            <div
              aria-label="WhatsApp template live preview"
              className="min-h-[180px] whitespace-pre-wrap rounded-lg border border-emerald-200 bg-emerald-50/50 p-3.5 text-xs leading-relaxed text-slate-800"
            >
              {previewText}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Sample values shown: Aarav Sharma • {libraryName || 'Study Library'} • {currency}{' '}
              1,500 • Seat #12
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button
            type="button"
            disabled={isReadOnly || isSaving || !validation.valid || Boolean(pendingNameError)}
            onClick={() =>
              onSaveTemplate({
                whatsappCustomMessage: draft.trim(),
                pendingMetaTemplateName:
                  mode === 'AUTOMATIC' ? pendingNameDraft.trim() || null : undefined,
              })
            }
          >
            {isSaving ? 'Saving Template...' : 'Save Message Template'}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={isReadOnly || isSaving}
            onClick={() => {
              setDraft(DEFAULT_WHATSAPP_FEE_TEMPLATE);
              setPendingNameDraft('');
              onSaveTemplate({ whatsappCustomMessage: '' });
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
