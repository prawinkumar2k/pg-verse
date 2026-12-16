const router = require('express').Router();
const crypto = require('crypto');
const { hash, verify } = require('@node-rs/argon2');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { db } = require('../db');
const { startSession, hashToken, signedIn, publicUser } = require('../auth');
const totp = require('../totp');
const push = require('../push');
const fcm = require('../fcm');
const { queueEmail, notifyUsers } = require('../notify');
const { ApiError } = require('../util');
const { isEnabled } = require('../roles');

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 50, skip: () => process.env.NODE_ENV === 'test' });
const newPassword = z.string().min(8, 'Password needs at least 8 characters');

const newCodes = () => Array.from({ length: 10 }, () => crypto.randomBytes(5).toString('hex').replace(/^(.{5})/, '$1-'));
const stored = (codes) => JSON.stringify(codes.map(hashToken));

// Accepts an authenticator code, or one of the recovery codes. A recovery code works once.
async function secondFactor(user, code) {
  if (totp.verify(user.mfaSecret, code)) return true;
  if (!user.recoveryCodes) return false;
  const left = JSON.parse(user.recoveryCodes);
  const h = hashToken(code.trim().toLowerCase());
  if (!left.includes(h)) return false;
  // Conditional on the old value, so the same code cannot be spent by two requests at once.
  const { count } = await db.user.updateMany({ where: { id: user.id, recoveryCodes: user.recoveryCodes }, data: { recoveryCodes: JSON.stringify(left.filter((x) => x !== h)) } });
  return count === 1;
}

async function failed(user) {
  const u = await db.user.update({ where: { id: user.id }, data: { failedLogins: { increment: 1 } } });
  if (u.failedLogins >= 5) {
    await db.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: new Date(Date.now() + 15 * 60 * 1000) } });
  }
}

router.post('/login', limiter, async (req, res) => {
  const { email, password, code } = z.object({ email: z.string().email(), password: z.string().min(1), code: z.string().optional() }).parse(req.body);
  const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user || !user.active) throw new ApiError(401, 'Wrong email or password');
  if (user.lockedUntil && user.lockedUntil > new Date()) throw new ApiError(423, 'Too many wrong tries. Try again in 15 minutes');
  if (!(await verify(user.passwordHash, password))) { await failed(user); throw new ApiError(401, 'Wrong email or password'); }
  if (!isEnabled(user.role)) throw new ApiError(403, 'This type of login is not used any more. Ask your PG owner');
  if (user.mfaEnabled) {
    if (!code) throw new ApiError(401, 'Enter the 6-digit code from your authenticator app', 'mfa');
    if (!(await secondFactor(user, code))) { await failed(user); throw new ApiError(401, 'That code is not right', 'mfa'); }
  }
  await db.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
  res.json(await startSession(res, user));
});

router.post('/refresh', async (req, res) => {
  const token = req.cookies.refresh;
  if (!token) throw new ApiError(401, 'Not logged in');
  const session = await db.loginSession.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
  if (!session || session.expiresAt < new Date() || !session.user.active || !isEnabled(session.user.role)) throw new ApiError(401, 'Not logged in');
  const { count } = await db.loginSession.deleteMany({ where: { id: session.id } });
  if (!count) throw new ApiError(401, 'Not logged in');
  res.json(await startSession(res, session.user));
});

router.post('/logout', async (req, res) => {
  if (req.cookies.refresh) await db.loginSession.deleteMany({ where: { tokenHash: hashToken(req.cookies.refresh) } });
  res.clearCookie('refresh', { path: '/api/v1/auth' }).json({ ok: true });
});

router.post('/signup', limiter, async (req, res) => {
  const b = z.object({
    business: z.string().trim().min(2, 'Enter your PG business name'), name: z.string().trim().min(2, 'Enter your name'),
    email: z.string().email('Enter a valid email').transform((s) => s.toLowerCase()), password: newPassword,
  }).parse(req.body);
  if (await db.user.findUnique({ where: { email: b.email } })) throw new ApiError(409, 'This email already has an account');
  const passwordHash = await hash(b.password);
  await db.$transaction(async (tx) => {
    const org = await tx.organization.create({ data: { name: b.business } });
    await tx.user.create({ data: { email: b.email, name: b.name, passwordHash, role: 'owner', organizationId: org.id } });
  });
  await notifyUsers({ role: 'super_admin' }, 'New PG owner waiting for approval', b.business);
  res.status(201).json({ ok: true });
});

router.post('/forgot', limiter, async (req, res) => {
  const { email } = z.object({ email: z.string().email() }).parse(req.body);
  const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });
  if (user?.active) {
    const token = crypto.randomBytes(32).toString('hex');
    await db.passwordReset.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 3600000) } });
    const base = process.env.APP_URL || 'http://localhost:5173';
    await queueEmail(user.email, 'Reset your PGVERSE password', `Open this link within 1 hour to set a new password:\n${base}/reset#${token}`);
  }
  res.json({ ok: true }); // same answer whether or not the email exists
});

