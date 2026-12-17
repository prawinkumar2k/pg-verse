process.env.NODE_ENV = 'test';
process.env.ENABLED_ROLES = 'all';
process.env.DATABASE_URL = 'mysql://root@127.0.0.1:3307/pgverse_test';
process.env.JWT_SECRET = 'test-secret';
process.env.FILE_KEY = 'ab'.repeat(32);
process.env.SMTP_URL = '';
process.env.S3_BUCKET = '';
require('child_process').execSync('npx prisma migrate deploy', { cwd: __dirname + '/..', env: process.env, stdio: 'ignore' });
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { hash } = require('@node-rs/argon2');
const app = require('../src/app');
const { db } = require('../src/db');
const files = require('../src/files');
const jobs = require('../src/jobs');
const totp = require('../src/totp');

jest.setTimeout(60000);
const api = () => request(app);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const T = {};
let propA, beds, tenantId, proofId;
const as = (who) => ({ Authorization: `Bearer ${T[who]}` });
const get = (who, p) => api().get(`/api/v1${p}`).set(as(who));
const post = (who, p, body) => api().post(`/api/v1${p}`).set(as(who)).send(body);
const patch = (who, p, body) => api().patch(`/api/v1${p}`).set(as(who)).send(body);
const login = async (email, password = 'password123') =>
  (await api().post('/api/v1/auth/login').send({ email, password })).body.accessToken;
// New tenants and staff start with a temporary password and must change it.
const firstLogin = async (email) => {
  const t = await login(email, 'temporary1');
  const r = await api().post('/api/v1/auth/password').set({ Authorization: `Bearer ${t}` }).send({ current: 'temporary1', password: 'password123' });
  return r.body.accessToken;
};
const checkin = (bedId, n, who = 'a') => post(who, '/owner/checkins', { bedId, name: `Tenant ${n}`, email: `t${n}@t.co`, phone: '9876543210', password: 'temporary1', startsOn: '2020-01-01' });
const proof = (utr, amount = 5000, body = png, purpose = 'rent') => api().post('/api/v1/tenant/proofs').set(as('t'))
  .field('amount', amount).field('paidOn', '2020-01-05').field('utr', utr).field('purpose', purpose).attach('file', body, 'x.png');
const due = async () => (await get('t', '/tenant/home')).body.due;

beforeAll(async () => {
  for (const m of ['pushSubscription', 'message', 'receipt', 'paymentProof', 'creditNote', 'rentInvoice', 'depositEntry', 'refund', 'booking', 'enquiry', 'tenantDocument', 'tenantRequest', 'complaint', 'announcement', 'maintenance', 'utility', 'menu', 'mealSkip', 'laundry', 'inventory', 'amenity', 'visitor', 'expense', 'attendance', 'payroll', 'notification', 'emailOutbox', 'jobRun', 'supportTicket', 'platformInvoice', 'platformCost', 'passwordReset', 'allocation', 'tenant', 'bed', 'room', 'memberProperty', 'property', 'loginSession', 'user', 'organization', 'auditLog', 'lead']) await db[m].deleteMany();
  const passwordHash = await hash('password123');
  for (const k of ['a', 'b']) {
    const org = await db.organization.create({ data: { name: k, status: 'active' } });
    await db.user.create({ data: { email: `${k}@t.co`, name: k, role: 'owner', passwordHash, organizationId: org.id } });
    T[k] = await login(`${k}@t.co`);
    if (k === 'a') await db.user.create({ data: { email: 'acc@t.co', name: 'acc', role: 'accountant', passwordHash, organizationId: org.id } });
  }
  T.acc = await login('acc@t.co');
  await db.user.create({ data: { email: 'dp@t.co', name: 'dp', role: 'dealpost_admin', passwordHash } });
  T.dp = await login('dp@t.co');
  propA = (await post('a', '/owner/properties', { name: 'PG A', city: 'Erode', category: 'Men', upiId: 'a@bank', payeeName: 'PG A', floors: 1, roomsPerFloor: 2, bedsPerRoom: 3, rent: 5000, deposit: 10000 })).body;
  beds = await db.bed.findMany({ orderBy: { id: 'asc' } });
});
afterAll(async () => { await db.$disconnect(); fs.rmSync(files.dir, { recursive: true, force: true }); });

