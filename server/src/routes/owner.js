const router = require('express').Router();
const { hash } = require('@node-rs/argon2');
const { z } = require('zod');
const { db } = require('../db');
const { allow } = require('../auth');
const files = require('../files');
const { notifyUsers } = require('../notify');
const u_ = require('../util');
const stays = require('../stays');
const { openStay } = stays;
const { ApiError, audit, todayIST, id, paise, totalDue, scoped, propWhere, ownProperty, settleTenant, depositHeld, tx } = u_;

const readers = allow('owner', 'manager', 'accountant', 'warden', 'receptionist');
const money = allow('owner', 'accountant');
const owner = allow('owner');
const frontDesk = allow('owner', 'manager', 'warden', 'receptionist');

router.get('/overview', allow('owner', 'manager', 'accountant'), async (req, res) => {
  const u = req.user;
  const bedWhere = { organizationId: u.organizationId, room: { property: propWhere(u) } };
  const [beds, occupied, properties, pendingProofs, inv, recent] = await Promise.all([
    db.bed.count({ where: bedWhere }),
    db.allocation.count({ where: { endedAt: null, bed: bedWhere } }),
    db.property.count({ where: propWhere(u) }),
    db.paymentProof.count({ where: { ...scoped(u), status: 'pending' } }),
    db.rentInvoice.aggregate({ where: scoped(u), _sum: { amount: true, paid: true, credited: true } }),
    u.role === 'owner'
      ? db.auditLog.findMany({ where: { organizationId: u.organizationId }, orderBy: { id: 'desc' }, take: 8 })
      : [],
  ]);
  const s = inv._sum;
  res.json({ beds, occupied, properties, pendingProofs, collected: Number(s.paid || 0), outstanding: (paise(s.amount) - paise(s.paid) - paise(s.credited)) / 100, recent });
});

router.get('/properties', readers, async (req, res) => {
  res.json(await db.property.findMany({
    where: propWhere(req.user),
    orderBy: { id: 'asc' },
    include: { rooms: { orderBy: [{ floor: 'asc' }, { number: 'asc' }], include: { beds: {
      orderBy: { label: 'asc' },
      include: {
        allocations: { where: { endedAt: null }, select: { tenant: { select: { id: true, user: { select: { name: true } } } } } },
        bookings: { where: { status: 'held', expiresAt: { gt: new Date() } }, select: { id: true, name: true } },
      },
    } } } },
  }));
});

const propertyFields = {
  name: z.string().trim().min(2, 'Enter the PG name'), city: z.string().trim().min(2, 'Enter the city'),
  category: z.enum(['Men', 'Women', 'Co-ed', 'Family']),
  upiId: z.string().trim().regex(/^[\w.-]+@[\w.-]+$/, 'UPI ID looks like name@bank'),
  payeeName: z.string().trim().min(2, 'Enter the payee name'),
};

router.post('/properties', owner, async (req, res) => {
  const b = z.object({
    ...propertyFields,
    floors: z.number().int().min(1).max(30), roomsPerFloor: z.number().int().min(1).max(50),
    bedsPerRoom: z.number().int().min(1).max(12),
    rent: z.number().positive(), deposit: z.number().min(0),
  }).parse(req.body);
  const org = req.user.organizationId;
  const property = await db.$transaction(async (t) => {
    const p = await t.property.create({ data: { organizationId: org, name: b.name, city: b.city, category: b.category, upiId: b.upiId, payeeName: b.payeeName } });
    const rooms = [];
    for (let f = 1; f <= b.floors; f++) for (let r = 1; r <= b.roomsPerFloor; r++) {
      rooms.push({ organizationId: org, propertyId: p.id, floor: f, number: `${f}${String(r).padStart(2, '0')}`, rent: b.rent, deposit: b.deposit });
    }
    await t.room.createMany({ data: rooms });
    const made = await t.room.findMany({ where: { propertyId: p.id }, select: { id: true } });
    await t.bed.createMany({ data: made.flatMap((room) => Array.from({ length: b.bedsPerRoom }, (_, i) => (
      { organizationId: org, roomId: room.id, label: String.fromCharCode(65 + i) }))) });
    await audit(t, req.user, 'property.created', b.name);
    return p;
  }, { timeout: 30000 });
  res.status(201).json(property);
});

