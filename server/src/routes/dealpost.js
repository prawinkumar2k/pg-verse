const router = require('express').Router();
const { z } = require('zod');
const { db } = require('../db');
const { allow } = require('../auth');
const { ApiError, id, paise, tx } = require('../util');

const only = allow('dealpost_admin');
const stage = z.enum(['new', 'demo', 'quotation', 'negotiation', 'converted', 'lost']);
const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Pick a month');

// Client accounts, leads and subscription money only. Nothing here touches tenant records.
router.get('/overview', only, async (req, res) => {
  const [clients, leads, invoices, costs, tickets] = await Promise.all([
    db.organization.findMany({ orderBy: { id: 'asc' }, select: { id: true, name: true, status: true, plan: true, monthlyFee: true, paidUntil: true, _count: { select: { properties: true } } } }),
    db.lead.findMany({ orderBy: { id: 'desc' } }),
    db.platformInvoice.findMany({ orderBy: [{ period: 'desc' }, { id: 'desc' }] }),
    db.platformCost.findMany({ orderBy: { id: 'desc' } }),
    db.supportTicket.count({ where: { status: 'open' } }),
  ]);
  const months = {};
  const month = (p) => (months[p] ??= { period: p, collected: 0, costs: 0 });
  for (const i of invoices) if (i.status === 'paid') month(i.period).collected += paise(i.amount) / 100;
  for (const c of costs) month(c.period).costs += paise(c.amount) / 100;
  res.json({
    clients, leads, costs,
    invoices: invoices.map((i) => ({ ...i, client: clients.find((c) => c.id === i.organizationId)?.name })),
    statements: Object.values(months).sort((a, b) => b.period.localeCompare(a.period)),
    service: { status: 'up', uptimeHours: Math.floor(process.uptime() / 3600), openTickets: tickets },
  });
});

router.post('/leads', only, async (req, res) => {
  const data = z.object({
    name: z.string().trim().min(2, 'Enter the PG name'), city: z.string().trim().min(2, 'Enter the city'),
    phone: z.string().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit Indian mobile number'),
    beds: z.number().int().min(1),
  }).parse(req.body);
  res.status(201).json(await db.lead.create({ data }));
});

router.patch('/leads/:id', only, async (req, res) => {
  const data = z.object({ stage }).parse(req.body);
  res.json(await db.lead.update({ where: { id: id(req.params.id) }, data }));
});

router.patch('/clients/:id', only, async (req, res) => {
  const data = z.object({
    plan: z.enum(['Trial', 'Starter', 'Growth', 'Professional', 'Enterprise']),
    monthlyFee: z.coerce.number().min(0),
  }).parse(req.body);
  res.json(await db.organization.update({ where: { id: id(req.params.id) }, data, select: { id: true } }));
});

router.post('/invoices', only, async (req, res) => {
  const b = z.object({ organizationId: z.coerce.number().int(), period, amount: z.coerce.number().positive('Enter the amount') }).parse(req.body);
  try { res.status(201).json(await db.platformInvoice.create({ data: b })); }
  catch (e) {
    if (e.code === 'P2002') throw new ApiError(409, 'This client already has an invoice for that month');
    throw e;
  }
});

router.post('/invoices/:id/paid', only, async (req, res) => {
  const { reference } = z.object({ reference: z.string().trim().min(4, 'Enter the UTR or payment reference').max(100) }).parse(req.body);
  await tx(async (t) => {
    const invId = id(req.params.id);
    const { count } = await t.platformInvoice.updateMany({ where: { id: invId, status: 'due' }, data: { status: 'paid', reference, paidAt: new Date() } });
    if (!count) throw new ApiError(409, 'This invoice was not found or is already paid');
    const inv = await t.platformInvoice.findUnique({ where: { id: invId } });
    const [y, m] = inv.period.split('-').map(Number);
    const until = new Date(Date.UTC(y, m, 0));
    await t.organization.updateMany({
      where: { id: inv.organizationId, OR: [{ paidUntil: null }, { paidUntil: { lt: until } }] },
      data: { paidUntil: until },
    });
  });
  res.json({ ok: true });
});

router.post('/costs', only, async (req, res) => {
  const data = z.object({ period, label: z.string().trim().min(2, 'Say what the cost was').max(150), amount: z.coerce.number().positive('Enter the amount') }).parse(req.body);
  res.status(201).json(await db.platformCost.create({ data }));
});

module.exports = router;
