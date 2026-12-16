// Creates the first platform login on a fresh production database.
//   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD=... npm run create-admin -w server
//   Set ADMIN_ROLE=dealpost_admin for the Deal Post login (default: super_admin).
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const { hash } = require('@node-rs/argon2');
const { db } = require('../src/db');

(async () => {
  const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password, ADMIN_ROLE: role = 'super_admin' } = process.env;
  if (!email || !password || password.length < 12) throw new Error('Set ADMIN_EMAIL and an ADMIN_PASSWORD of 12+ characters');
  if (!['super_admin', 'support_admin', 'dealpost_admin'].includes(role)) throw new Error('ADMIN_ROLE must be super_admin, support_admin or dealpost_admin');
  await db.user.create({ data: { email: email.toLowerCase(), name: role.replace('_', ' '), role, passwordHash: await hash(password) } });
  console.log('Created ' + role);
})().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => db.$disconnect());
