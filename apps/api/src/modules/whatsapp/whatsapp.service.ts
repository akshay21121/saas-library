import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { AppEnv } from '../../config/env.js';
import { getPrismaClient } from '../../db/prisma.js';
import { withPlatformContext, withTenantContext } from '../../db/tenantContext.js';

export interface WhatsappSendParams {
  phoneNumberId: string;
  recipient: string;
  templateName: string;
  bodyVariables: string[];
}

export interface WhatsappSendResult {
  success: boolean;
  wamid?: string;
  errorMessage?: string;
}

export interface WhatsappTransport {
  sendTemplateMessage(params: WhatsappSendParams): Promise<WhatsappSendResult>;
}

export class MetaCloudWhatsappTransport implements WhatsappTransport {
  constructor(private readonly accessToken?: string) {}

  async sendTemplateMessage(params: WhatsappSendParams): Promise<WhatsappSendResult> {
    if (!this.accessToken) {
      return {
        success: false,
        errorMessage: 'Meta WhatsApp Cloud API access token (WHATSAPP_ACCESS_TOKEN) is not configured.',
      };
    }

    try {
      const response = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(params.phoneNumberId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: params.recipient.replace(/[^\d+]/g, ''),
            type: 'template',
            template: {
              name: params.templateName,
              language: { code: 'en' },
              ...(params.bodyVariables.length > 0
                ? {
                    components: [
                      {
                        type: 'body',
                        parameters: params.bodyVariables.map((text) => ({
                          type: 'text',
                          text,
                        })),
                      },
                    ],
                  }
                : {}),
            },
          }),
        },
      );

      const json = (await response.json()) as {
        messages?: Array<{ id?: string }>;
        error?: { message?: string };
      };

      if (!response.ok || !json.messages?.[0]?.id) {
        return {
          success: false,
          errorMessage: json.error?.message ?? `WhatsApp API error (${response.status})`,
        };
      }

      return {
        success: true,
        wamid: json.messages[0].id,
      };
    } catch (err) {
      return {
        success: false,
        errorMessage: err instanceof Error ? err.message : 'Network error sending WhatsApp message',
      };
    }
  }
}

