const router = require('express').Router();
const { hash } = require('@node-rs/argon2');
const { z } = require('zod');
const { db } = require('../db');
const { allow } = require('../auth');
const { notifyUsers } = require('../notify');
const { audit, id, ApiError } = require('../util');

const staff = allow('super_admin', 'support_admin');

router.get('/overview', staff, async (req, res) => {
  const [orgs, properties, beds, occupied, logs, tickets] = await Promise.all([
    db.organization.findMany({ orderBy: { id: 'asc' }, include: { _count: { select: { properties: true } } } }),
    db.property.count(), db.bed.count(), db.allocation.count({ where: { endedAt: null } }),
    req.user.role === 'super_admin' ? db.auditLog.findMany({ orderBy: { id: 'desc' }, take: 50 }) : [],
    db.supportTicket.findMany({ orderBy: { id: 'desc' }, take: 100 }),
  ]);
  res.json({ orgs, properties, beds, occupied, logs, tickets: tickets.map((t) => ({ ...t, org: orgs.find((o) => o.id === t.organizationId)?.name })) });
});

router.post('/orgs/:id/status', allow('super_admin'), async (req, res) => {
  const { status } = z.object({ status: z.enum(['active', 'suspended']) }).parse(req.body);
  const org = await db.organization.update({ where: { id: id(req.params.id) }, data: { status } });
  await audit(db, req.user, `owner.${status}`, org.name);
  res.json(org);
});

// An owner who is locked out gets a temporary password from the platform admin.
router.post('/orgs/:id/password', allow('super_admin'), async (req, res) => {
  const b = z.object({ email: z.string().email('Enter the owner login email').transform((s) => s.toLowerCase()), password: z.string().min(8, 'Password needs at least 8 characters'), resetTwoStep: z.boolean().default(false) }).parse(req.body);
  const u = await db.user.findFirst({ where: { email: b.email, organizationId: id(req.params.id), role: 'owner' } });
  if (!u) throw new ApiError(404, 'That email is not an owner login of this business');
  await db.$transaction([
    db.user.update({ where: { id: u.id }, data: { passwordHash: await hash(b.password), mustChangePassword: true, tokenVersion: { increment: 1 }, failedLogins: 0, lockedUntil: null, ...(b.resetTwoStep && { mfaEnabled: false, mfaSecret: null, recoveryCodes: null }) } }),
    db.loginSession.deleteMany({ where: { userId: u.id } }),
    db.pushSubscription.deleteMany({ where: { userId: u.id } }),
  ]);
  await audit(db, req.user, b.resetTwoStep ? 'owner.password_and_2fa_reset' : 'owner.password_reset', u.email);
  res.json({ ok: true });
});

router.patch('/tickets/:id', staff, async (req, res) => {
  const b = z.object({ reply: z.string().trim().min(2, 'Write a reply').max(990), status: z.enum(['open', 'closed']) }).parse(req.body);
  const found = await db.supportTicket.findUnique({ where: { id: id(req.params.id) } });
  if (!found) throw new ApiError(404, 'Ticket not found');
  await db.supportTicket.update({ where: { id: found.id }, data: b });
  await notifyUsers({ organizationId: found.organizationId, role: 'owner' }, `Support replied: ${found.subject}`, b.reply);
  res.json({ ok: true });
});

module.exports = router;
