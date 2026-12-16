require('dotenv').config();
const { hash } = require('@node-rs/argon2');
const { db } = require('../src/db');
const { settleTenant, todayIST } = require('../src/util');

// Demo staff, WiFi and sample records. Safe to run on a database that already has the first demo data.
async function extras() {
  const owner = await db.user.findUnique({ where: { email: 'owner@pgverse.test' } });
  if (!owner || await db.user.findUnique({ where: { email: 'warden@pgverse.test' } })) return;
  const organizationId = owner.organizationId;
  const p = await db.property.findFirst({ where: { organizationId }, orderBy: { id: 'asc' } });
  if (!p) return;
  const passwordHash = await hash('demo1234');
  const staff = [['warden', 'Selvam', 'warden'], ['manager', 'Priya', 'manager'], ['reception', 'Divya', 'receptionist'], ['guard', 'Muthu', 'guard'], ['kitchen', 'Kannan', 'kitchen'], ['housekeeping', 'Valli', 'housekeeping'], ['maintenance', 'Ravi', 'maintenance']];
  for (const [mail, name, role] of staff) {
    await db.user.create({ data: { email: `${mail}@pgverse.test`, name, role, organizationId, passwordHash, properties: { create: [{ propertyId: p.id }] } } });
  }
  await db.property.update({ where: { id: p.id }, data: {
    wifiName: 'GreenNest_5G', wifiPassword: 'vanakkam@123', listed: true, locality: 'Velachery',
    description: 'Clean rooms five minutes from the bus stand. Home-style food three times a day.',
    amenities: 'WiFi, Food, Laundry, CCTV, Power backup', lateFee: 200, unitPrice: 8,
  } });
  const base = { organizationId, propertyId: p.id };
  const today = new Date(todayIST());
  await db.announcement.create({ data: { ...base, title: 'Water tank cleaning on Sunday', body: 'Water will be off from 10 am to 1 pm. Please store what you need.' } });
  await db.menu.createMany({ data: [['Breakfast', 'Idli, sambar, chutney'], ['Lunch', 'Rice, rasam, poriyal'], ['Snacks', 'Tea and bajji'], ['Dinner', 'Chapati, kurma']].map(([meal, items]) => ({ ...base, date: today, meal, items })) });
  await db.expense.createMany({ data: [['Groceries', 18500], ['EB bill', 9200], ['Internet', 1499]].map(([category, amount]) => ({ ...base, category, amount, date: today })) });
  await db.inventory.create({ data: { ...base, name: 'Rice', unit: 'kg', quantity: 60, minimum: 25 } });
  const arun = await db.tenant.findFirst({ where: { organizationId, user: { email: 'tenant@pgverse.test' } } });
  if (arun) {
    await db.complaint.create({ data: { ...base, tenantId: arun.id, category: 'Water', description: 'Hot water is not coming in the morning' } });
    await db.message.create({ data: { ...base, tenantId: arun.id, senderId: arun.userId, senderName: 'Arun', senderRole: 'tenant', body: 'Anna, can my friend stay over this Saturday?' } });
  }
  console.log('Added demo staff, WiFi and sample records');
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Demo seed is for development only');
  if (await db.user.count()) return console.log('Database already has data, skipping seed');
  const passwordHash = await hash('demo1234');
  const user = (email, name, role, organizationId = null) => db.user.create({ data: { email, name, role, organizationId, passwordHash } });

  const org = await db.organization.create({ data: { name: 'Sri Murugan PG Group', status: 'active' } });
  await db.organization.create({ data: { name: 'Kovai Comfort Stays', status: 'pending', plan: 'Starter', monthlyFee: 999 } });
  await user('admin@pgverse.test', 'Super Admin', 'super_admin');
  await user('dealpost@pgverse.test', 'Deal Post Admin', 'dealpost_admin');
  await user('owner@pgverse.test', 'Murugan', 'owner', org.id);
  const acc = await user('accountant@pgverse.test', 'Lakshmi', 'accountant', org.id);

  const p = await db.property.create({ data: { organizationId: org.id, name: 'Green Nest PG', city: 'Chennai', category: 'Men', upiId: 'greennest@okdemo', payeeName: 'Green Nest PG' } });
  await db.memberProperty.create({ data: { userId: acc.id, propertyId: p.id } });
  const beds = [];
  for (let f = 1; f <= 3; f++) for (let r = 1; r <= 5; r++) {
    const room = await db.room.create({ data: { organizationId: org.id, propertyId: p.id, floor: f, number: `${f}0${r}`, rent: 7500, deposit: 15000 } });
    for (const label of ['A', 'B', 'C']) beds.push(await db.bed.create({ data: { organizationId: org.id, roomId: room.id, label } }));
  }
  const names = ['Arun', 'Karthik', 'Vignesh', 'Surya', 'Dinesh', 'Manoj', 'Hari', 'Naveen', 'Gokul', 'Ramesh', 'Bala', 'Santhosh'];
  const period = todayIST().slice(0, 7);
  for (const [i, name] of names.entries()) {
    const u = await user(i ? `${name.toLowerCase()}@pgverse.test` : 'tenant@pgverse.test', name, 'tenant', org.id);
    const t = await db.tenant.create({ data: { organizationId: org.id, userId: u.id, phone: `98765432${10 + i}` } });
    await db.allocation.create({ data: { organizationId: org.id, bedId: beds[Math.floor(i * 3.6)].id, tenantId: t.id, rent: 7500, deposit: 15000, startsOn: new Date('2026-09-01') } });
    await db.rentInvoice.create({ data: { organizationId: org.id, propertyId: p.id, tenantId: t.id, period, amount: 7500, dueOn: new Date(`${period}-05`) } });
    if (i > 0 && i < 9) {
      await db.paymentProof.create({ data: { organizationId: org.id, propertyId: p.id, tenantId: t.id, amount: 7500, paidOn: new Date(`${period}-04`), utr: `DEMO6000${100 + i}`, status: 'approved', file: 'seed', mime: 'image/png' } });
      await db.$transaction((tx) => settleTenant(tx, t.id));
    }
  }
  await db.lead.createMany({ data: [
    { name: 'Lotus Ladies Hostel', city: 'Coimbatore', phone: '9840011111', beds: 80, stage: 'new' },
    { name: 'TechPark Living', city: 'Bangalore', phone: '9840022222', beds: 220, stage: 'demo' },
    { name: 'Erode Residency', city: 'Erode', phone: '9840033333', beds: 45, stage: 'quotation' },
    { name: 'Salem Stay Inn', city: 'Salem', phone: '9840044444', beds: 120, stage: 'negotiation' },
  ] });
  console.log('Seeded demo data');
}
main().then(extras).catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => db.$disconnect());