describe('beds, rent and proofs', () => {
  test('two people taking the same bed at once: exactly one wins', async () => {
    const r = await Promise.all([checkin(beds[0].id, 1), checkin(beds[0].id, 2)]);
    expect(r.map((x) => x.status).sort()).toEqual([201, 409]);
    tenantId = r.find((x) => x.status === 201).body.id;
    const email = r[0].status === 201 ? 't1@t.co' : 't2@t.co';
    const temp = await login(email, 'temporary1');
    expect((await api().get('/api/v1/tenant/home').set({ Authorization: `Bearer ${temp}` })).body.code).toBe('password_change');
    T.t = await firstLogin(email);
  });
  test('generating invoices twice bills once', async () => {
    expect((await post('a', '/owner/invoices/generate')).body.created).toBe(1);
    expect((await post('a', '/owner/invoices/generate')).body.created).toBe(0);
  });
  test('a file that is not an image or PDF is refused', async () => {
    expect((await proof('UTR12345678', 5000, Buffer.from('<script>'))).status).toBe(400);
  });
  test('uploading a proof does not mark rent paid', async () => {
    const r = await proof('UTR12345678');
    expect(r.status).toBe(201);
    proofId = r.body.id;
    expect(await due()).toBe(5000);
  });
  test('the file is encrypted on disk and comes back intact', async () => {
    const p = await db.paymentProof.findUnique({ where: { id: proofId } });
    const raw = fs.readFileSync(path.join(files.dir, p.file));
    expect(raw.subarray(0, 4).toString()).toBe('PGV1');
    expect(raw.includes(png)).toBe(false);
    expect(Buffer.compare(await files.read(p.file), png)).toBe(0);
  });
  test('the same UTR cannot be used twice, in any letter case', async () => {
    expect((await proof('utr12345678')).status).toBe(409);
  });
  test('owner B cannot see, open or approve owner A records', async () => {
    expect((await get('b', '/owner/properties')).body).toEqual([]);
    expect((await get('b', `/owner/proofs/${proofId}/file`)).status).toBe(404);
    expect((await post('b', `/owner/proofs/${proofId}/approve`)).status).toBe(404);
    expect((await checkin(beds[1].id, 9, 'b')).status).toBe(404);
  });
  test('accountant with no assigned property sees nothing; assigning opens it', async () => {
    expect((await get('acc', '/owner/proofs')).body).toEqual([]);
    const u = await db.user.findUnique({ where: { email: 'acc@t.co' } });
    await db.memberProperty.create({ data: { userId: u.id, propertyId: propA.id } });
    expect((await get('acc', '/owner/proofs')).body).toHaveLength(1);
  });
  test('Deal Post cannot read tenant records', async () => {
    expect((await get('dp', '/owner/tenants')).status).toBe(403);
  });
  test('approving twice at once creates one payment and one receipt', async () => {
    const go = () => post('a', `/owner/proofs/${proofId}/approve`);
    const r = await Promise.all([go(), go()]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
    expect(await db.receipt.count()).toBe(1);
    expect(await due()).toBe(0);
  });
  test('a rejected UTR can be submitted again', async () => {
    const r = await proof('UTR99999999');
    expect((await post('a', `/owner/proofs/${r.body.id}/reject`, { reason: 'Blurred screenshot' })).status).toBe(200);
    const again = await proof('UTR99999999');
    expect(again.status).toBe(201);
    await post('a', `/owner/proofs/${again.body.id}/reject`, { reason: 'cleanup' });
  });
});

describe('charges, credit notes, electricity, late fees', () => {
  test('a charge raises dues and a credit note lowers them, never below zero', async () => {
    expect((await post('a', '/money/charges', { tenantId, amount: 800, description: 'Laundry' })).status).toBe(201);
    expect(await due()).toBe(800);
    const inv = await db.rentInvoice.findFirst({ where: { description: 'Laundry' } });
    expect((await post('a', `/money/invoices/${inv.id}/credit`, { amount: 900, reason: 'too much' })).status).toBe(409);
    expect((await post('a', `/money/invoices/${inv.id}/credit`, { amount: 300, reason: 'wrong count' })).status).toBe(201);
    expect(await due()).toBe(500);
  });
  test('electricity is split between the people in the room, once a month', async () => {
    expect((await checkin(beds[1].id, 3)).status).toBe(201);
    await patch('a', `/owner/properties/${propA.id}`, { unitPrice: 8 });
    const r = await post('a', '/money/electricity', { roomId: beds[0].roomId, units: 100.5 });
    expect(r.body).toEqual({ tenants: 2, total: 804 });
    expect(await due()).toBe(902);
    expect((await post('a', '/money/electricity', { roomId: beds[0].roomId, units: 100.5 })).status).toBe(409);
  });
  test('a late fee is added once per overdue rent invoice', async () => {
    await patch('a', `/owner/properties/${propA.id}`, { lateFee: 200, graceDays: 0 });
    await db.rentInvoice.create({ data: { organizationId: propA.organizationId, propertyId: propA.id, tenantId, period: '2020-01', amount: 5000, dueOn: new Date('2020-01-05') } });
    expect(await jobs.addLateFees()).toBe(1);
    expect(await jobs.addLateFees()).toBe(0);
  });
});

describe('cash and deposits', () => {
  test('staff cannot approve cash they recorded themselves', async () => {
    const r = await post('acc', '/money/payments', { tenantId, amount: 1000, purpose: 'rent', mode: 'cash' });
    expect(r.status).toBe(201);
    expect((await post('acc', `/owner/proofs/${r.body.id}/approve`)).status).toBe(403);
    expect((await post('a', `/owner/proofs/${r.body.id}/approve`)).status).toBe(200);
  });
  test('a deposit payment is held for the tenant and does not reduce rent dues', async () => {
    const before = await due();
    const p = await proof('DEP123456789', 10000, png, 'deposit');
    expect((await post('a', `/owner/proofs/${p.body.id}/approve`)).status).toBe(200);
    const home = (await get('t', '/tenant/home')).body;
    expect(home.stay.depositHeld).toBe(10000);
    expect(home.due).toBe(before);
  });
  test('reports keep deposits out of income', async () => {
    const r = (await get('a', '/money/reports?period=2020-01')).body;
    expect(r.collected).toBe(5000);
    expect(r.depositsHeld).toBe(10000);
  });
  test('the report downloads as a real Excel file', async () => {
    const r = await get('a', '/money/reports.xlsx?period=2020-01').buffer(true).parse((res, cb) => { const c = []; res.on('data', (x) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(r.status).toBe(200);
    expect(r.body.subarray(0, 2).toString()).toBe('PK');
  });
});

describe('transfer and final settlement', () => {
  test('transfer moves the tenant and keeps the old stay in history', async () => {
    expect((await post('a', '/owner/transfers', { tenantId, bedId: beds[1].id })).status).toBe(409);
    expect((await post('a', '/owner/transfers', { tenantId, bedId: beds[2].id })).status).toBe(200);
    expect(await db.allocation.count({ where: { tenantId } })).toBe(2);
  });
  test('check-out is blocked while a payment is waiting for verification', async () => {
    const p = await proof('WAIT12345678', 100);
    expect((await post('a', '/owner/checkouts', { tenantId })).status).toBe(409);
    await post('a', `/owner/proofs/${p.body.id}/reject`, { reason: 'test' });
  });
  test('check-out is refused if dues are larger than the deposit, and nothing is changed', async () => {
    expect((await post('a', '/owner/checkouts', { tenantId, damage: 50000, damageReason: 'Fire' })).status).toBe(409);
    expect(await db.rentInvoice.count({ where: { description: 'Fire' } })).toBe(0);
    expect((await get('t', '/tenant/home')).body.stay.depositHeld).toBe(10000);
  });
  test('check-out bills damage, pays dues from the deposit and creates one refund', async () => {
    const owed = await due();
    const r = await Promise.all([1, 2].map(() => post('a', '/owner/checkouts', { tenantId, damage: 500, damageReason: 'Broken chair' })));
    expect(r.map((x) => x.status).sort()).toEqual([200, 404]);
    const refunds = (await get('a', '/money/refunds')).body;
    expect(refunds).toHaveLength(1);
    expect(Number(refunds[0].deposit)).toBe(10000 - owed - 500);
    expect((await post('a', `/money/refunds/${refunds[0].id}/paid`, { reference: 'UTR777' })).status).toBe(200);
    expect((await post('a', `/money/refunds/${refunds[0].id}/paid`, { reference: 'UTR777' })).status).toBe(409);
  });
  test('a former tenant can still read receipts but cannot submit payments', async () => {
    const home = await get('t', '/tenant/home');
    expect(home.status).toBe(200);
    expect(home.body.active).toBe(false);
    expect((await proof('LATE12345678')).status).toBe(403);
  });
});

describe('staff roles', () => {
  test('a guard can log visitors but cannot see rent, tenants or expenses', async () => {
    expect((await post('a', '/ops/staff', { name: 'Guard', email: 'g@t.co', password: 'temporary1', role: 'guard', propertyIds: [propA.id] })).status).toBe(201);
    T.g = await firstLogin('g@t.co');
    expect((await post('g', '/ops/visitors', { propertyId: propA.id, name: 'Ravi', phone: '9876543210', visiting: 'Room 101', status: 'inside' })).status).toBe(201);
    for (const p of ['/owner/tenants', '/owner/proofs', '/owner/invoices', '/ops/expenses', '/money/reports', '/ops/staff']) expect((await get('g', p)).status).toBe(403);
  });
  test('staff cannot be assigned to another owner property', async () => {
    expect((await post('b', '/ops/staff', { name: 'Spy', email: 'spy@t.co', password: 'temporary1', role: 'manager', propertyIds: [propA.id] })).status).toBe(404);
  });
  test('owner B cannot read, edit or delete owner A records in any module', async () => {
    const v = await db.visitor.findFirst();
    expect((await get('b', '/ops/visitors')).body).toEqual([]);
    expect((await patch('b', `/ops/visitors/${v.id}`, { status: 'left' })).status).toBe(404);
    expect((await api().delete(`/api/v1/ops/visitors/${v.id}`).set(as('b'))).status).toBe(404);
    expect((await post('b', '/ops/expenses', { propertyId: propA.id, category: 'x', date: '2020-01-01', amount: 1 })).status).toBe(404);
  });
  test('deactivating staff ends their access immediately', async () => {
    const u = await db.user.findUnique({ where: { email: 'g@t.co' } });
    expect((await patch('a', `/ops/staff/${u.id}`, { active: false })).status).toBe(200);
    expect((await get('g', '/ops/visitors')).status).toBe(401);
  });
});

describe('tenant self-service', () => {
  let tid;
  beforeAll(async () => {
    tid = (await checkin(beds[3].id, 4)).body.id;
    T.t = await firstLogin('t4@t.co');
  });
  test('complaint: raised, resolved by owner, reopened by tenant', async () => {
    const c = await api().post('/api/v1/tenant/complaints').set(as('t')).field('category', 'Wi-Fi').field('description', 'No internet');
    expect(c.status).toBe(201);
    expect((await patch('a', `/ops/complaints/${c.body.id}`, { status: 'resolved' })).status).toBe(200);
    expect((await post('t', `/tenant/complaints/${c.body.id}/reopen`)).status).toBe(200);
  });
  test('KYC needs consent, and every staff view is audited', async () => {
    const up = (consent) => api().post('/api/v1/tenant/documents').set(as('t')).field('kind', 'PAN').field('consent', consent).attach('file', png, 'id.png');
    expect((await up('no')).status).toBe(400);
    expect((await up('yes')).status).toBe(201);
    const d = (await get('a', `/ops/tenants/${tid}/documents`)).body[0];
    expect((await get('a', `/ops/documents/${d.id}/file`)).status).toBe(200);
    expect(await db.auditLog.count({ where: { action: 'document.viewed' } })).toBe(1);
    expect((await get('b', `/ops/documents/${d.id}/file`)).status).toBe(404);
  });
  test('agreement downloads as a PDF', async () => {
    const r = await get('t', '/tenant/agreement').buffer(true).parse((res, cb) => { const c = []; res.on('data', (x) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(r.status).toBe(200);
    expect(r.body.subarray(0, 5).toString()).toBe('%PDF-');
  });
  test('skipping a meal lowers the kitchen count', async () => {
    const date = '2099-01-01';
    const before = (await get('a', `/ops/meal-count?date=${date}`)).body[0].Lunch;
    expect((await post('t', '/tenant/meals', { date, meal: 'Lunch', skip: true })).status).toBe(200);
    expect((await get('a', `/ops/meal-count?date=${date}`)).body[0].Lunch).toBe(before - 1);
  });
  test('guardian access exists only while the tenant allows it', async () => {
    expect((await post('t', '/tenant/guardian', { name: 'Amma', email: 'amma@t.co', password: 'temporary1' })).status).toBe(201);
    T.gd = await firstLogin('amma@t.co');
    expect((await get('gd', '/tenant/ward')).status).toBe(200);
    expect((await api().delete('/api/v1/tenant/guardian').set(as('t'))).status).toBe(200);
    expect((await get('gd', '/tenant/ward')).status).toBe(401);
  });
});

describe('wifi, warden logins and messages', () => {
  let tid, bill;
  const wifi = async () => (await get('t', '/tenant/home')).body.wifi;
  beforeAll(async () => {
    expect((await post('a', '/ops/staff', { name: 'Warden', email: 'w@t.co', password: 'temporary1', role: 'warden', propertyIds: [propA.id] })).status).toBe(201);
    T.w = await firstLogin('w@t.co');
    tid = (await db.tenant.findFirst({ where: { user: { email: 't4@t.co' } } })).id;
    bill = await db.rentInvoice.create({ data: { organizationId: propA.organizationId, propertyId: propA.id, tenantId: tid, period: '2020-02', amount: 5000, dueOn: new Date('2099-01-01') } });
  });
  test('the wifi password is not sent to the tenant until rent is paid', async () => {
    expect((await api().put(`/api/v1/owner/properties/${propA.id}/wifi`).set(as('w')).send({ wifiName: 'GreenNest', wifiPassword: 's3cret-pass' })).status).toBe(200);
    expect(await wifi()).toEqual({ name: 'GreenNest', locked: true });
    expect(JSON.stringify((await get('t', '/tenant/home')).body)).not.toContain('s3cret-pass');
    const p = await proof('WIFI12345678');
    expect((await wifi()).locked).toBe(true);
    expect((await post('a', `/owner/proofs/${p.body.id}/approve`)).status).toBe(200);
    expect(await wifi()).toEqual({ name: 'GreenNest', locked: false, password: 's3cret-pass' });
  });
  test('tenant, warden and owner share one conversation', async () => {
    expect((await post('t', '/messages/mine', { body: 'Water heater is not working' })).status).toBe(201);
    let threads = (await get('w', '/messages/threads')).body;
    expect(threads.find((x) => x.tenantId === tid).unread).toBe(1);
    expect((await get('w', `/messages/threads/${tid}`)).body).toHaveLength(1);
    threads = (await get('w', '/messages/threads')).body;
    expect(threads.find((x) => x.tenantId === tid).unread).toBe(0);
    expect((await post('w', `/messages/threads/${tid}`, { body: 'Plumber comes at 5' })).status).toBe(201);
    expect((await post('a', `/messages/threads/${tid}`, { body: 'Sorry about that' })).status).toBe(201);
    expect((await get('t', '/messages/mine')).body.map((m) => m.senderRole)).toEqual(['tenant', 'warden', 'owner']);
  });
  test('another owner cannot read or write the conversation', async () => {
    expect((await get('b', `/messages/threads/${tid}`)).status).toBe(404);
    expect((await post('b', `/messages/threads/${tid}`, { body: 'hi' })).status).toBe(404);
  });
  test('a warden can create a tenant login and reset it', async () => {
    expect((await checkin(beds[5].id, 6, 'w')).status).toBe(201);
    const id6 = (await db.tenant.findFirst({ where: { user: { email: 't6@t.co' } } })).id;
    const old = await firstLogin('t6@t.co');
    expect((await post('w', `/owner/tenants/${id6}/password`, { password: 'temporary2' })).status).toBe(200);
    expect((await api().get('/api/v1/tenant/home').set({ Authorization: `Bearer ${old}` })).status).toBe(401);
    expect(await login('t6@t.co', 'temporary2')).toBeTruthy();
    expect((await post('b', `/owner/tenants/${id6}/password`, { password: 'temporary3' })).status).toBe(404);
  });
});

describe('public booking', () => {
  const book = (bedId, phone) => api().post(`/api/v1/public/properties/${propA.id}/bookings`).send({ bedId, name: 'Visitor', phone, startsOn: '2099-01-01' });
  const idOf = async (phone) => (await db.booking.findFirst({ where: { phone }, orderBy: { id: 'desc' } })).id;
  const accept = async (who, phone) => post(who, `/ops/bookings/${await idOf(phone)}/accept`, {});
  test('an unlisted PG is invisible', async () => {
    expect((await api().get(`/api/v1/public/properties/${propA.id}`)).status).toBe(404);
    await patch('a', `/owner/properties/${propA.id}`, { listed: true });
    expect((await api().get('/api/v1/public/properties?q=Erode')).body).toHaveLength(1);
  });
  test('a request alone does not block the bed, and one phone gets one request', async () => {
    expect((await book(beds[4].id, '9000000001')).status).toBe(201);
    expect((await book(beds[4].id, '9000000002')).status).toBe(201);
    expect((await book(beds[4].id, '9000000001')).status).toBe(409);
    expect(await db.booking.count({ where: { bedId: beds[4].id, status: 'held' } })).toBe(0);
  });
  test('another owner cannot accept it', async () => {
    expect((await accept('b', '9000000001')).status).toBe(404);
  });
  test('two requests for one bed accepted at once: one hold', async () => {
    const r = await Promise.all([accept('a', '9000000001'), accept('a', '9000000002')]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
  });
  test('a held bed cannot be given to a walk-in', async () => {
    expect((await checkin(beds[4].id, 5)).status).toBe(409);
  });
  test('an expired hold is released', async () => {
    await db.booking.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await book(beds[4].id, '9000000003')).status).toBe(201);
    expect((await accept('a', '9000000003')).status).toBe(200);
  });
});

describe('rooms, room changes, short stays, wifi timing', () => {
  let room, mover;
  const ago = (n) => new Date(Date.parse(require('../src/util').todayIST()) - n * 86400000).toISOString().slice(0, 10);
  beforeAll(async () => {
    expect((await post('a', '/ops/staff', { name: 'Mgr', email: 'm@t.co', password: 'temporary1', role: 'manager', propertyIds: [propA.id] })).status).toBe(201);
    T.m = await firstLogin('m@t.co');
    T.w = await login('w@t.co');
  });
  test('owner adds a room; the same number twice is refused; another owner cannot', async () => {
    const body = { number: '901', floor: 9, rent: 6000, deposit: 12000, beds: 2 };
    expect((await post('a', `/owner/properties/${propA.id}/rooms`, body)).status).toBe(201);
    expect((await post('a', `/owner/properties/${propA.id}/rooms`, body)).status).toBe(409);
    expect((await post('b', `/owner/properties/${propA.id}/rooms`, body)).status).toBe(404);
    room = await db.room.findFirst({ where: { number: '901' }, include: { beds: { orderBy: { label: 'asc' } } } });
    expect(room.beds.map((x) => x.label)).toEqual(['A', 'B']);
  });
  test('a bed can be added, and removed only while it has no history', async () => {
    expect((await post('a', `/owner/rooms/${room.id}/beds`)).status).toBe(201);
    const c = await db.bed.findFirst({ where: { roomId: room.id, label: 'C' } });
    expect((await api().delete(`/api/v1/owner/beds/${c.id}`).set(as('b'))).status).toBe(404);
    expect((await api().delete(`/api/v1/owner/beds/${c.id}`).set(as('a'))).status).toBe(200);
    expect((await api().delete(`/api/v1/owner/beds/${beds[0].id}`).set(as('a'))).status).toBe(409);
  });
  test('a rent change reaches current tenants only when asked for', async () => {
    mover = (await checkin(room.beds[0].id, 20)).body.id;
    const rent = async () => Number((await db.allocation.findFirst({ where: { tenantId: mover, endedAt: null } })).rent);
    expect((await patch('a', `/owner/rooms/${room.id}`, { rent: 6500, deposit: 12000 })).status).toBe(200);
    expect(await rent()).toBe(6000);
    expect((await patch('a', `/owner/rooms/${room.id}`, { rent: 7000, deposit: 12000, applyToTenants: true })).status).toBe(200);
    expect(await rent()).toBe(7000);
  });
  test('approving a room change moves the tenant; a taken bed leaves the request pending', async () => {
    const t = await firstLogin('t20@t.co');
    expect((await api().post('/api/v1/tenant/requests').set({ Authorization: `Bearer ${t}` }).send({ kind: 'Room change', detail: 'Want bed B' })).status).toBe(201);
    const r = await db.tenantRequest.findFirst({ where: { tenantId: mover } });
    expect((await patch('w', `/ops/requests/${r.id}`, { status: 'approved', bedId: room.beds[1].id })).status).toBe(403);
    expect((await patch('m', `/ops/requests/${r.id}`, { status: 'approved' })).status).toBe(400);
    const taken = (await db.allocation.findFirst({ where: { endedAt: null, tenantId: { not: mover }, bed: { room: { propertyId: propA.id } } } })).bedId;
    expect((await patch('m', `/ops/requests/${r.id}`, { status: 'approved', bedId: taken })).status).toBe(409);
    expect((await db.tenantRequest.findUnique({ where: { id: r.id } })).status).toBe('pending');
    expect((await patch('m', `/ops/requests/${r.id}`, { status: 'approved', bedId: room.beds[1].id })).status).toBe(200);
    expect((await db.allocation.findFirst({ where: { tenantId: mover, endedAt: null } })).bedId).toBe(room.beds[1].id);
  });
  test('daily and weekly stays are billed per day and per week, once', async () => {
    const stay = (n, bedId, cycle, rent, startsOn) => post('a', '/owner/checkins', { bedId, name: `Short ${n}`, email: `s${n}@t.co`, phone: '9876543210', password: 'temporary1', startsOn, cycle, rent });
    expect((await stay(0, room.beds[0].id, 'daily', undefined, ago(2))).status).toBe(400);
    const d = await stay(1, room.beds[0].id, 'daily', 400, ago(2));
    expect(d.status).toBe(201);
    const bills = (id) => db.rentInvoice.findMany({ where: { tenantId: id }, orderBy: { period: 'asc' } });
    expect((await bills(d.body.id)).map((i) => [i.period, Number(i.amount)])).toEqual([[ago(2), 400], [ago(1), 400], [ago(0), 400]]);
    await jobs.generateRent();
    expect(await bills(d.body.id)).toHaveLength(3);
    await post('a', `/owner/rooms/${room.id}/beds`);
    const free = await db.bed.findFirst({ where: { roomId: room.id, label: 'C' } });
    const w = await stay(2, free.id, 'weekly', 2500, ago(8));
    expect((await bills(w.body.id)).map((i) => i.period)).toEqual([ago(8), ago(1)]);
  });
  test('wifi stays open while a new bill is not yet due, and closes once it is overdue', async () => {
    await db.property.update({ where: { id: propA.id }, data: { wifiName: 'GreenNest', wifiPassword: 's3cret-pass' } });
    await db.rentInvoice.deleteMany({ where: { tenantId: mover } });
    const t = await login('t20@t.co');
    const wifi = async () => (await api().get('/api/v1/tenant/home').set({ Authorization: `Bearer ${t}` })).body.wifi;
    const base = { organizationId: propA.organizationId, propertyId: propA.id, tenantId: mover, amount: 100 };
    await db.rentInvoice.create({ data: { ...base, period: '2020-01', paid: 100, dueOn: new Date('2020-01-05') } });
    const next = await db.rentInvoice.create({ data: { ...base, period: '2020-02', dueOn: new Date('2099-01-05') } });
    expect((await wifi()).locked).toBe(false);
    await db.rentInvoice.update({ where: { id: next.id }, data: { dueOn: new Date('2020-02-05') } });
    expect(await wifi()).toEqual({ name: 'GreenNest', locked: true });
  });
});

describe('S3 storage', () => {
  test('uploads go to the bucket encrypted and come back intact', async () => {
    const objects = new Map();
    const server = require('http').createServer((req, res) => {
      const k = new URL(req.url, 'http://x').pathname;
      const chunks = [];
      req.on('data', (c) => chunks.push(c)).on('end', () => {
        if (req.method === 'PUT') { objects.set(k, Buffer.concat(chunks)); return res.end(); }
        if (req.method === 'DELETE') { objects.delete(k); res.statusCode = 204; return res.end(); }
        if (objects.has(k)) return res.end(objects.get(k));
        res.writeHead(404, { 'Content-Type': 'application/xml' }).end('<Error><Code>NoSuchKey</Code></Error>');
      });
    });
    await new Promise((r) => server.listen(0, r));
    Object.assign(process.env, { S3_BUCKET: 'pg-test', S3_ENDPOINT: `http://127.0.0.1:${server.address().port}`, AWS_ACCESS_KEY_ID: 'test', AWS_SECRET_ACCESS_KEY: 'test' });
    try {
      const { file } = await files.save({ buffer: png });
      const stored = objects.get(`/pg-test/${file}`);
      expect(stored.subarray(0, 4).toString()).toBe('PGV1');
      expect(fs.existsSync(path.join(files.dir, file))).toBe(false);
      expect(Buffer.compare(await files.read(file), png)).toBe(0);
      await files.remove(file);
      expect(objects.size).toBe(0);
      await expect(files.read(file)).rejects.toThrow('No file is attached');
    } finally {
      process.env.S3_BUCKET = '';
      server.close();
    }
  });
});

describe('security', () => {
  test('two-step login', async () => {
    const { body } = await post('b', '/auth/mfa/setup');
    expect((await post('b', '/auth/mfa/enable', { code: totp.code(body.secret) })).status).toBe(200);
    const no = await api().post('/api/v1/auth/login').send({ email: 'b@t.co', password: 'password123' });
    expect([no.status, no.body.code]).toEqual([401, 'mfa']);
    const yes = await api().post('/api/v1/auth/login').send({ email: 'b@t.co', password: 'password123', code: totp.code(body.secret) });
    expect(yes.status).toBe(200);
  });
  test('a recovery code logs in once when the phone is lost', async () => {
    const secret = (await db.user.findUnique({ where: { email: 'b@t.co' } })).mfaSecret;
    const fresh = await post('b', '/auth/mfa/recovery-codes', { code: totp.code(secret) });
    expect(fresh.body.recoveryCodes).toHaveLength(10);
    const code = fresh.body.recoveryCodes[0];
    const go = () => api().post('/api/v1/auth/login').send({ email: 'b@t.co', password: 'password123', code });
    expect((await go()).status).toBe(200);
    expect((await go()).status).toBe(401);
    expect((await db.user.findUnique({ where: { email: 'b@t.co' } })).recoveryCodes).not.toContain(code);
  });
  test('TOTP matches the RFC 6238 test vector', () => {
    expect(totp.code('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1)).toBe('287082');
  });
  test('password reset link works once and signs out old sessions', async () => {
    await api().post('/api/v1/auth/forgot').send({ email: 'acc@t.co' });
    const mail = await db.emailOutbox.findFirst({ where: { to: 'acc@t.co', subject: { contains: 'Reset' } } });
    const token = mail.body.match(/#([0-9a-f]+)/)[1];
    expect((await api().post('/api/v1/auth/reset').send({ token, password: 'brandnew123' })).status).toBe(200);
    expect((await api().post('/api/v1/auth/reset').send({ token, password: 'brandnew456' })).status).toBe(400);
    expect((await get('acc', '/owner/proofs')).status).toBe(401);
  });
  test('owner signup waits for super admin approval', async () => {
    expect((await api().post('/api/v1/auth/signup').send({ business: 'New PG', name: 'New', email: 'new@t.co', password: 'password123' })).status).toBe(201);
    T.n = await login('new@t.co');
    expect((await get('n', '/owner/overview')).status).toBe(403);
  });
  test('suspended organization is locked out immediately', async () => {
    await db.organization.updateMany({ where: { name: 'a' }, data: { status: 'suspended' } });
    expect((await get('a', '/owner/overview')).status).toBe(403);
    await db.organization.updateMany({ where: { name: 'a' }, data: { status: 'active' } });
  });
});

describe('subscriptions', () => {
  test('a lapsed subscription is read-only, and marking it paid restores access', async () => {
    const org = await db.organization.update({ where: { id: propA.organizationId }, data: { paidUntil: new Date('2020-01-31') } });
    expect((await get('a', '/owner/properties')).status).toBe(200);
    expect((await post('a', '/owner/invoices/generate')).status).toBe(402);
    const inv = await post('dp', '/dealpost/invoices', { organizationId: org.id, period: '2099-01', amount: 1999 });
    expect((await post('dp', `/dealpost/invoices/${inv.body.id}/paid`, { reference: 'UTR5555' })).status).toBe(200);
    expect((await post('a', '/owner/invoices/generate')).status).toBe(200);
  });
});

describe('push notifications', () => {
  const webpush = require('web-push');
  const push = require('../src/push');
  const endpoint = 'https://fcm.googleapis.com/fcm/send/abc123';
  const keys = { p256dh: 'p'.repeat(60), auth: 'a'.repeat(20) };
  let user, spy;
  beforeAll(async () => { user = await db.user.findUnique({ where: { email: 'b@t.co' } }); });
  afterEach(() => spy?.mockRestore());
  test('only real push services are accepted as endpoints', () => {
    for (const ok of [endpoint, 'https://web.push.apple.com/x', 'https://updates.push.services.mozilla.com/x', 'https://db5p.notify.windows.com/x']) expect(push.allowed(ok)).toBe(true);
    for (const no of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://169.254.169.254/', 'https://fcm.googleapis.com.evil.com/x', 'https://evilpush.apple.com.attacker.io/', 'https://fcm.googleapis.com:8443/x', 'nope']) expect(push.allowed(no)).toBe(false);
  });
  test('a stored device gets the notification', async () => {
    await push.save(user.id, { endpoint, keys });
    spy = jest.spyOn(webpush, 'sendNotification').mockResolvedValue({});
    await push.send([user.id], 'Rent due', 'Pay by the 5th');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(spy.mock.calls[0][1])).toEqual({ title: 'Rent due', body: 'Pay by the 5th' });
  });
  test('a phone moves to whoever logs in on it next', async () => {
    const other = await db.user.findFirst({ where: { id: { not: user.id } } });
    await push.save(other.id, { endpoint, keys });
    spy = jest.spyOn(webpush, 'sendNotification').mockResolvedValue({});
    await push.send([user.id], 'x', 'y');
    expect(spy).not.toHaveBeenCalled();
    await push.save(user.id, { endpoint, keys });
  });
  test('a device that uninstalled the app is forgotten', async () => {
    spy = jest.spyOn(webpush, 'sendNotification').mockRejectedValue({ statusCode: 410 });
    await push.send([user.id], 'x', 'y');
    expect(await db.pushSubscription.count({ where: { userId: user.id } })).toBe(0);
  });
  test('subscribing needs a login', async () => {
    expect((await api().post('/api/v1/auth/push/subscribe').send({ endpoint, keys })).status).toBe(401);
  });
});

describe('locked-out logins', () => {
  const { hash } = require('@node-rs/argon2');
  let org, owner, staff, ownerToken, strangerToken, adminToken;
  const login = (email, password) => api().post('/api/v1/auth/login').send({ email, password });
  const call = (token, path, body) => api().post('/api/v1' + path).set('Authorization', 'Bearer ' + token).send(body);
  beforeAll(async () => {
    const passwordHash = await hash('password123');
    const user = (email, role, organizationId) => db.user.create({ data: { email, name: email, role, organizationId, passwordHash } });
    org = await db.organization.create({ data: { name: 'Reset PG', status: 'active' } });
    const other = await db.organization.create({ data: { name: 'Stranger PG', status: 'active' } });
    owner = await user('reset-owner@t.co', 'owner', org.id);
    staff = await user('reset-warden@t.co', 'warden', org.id);
    await user('stranger@t.co', 'owner', other.id);
    await user('reset-admin@t.co', 'super_admin', null);
    ownerToken = (await login('reset-owner@t.co', 'password123')).body.accessToken;
    strangerToken = (await login('stranger@t.co', 'password123')).body.accessToken;
    adminToken = (await login('reset-admin@t.co', 'password123')).body.accessToken;
  });
  const temp = { password: 'temporary99' };
  test('another owner cannot reset this staff login', async () => {
    expect((await call(strangerToken, '/ops/staff/' + staff.id + '/password', temp)).status).toBe(404);
    expect((await login('reset-warden@t.co', 'password123')).status).toBe(200);
  });
  test('the staff reset route cannot be aimed at an owner', async () => {
    expect((await call(ownerToken, '/ops/staff/' + owner.id + '/password', temp)).status).toBe(404);
  });
  test('an owner resets their own staff, who must then choose a new password', async () => {
    expect((await call(ownerToken, '/ops/staff/' + staff.id + '/password', temp)).status).toBe(200);
    expect((await login('reset-warden@t.co', 'password123')).status).toBe(401);
    expect((await login('reset-warden@t.co', 'temporary99')).body.user.mustChangePassword).toBe(true);
  });
  test('only the platform admin can reset an owner, and only with the right email', async () => {
    const path = '/admin/orgs/' + org.id + '/password';
    expect((await call(strangerToken, path, { ...temp, email: 'reset-owner@t.co' })).status).toBe(403);
    expect((await call(adminToken, path, { ...temp, email: 'stranger@t.co' })).status).toBe(404);
    expect((await call(adminToken, path, { ...temp, email: 'reset-owner@t.co' })).status).toBe(200);
    expect((await login('reset-owner@t.co', 'temporary99')).body.user.mustChangePassword).toBe(true);
  });
});

describe('two-step reset and error alerts', () => {
  const { hash } = require('@node-rs/argon2');
  let org, staff, ownerToken, adminToken;
  const login = (email, password) => api().post('/api/v1/auth/login').send({ email, password });
  const call = (token, path, body) => api().post('/api/v1' + path).set('Authorization', 'Bearer ' + token).send(body);
  const locked = { mfaEnabled: true, mfaSecret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', recoveryCodes: '[]' };
  beforeAll(async () => {
    const passwordHash = await hash('password123');
    const user = (email, role, organizationId) => db.user.create({ data: { email, name: email, role, organizationId, passwordHash } });
    org = await db.organization.create({ data: { name: 'MFA PG', status: 'active' } });
    await user('mfa-owner@t.co', 'owner', org.id);
    staff = await user('mfa-warden@t.co', 'warden', org.id);
    await user('mfa-admin@t.co', 'super_admin', null);
    ownerToken = (await login('mfa-owner@t.co', 'password123')).body.accessToken;
    adminToken = (await login('mfa-admin@t.co', 'password123')).body.accessToken;
  });
  test('a password reset alone leaves two-step login on', async () => {
    await db.user.update({ where: { id: staff.id }, data: locked });
    expect((await call(ownerToken, '/ops/staff/' + staff.id + '/password', { password: 'temporary99' })).status).toBe(200);
    expect((await login('mfa-warden@t.co', 'temporary99')).body.code).toBe('mfa');
  });
  test('the owner can turn it off for staff who lost their phone', async () => {
    expect((await call(ownerToken, '/ops/staff/' + staff.id + '/password', { password: 'temporary99', resetTwoStep: true })).status).toBe(200);
    expect((await login('mfa-warden@t.co', 'temporary99')).status).toBe(200);
  });
  test('the platform admin can turn it off for a locked-out owner', async () => {
    await db.user.update({ where: { email: 'mfa-owner@t.co' }, data: locked });
    expect((await call(adminToken, '/admin/orgs/' + org.id + '/password', { email: 'mfa-owner@t.co', password: 'temporary99', resetTwoStep: true })).status).toBe(200);
    expect((await login('mfa-owner@t.co', 'temporary99')).status).toBe(200);
  });
  test('a server error alerts super admins once, without the error message', async () => {
    const alerts = require('../src/alerts');
    const title = 'PGVERSE: something broke';
    await db.notification.deleteMany({ where: { title } });
    alerts.reset();
    alerts.alertAdmins('GET /api/v1/thing', new TypeError('tenant phone 9876543210'));
    alerts.alertAdmins('GET /api/v1/thing', new TypeError('again'));
    const admins = await db.user.count({ where: { role: 'super_admin', active: true } });
    let rows = [];
    for (let i = 0; i < 40 && rows.length < admins; i++) {
      await new Promise((r) => setTimeout(r, 100));
      rows = await db.notification.findMany({ where: { title } });
    }
    expect(rows).toHaveLength(admins);
    expect(rows[0].body).toBe('GET /api/v1/thing · TypeError. Check the server log.');
  });
});

describe('Android push through Firebase', () => {
  const fs2 = require('fs');
  const fcm = require('../src/fcm');
  const push = require('../src/push');
  const file = require('path').join(require('os').tmpdir(), 'pgverse-test-fcm.json');
  const device = 'd'.repeat(40);
  let user, token, calls, status;
  beforeAll(async () => {
    const { privateKey } = require('crypto').generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
    fs2.writeFileSync(file, JSON.stringify({ project_id: 'test-project', client_email: 'x@test.invalid', private_key: privateKey }));
    process.env.FCM_SERVICE_ACCOUNT = file;
    fcm.reset();
    const { hash } = require('@node-rs/argon2');
    user = await db.user.create({ data: { email: 'fcm@t.co', name: 'Phone', role: 'super_admin', passwordHash: await hash('password123') } });
    token = (await api().post('/api/v1/auth/login').send({ email: 'fcm@t.co', password: 'password123' })).body.accessToken;
  });
  afterAll(() => { delete process.env.FCM_SERVICE_ACCOUNT; fcm.reset(); fs2.rmSync(file, { force: true }); });
  beforeEach(() => {
    calls = []; status = 200;
    jest.spyOn(global, 'fetch').mockImplementation(async (url, opts) => {
      calls.push({ url: String(url), opts });
      return String(url).includes('oauth2')
        ? new Response(JSON.stringify({ access_token: 'test-token', expires_in: 3600 }))
        : new Response('{}', { status });
    });
  });
  afterEach(() => global.fetch.mockRestore());
  test('a phone registers its token, which needs a login', async () => {
    expect((await api().post('/api/v1/auth/push/device').send({ token: device })).status).toBe(401);
    expect((await api().post('/api/v1/auth/push/device').set('Authorization', 'Bearer ' + token).send({ token: device })).status).toBe(200);
    expect(await db.pushSubscription.count({ where: { userId: user.id } })).toBe(1);
  });
  test('a notification is sent to that phone', async () => {
    await push.send([user.id], 'Rent due', 'Pay by the 5th');
    const sent = calls.find((c) => c.url === 'https://fcm.googleapis.com/v1/projects/test-project/messages:send');
    expect(JSON.parse(sent.opts.body).message).toMatchObject({ token: device, notification: { title: 'Rent due', body: 'Pay by the 5th' }, data: { title: 'Rent due' } });
  });
  test('a phone that uninstalled the app is forgotten', async () => {
    status = 404;
    await push.send([user.id], 'x', 'y');
    expect(await db.pushSubscription.count({ where: { userId: user.id } })).toBe(0);
  });
});

describe('outgoing email', () => {
  const nodemailer = require('nodemailer');
  const { flushEmails } = require('../src/notify');
  let sent, spy;
  beforeEach(async () => {
    await db.emailOutbox.deleteMany({});
    sent = [];
    spy = jest.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: async (m) => { sent.push(m); } });
    process.env.GMAIL_USER = 'sender@gmail.com';
    process.env.GMAIL_APP_PASSWORD = 'abcd efgh ijkl mnop';
  });
  afterEach(() => { spy.mockRestore(); delete process.env.GMAIL_USER; delete process.env.GMAIL_APP_PASSWORD; });
  test('real addresses are sent to, demo addresses are skipped', async () => {
    await db.emailOutbox.createMany({ data: [
      { to: 'owner@pgverse.test', subject: 'demo', body: 'x' },
      { to: 'someone@realpg.in', subject: 'real', body: 'x' },
    ] });
    await flushEmails();
    expect(sent.map((m) => m.to)).toEqual(['someone@realpg.in']);
    expect((await db.emailOutbox.findFirst({ where: { subject: 'demo' } })).status).toBe('skipped');
    expect((await db.emailOutbox.findFirst({ where: { subject: 'real' } })).status).toBe('sent');
  });
  test('nothing is sent while mail is not configured', async () => {
    delete process.env.GMAIL_USER;
    const url = process.env.SMTP_URL; process.env.SMTP_URL = '';
    await db.emailOutbox.create({ data: { to: 'someone@realpg.in', subject: 'wait', body: 'x' } });
    await flushEmails();
    if (url !== undefined) process.env.SMTP_URL = url;
    expect(sent).toHaveLength(0);
    expect((await db.emailOutbox.findFirst({ where: { subject: 'wait' } })).status).toBe('queued');
  });
});

describe('ID proofs from the PG side', () => {
  test('the owner sees who has no ID, reminds them, and adds one for them', async () => {
    const free = await db.bed.findFirst({ where: { allocations: { none: { endedAt: null } }, bookings: { none: {} } } });
    const c = await checkin(free.id, 'idtest');
    expect(c.status).toBe(201);
    const list = (await get('a', '/owner/tenants')).body;
    const target = list.find((t) => t.email === 'tidtest@t.co');
    expect(target.ids).toEqual([]);
    const r = await post('a', '/ops/documents/remind', {});
    expect(r.status).toBe(200);
    expect(r.body.reminded).toBeGreaterThan(0);
    expect(await db.notification.count({ where: { title: 'Upload your ID proof' } })).toBeGreaterThan(0);
    const up = (consent) => api().post('/api/v1/ops/tenants/' + target.id + '/documents').set(as('a')).field('kind', 'Aadhaar').field('consent', consent).attach('file', png, 'id.png');
    expect((await up('no')).status).toBe(400);
    expect((await up('yes')).status).toBe(201);
    expect((await get('a', '/owner/tenants')).body.find((t) => t.id === target.id).ids).toEqual(['Aadhaar']);
    expect((await api().post('/api/v1/ops/tenants/' + target.id + '/documents').set(as('b')).field('kind', 'Aadhaar').field('consent', 'yes').attach('file', png, 'id.png')).status).toBe(404);
  });
});

describe('adding PGs from the admin logins', () => {
  const pg = (email) => ({
    business: 'Lotus Stays', ownerName: 'Lakshmi', ownerEmail: email, password: 'temporary1', plan: 'Starter', monthlyFee: 1499,
    property: { name: 'Lotus Men PG', city: 'Salem', category: 'Men', upiId: 'lotus@bank', payeeName: 'Lotus', floors: 2, roomsPerFloor: 3, bedsPerRoom: 2, rent: 6000, deposit: 12000 },
  });
  beforeAll(async () => {
    const passwordHash = await hash('password123');
    await db.user.create({ data: { email: 'sa@t.co', name: 'sa', role: 'super_admin', passwordHash } });
    T.sa = await login('sa@t.co');
  });
  test.each(['sa', 'dp'])('%s adds a PG with an owner who can log in and must choose a password', async (who) => {
    const email = `owner-${who}@lotus.co`;
    const r = await post(who, '/platform/pgs', pg(email));
    expect(r.status).toBe(201);
    const t = await login(email, 'temporary1');
    expect((await api().get('/api/v1/owner/properties').set({ Authorization: `Bearer ${t}` })).body.code).toBe('password_change');
    const list = (await get(who, '/platform/pgs')).body.pgs.find((p) => p.id === r.body.id);
    expect(list).toMatchObject({ status: 'active', plan: 'Starter', beds: 12, occupied: 0 });
    expect(list.owner.email).toBe(email);
    expect((await post(who, `/platform/pgs/${r.body.id}/properties`, pg('x@x.co').property)).status).toBe(201);
    expect((await patch(who, `/platform/pgs/${r.body.id}`, { plan: 'Growth', monthlyFee: 1999 })).status).toBe(200);
  });
  test('the same email cannot get two logins, and owners cannot use these routes', async () => {
    expect((await post('sa', '/platform/pgs', pg('owner-sa@lotus.co'))).status).toBe(409);
    expect((await post('a', '/platform/pgs', pg('z@z.co'))).status).toBe(403);
    expect((await get('t', '/platform/pgs')).status).toBe(403);
  });
  test('a notice reaches every active owner', async () => {
    const r = await post('dp', '/platform/broadcast', { title: 'New feature', body: 'ID proofs are now tracked' });
    expect(r.status).toBe(200);
    expect(r.body.sent).toBeGreaterThanOrEqual(2);
    expect(await db.notification.count({ where: { title: 'New feature' } })).toBe(r.body.sent);
  });
});

describe('only five logins', () => {
  const { hash } = require('@node-rs/argon2');
  const login = (role) => api().post('/api/v1/auth/login').send({ email: role + '@five.co', password: 'password123' });
  const as = (token) => ({
    get: (path) => api().get('/api/v1' + path).set('Authorization', 'Bearer ' + token),
    post: (path, body) => api().post('/api/v1' + path).set('Authorization', 'Bearer ' + token).send(body),
  });
  const off = ['manager', 'accountant', 'receptionist', 'guard', 'kitchen', 'housekeeping', 'maintenance', 'guardian', 'support_admin'];
  let property;
  beforeAll(async () => {
    const passwordHash = await hash('password123');
    const org = await db.organization.create({ data: { name: 'Five PG', status: 'active' } });
    property = await db.property.create({ data: { organizationId: org.id, name: 'Five', city: 'Salem', category: 'Men', upiId: 'five@upi', payeeName: 'Five' } });
    for (const role of [...off, 'super_admin', 'dealpost_admin', 'owner', 'warden', 'tenant']) {
      await db.user.create({ data: { email: role + '@five.co', name: role, role, organizationId: org.id, passwordHash, ...(role === 'warden' && { properties: { create: [{ propertyId: property.id }] } }) } });
    }
  });
  afterEach(() => { process.env.ENABLED_ROLES = 'all'; });
  test.each(['super_admin', 'dealpost_admin', 'owner', 'warden', 'tenant'])('%s can log in', async (role) => {
    delete process.env.ENABLED_ROLES;
    expect((await login(role)).status).toBe(200);
  });
  test.each(off)('%s cannot log in', async (role) => {
    delete process.env.ENABLED_ROLES;
    expect((await login(role)).status).toBe(403);
  });
  test('someone already signed in with a switched-off role is cut off at once', async () => {
    const { accessToken } = (await login('manager')).body;
    expect((await as(accessToken).get('/ops/properties')).status).toBe(200);
    delete process.env.ENABLED_ROLES;
    expect((await as(accessToken).get('/ops/properties')).status).toBe(401);
  });
  test('an owner can create a warden login and nothing else', async () => {
    delete process.env.ENABLED_ROLES;
    const owner = as((await login('owner')).body.accessToken);
    const make = (role) => owner.post('/ops/staff', { name: 'New person', email: 'new-' + role + '@five.co', password: 'temporary1', role, propertyIds: [property.id] });
    expect((await make('manager')).status).toBe(400);
    expect((await make('warden')).status).toBe(201);
  });
  test.each(['/ops/enquiries', '/ops/visitors', '/ops/menus', '/ops/laundry', '/ops/inventory', '/ops/maintenance', '/ops/utilities', '/ops/meal-count?date=2026-12-16'])('the warden takes over %s', async (path) => {
    delete process.env.ENABLED_ROLES;
    expect((await as((await login('warden')).body.accessToken).get(path)).status).toBe(200);
  });
  test.each(['/ops/expenses', '/ops/payroll', '/money/reports', '/owner/proofs', '/ops/staff'])('money and logins stay with the owner: %s', async (path) => {
    delete process.env.ENABLED_ROLES;
    expect((await as((await login('warden')).body.accessToken).get(path)).status).toBe(403);
  });
});
