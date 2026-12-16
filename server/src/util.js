const { z } = require('zod');
const { db } = require('./db');

class ApiError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
const audit = (client, user, action, detail) =>
  client.auditLog.create({ data: { organizationId: user.organizationId, userId: user.id, action, detail: String(detail).slice(0, 190) } });

// Today's date in India, as YYYY-MM-DD
const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

const id = (v) => z.coerce.number().int().positive().parse(v);
const paise = (v) => Math.round(Number(v || 0) * 100);
const dueOf = (i) => (paise(i.amount) - paise(i.paid) - paise(i.credited)) / 100;
const totalDue = (invoices) => invoices.reduce((s, i) => s + paise(dueOf(i)), 0) / 100;

// Owner sees the whole organization. Every other staff role sees only assigned properties.
const propIds = (u) => (u.role === 'owner' ? undefined : { in: u.properties.map((p) => p.propertyId) });
const scoped = (u) => ({ organizationId: u.organizationId, propertyId: propIds(u) });
const propWhere = (u) => ({ organizationId: u.organizationId, id: propIds(u) });

async function ownProperty(u, propertyId) {
  const p = await db.property.findFirst({ where: { AND: [propWhere(u), { id: propertyId }] } });
  if (!p) throw new ApiError(404, 'Property not found');
  return p;
}

const lockTenant = (tx, tenantId) => tx.$queryRaw`SELECT id FROM Tenant WHERE id = ${tenantId} FOR UPDATE`;

// Rent money a tenant has that is not yet applied to any invoice, in paise.
async function unusedCredit(tx, tenantId) {
  const p = await tx.paymentProof.aggregate({ where: { tenantId, status: 'approved', purpose: 'rent' }, _sum: { amount: true } });
  const d = await tx.depositEntry.aggregate({ where: { tenantId, type: 'applied' }, _sum: { amount: true } });
  const i = await tx.rentInvoice.aggregate({ where: { tenantId }, _sum: { paid: true } });
  const r = await tx.refund.aggregate({ where: { tenantId }, _sum: { advance: true } });
  return paise(p._sum.amount) + paise(d._sum.amount) - paise(i._sum.paid) - paise(r._sum.advance);
}

// Apply a tenant's unused money to their unpaid invoices, oldest first.
// Call inside a transaction. The row lock serialises concurrent approvals.
async function settleTenant(tx, tenantId) {
  await lockTenant(tx, tenantId);
  let credit = await unusedCredit(tx, tenantId);
  const invoices = await tx.rentInvoice.findMany({ where: { tenantId }, orderBy: [{ period: 'asc' }, { id: 'asc' }] });
  for (const inv of invoices) {
    if (credit <= 0) break;
    const due = paise(dueOf(inv));
    if (due <= 0) continue;
    const use = Math.min(due, credit);
    await tx.rentInvoice.update({ where: { id: inv.id }, data: { paid: { increment: use / 100 } } });
    credit -= use;
  }
}

async function depositHeld(client, tenantId) {
  const rows = await client.depositEntry.groupBy({ by: ['type'], where: { tenantId }, _sum: { amount: true } });
  return rows.reduce((s, r) => s + paise(r._sum.amount) * (r.type === 'received' ? 1 : -1), 0) / 100;
}

const tx = (fn) => db.$transaction(fn, { isolationLevel: 'ReadCommitted', timeout: 20000 });

module.exports = { ApiError, audit, todayIST, id, paise, dueOf, totalDue, propIds, scoped, propWhere, ownProperty, lockTenant, unusedCredit, settleTenant, depositHeld, tx };
