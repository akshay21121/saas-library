import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { withPlatformContext, withTenantContext } from '../db/tenantContext.js';

const runPgTests = process.env.RUN_PG_TESTS === 'true' && Boolean(process.env.DATABASE_URL);
const describePg = runPgTests ? describe : describe.skip;

describePg('Live PostgreSQL RLS & double-booking integration', () => {
  const prisma = new PrismaClient();
  const createdTenantIds: string[] = [];

  afterAll(async () => {
    if (createdTenantIds.length > 0) {
      await withPlatformContext(async (tx) => {
        await tx.tenant.deleteMany({
          where: { id: { in: createdTenantIds } },
        });
      }, prisma);
    }
    await prisma.$disconnect();
  });

  it('isolates tenants via PostgreSQL RLS, blocks read-only writes, and prevents double bookings', async () => {
    const suffix = randomUUID().slice(0, 8);
    const { t1, t2, seat1, shift1, student1, student2 } = await withPlatformContext(async (tx) => {
      const t1 = await tx.tenant.create({
        data: {
          name: `Test Lib 1 ${suffix}`,
          subdomainSlug: `lib1-${suffix}`,
          ownerName: 'Owner 1',
          ownerEmail: `owner1-${suffix}@example.com`,
          ownerMobile: '9999999901',
        },
      });
      const t2 = await tx.tenant.create({
        data: {
          name: `Test Lib 2 ${suffix}`,
          subdomainSlug: `lib2-${suffix}`,
          ownerName: 'Owner 2',
          ownerEmail: `owner2-${suffix}@example.com`,
          ownerMobile: '9999999902',
        },
      });
      createdTenantIds.push(t1.id, t2.id);

      const seat1 = await tx.seat.create({ data: { tenantId: t1.id, seatNumber: 1 } });
      const shift1 = await tx.shift.create({
        data: {
          tenantId: t1.id,
          name: 'Morning',
          shortLabel: 'M',
          startTime: '06:00',
          endTime: '12:00',
        },
      });
      const student1 = await tx.student.create({
        data: { tenantId: t1.id, fullName: 'Student A', mobile: '9000000001' },
      });
      const student2 = await tx.student.create({
        data: { tenantId: t1.id, fullName: 'Student B', mobile: '9000000002' },
      });
      return { t1, t2, seat1, shift1, student1, student2 };
    }, prisma);

    // Tenant 2 cannot see Tenant 1's seat
    const t2Seats = await withTenantContext(
      t2.id,
      (tx) => tx.seat.findMany(),
      { client: prisma },
    );
    expect(t2Seats).toHaveLength(0);

    // Read-only context rejects writes at the PostgreSQL engine level
    await expect(
      withTenantContext(
        t1.id,
        (tx) => tx.seat.create({ data: { tenantId: t1.id, seatNumber: 2 } }),
        { readOnly: true, client: prisma },
      ),
    ).rejects.toThrow();

    // Double-booking partial unique index rejects second active booking on same seat+shift
    await withTenantContext(
      t1.id,
      (tx) =>
        tx.booking.create({
          data: {
            tenantId: t1.id,
            seatId: seat1.id,
            shiftId: shift1.id,
            studentId: student1.id,
            status: 'BOOKED',
            startDate: new Date('2026-12-01'),
          },
        }),
      { client: prisma },
    );

    await expect(
      withTenantContext(
        t1.id,
        (tx) =>
          tx.booking.create({
            data: {
              tenantId: t1.id,
              seatId: seat1.id,
              shiftId: shift1.id,
              studentId: student2.id,
              status: 'RESERVED',
              startDate: new Date('2026-12-01'),
            },
          }),
        { client: prisma },
      ),
    ).rejects.toThrow();
  });
});
