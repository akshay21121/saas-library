import type { Prisma, PrismaClient } from '@prisma/client';
import {
  ERROR_CODES,
  computeAdmissionEndDate,
  doShiftsOverlap,
  type AppRole,
  type AttendanceSummaryQuery,
  type CheckInOutAttendanceInput,
  type CreateAdmissionInput,
  type CreateStudentInput,
  type GetAttendanceQuery,
  type ListStudentsQuery,
  type MarkAttendanceInput,
  type UpdateAdmissionInput,
  type UpdateStudentInput,
} from '@librarypilot/shared';
import { getPrismaClient } from '../../db/prisma.js';
import { withTenantContext } from '../../db/tenantContext.js';
import { AppError } from '../../utils/errors.js';
import type { TenantFileStorage } from '../../utils/uploads.js';
import {
  generatePeriodInvoiceTx,
  recordInvoicePaymentTx,
} from '../billing/invoicePeriodHelper.js';
import { BillingService } from '../billing/billing.service.js';
import type { WhatsappService } from '../whatsapp/whatsapp.service.js';

export interface StudentsAttendanceActor {
  userId: string;
  role: AppRole;
  ipAddress?: string;
}

export type ShiftCheckInOutcome = 'MARKED_PRESENT' | 'MARKED_LATE' | 'REENTRY_PRESERVED';

export interface RecordShiftCheckInParams {
  tenantId: string;
  studentId: string;
  shiftId: string | null;
  date: Date;
  checkInAt: Date;
  status: 'PRESENT' | 'LATE';
  notes?: string | null;
}

/**
 * Shared, transaction-safe, concurrency-safe attendance check-in helper reused by
 * both manual Owner Check-In and Phase 2A opt-in Smart Gate Face Check-In.
 * - Preserves original checkInAt, PRESENT/LATE status, and existing checkOutAt on re-entry.
 * - Upgrades ABSENT -> PRESENT/LATE if marked ABSENT earlier in the shift.
 * - Never writes or overwrites checkOutAt.
 */
export async function recordShiftCheckInInTx(
  tx: Prisma.TransactionClient,
  params: RecordShiftCheckInParams,
): Promise<{ attendance: any; created: boolean; outcome: ShiftCheckInOutcome }> {
  const { tenantId, studentId, shiftId, date, checkInAt, status, notes } = params;

  const existing = await tx.attendance.findFirst({
    where: { tenantId, studentId, shiftId, date },
  });

  if (existing) {
    if (existing.status === 'ABSENT' || !existing.checkInAt) {
      const nextStatus = existing.status === 'ABSENT' ? status : existing.status;
      const updated = await tx.attendance.update({
        where: { id: existing.id },
        data: {
          status: nextStatus,
          checkInAt: existing.checkInAt ?? checkInAt,
          ...(notes && !existing.notes ? { notes } : {}),
        },
      });
      return {
        attendance: updated,
        created: false,
        outcome:
          existing.status === 'ABSENT'
            ? status === 'LATE'
              ? 'MARKED_LATE'
              : 'MARKED_PRESENT'
            : 'REENTRY_PRESERVED',
      };
    }

    return {
      attendance: existing,
      created: false,
      outcome: 'REENTRY_PRESERVED',
    };
  }

  // Atomic upsert on PostgreSQL unique key prevents P2002 transaction aborts on simultaneous scans
  if (shiftId && typeof (tx.attendance as any).upsert === 'function') {
    const upserted = await tx.attendance.upsert({
      where: {
        tenantId_studentId_shiftId_date: { tenantId, studentId, shiftId, date },
      },
      create: {
        tenantId,
        studentId,
        shiftId,
        date,
        status,
        checkInAt,
        ...(notes ? { notes } : {}),
      },
      update: {},
    });

    const wonInsert =
      upserted.checkInAt instanceof Date && upserted.checkInAt.getTime() === checkInAt.getTime();
    if (wonInsert) {
      return {
        attendance: upserted,
        created: true,
        outcome: status === 'LATE' ? 'MARKED_LATE' : 'MARKED_PRESENT',
      };
    }

    if (upserted.status === 'ABSENT' || !upserted.checkInAt) {
      const updated = await tx.attendance.update({
        where: { id: upserted.id },
        data: {
          status: upserted.status === 'ABSENT' ? status : upserted.status,
          checkInAt: upserted.checkInAt ?? checkInAt,
        },
      });
      return {
        attendance: updated,
        created: false,
        outcome: status === 'LATE' ? 'MARKED_LATE' : 'MARKED_PRESENT',
      };
    }

    return {
      attendance: upserted,
      created: false,
      outcome: 'REENTRY_PRESERVED',
    };
  }

  try {
    const created = await tx.attendance.create({
      data: {
        tenantId,
        studentId,
        shiftId,
        date,
        status,
        checkInAt,
        ...(notes ? { notes } : {}),
      },
    });
    return {
      attendance: created,
      created: true,
      outcome: status === 'LATE' ? 'MARKED_LATE' : 'MARKED_PRESENT',
    };
  } catch (err: any) {
    if (err?.code === 'P2002') {
      const raceWinner = await tx.attendance.findFirst({
        where: { tenantId, studentId, shiftId, date },
      });
      if (raceWinner) {
        return {
          attendance: raceWinner,
          created: false,
          outcome: 'REENTRY_PRESERVED',
        };
      }
    }
    throw err;
  }
}

