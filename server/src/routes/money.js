const router = require('express').Router();
const crypto = require('crypto');
const writeXlsx = require('write-excel-file/node').default;
const { z } = require('zod');
const { db } = require('../db');
const { allow } = require('../auth');
const { notifyUsers, staffOf } = require('../notify');
const { ApiError, audit, todayIST, id, paise, dueOf, scoped, propWhere, ownProperty, settleTenant, lockTenant, tx } = require('../util');

const money = allow('owner', 'accountant');

async function stayOf(user, tenantId) {
  const a = await db.allocation.findFirst({
    where: { tenantId, organizationId: user.organizationId, endedAt: null, bed: { room: { property: propWhere(user) } } },
    include: { bed: { include: { room: true } }, tenant: true },
  });
  if (!a) throw new ApiError(404, 'Active tenant not found');
  return { base: { organizationId: a.organizationId, propertyId: a.bed.room.propertyId, tenantId }, userId: a.tenant.userId };
}

// Money received by hand or seen in the bank. It waits for approval like any other proof.
router.post('/payments', allow('owner', 'accountant', 'manager', 'receptionist'), async (req, res) => {
  const b = z.object({
    tenantId: z.number().int(), amount: z.coerce.number().positive('Enter the amount'),
    purpose: z.enum(['rent', 'deposit']), mode: z.enum(['cash', 'bank']),
    reference: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{8,40}$/, 'Reference should be 8-40 letters or digits').optional(),
  }).refine((v) => v.mode === 'cash' || v.reference, { message: 'Enter the bank reference number' }).parse(req.body);
  const { base } = await stayOf(req.user, b.tenantId);
  try {
    const p = await db.paymentProof.create({
      data: {
        ...base, purpose: b.purpose, mode: b.mode, createdBy: req.user.id, amount: b.amount, paidOn: new Date(todayIST()),
        utr: b.mode === 'cash' ? `CASH${crypto.randomBytes(8).toString('hex').toUpperCase()}` : b.reference, file: '', mime: '',
      },
    });
    await audit(db, req.user, 'payment.recorded', `#${p.id} · ${b.mode} · ₹${b.amount}`);
    await notifyUsers(staffOf(base.organizationId, base.propertyId, ['owner', 'accountant']), 'Payment waiting for approval', `₹${b.amount} (${b.mode}, ${b.purpose})`);
    res.status(201).json({ id: p.id });
  } catch (e) {
    if (e.code === 'P2002') throw new ApiError(409, 'This reference number was already recorded');
    throw e;
  }
});

router.post('/charges', money, async (req, res) => {
  const b = z.object({
    tenantId: z.number().int(), amount: z.coerce.number().positive('Enter the amount'),
    description: z.string().trim().min(3, 'Say what the charge is for').max(150),
  }).parse(req.body);
  const { base, userId } = await stayOf(req.user, b.tenantId);
  const today = todayIST();
  await tx(async (t) => {
    await t.rentInvoice.create({ data: { ...base, period: today.slice(0, 7), ref: `charge:${crypto.randomUUID()}`, description: b.description, amount: b.amount, dueOn: new Date(today) } });
    await settleTenant(t, b.tenantId);
    await audit(t, req.user, 'charge.created', `${b.description} · ₹${b.amount}`);
  });
  await notifyUsers({ id: userId }, 'New charge', `${b.description}: ₹${b.amount}`);
  res.status(201).json({ ok: true });
});

// A posted invoice is never edited. Mistakes are corrected with a credit note.
router.post('/invoices/:id/credit', money, async (req, res) => {
  const b = z.object({ amount: z.coerce.number().positive('Enter the amount'), reason: z.string().trim().min(3, 'Give a reason').max(150) }).parse(req.body);
  const found = await db.rentInvoice.findFirst({ where: { id: id(req.params.id), ...scoped(req.user) } });
  if (!found) throw new ApiError(404, 'Invoice not found');
  await tx(async (t) => {
    await lockTenant(t, found.tenantId);
    const inv = await t.rentInvoice.findUnique({ where: { id: found.id } });
    if (paise(b.amount) > paise(dueOf(inv))) throw new ApiError(409, `Only ₹${dueOf(inv)} is unpaid on this invoice`);
    await t.creditNote.create({ data: { organizationId: inv.organizationId, invoiceId: inv.id, amount: b.amount, reason: b.reason, createdBy: req.user.id } });
    await t.rentInvoice.update({ where: { id: inv.id }, data: { credited: { increment: b.amount } } });
    await audit(t, req.user, 'invoice.credited', `#${inv.id} · ₹${b.amount} · ${b.reason}`);
  });
  res.status(201).json({ ok: true });
});

