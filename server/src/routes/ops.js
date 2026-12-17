const router = require('express').Router();
const { hash } = require('@node-rs/argon2');
const { z } = require('zod');
const { db } = require('../db');
const { allow } = require('../auth');
const files = require('../files');
const { notifyUsers } = require('../notify');
const { ApiError, audit, id, scoped, propWhere, ownProperty, tx } = require('../util');
const stays = require('../stays');

const text = z.string().trim().min(1, 'This field is required').max(190);
const note = z.string().trim().max(490).default('');
const date = z.string().date('Pick a date').transform((d) => new Date(d));
const amount = z.coerce.number().min(0);
const one = (...v) => z.enum(v);
const phone = z.string().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit Indian mobile number');

// Simple property-scoped records. Each entry says who may read, who may write, and which fields exist.
const { enabledRoles, isEnabled } = require('../roles');
const M = ['owner', 'manager'];
const resources = {
  announcements: { model: 'announcement', read: [...M, 'warden', 'receptionist'], write: [...M, 'warden'], fields: { title: text, body: z.string().trim().min(1).max(990) } },
  maintenance: { model: 'maintenance', read: [...M, 'warden', 'maintenance', 'accountant'], write: [...M, 'warden', 'maintenance'], fields: { title: text, category: text, dueOn: date, vendor: note, cost: amount, status: one('scheduled', 'in_progress', 'done') } },
  utilities: { model: 'utility', read: [...M, 'warden', 'accountant', 'maintenance'], write: [...M, 'warden', 'maintenance'], fields: { kind: one('Water', 'Electricity', 'Wi-Fi', 'Generator'), title: text, date, amount, notes: note } },
  menus: { model: 'menu', read: [...M, 'warden', 'kitchen'], write: [...M, 'warden', 'kitchen'], fields: { date, meal: one('Breakfast', 'Lunch', 'Snacks', 'Dinner'), items: text } },
  laundry: { model: 'laundry', read: [...M, 'warden', 'housekeeping'], write: [...M, 'warden', 'housekeeping'], fields: { customer: text, items: z.coerce.number().int().min(1), charge: amount, status: one('received', 'washing', 'ready', 'delivered', 'lost') } },
  inventory: { model: 'inventory', read: [...M, 'warden', 'kitchen', 'housekeeping', 'accountant'], write: [...M, 'warden', 'kitchen', 'housekeeping'], fields: { name: text, unit: text, quantity: amount, minimum: amount, vendor: note } },
  amenities: { model: 'amenity', read: [...M, 'warden', 'receptionist'], write: M, fields: { name: text, price: amount, timings: note, status: one('available', 'unavailable') } },
  visitors: { model: 'visitor', read: [...M, 'guard', 'warden', 'receptionist'], write: [...M, 'warden', 'guard', 'receptionist'], fields: { name: text, phone, visiting: text, purpose: note, status: one('inside', 'left', 'denied') } },
  expenses: { model: 'expense', read: ['owner', 'accountant'], write: ['owner', 'accountant'], fields: { category: text, date, amount, vendor: note, notes: note } },
  attendance: { model: 'attendance', read: [...M, 'warden'], write: [...M, 'warden'], fields: { staff: text, date, shift: one('Morning', 'Evening', 'Night', 'Full day'), status: one('present', 'absent', 'leave', 'half_day') } },
  payroll: { model: 'payroll', read: ['owner', 'accountant'], write: ['owner', 'accountant'], fields: { staff: text, date, salary: amount, advance: amount, overtime: amount, status: one('unpaid', 'paid') } },
};