export function verifyMetaWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  appSecret: string | undefined,
): boolean {
  if (!appSecret || !signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const providedHex = signatureHeader.slice('sha256='.length);
  const expectedHex = crypto
    .createHmac('sha256', appSecret)
    .update(rawBody)
    .digest('hex');

  const providedBuf = Buffer.from(providedHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (providedBuf.length === 0 || providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

export class WhatsappService {
  private readonly transport: WhatsappTransport;

  constructor(
    private readonly env: AppEnv,
    private readonly prisma: PrismaClient = getPrismaClient(),
    customTransport?: WhatsappTransport,
  ) {
    this.transport = customTransport ?? new MetaCloudWhatsappTransport(env.WHATSAPP_ACCESS_TOKEN);
  }

  verifySignature(rawBody: Buffer, signatureHeader: string | undefined): boolean {
    return verifyMetaWebhookSignature(rawBody, signatureHeader, this.env.WHATSAPP_APP_SECRET);
  }

  async sendReminderWithIdempotency(params: {
    tenantId: string;
    studentId: string;
    invoiceId?: string;
    admissionId?: string;
    paymentId?: string;
    broadcastRecipientId?: string;
    notificationId?: string;
    eventType?: string;
    recipient: string;
    phoneNumberId: string;
    templateName: string;
    idempotencyKey: string;
    bodyVariables: string[];
  }) {
    const existing = await withTenantContext(
      params.tenantId,
      async (tx) =>
        tx.whatsappLog.findFirst({
          where: { tenantId: params.tenantId, idempotencyKey: params.idempotencyKey },
        }),
      { readOnly: true, client: this.prisma },
    );

    if (existing && (existing.status === 'SENT' || existing.status === 'DELIVERED' || existing.status === 'READ')) {
      return { log: existing, deduplicated: true };
    }

    const logRecord = await withTenantContext(
      params.tenantId,
      async (tx) => {
        if (existing) {
          return tx.whatsappLog.update({
            where: { id: existing.id },
            data: {
              status: 'QUEUED',
              channelStatus: 'PENDING',
              attempts: existing.attempts + 1,
              errorMessage: null,
              ...(params.notificationId ? { notificationId: params.notificationId } : {}),
            },
          });
        }
        return tx.whatsappLog.create({
          data: {
            tenantId: params.tenantId,
            studentId: params.studentId,
            invoiceId: params.invoiceId ?? null,
            admissionId: params.admissionId ?? null,
            paymentId: params.paymentId ?? null,
            broadcastRecipientId: params.broadcastRecipientId ?? null,
            notificationId: params.notificationId ?? null,
            eventType: params.eventType ?? null,
            recipient: params.recipient,
            templateName: params.templateName,
            idempotencyKey: params.idempotencyKey,
            status: 'QUEUED',
            channelStatus: 'PENDING',
            attempts: 1,
          },
        });
      },
      { client: this.prisma },
    );

    const result = await this.transport.sendTemplateMessage({
      phoneNumberId: params.phoneNumberId,
      recipient: params.recipient,
      templateName: params.templateName,
      bodyVariables: params.bodyVariables,
    });

    const updatedLog = await withTenantContext(
      params.tenantId,
      async (tx) =>
        tx.whatsappLog.update({
          where: { id: logRecord.id },
          data: result.success
            ? {
                status: 'SENT',
                channelStatus: 'SENT',
                wamid: result.wamid ?? null,
                sentAt: new Date(),
                errorMessage: null,
              }
            : {
                status: 'FAILED',
                channelStatus: 'FAILED',
                errorMessage: result.errorMessage ?? 'Delivery failed',
              },
        }),
      { client: this.prisma },
    );

    return { log: updatedLog, deduplicated: false };
  }

  async processWebhookPayload(payload: unknown): Promise<{ updated: number }> {
    const body = payload as {
      entry?: Array<{
        changes?: Array<{
          value?: {
            statuses?: Array<{
              id?: string;
              status?: string;
              errors?: Array<{ message?: string }>;
            }>;
          };
        }>;
      }>;
    };

    const statuses: Array<{ id: string; status: string; errorMessage?: string }> = [];
    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        for (const st of change.value?.statuses ?? []) {
          if (st.id && st.status) {
            statuses.push({
              id: st.id,
              status: st.status.toUpperCase(),
              errorMessage: st.errors?.[0]?.message,
            });
          }
        }
      }
    }

    if (statuses.length === 0) return { updated: 0 };

    return withPlatformContext(async (tx) => {
      let updated = 0;
      for (const st of statuses) {
        const mappedStatus =
          st.status === 'DELIVERED'
            ? 'DELIVERED'
            : st.status === 'READ'
              ? 'READ'
              : st.status === 'FAILED'
                ? 'FAILED'
                : 'SENT';

        const matching = await tx.whatsappLog.findMany({
          where: { wamid: st.id },
        });
        for (const log of matching) {
          await tx.whatsappLog.update({
            where: { id: log.id },
            data: {
              status: mappedStatus,
              channelStatus: mappedStatus,
              ...(mappedStatus === 'DELIVERED' ? { deliveredAt: new Date() } : {}),
              ...(mappedStatus === 'READ' ? { readAt: new Date() } : {}),
              ...(st.errorMessage ? { errorMessage: st.errorMessage } : {}),
            },
          });
          if (typeof tx.notification?.updateMany === 'function') {
            if (log.notificationId) {
              await tx.notification.updateMany({
                where: { tenantId: log.tenantId, id: log.notificationId },
                data: { whatsappStatus: mappedStatus },
              });
            } else if (log.invoiceId) {
              await tx.notification.updateMany({
                where: { tenantId: log.tenantId, invoiceId: log.invoiceId },
                data: { whatsappStatus: mappedStatus },
              });
            }
          }
          if (
            (log as any).broadcastRecipientId &&
            typeof (tx as any).whatsappBroadcastRecipient?.findFirst === 'function'
          ) {
            const rec = await (tx as any).whatsappBroadcastRecipient.findFirst({
              where: { id: (log as any).broadcastRecipientId, tenantId: log.tenantId },
            });
            if (rec) {
              await (tx as any).whatsappBroadcastRecipient.update({
                where: { id: rec.id },
                data: {
                  status: mappedStatus,
                  ...(mappedStatus === 'DELIVERED' ? { deliveredAt: new Date() } : {}),
                  ...(mappedStatus === 'READ' ? { readAt: new Date() } : {}),
                  ...(st.errorMessage ? { errorMessage: st.errorMessage } : {}),
                },
              });
              const siblings = await (tx as any).whatsappBroadcastRecipient.findMany({
                where: { broadcastId: rec.broadcastId, tenantId: log.tenantId },
                select: { status: true },
              });
              const sentCount = siblings.filter((s: any) =>
                s.status === 'SENT' || s.status === 'DELIVERED' || s.status === 'READ',
              ).length;
              const deliveredCount = siblings.filter(
                (s: any) => s.status === 'DELIVERED' || s.status === 'READ',
              ).length;
              const readCount = siblings.filter((s: any) => s.status === 'READ').length;
              const failedCount = siblings.filter((s: any) => s.status === 'FAILED').length;
              await (tx as any).whatsappBroadcast.updateMany({
                where: { id: rec.broadcastId, tenantId: log.tenantId },
                data: { sentCount, deliveredCount, readCount, failedCount },
              });
            }
          }
          updated += 1;
        }
      }
      return { updated };
    }, this.prisma);
  }
}