router.post('/electricity', money, async (req, res) => {
  const b = z.object({ roomId: z.number().int(), units: z.coerce.number().positive('Enter the units used') }).parse(req.body);
  const room = await db.room.findFirst({
    where: { id: b.roomId, organizationId: req.user.organizationId, property: propWhere(req.user) },
    include: { property: true, beds: { include: { allocations: { where: { endedAt: null } } } } },
  });
  if (!room) throw new ApiError(404, 'Room not found');
  if (!Number(room.property.unitPrice)) throw new ApiError(409, 'Set the price per unit in the property settings first');
  const tenants = room.beds.flatMap((x) => x.allocations.map((a) => a.tenantId)).sort((x, y) => x - y);
  if (!tenants.length) throw new ApiError(409, 'Nobody is staying in this room');
  const total = Math.round(b.units * paise(room.property.unitPrice));
  const share = Math.floor(total / tenants.length);
  const today = todayIST();
  try {
    await tx(async (t) => {
      await t.rentInvoice.createMany({
        data: tenants.map((tenantId, i) => ({
          organizationId: room.organizationId, propertyId: room.propertyId, tenantId, period: today.slice(0, 7), ref: `power:${room.id}`,
          description: `Electricity, room ${room.number} (${b.units} units ÷ ${tenants.length})`,
          amount: (share + (i < total - share * tenants.length ? 1 : 0)) / 100, dueOn: new Date(today),
        })),
      });
      for (const tenantId of tenants) await settleTenant(t, tenantId);
      await audit(t, req.user, 'electricity.billed', `Room ${room.number} · ${b.units} units`);
    });
  } catch (e) {
    if (e.code === 'P2002') throw new ApiError(409, `Electricity for room ${room.number} is already billed this month`);
    throw e;
  }
  res.status(201).json({ tenants: tenants.length, total: total / 100 });
});

router.get('/refunds', money, async (req, res) => {
  const rows = await db.refund.findMany({ where: scoped(req.user), orderBy: { id: 'desc' } });
  const tenants = await db.tenant.findMany({ where: { id: { in: rows.map((r) => r.tenantId) } }, include: { user: { select: { name: true } } } });
  res.json(rows.map((r) => ({ ...r, name: tenants.find((t) => t.id === r.tenantId)?.user.name })));
});

router.post('/refunds/:id/paid', money, async (req, res) => {
  const { reference } = z.object({ reference: z.string().trim().min(4, 'Enter the UTR or how it was paid').max(100) }).parse(req.body);
  const { count } = await db.refund.updateMany({
    where: { id: id(req.params.id), ...scoped(req.user), status: 'pending' },
    data: { status: 'paid', reference, paidAt: new Date() },
  });
  if (!count) throw new ApiError(409, 'This refund was not found or is already marked paid');
  await audit(db, req.user, 'refund.paid', `#${req.params.id} · ${reference}`);
  res.json({ ok: true });
});