router.patch('/properties/:id', owner, async (req, res) => {
  const data = z.object({
    ...propertyFields, locality: z.string().trim().max(100), description: z.string().trim().max(1000),
    amenities: z.string().trim().max(500), listed: z.boolean(),
    lateFee: z.coerce.number().min(0), graceDays: z.coerce.number().int().min(0).max(60), unitPrice: z.coerce.number().min(0),
  }).partial().parse(req.body);
  const p = await ownProperty(req.user, id(req.params.id));
  res.json(await db.property.update({ where: { id: p.id }, data }));
  await audit(db, req.user, 'property.updated', p.name);
});

router.get('/tenants', readers, async (req, res) => {
  const u = req.user;
  const rows = await db.allocation.findMany({
    where: { organizationId: u.organizationId, endedAt: null, bed: { room: { property: propWhere(u) } } },
    orderBy: { id: 'desc' },
    include: {
      bed: { include: { room: { include: { property: true } } } },
      tenant: { include: { user: { select: { name: true, email: true } }, invoices: true } },
    },
  });
  const held = await db.depositEntry.groupBy({ by: ['tenantId', 'type'], where: { tenantId: { in: rows.map((r) => r.tenantId) } }, _sum: { amount: true } });
  const docs = await db.tenantDocument.findMany({ where: { tenantId: { in: rows.map((r) => r.tenantId) } }, select: { tenantId: true, kind: true } });
  res.json(rows.map((a) => ({
    ids: [...new Set(docs.filter((d) => d.tenantId === a.tenantId).map((d) => d.kind))],
    id: a.tenantId, name: a.tenant.user.name, email: a.tenant.user.email, phone: a.tenant.phone,
    propertyId: a.bed.room.propertyId, property: a.bed.room.property.name, room: a.bed.room.number, bed: a.bed.label,
    since: a.startsOn, cycle: a.cycle,
    ...(u.role !== 'warden' && {
      rent: Number(a.rent), due: totalDue(a.tenant.invoices), deposit: Number(a.deposit),
      depositHeld: held.filter((h) => h.tenantId === a.tenantId).reduce((s, h) => s + paise(h._sum.amount) * (h.type === 'received' ? 1 : -1), 0) / 100,
    }),
  })));
});

router.post('/checkins', frontDesk, async (req, res) => {
  const b = z.object({
    bedId: z.number().int(), name: z.string().trim().min(2, 'Enter the tenant name'),
    email: z.string().email('Enter a valid email').transform((s) => s.toLowerCase()),
    phone: z.string().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit Indian mobile number'),
    password: z.string().min(8, 'Password needs at least 8 characters'),
    startsOn: z.string().date(),
    bookingId: z.number().int().optional(),
    cycle: z.enum(['monthly', 'weekly', 'daily']).default('monthly'),
    rent: z.coerce.number().positive('Enter the rent').optional(),
  }).refine((v) => v.cycle === 'monthly' || v.rent, { message: 'Enter the rent per day or week' }).parse(req.body);
  if (b.cycle !== 'monthly' && b.startsOn < new Date(Date.parse(todayIST()) - 90 * 86400000).toISOString().slice(0, 10)) {
    throw new ApiError(400, 'A daily or weekly stay cannot start more than 90 days ago');
  }
  const org = req.user.organizationId;
  const bed = await db.bed.findFirst({ where: { id: b.bedId, organizationId: org, room: { property: propWhere(req.user) } }, include: { room: true } });
  if (!bed) throw new ApiError(404, 'Bed not found');
  const existing = await db.user.findUnique({ where: { email: b.email }, include: { tenant: true } });
  // A former tenant of this same PG business can come back with the same email.
  if (existing && !(existing.role === 'tenant' && existing.organizationId === org && existing.tenant)) {
    throw new ApiError(409, 'This email already has an account');
  }
  const passwordHash = await hash(b.password);
  try {
    const tenant = await tx(async (t) => {
      const hold = await t.booking.findFirst({ where: { bedId: bed.id, status: 'held', expiresAt: { gt: new Date() } } });
      if (hold && hold.id !== b.bookingId) throw new ApiError(409, `This bed is held for ${hold.name}. Confirm or cancel that booking first`);
      if (hold) await t.booking.update({ where: { id: hold.id }, data: { status: 'confirmed' } });
      let ten = existing?.tenant;
      if (existing) {
        await u_.lockTenant(t, ten.id);
        if (await t.allocation.count({ where: { tenantId: ten.id, endedAt: null } })) throw new ApiError(409, 'This tenant already has a bed. Use transfer instead');
        await t.user.update({ where: { id: existing.id }, data: { name: b.name, passwordHash, mustChangePassword: true, tokenVersion: { increment: 1 } } });
        ten = await t.tenant.update({ where: { id: ten.id }, data: { phone: b.phone } });
      } else {
        const user = await t.user.create({ data: { email: b.email, name: b.name, passwordHash, role: 'tenant', organizationId: org, mustChangePassword: true } });
        ten = await t.tenant.create({ data: { organizationId: org, userId: user.id, phone: b.phone } });
      }
      const stay = await t.allocation.create({ data: { organizationId: org, bedId: bed.id, tenantId: ten.id, cycle: b.cycle, rent: b.rent ?? bed.room.rent, deposit: bed.room.deposit, startsOn: new Date(b.startsOn) } });
      if (b.cycle !== 'monthly') await require('../jobs').billStay(t, stay, bed.room.propertyId);
      await audit(t, req.user, 'tenant.checkin', `${b.name} → room ${bed.room.number}${bed.label}`);
      return ten;
    });
    res.status(201).json({ id: tenant.id });
  } catch (e) {
    if (e.code === 'P2002' || e.code === 'P2034') throw new ApiError(409, 'This bed was just taken. Pick another bed');
    throw e;
  }
});

