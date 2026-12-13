import type { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import {
  assignSeatBookingSchema,
  bulkCreateSeatsSchema,
  createSeatSchema,
  listSeatsQuerySchema,
  smartSeatFinderQuerySchema,
  transferBookingSchema,
  updateSeatSchema,
  vacateBookingSchema,
} from '@librarypilot/shared';
import { getPrismaClient } from '../db/prisma.js';
import { resolveEffectiveTenant } from '../middleware/auth.js';
import { SeatBookingService } from '../modules/seats/seatBooking.service.js';

export function createSeatBookingRouter(
  prisma: PrismaClient = getPrismaClient(),
): Router {
  const router = Router();
  const service = new SeatBookingService(prisma);

  router.get('/seats/finder', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const query = smartSeatFinderQuerySchema.parse(req.query);
    const result = await service.findAvailableSeats(tenantId, query, readOnly);
    res.json(result);
  });

  router.get('/seats', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const query = listSeatsQuerySchema.parse(req.query);
    const result = await service.listSeats(tenantId, query, readOnly);
    res.json(result);
  });

  router.post('/seats', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = createSeatSchema.parse(req.body);
    const seat = await service.createSeat(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json({ seat });
  });

  router.post('/seats/bulk', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = bulkCreateSeatsSchema.parse(req.body);
    const seats = await service.bulkCreateSeats(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json({ seats, count: seats.length });
  });

  router.patch('/seats/:seatId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = updateSeatSchema.parse(req.body);
    const seat = await service.updateSeat(tenantId, req.params.seatId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ seat });
  });

  router.get('/seats/:seatId/dependencies', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const result = await service.getSeatDependencies(tenantId, req.params.seatId, readOnly);
    res.json(result);
  });

  router.delete('/seats/:seatId', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    await service.deleteSeat(tenantId, req.params.seatId, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  });

  router.get('/seats/:seatId/history', async (req, res) => {
    const { tenantId, readOnly } = resolveEffectiveTenant(req);
    const result = await service.getSeatHistory(tenantId, req.params.seatId, readOnly);
    res.json(result);
  });

  router.post('/bookings', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = assignSeatBookingSchema.parse(req.body);
    const booking = await service.assignBooking(tenantId, input, {
      userId: req.auth!.userId,
      role: req.auth!.role,
      ipAddress: req.ip,
    });
    res.status(201).json({ booking });
  });

  router.post('/bookings/:bookingId/vacate', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = vacateBookingSchema.parse(req.body ?? {});
    const booking = await service.vacateBooking(
      tenantId,
      req.params.bookingId,
      input,
      {
        userId: req.auth!.userId,
        role: req.auth!.role,
        ipAddress: req.ip,
      },
    );
    res.json({ booking });
  });

  router.post('/bookings/:bookingId/transfer', async (req, res) => {
    const { tenantId } = resolveEffectiveTenant(req);
    const input = transferBookingSchema.parse(req.body);
    const booking = await service.transferBooking(
      tenantId,
      req.params.bookingId,
      input,
      {
        userId: req.auth!.userId,
        role: req.auth!.role,
        ipAddress: req.ip,
      },
    );
    res.json({ booking });
  });

  return router;
}