async function report(user, period) {
  const [y, m] = period.split('-').map(Number);
  const range = { gte: new Date(Date.UTC(y, m - 1, 1)), lt: new Date(Date.UTC(y, m, 1)) };
  const w = scoped(user);
  const bedWhere = { organizationId: user.organizationId, room: { property: propWhere(user) } };
  const [income, expenses, salaries, invoices, deposits, beds, occupied] = await Promise.all([
    db.paymentProof.aggregate({ where: { ...w, status: 'approved', purpose: 'rent', paidOn: range }, _sum: { amount: true } }),
    db.expense.groupBy({ by: ['category'], where: { ...w, date: range }, _sum: { amount: true } }),
    db.payroll.aggregate({ where: { ...w, status: 'paid', date: range }, _sum: { salary: true, overtime: true } }),
    db.rentInvoice.findMany({ where: w, include: { tenant: { select: { phone: true, user: { select: { name: true } } } } } }),
    db.depositEntry.groupBy({ by: ['type'], where: w, _sum: { amount: true } }),
    db.bed.count({ where: bedWhere }),
    db.allocation.count({ where: { endedAt: null, bed: bedWhere } }),
  ]);
  const byCategory = expenses.map((e) => ({ category: e.category, amount: Number(e._sum.amount) }));
  const pay = (paise(salaries._sum.salary) + paise(salaries._sum.overtime)) / 100;
  if (pay) byCategory.push({ category: 'Payroll', amount: pay });
  const spent = byCategory.reduce((s, e) => s + paise(e.amount), 0) / 100;
  const dues = {};
  for (const i of invoices) {
    const d = paise(dueOf(i));
    if (d <= 0) continue;
    dues[i.tenantId] ??= { tenantId: i.tenantId, name: i.tenant.user.name, phone: i.tenant.phone, due: 0 };
    dues[i.tenantId].due += d / 100;
  }
  const collected = Number(income._sum.amount || 0);
  return {
    period, collected, spent, profit: (paise(collected) - paise(spent)) / 100, byCategory,
    dues: Object.values(dues).sort((a, b) => b.due - a.due),
    depositsHeld: deposits.reduce((s, r) => s + paise(r._sum.amount) * (r.type === 'received' ? 1 : -1), 0) / 100,
    beds, occupied,
  };
}

const periodOf = (req) => z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).default(todayIST().slice(0, 7)).parse(req.query.period);

router.get('/reports', money, async (req, res) => res.json(await report(req.user, periodOf(req))));

router.get('/reports.xlsx', money, async (req, res) => {
  const r = await report(req.user, periodOf(req));
  // Text cells are typed as String, so a name starting with "=" is never read as a formula.
  const cells = (rows) => rows.map((row) => row.map((v) => (typeof v === 'number' ? { value: v, type: Number } : { value: String(v ?? ''), type: String })));
  const summary = [['PGVERSE report', r.period], [], ['Rent collected', r.collected], ['Expenses', r.spent], ['Profit', r.profit], ['Deposits held (not income)', r.depositsHeld], ['Beds occupied', `${r.occupied} / ${r.beds}`], [], ['Expenses by category'], ...r.byCategory.map((e) => [e.category, e.amount])];
  const dues = [['Tenant', 'Mobile', 'Due (₹)'], ...r.dues.map((x) => [x.name, x.phone, x.due])];
  const file = await writeXlsx([
    { sheet: 'Summary', data: cells(summary), columns: [{ width: 28 }, { width: 18 }] },
    { sheet: 'Pending dues', data: cells(dues), columns: [{ width: 28 }, { width: 16 }, { width: 14 }] },
  ]).toBuffer();
  res.attachment(`pgverse-${r.period}.xlsx`);
  res.send(file);
});

router.post('/remind/:id', money, async (req, res) => {
  const tenantId = id(req.params.id);
  const invoices = await db.rentInvoice.findMany({ where: { ...scoped(req.user), tenantId }, include: { tenant: true } });
  const due = invoices.reduce((s, i) => s + paise(dueOf(i)), 0) / 100;
  if (!invoices.length || due <= 0) throw new ApiError(409, 'This tenant has nothing pending');
  const userId = invoices[0].tenant.userId;
  const title = 'Payment reminder';
  if (await db.notification.count({ where: { userId, title, createdAt: { gt: new Date(Date.now() - 6 * 3600000) } } })) throw new ApiError(429, 'A reminder was already sent in the last 6 hours');
  await notifyUsers({ id: userId }, title, `₹${due.toLocaleString('en-IN')} is pending for your PG stay. Open the app to pay and upload the screenshot.`, { email: true });
  res.json({ ok: true });
});

module.exports = router;
