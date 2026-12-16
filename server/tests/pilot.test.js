process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'mysql://root@127.0.0.1:3307/pgverse_test';
process.env.JWT_SECRET = 'test-secret';
process.env.FILE_KEY = 'ab'.repeat(32);
process.env.SMTP_URL = '';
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
  for (const m of ['message', 'receipt', 'paymentProof', 'creditNote', 'rentInvoice', 'depositEntry', 'refund', 'booking', 'enquiry', 'tenantDocument', 'tenantRequest', 'complaint', 'announcement', 'maintenance', 'utility', 'menu', 'mealSkip', 'laundry', 'inventory', 'amenity', 'visitor', 'expense', 'attendance', 'payroll', 'notification', 'emailOutbox', 'jobRun', 'supportTicket', 'platformInvoice', 'platformCost', 'passwordReset', 'allocation', 'tenant', 'bed', 'room', 'memberProperty', 'property', 'loginSession', 'user', 'organization', 'auditLog', 'lead']) await db[m].deleteMany();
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
  test('an unlisted PG is invisible', async () => {
    expect((await api().get(`/api/v1/public/properties/${propA.id}`)).status).toBe(404);
    await patch('a', `/owner/properties/${propA.id}`, { listed: true });
    expect((await api().get('/api/v1/public/properties?q=Erode')).body).toHaveLength(1);
  });
  test('two online bookings for one bed at once: one hold', async () => {
    const r = await Promise.all([book(beds[4].id, '9000000001'), book(beds[4].id, '9000000002')]);
    expect(r.map((x) => x.status).sort()).toEqual([201, 409]);
  });
  test('a held bed cannot be given to a walk-in', async () => {
    expect((await checkin(beds[4].id, 5)).status).toBe(409);
  });
  test('an expired hold is released', async () => {
    await db.booking.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await book(beds[4].id, '9000000003')).status).toBe(201);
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