for (const [name, r] of Object.entries(resources)) {
  const schema = z.object(r.fields);
  const delegate = () => db[r.model];
  router.get(`/${name}`, allow(...r.read), async (req, res) => {
    res.json(await delegate().findMany({ where: scoped(req.user), orderBy: { id: 'desc' }, take: 300 }));
  });
  router.post(`/${name}`, allow(...r.write), async (req, res) => {
    const propertyId = id(req.body.propertyId);
    await ownProperty(req.user, propertyId);
    const data = schema.parse(req.body);
    const row = await delegate().create({ data: { ...data, organizationId: req.user.organizationId, propertyId } });
    if (name === 'announcements') {
      await notifyUsers({ tenant: { allocations: { some: { endedAt: null, bed: { room: { propertyId } } } } } }, data.title, data.body);
    }
    res.status(201).json(row);
  });
  router.patch(`/${name}/:id`, allow(...r.write), async (req, res) => {
    const row = await delegate().findFirst({ where: { id: id(req.params.id), ...scoped(req.user) } });
    if (!row) throw new ApiError(404, 'Record not found');
    // Parse only what was sent, so defaults do not overwrite existing values.
    const shape = Object.fromEntries(Object.keys(r.fields).filter((k) => k in req.body).map((k) => [k, r.fields[k]]));
    res.json(await delegate().update({ where: { id: row.id }, data: z.object(shape).parse(req.body) }));
  });
  router.delete(`/${name}/:id`, allow(...r.write.filter((x) => M.includes(x) || x === 'accountant')), async (req, res) => {
    const { count } = await delegate().deleteMany({ where: { id: id(req.params.id), ...scoped(req.user) } });
    if (!count) throw new ApiError(404, 'Record not found');
    await audit(db, req.user, `${name}.deleted`, `#${req.params.id}`);
    res.json({ ok: true });
  });
}

router.get('/properties', allow(...M, 'accountant', 'warden', 'receptionist', 'guard', 'kitchen', 'housekeeping', 'maintenance'), async (req, res) => {
  res.json(await db.property.findMany({ where: propWhere(req.user), orderBy: { id: 'asc' }, select: { id: true, name: true } }));
});

router.get('/meal-count', allow(...M, 'warden', 'kitchen'), async (req, res) => {
  const day = date.parse(req.query.date);
  const props = await db.property.findMany({ where: propWhere(req.user) });
  res.json(await Promise.all(props.map(async (p) => {
    const inPg = { allocations: { some: { endedAt: null, bed: { room: { propertyId: p.id } } } } };
    const tenants = await db.tenant.findMany({ where: inPg, select: { id: true } });
    const skips = await db.mealSkip.groupBy({ by: ['meal'], where: { date: day, tenantId: { in: tenants.map((t) => t.id) } }, _count: true });
    const n = (meal) => tenants.length - (skips.find((s) => s.meal === meal)?._count || 0);
    return { property: p.name, Breakfast: n('Breakfast'), Lunch: n('Lunch'), Snacks: n('Snacks'), Dinner: n('Dinner') };
  })));
});

// Complaints. Housekeeping and maintenance staff see only what is assigned to them.
const complaintStaff = allow(...M, 'warden', 'housekeeping', 'maintenance');
const complaintWhere = (u) => ({ ...scoped(u), ...(['housekeeping', 'maintenance'].includes(u.role) && { assignedTo: u.id }) });

router.get('/complaints', complaintStaff, async (req, res) => {
  const rows = await db.complaint.findMany({ where: complaintWhere(req.user), orderBy: { id: 'desc' }, take: 300 });
  const [tenants, assignees] = await Promise.all([
    db.tenant.findMany({ where: { id: { in: rows.map((r) => r.tenantId) } }, include: { user: { select: { name: true } } } }),
    db.user.findMany({ where: { organizationId: req.user.organizationId, role: { in: ['manager', 'warden', 'housekeeping', 'maintenance'] }, active: true }, select: { id: true, name: true, role: true, properties: true } }),
  ]);
  res.json({
    items: rows.map(({ file, ...c }) => ({ ...c, hasFile: !!file, tenant: tenants.find((t) => t.id === c.tenantId)?.user.name })),
    assignees,
  });
});

async function findComplaint(req) {
  const c = await db.complaint.findFirst({ where: { id: id(req.params.id), ...complaintWhere(req.user) } });
  if (!c) throw new ApiError(404, 'Complaint not found');
  return c;
}
router.get('/complaints/:id/file', complaintStaff, async (req, res) => files.send(res, await findComplaint(req)));
router.patch('/complaints/:id', complaintStaff, async (req, res) => {
  const b = z.object({
    status: one('open', 'assigned', 'in_progress', 'resolved').optional(),
    priority: one('low', 'normal', 'high', 'urgent').optional(),
    assignedTo: z.number().int().nullable().optional(),
    resolution: z.string().trim().max(490).optional(),
  }).parse(req.body);
  const c = await findComplaint(req);
  if (b.assignedTo !== undefined) {
    if (['housekeeping', 'maintenance'].includes(req.user.role)) throw new ApiError(403, 'Only a manager or warden can assign complaints');
    if (b.assignedTo !== null) {
      const who = await db.user.findFirst({ where: { id: b.assignedTo, organizationId: req.user.organizationId, active: true, properties: { some: { propertyId: c.propertyId } } } });
      if (!who) throw new ApiError(400, 'That person is not assigned to this property');
      b.status ??= 'assigned';
      await notifyUsers({ id: who.id }, 'Complaint assigned to you', c.description);
    }
  }
  await db.complaint.update({ where: { id: c.id }, data: b });
  if (b.status === 'resolved') {
    await notifyUsers({ tenant: { id: c.tenantId } }, 'Complaint resolved', `${c.category}: please confirm it is fixed, or reopen it.`);
  }
  res.json({ ok: true });
});