router.put('/properties/:id/wifi', allow('owner', 'manager', 'warden'), async (req, res) => {
  const data = z.object({ wifiName: z.string().trim().max(100), wifiPassword: z.string().trim().max(100) }).parse(req.body);
  const p = await ownProperty(req.user, id(req.params.id));
  await db.property.update({ where: { id: p.id }, data });
  await audit(db, req.user, 'property.wifi', p.name);
  res.json({ ok: true });
});

// A tenant who forgot their password gets a new temporary one from the PG.
router.post('/tenants/:id/password', frontDesk, async (req, res) => {
  const { password } = z.object({ password: z.string().min(8, 'Password needs at least 8 characters') }).parse(req.body);
  const a = await openStay(db, req.user, id(req.params.id));
  const passwordHash = await hash(password);
  await db.$transaction([
    db.user.update({ where: { id: a.tenant.userId }, data: { passwordHash, mustChangePassword: true, tokenVersion: { increment: 1 } } }),
    db.pushSubscription.deleteMany({ where: { userId: a.tenant.userId } }),
    db.loginSession.deleteMany({ where: { userId: a.tenant.userId } }),
  ]);
  await audit(db, req.user, 'tenant.password_reset', a.tenant.user.name);
  res.json({ ok: true, email: a.tenant.user.email });
});

router.post('/transfers', allow('owner', 'manager'), async (req, res) => {
  const b = z.object({ tenantId: z.number().int(), bedId: z.number().int() }).parse(req.body);
  await tx((t) => stays.transfer(t, req.user, b.tenantId, b.bedId)).catch(stays.conflict);
  res.json({ ok: true });
});

const manage = allow('owner', 'manager');
const roomFields = { rent: z.coerce.number().positive('Enter the rent'), deposit: z.coerce.number().min(0, 'Deposit cannot be negative') };

async function findRoom(req, roomId) {
  const room = await db.room.findFirst({ where: { id: roomId, organizationId: req.user.organizationId, property: propWhere(req.user) }, include: { beds: true } });
  if (!room) throw new ApiError(404, 'Room not found');
  return room;
}

router.post('/properties/:id/rooms', manage, async (req, res) => {
  const b = z.object({
    ...roomFields, number: z.string().trim().min(1, 'Enter the room number').max(20),
    floor: z.coerce.number().int().min(0).max(100), beds: z.coerce.number().int().min(1, 'A room needs at least one bed').max(26),
  }).parse(req.body);
  const p = await ownProperty(req.user, id(req.params.id));
  const org = req.user.organizationId;
  await tx(async (t) => {
    await t.$queryRaw`SELECT id FROM Property WHERE id = ${p.id} FOR UPDATE`;
    if (await t.room.count({ where: { propertyId: p.id, number: b.number } })) throw new ApiError(409, `Room ${b.number} already exists`);
    const room = await t.room.create({ data: { organizationId: org, propertyId: p.id, number: b.number, floor: b.floor, rent: b.rent, deposit: b.deposit } });
    await t.bed.createMany({ data: Array.from({ length: b.beds }, (_, i) => ({ organizationId: org, roomId: room.id, label: String.fromCharCode(65 + i) })) });
    await audit(t, req.user, 'room.created', `${p.name} · ${b.number}`);
  });
  res.status(201).json({ ok: true });
});

