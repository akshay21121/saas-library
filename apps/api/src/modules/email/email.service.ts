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

  const smtpPassword = env.resolvedSmtpPassword ?? env.SMTP_PASSWORD ?? env.SMTP_PASS ?? '';
  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    ...(env.SMTP_USER
      ? {
          auth: {
            user: env.SMTP_USER,
            pass: smtpPassword,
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

  async sendLoginOtpEmail(params: {
    tenantId?: string | null;
    userName: string;
    email: string;
    libraryName?: string | null;
    otp: string;
    expiryMinutes: number;
  }): Promise<EmailDeliveryResult> {
    const subject = 'Your LibraryPilot Login Verification Code';
    const libraryRow = params.libraryName
      ? `<tr><td style="padding:4px 0;color:#475569"><strong>Library Workspace:</strong></td><td style="padding:4px 0;color:#0f172a">${escapeHtml(params.libraryName)}</td></tr>`
      : '';

    const text = [
      `Hello ${params.userName},`,
      '',
      params.libraryName ? `Library: ${params.libraryName}` : null,
      `Your LibraryPilot login verification code is: ${params.otp}`,
      `This OTP expires in ${params.expiryMinutes} minutes and can only be used once.`,
      '',
      'Security Notice: Never share this code with anyone. If you did not attempt to sign in, change your password immediately.',
    ]
      .filter((x): x is string => x !== null)
      .join('\n');

    const html = `
      <div style="font-family:Arial,sans-serif;line-height:1.6;color:#0f172a;max-width:560px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
        <div style="background:#0f172a;color:#ffffff;padding:20px 24px">
          <h2 style="margin:0;font-size:20px;letter-spacing:-0.3px">Library<span style="color:#60a5fa">Pilot</span></h2>
          <p style="margin:4px 0 0;font-size:12px;color:#cbd5e1">Secure Login Verification</p>
        </div>
        <div style="padding:24px;background:#ffffff">
          <p style="margin-top:0">Hello <strong>${escapeHtml(params.userName)}</strong>,</p>
          <p>Use the single-use verification code below to complete your sign-in:</p>
          <table style="border-collapse:collapse;width:100%;margin:12px 0">
            ${libraryRow}
            <tr><td style="padding:4px 0;color:#475569"><strong>Account Email:</strong></td><td style="padding:4px 0;color:#0f172a">${escapeHtml(params.email)}</td></tr>
          </table>
          <div style="margin:20px 0;padding:18px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;text-align:center">
            <span style="font-size:32px;font-weight:800;letter-spacing:8px;color:#1d4ed8;font-family:monospace">${escapeHtml(params.otp)}</span>
          </div>
          <p style="font-size:13px;color:#475569">
            This verification code is valid for <strong>${params.expiryMinutes} minutes</strong> and can only be used once.
          </p>
          <div style="margin-top:16px;padding:12px;background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;font-size:12px;color:#9a3412">
            <strong>Security Warning:</strong> LibraryPilot support will never ask you for this code. If you did not initiate this login, secure your account immediately.
          </div>
        </div>
      </div>
    `.trim();

    return this.sendPlatformEmail({
      tenantId: params.tenantId ?? null,
      to: params.email,
      subject,
      template: 'LOGIN_OTP',
      text,
      html,
    });
  }

  async sendAdminNewEnquiryEmail(params: {
    to: string;
    referenceNumber: string;
    ownerName: string;
    libraryName: string;
    email: string;
    mobile: string;
    country: string;
    state?: string | null;
    city: string;
    seatCount: number;
    message?: string | null;
  }): Promise<EmailDeliveryResult> {
    const subject = `New LibraryPilot Enquiry [${params.referenceNumber}] — ${params.libraryName}`;
    const location = [params.city, params.state, params.country].filter(Boolean).join(', ');
    const text = [
      `Reference: ${params.referenceNumber}`,
      `Contact Name: ${params.ownerName}`,
      `Library Name: ${params.libraryName}`,
      `Email: ${params.email}`,
      `Mobile: ${params.mobile}`,
      `Location: ${location}`,
      `Seats: ${params.seatCount}`,
      params.message ? `Message: ${params.message}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    return this.sendPlatformEmail({
      to: params.to,
      subject,
      template: 'ENQUIRY_ALERT',
      text,
    });
  }
}
