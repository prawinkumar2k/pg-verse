const router = require('express').Router();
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

router.patch('/tickets/:id', staff, async (req, res) => {
  const b = z.object({ reply: z.string().trim().min(2, 'Write a reply').max(990), status: z.enum(['open', 'closed']) }).parse(req.body);
  const found = await db.supportTicket.findUnique({ where: { id: id(req.params.id) } });
  if (!found) throw new ApiError(404, 'Ticket not found');
  await db.supportTicket.update({ where: { id: found.id }, data: b });
  await notifyUsers({ organizationId: found.organizationId, role: 'owner' }, `Support replied: ${found.subject}`, b.reply);
  res.json({ ok: true });
});

module.exports = router;