async function setPassword(userId, password) {
  await db.$transaction([
    db.user.update({ where: { id: userId }, data: { passwordHash: await hash(password), mustChangePassword: false, tokenVersion: { increment: 1 }, failedLogins: 0, lockedUntil: null } }),
    db.loginSession.deleteMany({ where: { userId } }),
    db.passwordReset.deleteMany({ where: { userId } }),
    db.pushSubscription.deleteMany({ where: { userId } }),
  ]);
}

router.post('/reset', limiter, async (req, res) => {
  const b = z.object({ token: z.string().min(10), password: newPassword }).parse(req.body);
  const row = await db.passwordReset.findUnique({ where: { tokenHash: hashToken(b.token) } });
  if (!row || row.expiresAt < new Date()) throw new ApiError(400, 'This reset link has expired. Ask for a new one');
  const { count } = await db.passwordReset.deleteMany({ where: { id: row.id } });
  if (!count) throw new ApiError(400, 'This reset link was already used');
  await setPassword(row.userId, b.password);
  res.json({ ok: true });
});

router.post('/password', limiter, signedIn, async (req, res) => {
  const b = z.object({ current: z.string(), password: newPassword }).parse(req.body);
  if (!(await verify(req.user.passwordHash, b.current))) throw new ApiError(400, 'Your current password is not right');
  if (b.current === b.password) throw new ApiError(400, 'Choose a password different from the current one');
  await setPassword(req.user.id, b.password);
  res.json(await startSession(res, await db.user.findUnique({ where: { id: req.user.id } })));
});

router.post('/mfa/setup', signedIn, async (req, res) => {
  if (req.user.mfaEnabled) throw new ApiError(409, 'Two-step login is already on');
  const secret = totp.newSecret();
  await db.user.update({ where: { id: req.user.id }, data: { mfaSecret: secret } });
  res.json({ secret, uri: `otpauth://totp/PGVERSE:${encodeURIComponent(req.user.email)}?secret=${secret}&issuer=PGVERSE` });
});

router.post('/mfa/enable', limiter, signedIn, async (req, res) => {
  const { code } = z.object({ code: z.string() }).parse(req.body);
  if (!totp.verify(req.user.mfaSecret, code)) throw new ApiError(400, 'That code is not right');
  const codes = newCodes();
  const { count } = await db.user.updateMany({ where: { id: req.user.id, mfaEnabled: false }, data: { mfaEnabled: true, recoveryCodes: stored(codes) } });
  if (!count) throw new ApiError(409, 'Two-step login is already on');
  res.json({ ...publicUser({ ...req.user, mfaEnabled: true }), recoveryCodes: codes });
});

router.post('/mfa/recovery-codes', limiter, signedIn, async (req, res) => {
  const { code } = z.object({ code: z.string() }).parse(req.body);
  if (!req.user.mfaEnabled || !totp.verify(req.user.mfaSecret, code)) throw new ApiError(400, 'That code is not right');
  const codes = newCodes();
  await db.user.update({ where: { id: req.user.id }, data: { recoveryCodes: stored(codes) } });
  res.json({ recoveryCodes: codes });
});

router.post('/mfa/disable', limiter, signedIn, async (req, res) => {
  const { code } = z.object({ code: z.string() }).parse(req.body);
  if (!(await secondFactor(req.user, code))) throw new ApiError(400, 'That code is not right');
  const user = await db.user.update({ where: { id: req.user.id }, data: { mfaEnabled: false, mfaSecret: null, recoveryCodes: null } });
  res.json(publicUser(user));
});

router.get('/notifications', signedIn, async (req, res) => {
  res.json(await db.notification.findMany({ where: { userId: req.user.id }, orderBy: { id: 'desc' }, take: 30 }));
});
router.post('/notifications/read', signedIn, async (req, res) => {
  await db.notification.updateMany({ where: { userId: req.user.id, readAt: null }, data: { readAt: new Date() } });
  res.json({ ok: true });
});

const endpoint = z.string().max(2000).refine(push.allowed, 'This browser\'s push service is not supported');
router.get('/push/key', signedIn, async (req, res) => res.json({ key: (await push.vapid()).publicKey, fcm: fcm.enabled() }));
router.post('/push/device', signedIn, async (req, res) => {
  const { token } = z.object({ token: z.string().regex(/^[\w:-]{20,1500}$/, 'That is not a device token') }).parse(req.body);
  await push.save(req.user.id, { endpoint: `fcm:${token}`, keys: { p256dh: 'fcm', auth: 'fcm' } });
  res.json({ ok: true });
});
router.post('/push/subscribe', signedIn, async (req, res) => {
  const b = z.object({ endpoint, keys: z.object({ p256dh: z.string().min(10).max(190), auth: z.string().min(10).max(190) }) }).parse(req.body);
  await push.save(req.user.id, b);
  res.json({ ok: true });
});
router.post('/push/unsubscribe', signedIn, async (req, res) => {
  const b = z.object({ endpoint: z.string().max(2000) }).parse(req.body);
  await push.remove(req.user.id, b.endpoint);
  res.json({ ok: true });
});
router.post('/push/test', limiter, signedIn, async (req, res) => {
  await notifyUsers({ id: req.user.id }, 'PGVERSE', 'Notifications are working on this device.');
  res.json({ ok: true });
});

module.exports = router;
