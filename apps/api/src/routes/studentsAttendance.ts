import type { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import multer from 'multer';
import {
  ERROR_CODES,
  attendanceSummaryQuerySchema,
  checkInOutAttendanceSchema,
  createAdmissionSchema,
  createStudentSchema,
  executeRenewalSchema,
  getAttendanceQuerySchema,
  listStudentsQuerySchema,
  markAttendanceSchema,
  renewalPreviewQuerySchema,
  renewalsListQuerySchema,
  updateAdmissionSchema,
  updateStudentSchema,
} from '@librarypilot/shared';
import { getPrismaClient } from '../db/prisma.js';
import { resolveEffectiveTenant } from '../middleware/auth.js';
import { RenewalService } from '../modules/renewals/renewal.service.js';
import { StudentsAttendanceService } from '../modules/studentsAttendance/studentsAttendance.service.js';
import type { WhatsappService } from '../modules/whatsapp/whatsapp.service.js';
import { AppError } from '../utils/errors.js';
import type { TenantFileStorage } from '../utils/uploads.js';

const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 }, // 2 MiB max for student photos
});

export function createStudentsAttendanceRouter(
  prisma: PrismaClient = getPrismaClient(),
  fileStorage: TenantFileStorage,
  whatsappService?: WhatsappService,
): Router {
  const router = Router();
  const service = new StudentsAttendanceService(fileStorage, prisma, whatsappService);
  const renewalService = new RenewalService(prisma);

  router.get('/renewals', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const query = renewalsListQuerySchema.parse(req.query);
    const result = await renewalService.listUpcomingRenewals(tenantId, query, readOnly);
    res.json(result);
  });

  router.get('/students/:studentId/renewal-preview', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const query = renewalPreviewQuerySchema.parse(req.query);
    const preview = await renewalService.getRenewalPreview(
      tenantId,
      String(req.params.studentId),
      query,
      readOnly,
    );
    res.json(preview);
  });

  router.post('/students/:studentId/renew', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = executeRenewalSchema.parse(req.body);
    const result = await renewalService.executeRenewal(
      tenantId,
      String(req.params.studentId),
      input,
      {
        userId: req.auth!.userId,
        role: req.auth!.role,
        ipAddress: req.ip,
      },
    );
    res.status(result.idempotent ? 200 : 201).json(result);
  });

  router.get('/students', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const query = listStudentsQuerySchema.parse(req.query);
    const result = await service.listStudents(tenantId, query, readOnly);
    res.json(result);
  });

  router.get('/students/:studentId', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const result = await service.getStudentProfile(
      tenantId,
      String(req.params.studentId),
      readOnly,
    );
    res.json(result);
  });

  router.post('/students', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = createStudentSchema.parse(req.body);
    const student = await service.createStudent(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json({ student });
  });

  router.patch('/students/:studentId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = updateStudentSchema.parse(req.body);
    const student = await service.updateStudent(
      tenantId,
      String(req.params.studentId),
      input,
      {
        userId: req.auth!.userId,
        role: req.auth!.role,
        ipAddress: req.ip,
      },
    );
    res.json({ student });
  });

  router.post(
    '/students/:studentId/photo',
    photoUpload.single('file'),
    async (req, res) => {
      const { tenantId } = resolveEffectiveTenant(req);
      if (!req.file) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Photo file is required');
      }
      const result = await service.uploadStudentPhoto(
        tenantId,
        String(req.params.studentId),
        req.file.buffer,
        {
          userId: req.auth!.userId,
          role: req.auth!.role,
          ipAddress: req.ip,
        },
      );
      res.json(result);
    },
  );

  router.post('/students/:studentId/admissions', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = createAdmissionSchema.parse(req.body);
    const result = await service.createAdmission(
      tenantId,
      String(req.params.studentId),
      input,
      {
        userId: req.auth!.userId,
        role: req.auth!.role,
        ipAddress: req.ip,
      },
    );
    res.status((result as { idempotent?: boolean }).idempotent ? 200 : 201).json(result);
  });

  router.patch('/admissions/:admissionId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = updateAdmissionSchema.parse(req.body);
    const admission = await service.updateAdmission(
      tenantId,
      String(req.params.admissionId),
      input,
      {
        userId: req.auth!.userId,
        role: req.auth!.role,
        ipAddress: req.ip,
      },
    );
    res.json({ admission });
  });

  router.get('/attendance', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const query = getAttendanceQuerySchema.parse(req.query);
    const result = await service.getAttendance(tenantId, query, readOnly);
    res.json(result);
  });

  router.post('/attendance/mark', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = markAttendanceSchema.parse(req.body);
    const result = await service.markAttendance(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json(result);
  });

  router.post('/attendance/check-in-out', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = checkInOutAttendanceSchema.parse(req.body);
    const record = await service.checkInOut(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ record });
  });

  router.get('/attendance/summary', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const query = attendanceSummaryQuerySchema.parse(req.query);
    const result = await service.getAttendanceSummary(tenantId, query, readOnly);
    res.json(result);
  });

  return router;
}
