const router = require('express').Router();
const { hash } = require('@node-rs/argon2');
const { z } = require('zod');
const { db } = require('../db');
const { allow } = require('../auth');
const { notifyUsers } = require('../notify');
const { newProperty, createProperty } = require('../properties');
const { audit, id, ApiError } = require('../util');

// Super Admin and Admin (Deal Post) both onboard PGs. Only counts are shown, never tenant records.
const platform = allow('super_admin', 'dealpost_admin');
const plan = z.enum(['Trial', 'Starter', 'Growth', 'Professional', 'Enterprise']);

router.get('/pgs', platform, async (req, res) => {
  const [orgs, owners, props, beds, taken] = await Promise.all([
    db.organization.findMany({ orderBy: { id: 'desc' } }),
    db.user.findMany({ where: { role: 'owner' }, select: { organizationId: true, name: true, email: true, mustChangePassword: true, active: true }, orderBy: { id: 'asc' } }),
    db.property.findMany({ select: { id: true, organizationId: true, name: true, city: true, category: true }, orderBy: { id: 'asc' } }),
    db.bed.groupBy({ by: ['organizationId'], _count: { _all: true } }),
    db.allocation.groupBy({ by: ['organizationId'], where: { endedAt: null }, _count: { _all: true } }),
  ]);
  const bedsOf = Object.fromEntries(beds.map((b) => [b.organizationId, b._count._all]));
  const takenOf = Object.fromEntries(taken.map((b) => [b.organizationId, b._count._all]));
  res.json({
    pgs: orgs.map((o) => ({
      id: o.id, name: o.name, status: o.status, plan: o.plan, monthlyFee: Number(o.monthlyFee), paidUntil: o.paidUntil, createdAt: o.createdAt,
      owner: owners.find((u) => u.organizationId === o.id) || null,
      properties: props.filter((p) => p.organizationId === o.id),
      beds: bedsOf[o.id] || 0, occupied: takenOf[o.id] || 0,
    })),
  });
});

// A new PG business: its owner login and the first property with rooms and beds, in one go.
router.post('/pgs', platform, async (req, res) => {
  const b = z.object({
    business: z.string().trim().min(2, 'Enter the business name'),
    ownerName: z.string().trim().min(2, 'Enter the owner name'),
    ownerEmail: z.string().email('Enter the owner email').transform((s) => s.toLowerCase()),
    password: z.string().min(8, 'Temporary password needs at least 8 characters'),
    plan: plan.default('Trial'), monthlyFee: z.coerce.number().min(0).default(0),
    property: newProperty,
  }).parse(req.body);
  if (await db.user.findUnique({ where: { email: b.ownerEmail } })) throw new ApiError(409, 'That email already has a login');
  const passwordHash = await hash(b.password);
  const org = await db.$transaction(async (t) => {
    const o = await t.organization.create({ data: { name: b.business, status: 'active', plan: b.plan, monthlyFee: b.monthlyFee } });
    await t.user.create({ data: { email: b.ownerEmail, name: b.ownerName, role: 'owner', organizationId: o.id, passwordHash, mustChangePassword: true } });
    await createProperty(t, o.id, b.property, req.user);
    await audit(t, req.user, 'pg.created', `${b.business} · ${b.ownerEmail}`);
    return o;
  }, { timeout: 30000 });
  res.status(201).json({ id: org.id });
});

// Another branch for a PG business that is already on the platform.
router.post('/pgs/:id/properties', platform, async (req, res) => {
  const b = newProperty.parse(req.body);
  const org = await db.organization.findUnique({ where: { id: id(req.params.id) } });
  if (!org) throw new ApiError(404, 'PG business not found');
  const p = await db.$transaction((t) => createProperty(t, org.id, b, req.user), { timeout: 30000 });
  res.status(201).json({ id: p.id });
});

router.patch('/pgs/:id', platform, async (req, res) => {
  const data = z.object({ plan, monthlyFee: z.coerce.number().min(0) }).partial().parse(req.body);
  const org = await db.organization.update({ where: { id: id(req.params.id) }, data });
  await audit(db, req.user, 'pg.plan_changed', `${org.name} · ${org.plan} · ₹${org.monthlyFee}`);
  res.json({ ok: true });
});

// A notice to every active PG owner, as an app notification.
router.post('/broadcast', platform, async (req, res) => {
  const b = z.object({ title: z.string().trim().min(3, 'Add a title').max(100), body: z.string().trim().min(3, 'Write the message').max(450) }).parse(req.body);
  const owners = await db.user.findMany({ where: { role: 'owner', active: true, organization: { status: 'active' } }, select: { id: true } });
  if (owners.length) await notifyUsers({ id: { in: owners.map((o) => o.id) } }, b.title, b.body);
  await audit(db, req.user, 'platform.broadcast', b.title);
  res.json({ sent: owners.length });
});

module.exports = router;