// Tenant requests: leave, room change, check-out, data correction, data deletion.
const requestStaff = allow(...M, 'warden');
router.get('/requests', requestStaff, async (req, res) => {
  const rows = await db.tenantRequest.findMany({ where: scoped(req.user), orderBy: { id: 'desc' }, take: 300 });
  const tenants = await db.tenant.findMany({ where: { id: { in: rows.map((r) => r.tenantId) } }, include: { user: { select: { name: true } } } });
  res.json(rows.map((r) => ({ ...r, tenant: tenants.find((t) => t.id === r.tenantId)?.user.name })));
});
router.patch('/requests/:id', requestStaff, async (req, res) => {
  const { status, bedId } = z.object({ status: one('approved', 'rejected'), bedId: z.number().int().optional() }).parse(req.body);
  const r = await db.tenantRequest.findFirst({ where: { id: id(req.params.id), ...scoped(req.user), status: 'pending' } });
  if (!r) throw new ApiError(409, 'This request was not found or is already answered');
  const moving = status === 'approved' && r.kind === 'Room change';
  if (moving && !M.includes(req.user.role)) throw new ApiError(403, 'Only the owner or manager can approve a room change');
  if (moving && !bedId) throw new ApiError(400, 'Pick the bed to move them to');
  await tx(async (t) => {
    const { count } = await t.tenantRequest.updateMany({ where: { id: r.id, status: 'pending' }, data: { status } });
    if (!count) throw new ApiError(409, 'This request is already answered');
    if (moving) await stays.transfer(t, req.user, r.tenantId, bedId);
  }).catch(stays.conflict);
  await notifyUsers({ tenant: { id: r.tenantId } }, `Request ${status}`, `Your ${r.kind.toLowerCase()} request was ${status}.`);
  res.json({ ok: true });
});

// Enquiries and online bookings.
const desk = allow(...M, 'warden', 'receptionist');
router.get('/enquiries', desk, async (req, res) => {
  const [enquiries, bookings] = await Promise.all([
    db.enquiry.findMany({ where: scoped(req.user), orderBy: { id: 'desc' }, take: 200 }),
    db.booking.findMany({ where: scoped(req.user), orderBy: { id: 'desc' }, take: 200, include: { bed: { include: { room: true } } } }),
  ]);
  res.json({ enquiries, bookings });
});
router.patch('/enquiries/:id', desk, async (req, res) => {
  const { status } = z.object({ status: one('new', 'contacted', 'visit', 'waitlist', 'closed') }).parse(req.body);
  const { count } = await db.enquiry.updateMany({ where: { id: id(req.params.id), ...scoped(req.user) }, data: { status } });
  if (!count) throw new ApiError(404, 'Enquiry not found');
  res.json({ ok: true });
});
router.post('/bookings/:id/accept', desk, async (req, res) => {
  const found = await db.booking.findFirst({ where: { id: id(req.params.id), ...scoped(req.user) } });
  if (!found) throw new ApiError(404, 'Booking not found');
  try {
    await db.$transaction(async (t) => {
      await t.$queryRaw`SELECT id FROM Bed WHERE id = ${found.bedId} FOR UPDATE`;
      if (await t.allocation.count({ where: { bedId: found.bedId, endedAt: null } })) throw new ApiError(409, 'Someone is already staying on this bed');
      await t.booking.updateMany({ where: { bedId: found.bedId, status: 'held', expiresAt: { lte: new Date() } }, data: { status: 'expired' } });
      if (await t.booking.count({ where: { bedId: found.bedId, status: 'held' } })) throw new ApiError(409, 'This bed is already held for someone else');
      const { count } = await t.booking.updateMany({ where: { id: found.id, status: 'requested', expiresAt: { gt: new Date() } }, data: { status: 'held', expiresAt: new Date(Date.now() + 24 * 3600000) } });
      if (!count) throw new ApiError(409, 'This request is no longer waiting');
    }, { isolationLevel: 'ReadCommitted' });
  } catch (e) {
    if (e.code === 'P2002' || e.code === 'P2034') throw new ApiError(409, 'This bed is already held for someone else');
    throw e;
  }
  res.json({ ok: true });
});
router.post('/bookings/:id/cancel', desk, async (req, res) => {
  const { count } = await db.booking.updateMany({ where: { id: id(req.params.id), ...scoped(req.user), status: { in: ['requested', 'held'] } }, data: { status: 'cancelled' } });
  if (!count) throw new ApiError(409, 'This booking is already closed');
  res.json({ ok: true });
});

