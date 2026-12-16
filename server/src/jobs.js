const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { db } = require('./db');
const { alertAdmins } = require('./alerts');
const { notifyUsers, staffOf, flushEmails } = require('./notify');
const { todayIST, propWhere, settleTenant, dueOf, tx, paise } = require('./util');

const STEP = { daily: 1, weekly: 7 };
const iso = (d) => d.toISOString().slice(0, 10);

function monthlyRow(a, today) {
  const period = today.slice(0, 7);
  const [y, m] = period.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const first = a.tenant.allocations.map((x) => iso(x.startsOn)).sort()[0];
  const from = first.slice(0, 7) === period ? Number(first.slice(8)) : 1;
  const amount = from > 1 ? Math.round((paise(a.rent) * (days - from + 1)) / days) / 100 : a.rent;
  const due = String(Math.min(Math.max(5, from), days)).padStart(2, '0');
  return [{ period, amount, description: from > 1 ? `Rent from day ${from} (pro-rated)` : 'Monthly rent', dueOn: new Date(`${period}-${due}`) }];
}

// Daily and weekly stays are billed in advance: one invoice per day or week that has begun.
function shortStayRows(a, today) {
  const rows = [];
  const end = new Date(today);
  for (let d = new Date(a.startsOn); d <= end && rows.length < 800; d = new Date(d.getTime() + STEP[a.cycle] * 86400000)) {
    rows.push({ period: iso(d), amount: a.rent, description: a.cycle === 'daily' ? 'Daily rent' : 'Weekly rent', dueOn: d });
  }
  return rows;
}

// Creates whatever rent is due for one stay. (tenant, period, "rent") is unique, so it is safe to repeat.
async function billStay(client, a, propertyId, today = todayIST()) {
  const rows = a.cycle === 'monthly' ? monthlyRow(a, today) : shortStayRows(a, today);
  if (!rows.length) return 0;
  const base = { organizationId: a.organizationId, propertyId, tenantId: a.tenantId };
  const { count } = await client.rentInvoice.createMany({ skipDuplicates: true, data: rows.map((r) => ({ ...base, ...r })) });
  return count;
}

async function generateRent(user) {
  const today = todayIST();
  const open = await db.allocation.findMany({
    where: {
      endedAt: null, startsOn: { lte: new Date(today) },
      ...(user
        ? { organizationId: user.organizationId, bed: { room: { property: propWhere(user) } } }
        : { tenant: { organization: { status: 'active' } } }),
    },
    include: { bed: { include: { room: true } }, tenant: { include: { allocations: { select: { startsOn: true } } } } },
  });
  let created = 0;
  for (const a of open) {
    created += await tx(async (t) => {
      const n = await billStay(t, a, a.bed.room.propertyId, today);
      await settleTenant(t, a.tenantId);
      return n;
    });
  }
  return { created, period: today.slice(0, 7) };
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
      data: overdue.filter((i) => i.period.length === 7 && dueOf(i) > 0).map((i) => ({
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
    await notifyUsers(staffOf(t.organizationId, t.propertyId, ['owner', 'manager', 'warden', 'maintenance']), 'Maintenance due in 5 days', t.title);
  }
  for (const days of [30, 7, 1]) {
    const orgs = await db.organization.findMany({ where: { paidUntil: new Date(today.getTime() + days * 86400000) } });
    for (const o of orgs) await notifyUsers({ organizationId: o.id, role: 'owner' }, 'Subscription renewal', `Your PGVERSE subscription ends in ${days} ${days === 1 ? 'day' : 'days'}.`, { email: true });
  }
}

// On a laptop or plain server, one backup a day into backups/. In Docker the "backup" service does this.
async function dailyBackup() {
  if (process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'test') return;
  await promisify(execFile)(process.execPath, [path.resolve(__dirname, '../../scripts/backup.js'), '--auto']);
}

// Runs a job once per key, even with several server processes: the JobRun primary key is the lock.
async function once(key, fn) {
  try { await db.jobRun.create({ data: { key } }); } catch (e) { if (e.code === 'P2002') return; throw e; }
  try { await fn(); } catch (e) { await db.jobRun.delete({ where: { key } }); throw e; }
}

async function tick() {
  try {
    // With several servers behind a load balancer, only the first one to claim this 5-minute slot does the work.
    await once(`tick:${Math.floor(Date.now() / 300000)}`, async () => {
      await db.booking.updateMany({ where: { status: { in: ['requested', 'held'] }, expiresAt: { lte: new Date() } }, data: { status: 'expired' } });
      const today = todayIST();
      await once(`rent:${today}`, () => generateRent());
      await once(`late:${today}`, addLateFees);
      await once(`reminders:${today}`, sendReminders);
      await once(`backup:${today}`, dailyBackup).catch((e) => { console.error('Daily backup failed:', e.message); alertAdmins('daily backup', e); });
      await flushEmails();
      await db.jobRun.deleteMany({ where: { key: { startsWith: 'tick:' }, createdAt: { lt: new Date(Date.now() - 86400000) } } });
    });
  } catch (e) { console.error('Scheduled job failed:', e); alertAdmins('scheduled jobs', e); }
}

function start() {
  tick();
  setInterval(tick, 5 * 60 * 1000).unref();
  // Email has its own, shorter timer: nobody should wait five minutes for a password reset link.
  setInterval(() => flushEmails().catch((e) => console.error('Email job failed:', e.message)), 30 * 1000).unref();
}

module.exports = { generateRent, billStay, addLateFees, sendReminders, tick, start };