router.patch('/rooms/:id', manage, async (req, res) => {
  const b = z.object({ ...roomFields, applyToTenants: z.boolean().default(false) }).parse(req.body);
  const room = await findRoom(req, id(req.params.id));
  await tx(async (t) => {
    await t.room.update({ where: { id: room.id }, data: { rent: b.rent, deposit: b.deposit } });
    if (b.applyToTenants) await t.allocation.updateMany({ where: { endedAt: null, cycle: 'monthly', bedId: { in: room.beds.map((x) => x.id) } }, data: { rent: b.rent } });
    await audit(t, req.user, 'room.updated', `${room.number} · rent ₹${b.rent}${b.applyToTenants ? ' (current tenants too)' : ''}`);
  });
  res.json({ ok: true });
});

router.post('/rooms/:id/beds', manage, async (req, res) => {
  const roomId = (await findRoom(req, id(req.params.id))).id;
  await tx(async (t) => {
    await t.$queryRaw`SELECT id FROM Room WHERE id = ${roomId} FOR UPDATE`;
    const used = new Set((await t.bed.findMany({ where: { roomId } })).map((x) => x.label));
    const label = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((l) => !used.has(l));
    if (!label) throw new ApiError(409, 'This room already has 26 beds');
    await t.bed.create({ data: { organizationId: req.user.organizationId, roomId, label } });
  });
  res.status(201).json({ ok: true });
});

// Only a bed that was never used can be removed, so stay history is never lost.
router.delete('/beds/:id', manage, async (req, res) => {
  const bed = await db.bed.findFirst({ where: { id: id(req.params.id), organizationId: req.user.organizationId, room: { property: propWhere(req.user) } } });
  if (!bed) throw new ApiError(404, 'Bed not found');
  await tx(async (t) => {
    await t.$queryRaw`SELECT id FROM Bed WHERE id = ${bed.id} FOR UPDATE`;
    const used = await t.allocation.count({ where: { bedId: bed.id } }) + await t.booking.count({ where: { bedId: bed.id } });
    if (used) throw new ApiError(409, 'This bed has stay or booking history, so it cannot be removed');
    await t.bed.delete({ where: { id: bed.id } });
  });
  res.json({ ok: true });
});

// Check-out and final settlement in one transaction: damage is billed, the deposit covers
// what is owed, and whatever is left becomes a refund for the owner to pay.
router.post('/checkouts', allow('owner', 'manager'), async (req, res) => {
  const b = z.object({
    tenantId: z.number().int(),
    damage: z.number().min(0).default(0), damageReason: z.string().trim().max(150).default(''),
  }).refine((v) => !v.damage || v.damageReason, { message: 'Write what the damage deduction is for' }).parse(req.body);
  const result = await tx(async (t) => {
    await u_.lockTenant(t, b.tenantId);
    const a = await openStay(t, req.user, b.tenantId);
    const where = { tenantId: b.tenantId };
    if (await t.paymentProof.count({ where: { ...where, status: 'pending' } })) throw new ApiError(409, 'This tenant has a payment waiting for verification. Approve or reject it first');
    const base = { organizationId: a.organizationId, propertyId: a.bed.room.propertyId, tenantId: b.tenantId };
    const today = todayIST();
    if (a.cycle !== 'monthly') await require('../jobs').billStay(t, a, base.propertyId, today);
    if (b.damage) {
      await t.rentInvoice.create({ data: { ...base, period: today.slice(0, 7), ref: `damage:${a.id}`, description: b.damageReason, amount: b.damage, dueOn: new Date(today) } });
    }
    await settleTenant(t, b.tenantId);
    let due = totalDue(await t.rentInvoice.findMany({ where }));
    const held = await depositHeld(t, b.tenantId);
    const applied = Math.min(due, held);
    if (applied > 0) {
      await t.depositEntry.create({ data: { ...base, type: 'applied', amount: applied, note: 'Applied to dues at check-out' } });
      await settleTenant(t, b.tenantId);
      due = totalDue(await t.rentInvoice.findMany({ where }));
    }
    if (due > 0) throw new ApiError(409, `₹${due.toLocaleString('en-IN')} is still owed after using the deposit. Collect it first`);
    const depositBack = (paise(held) - paise(applied)) / 100;
    const advance = Math.max(await u_.unusedCredit(t, b.tenantId), 0) / 100;
    let refund = null;
    if (depositBack > 0 || advance > 0) {
      refund = await t.refund.create({ data: { ...base, deposit: depositBack, advance } });
      if (depositBack > 0) await t.depositEntry.create({ data: { ...base, type: 'refund', amount: depositBack, note: `Moved to refund #${refund.id}` } });
    }
    await t.allocation.update({ where: { id: a.id }, data: { endedAt: new Date() } });
    await audit(t, req.user, 'tenant.checkout', `${a.tenant.user.name} · refund ₹${depositBack + advance}`);
    return { applied, refund: depositBack + advance };
  });
  res.json(result);
});