// KYC documents. Every view is recorded in the audit log.
const kyc = allow(...M, 'warden', 'receptionist');
router.get('/tenants/:id/documents', kyc, async (req, res) => {
  res.json(await db.tenantDocument.findMany({ where: { tenantId: id(req.params.id), ...scoped(req.user) }, select: { id: true, kind: true, mime: true, createdAt: true } }));
});
router.get('/documents/:id/file', kyc, async (req, res) => {
  const d = await db.tenantDocument.findFirst({ where: { id: id(req.params.id), ...scoped(req.user) } });
  if (!d) throw new ApiError(404, 'Document not found');
  await audit(db, req.user, 'document.viewed', `#${d.id} · ${d.kind}`);
  await files.send(res, d);
});
// Which tenants still have no ID proof, for the owner's reminder list.
const openStays = (u, tenantId) => ({ organizationId: u.organizationId, endedAt: null, ...(tenantId && { tenantId }), bed: { room: { property: propWhere(u) } } });

// Staff add an ID proof the tenant handed over in person. The tenant's consent is confirmed by the staff member and recorded.
router.post('/tenants/:id/documents', kyc, files.upload.single('file'), async (req, res) => {
  const b = z.object({
    kind: z.enum(['Aadhaar', 'PAN', 'Passport', 'Driving licence', 'College or company ID']),
    consent: z.literal('yes', { error: 'Confirm that the tenant agreed to this document being stored' }),
  }).parse(req.body);
  const a = await db.allocation.findFirst({ where: openStays(req.user, id(req.params.id)), include: { bed: { include: { room: true } } } });
  if (!a) throw new ApiError(404, 'Active tenant not found');
  const saved = await files.save(req.file, 'Attach the document');
  await db.$transaction([
    db.tenantDocument.create({ data: { ...saved, kind: b.kind, organizationId: req.user.organizationId, propertyId: a.bed.room.propertyId, tenantId: a.tenantId } }),
    db.tenant.update({ where: { id: a.tenantId }, data: { consentAt: new Date() } }),
  ]);
  await audit(db, req.user, 'document.added_by_staff', `${b.kind} · tenant #${a.tenantId}`);
  res.status(201).json({ ok: true });
});

// Ask one tenant, or everyone who has not uploaded an ID proof yet, to upload it.
router.post('/documents/remind', kyc, async (req, res) => {
  const { tenantId } = z.object({ tenantId: z.number().int().optional() }).parse(req.body);
  const stays = await db.allocation.findMany({ where: openStays(req.user, tenantId), select: { tenantId: true, tenant: { select: { userId: true } } } });
  const have = new Set((await db.tenantDocument.findMany({ where: { tenantId: { in: stays.map((s) => s.tenantId) } }, select: { tenantId: true }, distinct: ['tenantId'] })).map((d) => d.tenantId));
  const todo = stays.filter((s) => !have.has(s.tenantId));
  if (tenantId && !stays.length) throw new ApiError(404, 'Active tenant not found');
  if (todo.length) await notifyUsers({ id: { in: todo.map((s) => s.tenant.userId) } }, 'Upload your ID proof', 'Your PG needs your Aadhaar or another ID proof. Open My documents to upload it.');
  await audit(db, req.user, 'document.reminder', `${todo.length} tenant(s)`);
  res.json({ reminded: todo.length });
});

router.delete('/documents/:id', allow(...M), async (req, res) => {
  const d = await db.tenantDocument.findFirst({ where: { id: id(req.params.id), ...scoped(req.user) } });
  if (!d) throw new ApiError(404, 'Document not found');
  await db.tenantDocument.delete({ where: { id: d.id } });
  await files.remove(d.file);
  await audit(db, req.user, 'document.deleted', `#${d.id} · ${d.kind}`);
  res.json({ ok: true });
});

