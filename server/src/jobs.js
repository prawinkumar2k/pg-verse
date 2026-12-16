const { db } = require('./db');
const { notifyUsers, staffOf, flushEmails } = require('./notify');
const { todayIST, propWhere, settleTenant, dueOf, tx, paise } = require('./util');

// Creates this month's rent invoices. Safe to run any number of times:
// (tenant, month, "rent") is unique in the database.
async function generateRent(user) {
  const today = todayIST();
  const period = today.slice(0, 7);
  const [y, m] = period.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const open = await db.allocation.findMany({
    where: {
      endedAt: null, startsOn: { lte: new Date(today) },
      ...(user
        ? { organizationId: user.organizationId, bed: { room: { property: propWhere(user) } } }
        : { tenant: { organization: { status: 'active' } } }),
    },
    include: { bed: { include: { room: true } }, tenant: { include: { allocations: { select: { startsOn: true } } } } },
  });
  const data = open.map((a) => {
    const first = a.tenant.allocations.map((x) => x.startsOn.toISOString().slice(0, 10)).sort()[0];
    const from = first.slice(0, 7) === period ? Number(first.slice(8)) : 1;
    const amount = from > 1 ? Math.round((paise(a.rent) * (days - from + 1)) / days) / 100 : a.rent;
    const due = String(Math.min(Math.max(5, from), days)).padStart(2, '0');
    return {
      organizationId: a.organizationId, propertyId: a.bed.room.propertyId, tenantId: a.tenantId, period, amount,
      description: from > 1 ? `Rent from day ${from} (pro-rated)` : 'Monthly rent', dueOn: new Date(`${period}-${due}`),
    };
  });
  const { count } = await db.rentInvoice.createMany({ skipDuplicates: true, data });
  for (const a of open) await tx((t) => settleTenant(t, a.tenantId));
  return { created: count, period };
}

async function addLateFees() {
  const today = new Date(todayIST());
  const props = await db.property.findMany({ where: { lateFee: { gt: 0 }, organization: { status: 'active' } } });
  let created = 0;
  for (const p of props) {
    const cutoff = new Date(today.getTime() - p.graceDays * 86400000);
    const overdue = await db.rentInvoice.findMany({
      where: { propertyId: p.id, ref: 'rent', dueOn: { lt: cutoff }, tenant: { allocations: { some: { endedAt: null } } } },
    });
    const { count } = await db.rentInvoice.createMany({
      skipDuplicates: true,
      data: overdue.filter((i) => dueOf(i) > 0).map((i) => ({
        organizationId: i.organizationId, propertyId: p.id, tenantId: i.tenantId, period: i.period,
        ref: `late:${i.id}`, description: `Late fee for ${i.period}`, amount: p.lateFee, dueOn: today,
      })),
    });
    created += count;
  }
  return created;
}

async function sendReminders() {
  const today = new Date(todayIST());
  const invoices = await db.rentInvoice.findMany({
    where: { ref: 'rent', dueOn: { lte: new Date(today.getTime() + 3 * 86400000) }, tenant: { allocations: { some: { endedAt: null } } } },
    include: { tenant: true },
  });
  for (const i of invoices) {
    if (dueOf(i) <= 0) continue;
    const d = Math.round((i.dueOn - today) / 86400000);
    if (d === 3 || d === 0 || (d < 0 && d % 3 === 0)) {
      await notifyUsers({ id: i.tenant.userId }, d >= 0 ? 'Rent due' : 'Rent overdue', `₹${dueOf(i)} for ${i.period} ${d > 0 ? `is due in ${d} days` : d === 0 ? 'is due today' : `is ${-d} days overdue`}.`, { email: true });
    }
  }
  const soon = await db.maintenance.findMany({ where: { status: 'scheduled', dueOn: new Date(today.getTime() + 5 * 86400000) } });
  for (const t of soon) {
    await notifyUsers(staffOf(t.organizationId, t.propertyId, ['owner', 'manager', 'maintenance']), 'Maintenance due in 5 days', t.title);
  }
  for (const days of [30, 7, 1]) {
    const orgs = await db.organization.findMany({ where: { paidUntil: new Date(today.getTime() + days * 86400000) } });
    for (const o of orgs) await notifyUsers({ organizationId: o.id, role: 'owner' }, 'Subscription renewal', `Your PGVERSE subscription ends in ${days} ${days === 1 ? 'day' : 'days'}.`, { email: true });
  }
}

// Runs a job once per key, even with several server processes: the JobRun primary key is the lock.
async function once(key, fn) {
  try { await db.jobRun.create({ data: { key } }); } catch (e) { if (e.code === 'P2002') return; throw e; }
  try { await fn(); } catch (e) { await db.jobRun.delete({ where: { key } }); throw e; }
}

async function tick() {
  try {
    await db.booking.updateMany({ where: { status: 'held', expiresAt: { lte: new Date() } }, data: { status: 'expired' } });
    const today = todayIST();
    await once(`rent:${today}`, () => generateRent());
    await once(`late:${today}`, addLateFees);
    await once(`reminders:${today}`, sendReminders);
    await flushEmails();
  } catch (e) { console.error('Scheduled job failed:', e); }
}

function start() {
  tick();
  setInterval(tick, 5 * 60 * 1000).unref();
}

module.exports = { generateRent, addLateFees, sendReminders, tick, start };
