const nodemailer = require('nodemailer');
const { db } = require('./db');
const push = require('./push');

const queueEmail = (to, subject, body, client = db) => client.emailOutbox.create({ data: { to, subject, body } });

async function notifyUsers(where, title, body, { email = false } = {}) {
  const users = await db.user.findMany({ where: { ...where, active: true }, select: { id: true, email: true } });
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

// Sends queued emails when SMTP_URL is set. Without it they stay queued in the EmailOutbox table.
async function flushEmails() {
  if (!process.env.SMTP_URL) return;
  const transport = nodemailer.createTransport(process.env.SMTP_URL);
  const rows = await db.emailOutbox.findMany({ where: { status: 'queued' }, take: 50 });
  for (const m of rows) {
    try {
      await transport.sendMail({ from: process.env.MAIL_FROM, to: m.to, subject: m.subject, text: m.body });
      await db.emailOutbox.update({ where: { id: m.id }, data: { status: 'sent', body: '' } });
    } catch (e) {
      console.error('Email failed:', e.message);
      await db.emailOutbox.update({ where: { id: m.id }, data: { attempts: { increment: 1 }, status: m.attempts >= 4 ? 'failed' : 'queued' } });
    }
  }
}

module.exports = { queueEmail, notifyUsers, staffOf, flushEmails };