router.get('/tenants/:id/agreement', allow(...M, 'warden', 'receptionist'), async (req, res) => {
  const a = await db.allocation.findFirst({
    where: { tenantId: id(req.params.id), organizationId: req.user.organizationId, endedAt: null, bed: { room: { property: propWhere(req.user) } } },
  });
  if (!a) throw new ApiError(404, 'Active tenant not found');
  await require('../agreement')(res, a.id);
});

// Staff logins. Only the owner creates them and decides which properties they see.
const owner = allow('owner');
const staffRole = one('manager', 'accountant', 'warden', 'receptionist', 'guard', 'kitchen', 'housekeeping', 'maintenance').refine(isEnabled, 'Only warden logins can be created');
const propertyList = z.array(z.number().int()).min(1, 'Pick at least one property');
async function checkProps(user, ids) {
  const n = await db.property.count({ where: { organizationId: user.organizationId, id: { in: ids } } });
  if (n !== new Set(ids).size) throw new ApiError(404, 'Property not found');
}
router.get('/staff', owner, async (req, res) => {
  res.json(await db.user.findMany({
    where: { organizationId: req.user.organizationId, role: { notIn: ['owner', 'tenant', 'guardian'], in: enabledRoles() } },
    orderBy: { id: 'desc' },
    select: { id: true, name: true, email: true, role: true, active: true, properties: { select: { propertyId: true } } },
  }));
});
router.post('/staff', owner, async (req, res) => {
  const b = z.object({
    name: z.string().trim().min(2, 'Enter their name'), email: z.string().email('Enter a valid email').transform((s) => s.toLowerCase()),
    password: z.string().min(8, 'Password needs at least 8 characters'), role: staffRole, propertyIds: propertyList,
  }).parse(req.body);
  await checkProps(req.user, b.propertyIds);
  if (await db.user.findUnique({ where: { email: b.email } })) throw new ApiError(409, 'This email already has an account');
  const u = await db.user.create({ data: {
    name: b.name, email: b.email, role: b.role, organizationId: req.user.organizationId, mustChangePassword: true,
    passwordHash: await hash(b.password), properties: { create: [...new Set(b.propertyIds)].map((propertyId) => ({ propertyId })) },
  } });
  await audit(db, req.user, 'staff.created', `${b.name} · ${b.role}`);
  res.status(201).json({ id: u.id });
});
router.post('/staff/:id/password', owner, async (req, res) => {
  const { password, resetTwoStep } = z.object({ password: z.string().min(8, 'Password needs at least 8 characters'), resetTwoStep: z.boolean().default(false) }).parse(req.body);
  const u = await db.user.findFirst({ where: { id: id(req.params.id), organizationId: req.user.organizationId, role: { notIn: ['owner', 'tenant', 'guardian'] } } });
  if (!u) throw new ApiError(404, 'Staff member not found');
  await db.$transaction([
    db.user.update({ where: { id: u.id }, data: { passwordHash: await hash(password), mustChangePassword: true, tokenVersion: { increment: 1 }, failedLogins: 0, lockedUntil: null, ...(resetTwoStep && { mfaEnabled: false, mfaSecret: null, recoveryCodes: null }) } }),
    db.loginSession.deleteMany({ where: { userId: u.id } }),
    db.pushSubscription.deleteMany({ where: { userId: u.id } }),
  ]);
  await audit(db, req.user, resetTwoStep ? 'staff.password_and_2fa_reset' : 'staff.password_reset', u.name);
  res.json({ ok: true });
});
router.patch('/staff/:id', owner, async (req, res) => {
  const b = z.object({ active: z.boolean().optional(), role: staffRole.optional(), propertyIds: propertyList.optional() }).parse(req.body);
  const u = await db.user.findFirst({ where: { id: id(req.params.id), organizationId: req.user.organizationId, role: { notIn: ['owner', 'tenant', 'guardian'] } } });
  if (!u) throw new ApiError(404, 'Staff member not found');
  if (b.propertyIds) await checkProps(req.user, b.propertyIds);
  await db.$transaction([
    db.user.update({ where: { id: u.id }, data: { active: b.active, role: b.role, tokenVersion: { increment: 1 } } }),
    db.loginSession.deleteMany({ where: { userId: u.id } }),
    ...(b.propertyIds ? [
      db.memberProperty.deleteMany({ where: { userId: u.id } }),
      db.memberProperty.createMany({ data: [...new Set(b.propertyIds)].map((propertyId) => ({ userId: u.id, propertyId })) }),
    ] : []),
  ]);
  await audit(db, req.user, 'staff.updated', u.name);
  res.json({ ok: true });
});

module.exports = router;
