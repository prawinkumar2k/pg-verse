const nodemailer = require('nodemailer');
const { db } = require('./db');
const push = require('./push');
const { enabledRoles } = require('./roles');

const queueEmail = (to, subject, body, client = db) => client.emailOutbox.create({ data: { to, subject, body } });

async function notifyUsers(where, title, body, { email = false } = {}) {
  const users = await db.user.findMany({ where: { ...where, active: true, AND: [{ role: { in: enabledRoles() } }] }, select: { id: true, email: true } });
  if (!users.length) return;
  await db.notification.createMany({ data: users.map((u) => ({ userId: u.id, title, body: body.slice(0, 490) })) });
  // Not awaited: a slow push service must not slow down the request that caused the notification.
  push.send(users.map((u) => u.id), title, body).catch((e) => console.error('Push failed:', e.message));
  if (email) await db.emailOutbox.createMany({ data: users.map((u) => ({ to: u.email, subject: title, body })) });
}

// Staff of one property: the owner plus anyone assigned to it, filtered by role.
const staffOf = (organizationId, propertyId, roles) => ({
  organizationId, role: { in: roles },
  OR: [{ role: 'owner' }, { properties: { some: { propertyId } } }],
});

// Either a Gmail address with an app password, or any SMTP server.
function mailer() {
  const { GMAIL_USER: user, GMAIL_APP_PASSWORD: pass, SMTP_URL: url, MAIL_FROM } = process.env;
  if (user && pass) return { transport: nodemailer.createTransport({ service: 'gmail', auth: { user, pass: pass.replace(/\s/g, '') } }), from: MAIL_FROM || `PGVERSE <${user}>` };
  if (url) return { transport: nodemailer.createTransport(url), from: MAIL_FROM };
  return null;
}

// Addresses that can never receive mail, such as the demo accounts. Sending to them only produces bounces.
const undeliverable = (to) => /[@.](test|invalid|example|localhost|example\.(com|net|org))$/i.test(to);

let flushing = false;
// Sends queued emails once mail is configured. Without it they stay queued in the EmailOutbox table.
async function flushEmails() {
  const m = mailer();
  if (!m || flushing) return;
  flushing = true;
  try {
    const rows = await db.emailOutbox.findMany({ where: { status: 'queued' }, take: 50 });
    for (const row of rows) {
      // Claimed first, so a second server process does not send the same email.
      const { count } = await db.emailOutbox.updateMany({ where: { id: row.id, status: 'queued' }, data: { status: 'sending' } });
      if (!count) continue;
      if (undeliverable(row.to)) { await db.emailOutbox.update({ where: { id: row.id }, data: { status: 'skipped', body: '' } }); continue; }
      try {
        await m.transport.sendMail({ from: m.from, to: row.to, subject: row.subject, text: row.body });
        await db.emailOutbox.update({ where: { id: row.id }, data: { status: 'sent', body: '' } });
      } catch (e) {
        console.error('Email failed:', e.code || e.message);
        await db.emailOutbox.update({ where: { id: row.id }, data: { attempts: { increment: 1 }, status: row.attempts >= 4 ? 'failed' : 'queued' } });
      }
    }
  } finally { flushing = false; }
}

module.exports = { queueEmail, notifyUsers, staffOf, flushEmails, mailer };
