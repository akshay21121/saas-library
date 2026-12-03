import type { PrismaClient } from '@prisma/client';
import nodemailer from 'nodemailer';
import type { AppEnv } from '../../config/env.js';
import { getPrismaClient } from '../../db/prisma.js';
import { withPlatformContext } from '../../db/tenantContext.js';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface EmailTransport {
  sendMail(message: EmailMessage): Promise<{ messageId?: string }>;
}

export interface EmailDeliveryResult {
  logId: string;
  status: 'SENT' | 'FAILED';
  errorMessage: string | null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function createSmtpTransport(env: AppEnv): EmailTransport {
  if (!env.SMTP_HOST) {
    return {
      async sendMail() {
        throw new Error('SMTP is not configured (set SMTP_HOST in apps/api/.env)');
      },
    };
  }

  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    ...(env.SMTP_USER
      ? {
          auth: {
            user: env.SMTP_USER,
            pass: env.SMTP_PASS ?? '',
          },
        }
      : {}),
  });

  return {
    async sendMail(message) {
      const info = await transporter.sendMail({
        from: `"${env.SMTP_FROM_NAME}" <${env.SMTP_FROM_EMAIL}>`,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
      return { messageId: info.messageId };
    },
  };
}

export class EmailService {
  private readonly transport: EmailTransport;

  constructor(
    private readonly env: AppEnv,
    private readonly prisma: PrismaClient = getPrismaClient(),
    transport?: EmailTransport,
  ) {
    this.transport = transport ?? createSmtpTransport(env);
  }

  async sendOwnerWelcomeEmail(params: {
    tenantId: string;
    libraryName: string;
    ownerName: string;
    ownerEmail: string;
    subdomainSlug: string;
    activationToken: string;
  }): Promise<EmailDeliveryResult> {
    const loginUrl = `${this.env.APP_BASE_URL.replace(/\/+$/, '')}/login`;
    const activationUrl = `${this.env.APP_BASE_URL.replace(/\/+$/, '')}/activate?token=${encodeURIComponent(params.activationToken)}`;
    const subdomainUrl = `https://${params.subdomainSlug}.${this.env.MAIN_SAAS_DOMAIN}/`;
    const subject = `Welcome to LibraryPilot — Activate ${params.libraryName}`;

    const text = [
      `Hello ${params.ownerName},`,
      '',
      `Your library "${params.libraryName}" has been provisioned on LibraryPilot.`,
      '',
      `Library Subdomain: ${subdomainUrl}`,
      `Login URL: ${loginUrl}`,
      `Username / Email: ${params.ownerEmail}`,
      '',
      'Activate your account and set your password using this one-time expiring link:',
      activationUrl,
      '',
      `Password Setup Instructions: Open the activation link above (valid for ${this.env.ACCOUNT_TOKEN_TTL_HOURS} hours) and choose a password with at least 8 characters including uppercase, lowercase, and a number. For your security, no plaintext password is ever sent by email.`,
      '',
      `Support Contact: ${this.env.SUPPORT_EMAIL}`,
    ].join('\n');

    const html = `
      <div style="font-family:Arial,sans-serif;line-height:1.6;color:#0f172a;max-width:600px">
        <h2 style="margin-bottom:8px">Welcome to LibraryPilot, ${escapeHtml(params.ownerName)}</h2>
        <p>Your library <strong>${escapeHtml(params.libraryName)}</strong> is ready.</p>
        <table style="border-collapse:collapse;width:100%;margin:16px 0">
          <tr><td style="padding:6px 0;color:#475569"><strong>Library Subdomain:</strong></td><td><a href="${escapeHtml(subdomainUrl)}">${escapeHtml(subdomainUrl)}</a></td></tr>
          <tr><td style="padding:6px 0;color:#475569"><strong>Login URL:</strong></td><td><a href="${escapeHtml(loginUrl)}">${escapeHtml(loginUrl)}</a></td></tr>
          <tr><td style="padding:6px 0;color:#475569"><strong>Username / Email:</strong></td><td>${escapeHtml(params.ownerEmail)}</td></tr>
        </table>
        <p>
          <a href="${escapeHtml(activationUrl)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:600">
            Activate Account &amp; Set Password
          </a>
        </p>
        <p style="font-size:13px;color:#475569">
          <strong>Password Setup Instructions:</strong> This one-time activation link expires in ${this.env.ACCOUNT_TOKEN_TTL_HOURS} hours. Use at least 8 characters with uppercase, lowercase, and a number.
        </p>
        <p style="font-size:13px;color:#475569">
          Need help? Contact <a href="mailto:${escapeHtml(this.env.SUPPORT_EMAIL)}">${escapeHtml(this.env.SUPPORT_EMAIL)}</a>.
        </p>
      </div>
    `.trim();

    const log = await withPlatformContext(async (tx) => {
      return tx.emailLog.create({
        data: {
          tenantId: params.tenantId,
          recipient: params.ownerEmail,
          subject,
          template: 'OWNER_WELCOME',
          status: 'QUEUED',
        },
      });
    }, this.prisma);

    try {
      const sent = await this.transport.sendMail({
        to: params.ownerEmail,
        subject,
        text,
        html,
      });

      await withPlatformContext(async (tx) => {
        await tx.emailLog.update({
          where: { id: log.id },
          data: {
            status: 'SENT',
            providerMsgId: sent.messageId ?? null,
            sentAt: new Date(),
            errorMessage: null,
          },
        });
      }, this.prisma);

      return { logId: log.id, status: 'SENT', errorMessage: null };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'SMTP delivery failed';

      await withPlatformContext(async (tx) => {
        await tx.emailLog.update({
          where: { id: log.id },
          data: {
            status: 'FAILED',
            errorMessage: errorMessage.slice(0, 1000),
          },
        });
      }, this.prisma);

      return { logId: log.id, status: 'FAILED', errorMessage };
    }
  }

  async sendPlatformEmail(params: {
    tenantId?: string | null;
    to: string;
    subject: string;
    template: string;
    text: string;
    html?: string;
  }): Promise<EmailDeliveryResult> {
    const html =
      params.html ??
      `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#0f172a;white-space:pre-line">${escapeHtml(params.text)}</div>`;

    const log = await withPlatformContext(async (tx) => {
      return tx.emailLog.create({
        data: {
          tenantId: params.tenantId ?? null,
          recipient: params.to,
          subject: params.subject,
          template: params.template,
          status: 'QUEUED',
        },
      });
    }, this.prisma);

    try {
      const sent = await this.transport.sendMail({
        to: params.to,
        subject: params.subject,
        text: params.text,
        html,
      });

      await withPlatformContext(async (tx) => {
        await tx.emailLog.update({
          where: { id: log.id },
          data: {
            status: 'SENT',
            providerMsgId: sent.messageId ?? null,
            sentAt: new Date(),
            errorMessage: null,
          },
        });
      }, this.prisma);

      return { logId: log.id, status: 'SENT', errorMessage: null };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'SMTP delivery failed';

      await withPlatformContext(async (tx) => {
        await tx.emailLog.update({
          where: { id: log.id },
          data: {
            status: 'FAILED',
            errorMessage: errorMessage.slice(0, 1000),
          },
        });
      }, this.prisma);

      return { logId: log.id, status: 'FAILED', errorMessage };
    }
  }
}