router.get('/invoices', money, async (req, res) => {
  res.json(await db.rentInvoice.findMany({
    where: scoped(req.user), orderBy: [{ period: 'desc' }, { id: 'desc' }], take: 300,
    include: { tenant: { select: { user: { select: { name: true } } } } },
  }));
});

router.post('/invoices/generate', money, async (req, res) => {
  const r = await require('../jobs').generateRent(req.user);
  if (r.created) await audit(db, req.user, 'invoices.generated', `${r.created} for ${r.period}`);
  res.json(r);
});

router.get('/proofs', money, async (req, res) => {
  const rows = await db.paymentProof.findMany({
    where: scoped(req.user), orderBy: { id: 'desc' }, take: 200,
    include: { tenant: { select: { user: { select: { name: true } } } }, receipt: true },
  });
  res.json(rows.map(({ file, ...p }) => ({ ...p, hasFile: !!file && file !== 'seed' })));
});

async function findProof(req) {
  const p = await db.paymentProof.findFirst({ where: { id: id(req.params.id), ...scoped(req.user) }, include: { tenant: true } });
  if (!p) throw new ApiError(404, 'Payment proof not found');
  return p;
}

router.get('/proofs/:id/file', money, async (req, res) => {
  const p = await findProof(req);
  await audit(db, req.user, 'proof.viewed', `#${p.id}`);
  await files.send(res, p);
});

router.post('/proofs/:id/approve', money, async (req, res) => {
  const p = await findProof(req);
  if (p.mode === 'cash' && p.createdBy === req.user.id && req.user.role !== 'owner') {
    throw new ApiError(403, 'Cash has to be approved by someone other than the person who recorded it');
  }
  const receipt = await tx(async (t) => {
    await u_.lockTenant(t, p.tenantId);
    // Conditional update: of two simultaneous approvals, only one matches.
    const { count } = await t.paymentProof.updateMany({
      where: { id: p.id, status: 'pending' },
      data: { status: 'approved', reviewedBy: req.user.id, reviewedAt: new Date() },
    });
    if (!count) throw new ApiError(409, 'This payment was already reviewed');
    if (p.purpose === 'deposit') {
      await t.depositEntry.create({ data: { organizationId: p.organizationId, propertyId: p.propertyId, tenantId: p.tenantId, type: 'received', amount: p.amount, note: `Payment #${p.id}` } });
    } else {
      await settleTenant(t, p.tenantId);
    }
    const r = await t.receipt.create({ data: { organizationId: p.organizationId, proofId: p.id, amount: p.amount } });
    await audit(t, req.user, 'proof.approved', `#${p.id} · ₹${p.amount}`);
    return r;
  });
  await notifyUsers({ id: p.tenant.userId }, 'Payment approved', `Your payment of ₹${p.amount} was approved. Your receipt is ready.`, { email: true });
  res.json(receipt);
});

router.post('/proofs/:id/reject', money, async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Give the tenant a reason').max(190) }).parse(req.body);
  const p = await findProof(req);
  const { count } = await db.paymentProof.updateMany({
    where: { id: p.id, status: 'pending' },
    data: { status: 'rejected', rejectReason: reason, reviewedBy: req.user.id, reviewedAt: new Date() },
  });
  if (!count) throw new ApiError(409, 'This payment was already reviewed');
  await audit(db, req.user, 'proof.rejected', `#${p.id} · ${reason}`);
  await notifyUsers({ id: p.tenant.userId }, 'Payment proof rejected', reason, { email: true });
  res.json({ ok: true });
});

module.exports = router;
