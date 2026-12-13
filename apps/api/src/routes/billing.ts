import type { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import {
  ERROR_CODES,
  createExpenseSchema,
  createInvoiceSchema,
  listExpensesQuerySchema,
  listInvoicesQuerySchema,
  recordPaymentSchema,
  sendWhatsappReceiptSchema,
  sendWhatsappReminderSchema,
  sendWhatsappWelcomeSchema,
  updateExpenseSchema,
  updateOwnerManualWhatsappSchema,
  updateOwnerWhatsappTemplateSchema,
  whatsappReminderScheduleSchema,
} from '@librarypilot/shared';
import { getPrismaClient } from '../db/prisma.js';
import { resolveEffectiveTenant } from '../middleware/auth.js';
import { BillingService } from '../modules/billing/billing.service.js';
import type { WhatsappService } from '../modules/whatsapp/whatsapp.service.js';
import { AppError } from '../utils/errors.js';

export function createBillingRouter(
  prisma: PrismaClient = getPrismaClient(),
  whatsappService?: WhatsappService,
): Router {
  const router = Router();
  const service = new BillingService(prisma, whatsappService);

  router.get('/invoices', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const query = listInvoicesQuerySchema.parse(req.query);
    const result = await service.listInvoices(tenantId, query, readOnly);
    res.json(result);
  });

  router.post('/invoices', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = createInvoiceSchema.parse(req.body);
    const invoice = await service.createInvoice(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json({ invoice });
  });

  router.post('/invoices/:invoiceId/void', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const invoice = await service.voidInvoice(tenantId, req.params.invoiceId, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ invoice });
  });

  router.get('/invoices/:invoiceId/pdf', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const { filename, buffer } = await service.generateInvoicePdf(
      tenantId,
      req.params.invoiceId,
      readOnly,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.send(buffer);
  });

  router.post('/payments', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = recordPaymentSchema.parse(req.body);
    const result = await service.recordPayment(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json(result);
  });

  router.get('/receipts/:receiptId/pdf', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const { filename, buffer } = await service.generateReceiptPdf(
      tenantId,
      req.params.receiptId,
      readOnly,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.send(buffer);
  });

  router.get('/expenses', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const query = listExpensesQuerySchema.parse(req.query);
    const result = await service.listExpenses(tenantId, query, readOnly);
    res.json(result);
  });

  router.post('/expenses', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = createExpenseSchema.parse(req.body);
    const expense = await service.createExpense(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json({ expense });
  });

  router.patch('/expenses/:expenseId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = updateExpenseSchema.parse(req.body);
    const expense = await service.updateExpense(tenantId, req.params.expenseId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ expense });
  });

  router.delete('/expenses/:expenseId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    await service.deleteExpense(tenantId, req.params.expenseId, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  });

  router.get('/whatsapp', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const result = await service.getWhatsappOverview(tenantId, readOnly);
    res.json(result);
  });

  router.patch('/whatsapp/config', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const forbiddenAdminFields = [
      'whatsappReminderMode',
      'whatsappSchedule',
      'whatsappEnabled',
      'whatsappPhoneId',
      'whatsappTemplateName',
    ];
    if (
      req.body &&
      typeof req.body === 'object' &&
      forbiddenAdminFields.some((field) => field in (req.body as Record<string, unknown>))
    ) {
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        'Only Super Admin can configure WhatsApp reminder mode, Cloud API settings, or automatic schedule.',
      );
    }

    const input = updateOwnerManualWhatsappSchema.parse(req.body);
    const config = await service.updateWhatsappConfig(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ config });
  });

  router.patch('/whatsapp/template', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const forbiddenAdminFields = [
      'whatsappReminderMode',
      'whatsappSchedule',
      'whatsappEnabled',
      'whatsappPhoneId',
      'whatsappTemplateName',
      'whatsappTemplateApproved',
      'whatsappMetaTemplateStatus',
      'whatsappWelcomeAutoEnabled',
      'whatsappWelcomeTemplateName',
      'whatsappWelcomeTemplateApproved',
      'whatsappReceiptAutoEnabled',
      'whatsappReceiptTemplateName',
      'whatsappReceiptTemplateApproved',
    ];
    if (
      req.body &&
      typeof req.body === 'object' &&
      forbiddenAdminFields.some((field) => field in (req.body as Record<string, unknown>))
    ) {
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        'Only Super Admin can change WhatsApp reminder mode, schedule, or Meta template approval status.',
      );
    }

    const input = updateOwnerWhatsappTemplateSchema.parse(req.body);
    const config = await service.updateWhatsappTemplate(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ config });
  });

  router.patch('/whatsapp/schedule', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const forbiddenAdminFields = [
      'whatsappReminderMode',
      'whatsappEnabled',
      'whatsappPhoneId',
      'whatsappTemplateName',
      'whatsappTemplateApproved',
      'whatsappMetaTemplateStatus',
      'whatsappManualNumber',
    ];
    if (
      req.body &&
      typeof req.body === 'object' &&
      forbiddenAdminFields.some((field) => field in (req.body as Record<string, unknown>))
    ) {
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        'Only Super Admin can change WhatsApp reminder mode, Cloud API credentials, or Meta template approval status.',
      );
    }

    const input = whatsappReminderScheduleSchema.parse(req.body);
    const config = await service.updateWhatsappSchedule(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ config });
  });

  router.post('/whatsapp/send-reminder', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = sendWhatsappReminderSchema.parse(req.body);
    const result = await service.sendFeeReminder(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json(result);
  });

  router.post('/whatsapp/send-welcome', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = sendWhatsappWelcomeSchema.parse(req.body);
    const result = await service.sendWelcomeMessage(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json(result);
  });

  router.post('/whatsapp/send-receipt', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = sendWhatsappReceiptSchema.parse(req.body);
    const result = await service.sendReceiptMessage(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json(result);
  });

  return router;
}
