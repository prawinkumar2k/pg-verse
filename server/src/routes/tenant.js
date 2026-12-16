const router = require('express').Router();
const { hash } = require('@node-rs/argon2');
const { z } = require('zod');
const { db } = require('../db');
const { allow } = require('../auth');
const files = require('../files');
const { notifyUsers, staffOf } = require('../notify');
const { ApiError, audit, todayIST, id, totalDue, dueOf, depositHeld } = require('../util');

const tenant = allow('tenant');
const { isEnabled } = require('../roles');

// Former residents keep read access to their invoices and receipts. Actions need an active stay.
async function me(user, { active = true } = {}) {
  const t = await db.tenant.findFirst({
    where: { userId: user.id, organizationId: user.organizationId },
    include: { allocations: { orderBy: { id: 'desc' }, take: 1, include: { bed: { include: { room: { include: { property: true } } } } } } },
  });
  const stay = t?.allocations[0];
  if (!stay || (active && stay.endedAt)) throw new ApiError(403, 'You do not have an active stay');
  return { ...t, stay, propertyId: stay.bed.room.propertyId };
}

router.get('/home', tenant, async (req, res) => {
  const t = await me(req.user, { active: false });
  const where = { tenantId: t.id };
  const today = new Date(todayIST());
  const [invoices, proofs, complaints, requests, documents, announcements, menus, skips, refunds, held, guardian] = await Promise.all([
    db.rentInvoice.findMany({ where, orderBy: [{ period: 'desc' }, { id: 'desc' }] }),
    db.paymentProof.findMany({ where, orderBy: { id: 'desc' }, include: { receipt: true } }),
    db.complaint.findMany({ where, orderBy: { id: 'desc' } }),
    db.tenantRequest.findMany({ where, orderBy: { id: 'desc' } }),
    db.tenantDocument.findMany({ where, select: { id: true, kind: true, createdAt: true } }),
    db.announcement.findMany({ where: { propertyId: t.propertyId }, orderBy: { id: 'desc' }, take: 20 }),
    db.menu.findMany({ where: { propertyId: t.propertyId, date: { gte: today } }, orderBy: { date: 'asc' }, take: 28 }),
    db.mealSkip.findMany({ where: { ...where, date: { gte: today } } }),
    db.refund.findMany({ where }),
    depositHeld(db, t.id),
    t.guardianId ? db.user.findUnique({ where: { id: t.guardianId }, select: { name: true, email: true } }) : null,
  ]);
  const { room } = t.stay.bed;
  // WiFi is open once the tenant has paid rent and no rent bill is past its due date.
  // The password is not sent to the browser otherwise.
  const bills = invoices.filter((i) => i.ref === 'rent');
  const unlocked = !t.stay.endedAt && bills.some((i) => dueOf(i) <= 0) && bills.every((i) => dueOf(i) <= 0 || i.dueOn >= today);
  const { wifiName, wifiPassword } = room.property;
  res.json({
    wifi: wifiName && !t.stay.endedAt ? { name: wifiName, locked: !unlocked, ...(unlocked && { password: wifiPassword }) } : null,
    name: req.user.name, active: !t.stay.endedAt, consentAt: t.consentAt, guardian, guardianLogins: isEnabled('guardian'),
    stay: { property: room.property.name, city: room.property.city, room: room.number, bed: t.stay.bed.label, rent: Number(t.stay.rent), cycle: t.stay.cycle, deposit: Number(t.stay.deposit), depositHeld: held, since: t.stay.startsOn },
    pay: { upiId: room.property.upiId, payeeName: room.property.payeeName },
    due: totalDue(invoices),
    invoices, proofs: proofs.map(({ file, ...p }) => p),
    complaints: complaints.map(({ file, ...c }) => c),
    requests, documents, announcements, menus, skips, refunds,
  });
});

router.post('/proofs', tenant, files.upload.single('file'), async (req, res) => {
  const b = z.object({
    amount: z.coerce.number().positive('Enter the amount you paid').max(10000000),
    paidOn: z.string().date().refine((d) => d <= todayIST(), 'Payment date cannot be in the future'),
    utr: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{8,40}$/, 'UTR should be 8-40 letters or digits'),
    purpose: z.enum(['rent', 'deposit']).default('rent'),
  }).parse(req.body);
  const t = await me(req.user);
  const saved = await files.save(req.file);
  try {
    const p = await db.paymentProof.create({
      data: { organizationId: req.user.organizationId, propertyId: t.propertyId, tenantId: t.id, purpose: b.purpose, amount: b.amount, paidOn: new Date(b.paidOn), utr: b.utr, ...saved },
    });
    await notifyUsers(staffOf(req.user.organizationId, t.propertyId, ['owner', 'accountant']), 'New payment proof', `${req.user.name} submitted ₹${b.amount}`);
    res.status(201).json({ id: p.id, status: p.status });
  } catch (e) {
    await files.remove(saved.file);
    if (e.code === 'P2002') throw new ApiError(409, 'This UTR number was already submitted');
    throw e;
  }
});

router.post('/complaints', tenant, files.upload.single('file'), async (req, res) => {
  const b = z.object({
    category: z.string().trim().min(1, 'Pick a category').max(60),
    description: z.string().trim().min(3, 'Describe the problem').max(990),
  }).parse(req.body);
  const t = await me(req.user);
  const saved = req.file ? await files.save(req.file) : {};
  const c = await db.complaint.create({ data: { ...b, ...saved, organizationId: req.user.organizationId, propertyId: t.propertyId, tenantId: t.id } });
  await notifyUsers(staffOf(req.user.organizationId, t.propertyId, ['owner', 'manager', 'warden']), 'New complaint', `${b.category}: ${b.description}`);
  res.status(201).json({ id: c.id });
});

