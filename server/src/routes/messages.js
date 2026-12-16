// One conversation per tenant, shared with the owner, manager and warden of their PG.
const router = require('express').Router();
const { z } = require('zod');
const { db } = require('../db');
const { allow } = require('../auth');
const { notifyUsers, staffOf } = require('../notify');
const { ApiError, id, scoped, propWhere } = require('../util');

const STAFF = ['owner', 'manager', 'warden'];
const staff = allow(...STAFF);
const tenant = allow('tenant');
const input = z.object({ body: z.string().trim().min(1, 'Write a message').max(2000) });

async function stayOf(where) {
  const a = await db.allocation.findFirst({
    where: { endedAt: null, ...where },
    include: { bed: { include: { room: true } }, tenant: true },
  });
  if (!a) throw new ApiError(404, 'Active tenant not found');
  return { organizationId: a.organizationId, propertyId: a.bed.room.propertyId, tenantId: a.tenantId, userId: a.tenant.userId };
}
const staffStay = (req) => stayOf({
  tenantId: id(req.params.tenantId), organizationId: req.user.organizationId,
  bed: { room: { property: propWhere(req.user) } },
});

router.get('/mine', tenant, async (req, res) => {
  const where = { organizationId: req.user.organizationId, tenantId: req.user.tenant?.id ?? (await db.tenant.findUnique({ where: { userId: req.user.id } }))?.id ?? -1 };
  await db.message.updateMany({ where: { ...where, readAt: null, senderRole: { not: 'tenant' } }, data: { readAt: new Date() } });
  res.json(await db.message.findMany({ where, orderBy: { id: 'asc' } }));
});

router.post('/mine', tenant, async (req, res) => {
  const { body } = input.parse(req.body);
  const { userId, ...base } = await stayOf({ organizationId: req.user.organizationId, tenant: { userId: req.user.id } });
  const m = await db.message.create({ data: { ...base, body, senderId: req.user.id, senderName: req.user.name, senderRole: 'tenant' } });
  await notifyUsers(staffOf(base.organizationId, base.propertyId, STAFF), `Message from ${req.user.name}`, body.slice(0, 180));
  res.status(201).json(m);
});

router.get('/threads', staff, async (req, res) => {
  const u = req.user;
  const stays = await db.allocation.findMany({
    where: { organizationId: u.organizationId, endedAt: null, bed: { room: { property: propWhere(u) } } },
    include: { bed: { include: { room: { include: { property: true } } } }, tenant: { include: { user: { select: { name: true } } } } },
  });
  const where = { ...scoped(u), tenantId: { in: stays.map((s) => s.tenantId) } };
  const [last, unread] = await Promise.all([
    db.message.groupBy({ by: ['tenantId'], where, _max: { id: true } }),
    db.message.groupBy({ by: ['tenantId'], where: { ...where, readAt: null, senderRole: 'tenant' }, _count: true }),
  ]);
  const msgs = await db.message.findMany({ where: { id: { in: last.map((l) => l._max.id) } } });
  res.json(stays.map((s) => {
    const m = msgs.find((x) => x.tenantId === s.tenantId);
    return {
      tenantId: s.tenantId, name: s.tenant.user.name, place: `${s.bed.room.property.name} · ${s.bed.room.number}${s.bed.label}`,
      last: m ? { body: m.body, at: m.createdAt, id: m.id } : null,
      unread: unread.find((x) => x.tenantId === s.tenantId)?._count || 0,
    };
  }).sort((a, b) => (b.last?.id || 0) - (a.last?.id || 0)));
});

router.get('/threads/:tenantId', staff, async (req, res) => {
  const s = await staffStay(req);
  const where = { ...scoped(req.user), tenantId: s.tenantId };
  await db.message.updateMany({ where: { ...where, readAt: null, senderRole: 'tenant' }, data: { readAt: new Date() } });
  res.json(await db.message.findMany({ where, orderBy: { id: 'asc' } }));
});

router.post('/threads/:tenantId', staff, async (req, res) => {
  const { body } = input.parse(req.body);
  const { userId, ...base } = await staffStay(req);
  const m = await db.message.create({ data: { ...base, body, senderId: req.user.id, senderName: req.user.name, senderRole: req.user.role } });
  await notifyUsers({ id: userId }, `Message from ${req.user.name}`, body.slice(0, 180));
  res.status(201).json(m);
});

module.exports = router;