function parseUtcDateOnly(dateStr?: string): { date: Date; iso: string } {
  const iso = (dateStr ?? new Date().toISOString().slice(0, 10)).slice(0, 10);
  const date = new Date(`${iso}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid date value');
  }
  return { date, iso };
}

function formatLocalTodayIso(timezone?: string | null): string {
  const tz = timezone?.trim() || 'Asia/Kolkata';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function formatDateOnly(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 'P2002'
  );
}

function isBookingCurrentlyActive(booking: {
  status: string;
  reservedUntil: Date | null;
}): boolean {
  if (booking.status === 'BOOKED') return true;
  if (booking.status === 'RESERVED') {
    if (!booking.reservedUntil) return true;
    return booking.reservedUntil > new Date();
  }
  return false;
}

export class StudentsAttendanceService {
  constructor(
    private readonly fileStorage: TenantFileStorage,
    private readonly prisma: PrismaClient = getPrismaClient(),
    private readonly whatsappService?: WhatsappService,
  ) { }

  async listStudents(tenantId: string, query: ListStudentsQuery, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const [students, bookings, admissions, shifts, feeStructures, seats, setting] =
          await Promise.all([
            tx.student.findMany({
              where: { tenantId },
              orderBy: { createdAt: 'desc' },
            }),
            tx.booking.findMany({
              where: { tenantId, status: { in: ['BOOKED', 'RESERVED'] } },
              include: {
                seat: { select: { id: true, seatNumber: true, label: true } },
                shift: { select: { id: true, name: true, shortLabel: true } },
              },
            }),
            tx.admission.findMany({
              where: { tenantId },
              orderBy: { createdAt: 'desc' },
              include: {
                feeStructure: {
                  select: { id: true, name: true, durationType: true, baseAmount: true },
                },
              },
            }),
            tx.shift.findMany({
              where: { tenantId, isActive: true },
              orderBy: [{ sortOrder: 'asc' }, { startTime: 'asc' }],
            }),
            tx.feeStructure.findMany({
              where: { tenantId, isActive: true },
              orderBy: { createdAt: 'desc' },
            }),
            tx.seat.findMany({
              where: { tenantId, status: 'ACTIVE' },
              orderBy: { seatNumber: 'asc' },
              select: { id: true, seatNumber: true, label: true },
            }),
            typeof tx.librarySetting?.findFirst === 'function'
              ? tx.librarySetting.findFirst({
                where: { tenantId },
                select: { timezone: true },
              })
              : Promise.resolve(null),
          ]);

        const todayIso = formatLocalTodayIso(setting?.timezone);

        const bookingsByStudent = new Map<string, typeof bookings>();
        for (const booking of bookings) {
          if (!isBookingCurrentlyActive(booking)) continue;
          const list = bookingsByStudent.get(booking.studentId) ?? [];
          list.push(booking);
          bookingsByStudent.set(booking.studentId, list);
        }

        const admissionsByStudent = new Map<string, (typeof admissions)[number]>();
        const scheduledByStudent = new Map<string, (typeof admissions)[number]>();
        for (const admission of admissions) {
          if (admission.status !== 'ACTIVE') continue;
          const sIso = formatDateOnly(admission.startDate);
          const eIso = formatDateOnly(admission.endDate);
          const isFuture = Boolean(sIso && sIso > todayIso);
          if (isFuture) {
            if (!scheduledByStudent.has(admission.studentId)) {
              scheduledByStudent.set(admission.studentId, admission);
            }
            continue;
          }
          const existing = admissionsByStudent.get(admission.studentId);
          if (!existing) {
            admissionsByStudent.set(admission.studentId, admission);
          } else {
            const exEnd = formatDateOnly(existing.endDate);
            const currCoversToday = eIso === null || eIso >= todayIso;
            const exCoversToday = exEnd === null || exEnd >= todayIso;
            if (currCoversToday && !exCoversToday) {
              admissionsByStudent.set(admission.studentId, admission);
            }
          }
        }

        const enriched = students
          .map((student) => {
            const studentBookings = bookingsByStudent.get(student.id) ?? [];
            const activeAdmission = admissionsByStudent.get(student.id) ?? null;
            const scheduledAdmission = scheduledByStudent.get(student.id) ?? null;

            return {
              ...student,
              activeBookings: studentBookings.map((b) => ({
                id: b.id,
                seatId: b.seatId,
                seatNumber: b.seat?.seatNumber ?? null,
                seatLabel: b.seat?.label ?? null,
                shiftId: b.shiftId,
                shiftName: b.shift?.name ?? '',
                shiftShortLabel: b.shift?.shortLabel ?? '',
                status: b.status,
                startDate: b.startDate,
              })),
              activeAdmission: activeAdmission
                ? {
                  id: activeAdmission.id,
                  admissionNo: activeAdmission.admissionNo,
                  status: activeAdmission.status,
                  startDate: activeAdmission.startDate,
                  endDate: activeAdmission.endDate,
                  discountAmount: Number(activeAdmission.discountAmount),
                  feeStructureName: activeAdmission.feeStructure?.name ?? null,
                }
                : null,
              scheduledAdmission: scheduledAdmission
                ? {
                  id: scheduledAdmission.id,
                  admissionNo: scheduledAdmission.admissionNo,
                  status: 'SCHEDULED' as const,
                  startDate: scheduledAdmission.startDate,
                  endDate: scheduledAdmission.endDate,
                  discountAmount: Number(scheduledAdmission.discountAmount),
                  feeStructureName: scheduledAdmission.feeStructure?.name ?? null,
                }
                : null,
            };
          })
          .filter((student) => {
            if (query.status === 'ACTIVE' && !student.isActive) return false;
            if (query.status === 'INACTIVE' && student.isActive) return false;
            if (
              query.shiftId &&
              !student.activeBookings.some((b) => b.shiftId === query.shiftId)
            ) {
              return false;
            }
            if (query.search) {
              const q = query.search.toLowerCase();
              const fields = [
                student.fullName,
                student.mobile,
                student.email ?? '',
                student.examPreparing ?? '',
                student.idProofNumber ?? '',
                student.activeAdmission?.admissionNo ?? '',
              ];
              if (!fields.some((f) => f.toLowerCase().includes(q))) {
                return false;
              }
            }
            return true;
          });

        return {
          students: enriched,
          shifts,
          feeStructures: feeStructures.map((f) => ({
            id: f.id,
            name: f.name,
            durationType: f.durationType,
            durationDays: f.durationDays,
            baseAmount: Number(f.baseAmount),
            shiftId: f.shiftId,
            seatId: f.seatId,
          })),
          seats,
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async getStudentProfile(tenantId: string, studentId: string, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const student = await tx.student.findFirst({
          where: { id: studentId, tenantId },
        });
        if (!student) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Student not found');
        }

        const [admissions, bookings, attendanceRecords, invoices, payments, renewals] =
          await Promise.all([
            tx.admission.findMany({
              where: { tenantId, studentId },
              orderBy: { createdAt: 'desc' },
              include: {
                feeStructure: {
                  select: {
                    id: true,
                    name: true,
                    durationType: true,
                    baseAmount: true,
                  },
                },
              },
            }),
            tx.booking.findMany({
              where: { tenantId, studentId },
              orderBy: { createdAt: 'desc' },
              include: {
                seat: { select: { id: true, seatNumber: true, label: true } },
                shift: { select: { id: true, name: true, shortLabel: true } },
              },
            }),
            tx.attendance.findMany({
              where: { tenantId, studentId },
              orderBy: { date: 'desc' },
              take: 30,
              include: {
                shift: { select: { id: true, name: true, shortLabel: true } },
              },
            }),
            tx.invoice.findMany({
              where: { tenantId, studentId },
              orderBy: { issueDate: 'desc' },
              select: {
                id: true,
                admissionId: true,
                invoiceNumber: true,
                totalAmount: true,
                paidAmount: true,
                status: true,
                issueDate: true,
                dueDate: true,
                notes: true,
                admission: {
                  select: {
                    admissionNo: true,
                    startDate: true,
                    endDate: true,
                    feeStructure: { select: { name: true } },
                  },
                },
                items: { select: { description: true } },
              },
            }),
            tx.payment.findMany({
              where: { tenantId, studentId },
              orderBy: { paidAt: 'desc' },
              select: {
                id: true,
                invoiceId: true,
                amount: true,
                method: true,
                status: true,
                paidAt: true,
                referenceNo: true,
                receipt: {
                  select: { id: true, receiptNumber: true, issuedAt: true },
                },
                invoice: {
                  select: {
                    id: true,
                    invoiceNumber: true,
                    totalAmount: true,
                    paidAmount: true,
                    status: true,
                  },
                },
              },
            }),
            typeof (tx as any).membershipRenewal?.findMany === 'function'
              ? (tx as any).membershipRenewal.findMany({
                where: { tenantId, studentId },
                orderBy: { createdAt: 'desc' },
              })
              : Promise.resolve([]),
          ]);

        const attendanceSummary = {
          present: attendanceRecords.filter((r) => r.status === 'PRESENT').length,
          absent: attendanceRecords.filter((r) => r.status === 'ABSENT').length,
          late: attendanceRecords.filter((r) => r.status === 'LATE').length,
        };

        return {
          student,
          admissions: admissions.map((a) => ({
            ...a,
            discountAmount: Number(a.discountAmount),
            feeStructure: a.feeStructure
              ? {
                ...a.feeStructure,
                baseAmount: Number(a.feeStructure.baseAmount),
              }
              : null,
          })),
          bookings,
          attendanceRecords,
          attendanceSummary,
          invoices: invoices.map((i: any) => {
            const totalAmount = Number(i.totalAmount);
            const paidAmount = Number(i.paidAmount);
            const balanceDue = Math.max(0, Math.round((totalAmount - paidAmount) * 100) / 100);
            const admStart = i.admission?.startDate
              ? new Date(i.admission.startDate).toISOString().slice(0, 10)
              : null;
            const admEnd = i.admission?.endDate
              ? new Date(i.admission.endDate).toISOString().slice(0, 10)
              : null;
            return {
              id: i.id,
              admissionId: i.admissionId ?? null,
              invoiceNumber: i.invoiceNumber,
              totalAmount,
              paidAmount,
              balanceDue,
              status: i.status,
              issueDate: i.issueDate ?? null,
              dueDate: i.dueDate,
              membershipPlan: i.admission?.feeStructure?.name ?? null,
              billingPeriodStart: admStart,
              billingPeriodEnd: admEnd,
            };
          }),
          payments: payments.map((p: any) => {
            const invTotal = p.invoice ? Number(p.invoice.totalAmount) : 0;
            const invPaid = p.invoice ? Number(p.invoice.paidAmount) : 0;
            const remainingBalance = p.invoice
              ? Math.max(0, Math.round((invTotal - invPaid) * 100) / 100)
              : 0;
            return {
              id: p.id,
              invoiceId: p.invoiceId ?? p.invoice?.id ?? null,
              invoiceNumber: p.invoice?.invoiceNumber ?? null,
              amount: Number(p.amount),
              method: p.method,
              status: p.status,
              paidAt: p.paidAt,
              referenceNo: p.referenceNo,
              receipt: p.receipt ?? null,
              remainingBalance,
            };
          }),
          renewals: (renewals as any[]).map((r) => ({
            ...r,
            renewalFee: Number(r.renewalFee),
            discountAmount: Number(r.discountAmount),
            extraCharges: Number(r.extraCharges),
            totalAmount: Number(r.totalAmount),
          })),
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async createStudent(
    tenantId: string,
    input: CreateStudentInput,
    actor: StudentsAttendanceActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const joinedAt = input.joinedAt ? new Date(input.joinedAt) : new Date();
        if (Number.isNaN(joinedAt.getTime())) {
          throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid join date');
        }

        const student = await tx.student.create({
          data: {
            tenantId,
            fullName: input.fullName.trim(),
            mobile: input.mobile.trim(),
            email: input.email?.trim() || null,
            guardianName: input.guardianName?.trim() || null,
            guardianMobile: input.guardianMobile?.trim() || null,
            address: input.address?.trim() || null,
            idProofType: input.idProofType?.trim() || null,
            idProofNumber: input.idProofNumber?.trim() || null,
            examPreparing: input.examPreparing?.trim() || null,
            whatsappOptIn: input.whatsappOptIn ?? true,
            isActive: input.isActive,
            joinedAt,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'STUDENT_CREATED',
            entityType: 'Student',
            entityId: student.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { fullName: student.fullName, mobile: student.mobile },
          },
        });

        return student;
      },
      { client: this.prisma },
    );
  }

  async updateStudent(
    tenantId: string,
    studentId: string,
    input: UpdateStudentInput,
    actor: StudentsAttendanceActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.student.findFirst({
          where: { id: studentId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Student not found');
        }

        if (input.isActive === false && existing.isActive) {
          const bookings = await tx.booking.findMany({
            where: { tenantId, studentId, status: { in: ['BOOKED', 'RESERVED'] } },
            select: { id: true, status: true, reservedUntil: true },
          });
          if (bookings.some(isBookingCurrentlyActive)) {
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              'Cannot deactivate student while they hold an active seat booking. Vacate their seat first.',
            );
          }
        }

        const updated = await tx.student.update({
          where: { id: studentId },
          data: {
            ...(input.fullName !== undefined ? { fullName: input.fullName.trim() } : {}),
            ...(input.mobile !== undefined ? { mobile: input.mobile.trim() } : {}),
            ...(input.email !== undefined ? { email: input.email?.trim() || null } : {}),
            ...(input.guardianName !== undefined
              ? { guardianName: input.guardianName?.trim() || null }
              : {}),
            ...(input.guardianMobile !== undefined
              ? { guardianMobile: input.guardianMobile?.trim() || null }
              : {}),
            ...(input.address !== undefined ? { address: input.address?.trim() || null } : {}),
            ...(input.idProofType !== undefined
              ? { idProofType: input.idProofType?.trim() || null }
              : {}),
            ...(input.idProofNumber !== undefined
              ? { idProofNumber: input.idProofNumber?.trim() || null }
              : {}),
            ...(input.examPreparing !== undefined
              ? { examPreparing: input.examPreparing?.trim() || null }
              : {}),
            ...(input.whatsappOptIn !== undefined ? { whatsappOptIn: input.whatsappOptIn } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'STUDENT_UPDATED',
            entityType: 'Student',
            entityId: studentId,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { fullName: updated.fullName, isActive: updated.isActive },
          },
        });

        return updated;
      },
      { client: this.prisma },
    );
  }

  async uploadStudentPhoto(
    tenantId: string,
    studentId: string,
    buffer: Buffer,
    actor: StudentsAttendanceActor,
  ) {
    const existing = await withTenantContext(
      tenantId,
      async (tx) =>
        tx.student.findFirst({
          where: { id: studentId, tenantId },
          select: { id: true },
        }),
      { readOnly: true, client: this.prisma },
    );
    if (!existing) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Student not found');
    }

    const stored = await this.fileStorage.saveTenantImage({
      tenantId,
      category: 'student-photo',
      buffer,
    });

    return withTenantContext(
      tenantId,
      async (tx) => {
        const student = await tx.student.update({
          where: { id: studentId },
          data: { photoUrl: stored.publicUrl },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'STUDENT_PHOTO_UPDATED',
            entityType: 'Student',
            entityId: studentId,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { photoUrl: stored.publicUrl },
          },
        });

        return { student, photoUrl: stored.publicUrl };
      },
      { client: this.prisma },
    );
  }

  async createAdmission(
    tenantId: string,
    studentId: string,
    input: CreateAdmissionInput,
    actor: StudentsAttendanceActor,
  ) {
    const outcome = await withTenantContext(
      tenantId,
      async (tx) => {
        const [student, feeStructure, existingStudentAdmissions, setting] = await Promise.all([
          tx.student.findFirst({
            where: { id: studentId, tenantId },
          }),
          input.feeStructureId
            ? tx.feeStructure.findFirst({
              where: { id: input.feeStructureId, tenantId },
            })
            : Promise.resolve(null),
          tx.admission.findMany({
            where: { tenantId, studentId },
            orderBy: { createdAt: 'desc' },
          }),
          typeof tx.librarySetting?.findFirst === 'function'
            ? tx.librarySetting.findFirst({
              where: { tenantId },
            })
            : Promise.resolve(null),
        ]);

        if (!student) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Student not found');
        }
        if (!student.isActive) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            'Cannot create an admission for an inactive student.',
          );
        }
        if (input.feeStructureId && !feeStructure) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Fee structure not found');
        }

        // Idempotency guard for retries / double-clicks when idempotencyKey is provided
        if (input.idempotencyKey && typeof tx.auditLog?.findMany === 'function') {
          const recentLogs = await tx.auditLog.findMany({
            where: { tenantId, action: 'ADMISSION_CREATED' },
            orderBy: { createdAt: 'desc' },
            take: 50,
          });
          const matchingLog = recentLogs.find(
            (l: any) => l.metadata?.idempotencyKey === input.idempotencyKey,
          );
          if (matchingLog?.entityId) {
            const existingAdm = await tx.admission.findFirst({
              where: { id: matchingLog.entityId, tenantId, studentId },
              include: {
                feeStructure: {
                  select: { id: true, name: true, durationType: true, baseAmount: true },
                },
              },
            });
            if (existingAdm) {
              const [existingBk, existingInv] = await Promise.all([
                tx.booking.findFirst({
                  where: { tenantId, admissionId: existingAdm.id },
                  include: {
                    seat: { select: { id: true, seatNumber: true, label: true } },
                    shift: { select: { id: true, name: true, shortLabel: true } },
                  },
                }),
                typeof tx.invoice?.findFirst === 'function'
                  ? tx.invoice.findFirst({
                    where: { tenantId, admissionId: existingAdm.id, status: { notIn: ['VOID'] } },
                  })
                  : Promise.resolve(null),
              ]);
              const exStartIso = formatDateOnly(existingAdm.startDate);
              const exTodayIso = formatLocalTodayIso(setting?.timezone);
              return {
                idempotent: true,
                isFutureScheduled: Boolean(exStartIso && exStartIso > exTodayIso),
                admission: {
                  ...existingAdm,
                  discountAmount: Number(existingAdm.discountAmount),
                  feeStructure: existingAdm.feeStructure
                    ? {
                      ...existingAdm.feeStructure,
                      baseAmount: Number(existingAdm.feeStructure.baseAmount),
                    }
                    : null,
                },
                booking: existingBk,
                invoice: existingInv
                  ? {
                    ...existingInv,
                    subtotal: Number(existingInv.subtotal),
                    discountTotal: Number(existingInv.discountTotal),
                    lateFeeTotal: Number(existingInv.lateFeeTotal),
                    extraCharges: Number(existingInv.extraCharges),
                    totalAmount: Number(existingInv.totalAmount),
                    paidAmount: Number(existingInv.paidAmount),
                  }
                  : null,
                payment: null,
                receipt: null,
              };
            }
          }
        }

        const { date: startDate, iso: startIso } = parseUtcDateOnly(input.startDate);
        let endDate: Date | null = null;
        let endIso: string | null = null;
        if (input.endDate) {
          const parsedEnd = parseUtcDateOnly(input.endDate);
          if (parsedEnd.iso < startIso) {
            throw new AppError(
              400,
              ERROR_CODES.VALIDATION_ERROR,
              'Admission end date cannot be before start date',
            );
          }
          endDate = parsedEnd.date;
          endIso = parsedEnd.iso;
        } else if (feeStructure) {
          const computed = computeAdmissionEndDate(
            startIso,
            feeStructure.durationType as any,
            feeStructure.durationDays,
          );
          endIso = computed.endDate;
          endDate = new Date(`${endIso}T00:00:00.000Z`);
        }

        // Prevent duplicate or overlapping active admissions for the same student & period
        for (const existingAdm of existingStudentAdmissions) {
          if (existingAdm.status !== 'ACTIVE') continue;
          const aStart = formatDateOnly(existingAdm.startDate);
          const aEnd = formatDateOnly(existingAdm.endDate);
          if (!aStart) continue;
          const startsBeforeExistingEnds = aEnd === null || startIso <= aEnd;
          const endsAfterExistingStarts = endIso === null || aStart <= endIso;
          if (startsBeforeExistingEnds && endsAfterExistingStarts) {
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              `Student already has an active admission (${existingAdm.admissionNo}: ${aStart} to ${aEnd ?? 'Ongoing'}). Use One-Click Renewal or select a non-overlapping period.`,
            );
          }
        }

        const subtotal = feeStructure ? Number(feeStructure.baseAmount) : 0;
        const extraCharges = Math.max(0, input.extraCharges ?? 0);
        const appliedDiscount = Math.min(
          subtotal + extraCharges,
          Math.max(0, input.discountAmount ?? 0),
        );
        const invoiceTotalAmount = Math.max(
          0,
          Math.round((subtotal + extraCharges - appliedDiscount) * 100) / 100,
        );
        const shouldGenerateInvoice =
          input.generateInvoice !== false && (Boolean(feeStructure) || extraCharges > 0);
        const initialPaymentAmount = Math.max(0, input.initialPaymentAmount ?? 0);

        if (initialPaymentAmount > 0) {
          if (!shouldGenerateInvoice || invoiceTotalAmount <= 0) {
            throw new AppError(
              400,
              ERROR_CODES.VALIDATION_ERROR,
              'Cannot record an initial payment without a positive billable invoice amount.',
            );
          }
          if (initialPaymentAmount > invoiceTotalAmount + 0.001) {
            throw new AppError(
              400,
              ERROR_CODES.VALIDATION_ERROR,
              `Initial payment (${initialPaymentAmount}) exceeds invoice amount (${invoiceTotalAmount.toFixed(2)}).`,
            );
          }
        }

        const todayIso = formatLocalTodayIso(setting?.timezone);
        const assignSeat = Boolean(input.seatId && input.shiftId);
        if ((input.seatId && !input.shiftId) || (!input.seatId && input.shiftId)) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Select both seat and shift to assign a seat during admission',
          );
        }

        let targetSeat: { id: string; status: string; seatNumber: number } | null = null;
        let targetShift: {
          id: string;
          name: string;
          startTime: string;
          endTime: string;
          workingDays: number[];
        } | null = null;

        if (assignSeat && input.seatId && input.shiftId) {
          const [seat, shift, conflictingBookings, tenantShifts] = await Promise.all([
            tx.seat.findFirst({
              where: { id: input.seatId, tenantId },
              select: { id: true, status: true, seatNumber: true },
            }),
            tx.shift.findFirst({
              where: { id: input.shiftId, tenantId, isActive: true },
            }),
            tx.booking.findMany({
              where: {
                tenantId,
                seatId: input.seatId,
                status: { in: ['BOOKED', 'RESERVED'] },
              },
              select: {
                id: true,
                shiftId: true,
                status: true,
                reservedUntil: true,
                startDate: true,
                endDate: true,
              },
            }),
            tx.shift.findMany({
              where: { tenantId },
            }),
          ]);

          if (!seat) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Selected seat not found');
          }
          if (seat.status !== 'ACTIVE') {
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              `Seat #${seat.seatNumber} is currently ${seat.status.toLowerCase()}`,
            );
          }
          if (!shift) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Selected active shift not found');
          }
          targetSeat = seat;
          targetShift = shift;

          const shiftById = new Map(tenantShifts.map((s) => [s.id, s]));
          const activeConflict = conflictingBookings.find((b) => {
            if (!isBookingCurrentlyActive(b)) return false;
            const bEndIso = formatDateOnly(b.endDate);
            if (bEndIso && bEndIso < startIso) return false;
            if (b.shiftId === shift.id) return true;
            const bs = shiftById.get(b.shiftId);
            return bs ? doShiftsOverlap(shift, bs) : false;
          });
          if (activeConflict) {
            throw new AppError(
              409,
              ERROR_CODES.CONFLICT,
              `Seat #${seat.seatNumber} is already booked for ${shift.name} or an overlapping shift`,
            );
          }
        }

        const existingAdmissions = await tx.admission.findMany({
          where: { tenantId },
          select: { admissionNo: true },
        });
        const existingSet = new Set(existingAdmissions.map((a) => a.admissionNo));
        const year = new Date().getUTCFullYear();
        let seq = existingAdmissions.length + 1;
        let admissionNo = `ADM-${year}-${String(seq).padStart(4, '0')}`;
        while (existingSet.has(admissionNo)) {
          seq += 1;
          admissionNo = `ADM-${year}-${String(seq).padStart(4, '0')}`;
        }

        const admission = await tx.admission.create({
          data: {
            tenantId,
            studentId,
            feeStructureId: feeStructure?.id ?? null,
            admissionNo,
            status: 'ACTIVE',
            startDate,
            endDate,
            discountAmount: appliedDiscount,
            notes: input.notes?.trim() || null,
          },
          include: {
            feeStructure: {
              select: { id: true, name: true, durationType: true, baseAmount: true },
            },
          },
        });

        let booking: any = null;
        if (assignSeat && input.seatId && input.shiftId) {
          try {
            booking = await tx.booking.create({
              data: {
                tenantId,
                seatId: input.seatId,
                shiftId: input.shiftId,
                studentId,
                admissionId: admission.id,
                status: 'BOOKED',
                startDate,
                endDate,
                notes: input.notes?.trim() || null,
              },
            });
          } catch (err) {
            if (isUniqueViolation(err)) {
              throw new AppError(
                409,
                ERROR_CODES.CONFLICT,
                `Seat #${targetSeat?.seatNumber ?? ''} is already booked for ${targetShift?.name ?? 'this shift'}.`,
              );
            }
            throw err;
          }
        }

        let generatedInvoice: any = null;
        let initialPayment: any = null;
        let initialReceipt: any = null;

        if (shouldGenerateInvoice) {
          const periodEndForInvoice = endIso ?? startIso;
          const dueDateIso = input.invoiceDueDate ?? startIso;
          const { invoice } = await generatePeriodInvoiceTx(tx, {
            tenantId,
            studentId,
            admissionId: admission.id,
            periodStartIso: startIso,
            periodEndIso: periodEndForInvoice,
            dueDateIso,
            subtotal,
            discountTotal: appliedDiscount,
            extraCharges,
            totalAmount: invoiceTotalAmount,
            planLabel: feeStructure?.name ?? 'Library Admission',
            itemPrefix: 'Student Admission',
            notes: input.notes,
          });
          generatedInvoice = invoice;

          if (initialPaymentAmount > 0) {
            const payResult = await recordInvoicePaymentTx(tx, {
              tenantId,
              invoice: generatedInvoice,
              amount: initialPaymentAmount,
              method: input.initialPaymentMethod ?? 'CASH',
              referenceNo: input.initialPaymentReferenceNo,
              notes: input.notes,
              actor,
            });
            initialPayment = payResult.payment;
            initialReceipt = payResult.receipt;
            generatedInvoice = payResult.invoice;
          }
        }

        if (typeof tx.notification?.create === 'function') {
          const seatTxt = targetSeat ? ` • Seat #${targetSeat.seatNumber}` : '';
          const shiftTxt = targetShift ? ` (${targetShift.name})` : '';
          await tx.notification.create({
            data: {
              tenantId,
              studentId,
              admissionId: admission.id,
              invoiceId: generatedInvoice?.id ?? null,
              category: 'MEMBERSHIP',
              eventType: 'STUDENT_ADMISSION_CREATED',
              dedupeKey: `notif:admission:${tenantId}:${admission.id}`,
              title: `New Admission: ${student.fullName}`,
              body: `Period: ${startIso}${endIso ? ` to ${endIso}` : ''}${seatTxt}${shiftTxt}.${generatedInvoice ? ` Invoice ${generatedInvoice.invoiceNumber} (${generatedInvoice.status}) generated.` : ''}`,
              actionPath: '/owner/students',
              metadata: {
                studentName: student.fullName,
                admissionStartDate: startIso,
                membershipExpiryDate: endIso,
                invoiceNumber: generatedInvoice?.invoiceNumber ?? null,
                feeAmount: generatedInvoice?.totalAmount ?? 0,
              } as Prisma.InputJsonValue,
            },
          });
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'ADMISSION_CREATED',
            entityType: 'Admission',
            entityId: admission.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: {
              studentId,
              admissionNo: admission.admissionNo,
              bookingId: booking?.id ?? null,
              invoiceId: generatedInvoice?.id ?? null,
              invoiceNumber: generatedInvoice?.invoiceNumber ?? null,
              totalAmount: generatedInvoice?.totalAmount ?? 0,
              idempotencyKey: input.idempotencyKey ?? null,
            },
          },
        });

        const s = setting as any;
        const autoWelcomeEligible = Boolean(
          this.whatsappService &&
          s?.whatsappReminderMode === 'AUTOMATIC' &&
          s?.whatsappEnabled &&
          s?.whatsappPhoneId &&
          s?.whatsappWelcomeEnabled !== false &&
          s?.whatsappWelcomeAutoEnabled === true &&
          s?.whatsappWelcomeTemplateApproved === true &&
          s?.whatsappWelcomeTemplateName?.trim() &&
          student.whatsappOptIn !== false,
        );
        const autoReceiptEligible = Boolean(
          this.whatsappService &&
          initialPayment &&
          s?.whatsappReminderMode === 'AUTOMATIC' &&
          s?.whatsappEnabled &&
          s?.whatsappPhoneId &&
          s?.whatsappReceiptEnabled !== false &&
          s?.whatsappReceiptAutoEnabled === true &&
          s?.whatsappReceiptTemplateApproved === true &&
          s?.whatsappReceiptTemplateName?.trim() &&
          student.whatsappOptIn !== false,
        );

        const isFutureScheduled = startIso > todayIso;
        return {
          _autoWelcomeEligible: autoWelcomeEligible,
          _autoReceiptEligible: autoReceiptEligible,
          payload: {
            idempotent: false,
            isFutureScheduled,
            admission: {
              ...admission,
              discountAmount: Number(admission.discountAmount),
              feeStructure: admission.feeStructure
                ? {
                  ...admission.feeStructure,
                  baseAmount: Number(admission.feeStructure.baseAmount),
                }
                : null,
            },
            booking: booking
              ? {
                ...booking,
                seat: targetSeat ? { id: targetSeat.id, seatNumber: targetSeat.seatNumber } : null,
                shift: targetShift ? { id: targetShift.id, name: targetShift.name } : null,
              }
              : null,
            invoice: generatedInvoice,
            payment: initialPayment,
            receipt: initialReceipt,
          },
        };
      },
      { client: this.prisma },
    );

    if ('payload' in outcome) {
      if (this.whatsappService && outcome._autoWelcomeEligible) {
        try {
          const billingSvc = new BillingService(this.prisma, this.whatsappService);
          await billingSvc.sendWelcomeMessage(
            tenantId,
            {
              studentId,
              admissionId: outcome.payload.admission.id,
              idempotencyKey: `welcome-auto:${tenantId}:${outcome.payload.admission.id}`,
            },
            actor,
          );
        } catch {
          // Admission already succeeded; automatic welcome failure must not roll back admission.
        }
      }
      if (this.whatsappService && outcome._autoReceiptEligible && outcome.payload.payment?.id) {
        try {
          const billingSvc = new BillingService(this.prisma, this.whatsappService);
          await billingSvc.sendReceiptMessage(
            tenantId,
            {
              paymentId: outcome.payload.payment.id,
              idempotencyKey: `receipt-auto:${tenantId}:${outcome.payload.payment.id}`,
            },
            actor,
          );
        } catch {
          // Best-effort only
        }
      }
      return outcome.payload;
    }

    return outcome;
  }

  async updateAdmission(
    tenantId: string,
    admissionId: string,
    input: UpdateAdmissionInput,
    actor: StudentsAttendanceActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const existing = await tx.admission.findFirst({
          where: { id: admissionId, tenantId },
        });
        if (!existing) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Admission not found');
        }

        let nextEndDate: Date | null | undefined;
        if (input.endDate === null) {
          nextEndDate = null;
        } else if (input.endDate !== undefined) {
          nextEndDate = new Date(input.endDate);
          if (Number.isNaN(nextEndDate.getTime())) {
            throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid end date');
          }
        }

        const updated = await tx.admission.update({
          where: { id: admissionId },
          data: {
            ...(input.status !== undefined ? { status: input.status } : {}),
            ...(nextEndDate !== undefined ? { endDate: nextEndDate } : {}),
            ...(input.discountAmount !== undefined
              ? { discountAmount: input.discountAmount }
              : {}),
            ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'ADMISSION_UPDATED',
            entityType: 'Admission',
            entityId: admissionId,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { status: updated.status },
          },
        });

        return {
          ...updated,
          discountAmount: Number(updated.discountAmount),
        };
      },
      { client: this.prisma },
    );
  }

  async getAttendance(tenantId: string, query: GetAttendanceQuery, readOnly: boolean) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const { date, iso } = parseUtcDateOnly(query.date);

        const [students, shifts, bookings, attendanceRows] = await Promise.all([
          tx.student.findMany({
            where: { tenantId },
            orderBy: { fullName: 'asc' },
          }),
          tx.shift.findMany({
            where: { tenantId, isActive: true },
            orderBy: [{ sortOrder: 'asc' }, { startTime: 'asc' }],
          }),
          tx.booking.findMany({
            where: { tenantId, status: { in: ['BOOKED', 'RESERVED'] } },
            include: {
              seat: { select: { id: true, seatNumber: true } },
              shift: { select: { id: true, name: true, shortLabel: true } },
            },
          }),
          tx.attendance.findMany({
            where: {
              tenantId,
              date,
              ...(query.shiftId ? { shiftId: query.shiftId } : {}),
            },
          }),
        ]);

        const bookingsByStudent = new Map<
          string,
          Array<{ seatNumber: number | null; shiftId: string; shiftShortLabel: string }>
        >();
        for (const b of bookings) {
          if (!isBookingCurrentlyActive(b)) continue;
          const list = bookingsByStudent.get(b.studentId) ?? [];
          list.push({
            seatNumber: b.seat?.seatNumber ?? null,
            shiftId: b.shiftId,
            shiftShortLabel: b.shift?.shortLabel ?? '',
          });
          bookingsByStudent.set(b.studentId, list);
        }

        const attendanceByStudent = new Map<string, (typeof attendanceRows)[number]>();
        for (const row of attendanceRows) {
          const matchesShift = query.shiftId ? row.shiftId === query.shiftId : row.shiftId === null;
          if (matchesShift || !attendanceByStudent.has(row.studentId)) {
            attendanceByStudent.set(row.studentId, row);
          }
        }

        const rows = students
          .filter((s) => s.isActive || attendanceByStudent.has(s.id))
          .filter((s) => {
            if (!query.search) return true;
            const q = query.search.toLowerCase();
            return (
              s.fullName.toLowerCase().includes(q) ||
              s.mobile.toLowerCase().includes(q)
            );
          })
          .map((student) => {
            const record = attendanceByStudent.get(student.id) ?? null;
            const studentBookings = bookingsByStudent.get(student.id) ?? [];
            const assignedOnShift = query.shiftId
              ? studentBookings.some((b) => b.shiftId === query.shiftId)
              : studentBookings.length > 0;

            return {
              studentId: student.id,
              fullName: student.fullName,
              mobile: student.mobile,
              photoUrl: student.photoUrl,
              activeBookings: studentBookings,
              assignedOnShift,
              attendance: record
                ? {
                  id: record.id,
                  status: record.status,
                  shiftId: record.shiftId,
                  checkInAt: record.checkInAt,
                  checkOutAt: record.checkOutAt,
                  notes: record.notes,
                }
                : null,
            };
          });

        const stats = {
          present: rows.filter((r) => r.attendance?.status === 'PRESENT').length,
          absent: rows.filter((r) => r.attendance?.status === 'ABSENT').length,
          late: rows.filter((r) => r.attendance?.status === 'LATE').length,
          unmarked: rows.filter((r) => !r.attendance).length,
          total: rows.length,
        };

        return {
          date: iso,
          shiftId: query.shiftId ?? null,
          shifts,
          rows,
          stats,
        };
      },
      { readOnly, client: this.prisma },
    );
  }

  async markAttendance(
    tenantId: string,
    input: MarkAttendanceInput,
    actor: StudentsAttendanceActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const { date, iso } = parseUtcDateOnly(input.date);
        const shiftId = input.shiftId ?? null;

        if (shiftId) {
          const shift = await tx.shift.findFirst({
            where: { id: shiftId, tenantId },
            select: { id: true },
          });
          if (!shift) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Shift not found');
          }
        }

        const studentIds = Array.from(new Set(input.records.map((r) => r.studentId)));
        const validStudents = await tx.student.findMany({
          where: { tenantId, id: { in: studentIds } },
          select: { id: true },
        });
        if (validStudents.length !== studentIds.length) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'One or more students not found');
        }

        const now = new Date();
        const saved = [];

        for (const item of input.records) {
          const existing = await tx.attendance.findFirst({
            where: {
              tenantId,
              studentId: item.studentId,
              shiftId,
              date,
            },
          });

          if (existing) {
            const updated = await tx.attendance.update({
              where: { id: existing.id },
              data: {
                status: item.status,
                notes: item.notes?.trim() || null,
                checkInAt:
                  item.status === 'ABSENT'
                    ? null
                    : (existing.checkInAt ?? now),
              },
            });
            saved.push(updated);
          } else {
            const created = await tx.attendance.create({
              data: {
                tenantId,
                studentId: item.studentId,
                shiftId,
                date,
                status: item.status,
                checkInAt: item.status === 'ABSENT' ? null : now,
                notes: item.notes?.trim() || null,
              },
            });
            saved.push(created);
          }
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: 'ATTENDANCE_MARKED',
            entityType: 'Attendance',
            entityId: shiftId ?? studentIds[0],
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { date: iso, shiftId, count: saved.length },
          },
        });

        return { count: saved.length, records: saved };
      },
      { client: this.prisma },
    );
  }

  async checkInOut(
    tenantId: string,
    input: CheckInOutAttendanceInput,
    actor: StudentsAttendanceActor,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const { date, iso } = parseUtcDateOnly(input.date);
        const shiftId = input.shiftId ?? null;

        const student = await tx.student.findFirst({
          where: { id: input.studentId, tenantId },
          select: { id: true, fullName: true },
        });
        if (!student) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Student not found');
        }

        if (shiftId) {
          const shift = await tx.shift.findFirst({
            where: { id: shiftId, tenantId },
            select: { id: true },
          });
          if (!shift) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Shift not found');
          }
        }

        const now = new Date();
        let record;

        if (input.action === 'CHECK_IN') {
          const checkInRes = await recordShiftCheckInInTx(tx, {
            tenantId,
            studentId: input.studentId,
            shiftId,
            date,
            checkInAt: now,
            status: 'PRESENT',
          });
          record = checkInRes.attendance;
        } else {
          const existing = await tx.attendance.findFirst({
            where: {
              tenantId,
              studentId: input.studentId,
              shiftId,
              date,
            },
          });
          if (!existing || !existing.checkInAt) {
            throw new AppError(
              400,
              ERROR_CODES.VALIDATION_ERROR,
              'Student must be checked in before checking out.',
            );
          }
          record = await tx.attendance.update({
            where: { id: existing.id },
            data: { checkOutAt: now },
          });
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: actor.userId,
            actorRole: actor.role,
            action:
              input.action === 'CHECK_IN' ? 'ATTENDANCE_CHECK_IN' : 'ATTENDANCE_CHECK_OUT',
            entityType: 'Attendance',
            entityId: record.id,
            ipAddress: actor.ipAddress?.slice(0, 64),
            metadata: { studentId: input.studentId, date: iso, shiftId },
          },
        });

        return record;
      },
      { client: this.prisma },
    );
  }

  async getAttendanceSummary(
    tenantId: string,
    query: AttendanceSummaryQuery,
    readOnly: boolean,
  ) {
    return withTenantContext(
      tenantId,
      async (tx) => {
        const month = query.month ?? new Date().toISOString().slice(0, 7);
        const [yearStr, monthStr] = month.split('-');
        const yearNum = Number(yearStr);
        const monthNum = Number(monthStr);
        const startDate = new Date(Date.UTC(yearNum, monthNum - 1, 1));
        const endDate = new Date(Date.UTC(yearNum, monthNum, 1));

        const [students, records] = await Promise.all([
          tx.student.findMany({
            where: { tenantId, isActive: true },
            orderBy: { fullName: 'asc' },
            select: { id: true, fullName: true, mobile: true },
          }),
          tx.attendance.findMany({
            where: {
              tenantId,
              date: { gte: startDate, lt: endDate },
              ...(query.shiftId ? { shiftId: query.shiftId } : {}),
            },
          }),
        ]);

        const byStudent = new Map<
          string,
          { present: number; absent: number; late: number }
        >();
        for (const r of records) {
          const agg = byStudent.get(r.studentId) ?? {
            present: 0,
            absent: 0,
            late: 0,
          };
          if (r.status === 'PRESENT') agg.present += 1;
          else if (r.status === 'ABSENT') agg.absent += 1;
          else if (r.status === 'LATE') agg.late += 1;
          byStudent.set(r.studentId, agg);
        }

        const studentsSummary = students.map((st) => {
          const counts = byStudent.get(st.id) ?? { present: 0, absent: 0, late: 0 };
          const totalMarked = counts.present + counts.absent + counts.late;
          const attendancePercent =
            totalMarked > 0
              ? Math.round(((counts.present + counts.late) / totalMarked) * 100)
              : 0;
          return {
            studentId: st.id,
            fullName: st.fullName,
            mobile: st.mobile,
            ...counts,
            totalMarked,
            attendancePercent,
          };
        });

        return {
          month,
          shiftId: query.shiftId ?? null,
          students: studentsSummary,
        };
      },
      { readOnly, client: this.prisma },
    );
  }
}
