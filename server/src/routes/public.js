const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { db } = require('../db');
const { lapsed } = require('../auth');
const { notifyUsers, staffOf } = require('../notify');
const otp = require('../otp');
const { ApiError, id, todayIST } = require('../util');

const limiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 15, skip: () => process.env.NODE_ENV === 'test' });
const phone = z.string().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit Indian mobile number');
const visible = { listed: true, organization: { status: 'active' } };

const freeBed = () => ({
  allocations: { none: { endedAt: null } },
  bookings: { none: { status: 'held', expiresAt: { gt: new Date() } } },
});

router.get('/properties', async (req, res) => {
  const q = z.string().trim().max(60).default('').parse(req.query.q);
  const rows = await db.property.findMany({
    where: { ...visible, ...(q && { OR: [{ city: { contains: q } }, { locality: { contains: q } }, { name: { contains: q } }] }) },
    take: 60,
    include: { rooms: { select: { rent: true, beds: { where: freeBed(), select: { id: true } } } } },
  });
  res.json(rows.map((p) => ({
    id: p.id, name: p.name, city: p.city, locality: p.locality, category: p.category, amenities: p.amenities,
    from: p.rooms.length ? Math.min(...p.rooms.map((r) => Number(r.rent))) : 0,
    free: p.rooms.reduce((s, r) => s + r.beds.length, 0),
  })));
});

async function listed(propertyId) {
  const p = await db.property.findFirst({
    where: { id: propertyId, ...visible },
    include: { organization: true, rooms: { orderBy: { number: 'asc' }, include: { beds: { where: freeBed(), orderBy: { label: 'asc' } } } } },
  });
  if (!p || lapsed(p.organization)) throw new ApiError(404, 'This PG is not listed');
  return p;
}

router.get('/properties/:id', async (req, res) => {
  const p = await listed(id(req.params.id));
  res.json({
    id: p.id, name: p.name, city: p.city, locality: p.locality, category: p.category, description: p.description, amenities: p.amenities,
    rooms: p.rooms.filter((r) => r.beds.length).map((r) => ({ number: r.number, floor: r.floor, rent: Number(r.rent), deposit: Number(r.deposit), beds: r.beds.map((b) => ({ id: b.id, label: b.label })) })),
  });
});

router.post('/properties/:id/enquiries', limiter, async (req, res) => {
  const b = z.object({ name: z.string().trim().min(2, 'Enter your name').max(100), phone, message: z.string().trim().min(2, 'Write a short message').max(490) }).parse(req.body);
  const p = await listed(id(req.params.id));
  await db.enquiry.create({ data: { ...b, organizationId: p.organizationId, propertyId: p.id } });
  await notifyUsers(staffOf(p.organizationId, p.id, ['owner', 'manager', 'receptionist']), 'New enquiry', `${b.name} · ${p.name}`);
  res.status(201).json({ ok: true });
});

router.post('/otp', limiter, async (req, res) => {
  const b = z.object({ phone }).parse(req.body);
  res.json(await otp.request(b.phone));
});

router.post('/properties/:id/bookings', limiter, async (req, res) => {
  const b = z.object({
    bedId: z.number().int(), name: z.string().trim().min(2, 'Enter your name').max(100), phone,
    code: z.string({ error: 'Enter the code sent to your mobile' }).regex(/^\d{6}$/, 'Enter the 6-digit code'),
    startsOn: z.string().date('Pick a move-in date').refine((d) => d >= todayIST(), 'Move-in date cannot be in the past'),
  }).parse(req.body);
  const p = await listed(id(req.params.id));
  if (!p.rooms.some((r) => r.beds.some((x) => x.id === b.bedId))) throw new ApiError(409, 'This bed is no longer available');
  await otp.verify(b.phone, b.code);
  if (await db.booking.count({ where: { phone: b.phone, status: 'held', expiresAt: { gt: new Date() } } })) throw new ApiError(409, 'This mobile number already has a bed on hold');
  try {
    await db.$transaction(async (t) => {
      await t.$queryRaw`SELECT id FROM Bed WHERE id = ${b.bedId} FOR UPDATE`;
      if (await t.allocation.count({ where: { bedId: b.bedId, endedAt: null } })) throw new ApiError(409, 'This bed is no longer available');
      await t.booking.updateMany({ where: { bedId: b.bedId, status: 'held', expiresAt: { lte: new Date() } }, data: { status: 'expired' } });
      await t.booking.create({ data: { organizationId: p.organizationId, propertyId: p.id, bedId: b.bedId, name: b.name, phone: b.phone, startsOn: new Date(b.startsOn), expiresAt: new Date(Date.now() + 24 * 3600000) } });
    }, { isolationLevel: 'ReadCommitted' });
  } catch (e) {
    if (e.code === 'P2002' || e.code === 'P2034') throw new ApiError(409, 'Someone just took this bed. Pick another one');
    throw e;
  }
  await notifyUsers(staffOf(p.organizationId, p.id, ['owner', 'manager', 'receptionist']), 'New online booking', `${b.name} · ${b.phone} · ${p.name}`);
  res.status(201).json({ ok: true });
});

module.exports = router;
