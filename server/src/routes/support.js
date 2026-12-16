const router = require('express').Router();
const { z } = require('zod');
const { db } = require('../db');
const { allow } = require('../auth');
const { notifyUsers } = require('../notify');

const owner = allow('owner');

router.get('/', owner, async (req, res) => {
  const org = req.user.organization;
  const [tickets, invoices] = await Promise.all([
    db.supportTicket.findMany({ where: { organizationId: org.id }, orderBy: { id: 'desc' } }),
    db.platformInvoice.findMany({ where: { organizationId: org.id }, orderBy: { period: 'desc' } }),
  ]);
  res.json({ tickets, invoices, plan: org.plan, monthlyFee: org.monthlyFee, paidUntil: org.paidUntil });
});

router.post('/', owner, async (req, res) => {
  const b = z.object({ subject: z.string().trim().min(3, 'Enter a subject').max(150), body: z.string().trim().min(3, 'Describe the problem').max(990) }).parse(req.body);
  await db.supportTicket.create({ data: { ...b, organizationId: req.user.organizationId } });
  await notifyUsers({ role: { in: ['super_admin', 'support_admin'] } }, 'New support ticket', b.subject);
  res.status(201).json({ ok: true });
});

module.exports = router;