router.post('/complaints/:id/:action', tenant, async (req, res) => {
  const status = { close: 'closed', reopen: 'open' }[req.params.action];
  if (!status) throw new ApiError(404, 'Not found');
  const t = await me(req.user);
  const { count } = await db.complaint.updateMany({ where: { id: id(req.params.id), tenantId: t.id, status: 'resolved' }, data: { status } });
  if (!count) throw new ApiError(409, 'Only a resolved complaint can be closed or reopened');
  res.json({ ok: true });
});

router.post('/requests', tenant, async (req, res) => {
  const b = z.object({
    kind: z.enum(['Leave', 'Room change', 'Check-out', 'Data correction', 'Data deletion']),
    detail: z.string().trim().min(3, 'Add a few details').max(490),
  }).parse(req.body);
  const t = await me(req.user);
  await db.tenantRequest.create({ data: { ...b, organizationId: req.user.organizationId, propertyId: t.propertyId, tenantId: t.id } });
  await notifyUsers(staffOf(req.user.organizationId, t.propertyId, ['owner', 'manager', 'warden']), `${b.kind} request`, `${req.user.name}: ${b.detail}`);
  res.status(201).json({ ok: true });
});

router.post('/documents', tenant, files.upload.single('file'), async (req, res) => {
  const b = z.object({
    kind: z.enum(['Aadhaar', 'PAN', 'Passport', 'Driving licence', 'College or company ID']),
    consent: z.literal('yes', { error: 'Please agree to the document being stored' }),
  }).parse(req.body);
  const t = await me(req.user);
  const saved = await files.save(req.file, 'Attach your document');
  await db.$transaction([
    db.tenantDocument.create({ data: { ...saved, kind: b.kind, organizationId: req.user.organizationId, propertyId: t.propertyId, tenantId: t.id } }),
    db.tenant.update({ where: { id: t.id }, data: { consentAt: new Date() } }),
  ]);
  await audit(db, req.user, 'document.uploaded', b.kind);
  res.status(201).json({ ok: true });
});

router.post('/meals', tenant, async (req, res) => {
  const b = z.object({
    date: z.string().date().refine((d) => d >= todayIST(), 'That day has passed'),
    meal: z.enum(['Breakfast', 'Lunch', 'Snacks', 'Dinner']), skip: z.boolean(),
  }).parse(req.body);
  const t = await me(req.user);
  const key = { tenantId: t.id, date: new Date(b.date), meal: b.meal };
  if (b.skip) await db.mealSkip.createMany({ data: [key], skipDuplicates: true });
  else await db.mealSkip.deleteMany({ where: key });
  res.json({ ok: true });
});

router.get('/agreement', tenant, async (req, res) => {
  const t = await me(req.user);
  await require('../agreement')(res, t.stay.id);
});

// The tenant decides whether a parent or guardian can see their dues, and can withdraw it.
router.post('/guardian', tenant, async (req, res) => {
  if (!isEnabled('guardian')) throw new ApiError(403, 'Guardian logins are not available');
  const b = z.object({
    name: z.string().trim().min(2, 'Enter their name'), email: z.string().email('Enter a valid email').transform((s) => s.toLowerCase()),
    password: z.string().min(8, 'Password needs at least 8 characters'),
  }).parse(req.body);
  const t = await me(req.user);
  if (t.guardianId) throw new ApiError(409, 'Remove the current guardian first');
  if (await db.user.findUnique({ where: { email: b.email } })) throw new ApiError(409, 'This email already has an account');
  const passwordHash = await hash(b.password);
  await db.$transaction(async (x) => {
    const u = await x.user.create({ data: { name: b.name, email: b.email, passwordHash, role: 'guardian', organizationId: req.user.organizationId, mustChangePassword: true } });
    await x.tenant.update({ where: { id: t.id }, data: { guardianId: u.id } });
  });
  res.status(201).json({ ok: true });
});

router.delete('/guardian', tenant, async (req, res) => {
  const t = await me(req.user, { active: false });
  if (t.guardianId) {
    await db.$transaction([
      db.tenant.update({ where: { id: t.id }, data: { guardianId: null } }),
      db.user.delete({ where: { id: t.guardianId } }),
    ]);
  }
  res.json({ ok: true });
});

router.get('/ward', allow('guardian'), async (req, res) => {
  const t = await db.tenant.findFirst({
    where: { guardianId: req.user.id, organizationId: req.user.organizationId },
    include: { user: { select: { name: true } }, invoices: { orderBy: { period: 'desc' } }, allocations: { orderBy: { id: 'desc' }, take: 1, include: { bed: { include: { room: { include: { property: true } } } } } } },
  });
  if (!t) throw new ApiError(403, 'Access was withdrawn');
  const stay = t.allocations[0];
  res.json({
    name: t.user.name, property: stay?.bed.room.property.name, due: totalDue(t.invoices), invoices: t.invoices,
    announcements: stay ? await db.announcement.findMany({ where: { propertyId: stay.bed.room.propertyId }, orderBy: { id: 'desc' }, take: 20 }) : [],
  });
});

module.exports = router;
