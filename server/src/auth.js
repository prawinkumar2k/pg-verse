const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { db } = require('./db');
const { ApiError, todayIST } = require('./util');
const { isEnabled } = require('./roles');

const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');
const DAYS_7 = 7 * 24 * 3600 * 1000;
const MFA_ROLES = ['super_admin', 'support_admin', 'dealpost_admin', 'owner'];

async function startSession(res, user) {
  const token = crypto.randomBytes(32).toString('hex');
  await db.loginSession.create({
    data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + DAYS_7) },
  });
  res.cookie('refresh', token, {
    httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production',
    path: '/api/v1/auth', maxAge: DAYS_7,
  });
  return {
    accessToken: jwt.sign({ sub: String(user.id), v: user.tokenVersion }, process.env.JWT_SECRET, { expiresIn: '15m' }),
    user: publicUser(user),
  };
}

const publicUser = (u) => ({
  id: u.id, name: u.name, email: u.email, role: u.role, mfaEnabled: u.mfaEnabled,
  mustChangePassword: u.mustChangePassword,
  mfaRequired: process.env.NODE_ENV === 'production' && MFA_ROLES.includes(u.role) && !u.mfaEnabled,
});

async function currentUser(req) {
  let payload;
  try {
    payload = jwt.verify((req.headers.authorization || '').replace(/^Bearer /, ''), process.env.JWT_SECRET);
  } catch { throw new ApiError(401, 'Please log in again'); }
  const user = await db.user.findUnique({ where: { id: Number(payload.sub) }, include: { organization: true, properties: true } });
  if (!user || !user.active || !isEnabled(user.role) || user.tokenVersion !== payload.v) throw new ApiError(401, 'Please log in again');
  return user;
}

// Seven days after the paid-until date, a PG account becomes read-only. Nothing is deleted.
function lapsed(org) {
  if (!org?.paidUntil) return false;
  const grace = new Date(org.paidUntil.getTime() + 7 * 86400000).toISOString().slice(0, 10);
  return todayIST() > grace;
}

// The role and organization come from the database on every request, never from the browser.
const allow = (...roles) => async (req, res, next) => {
  const user = await currentUser(req);
  if (!roles.includes(user.role)) throw new ApiError(403, 'You do not have access to this');
  if (user.organization && user.organization.status !== 'active') {
    throw new ApiError(403, `This PG account is ${user.organization.status}`);
  }
  const pub = publicUser(user);
  if (pub.mustChangePassword) throw new ApiError(403, 'Change your temporary password first', 'password_change');
  if (pub.mfaRequired) throw new ApiError(403, 'Set up two-step login first', 'mfa_setup');
  const staffWrite = req.method !== 'GET' && !['tenant', 'guardian'].includes(user.role) && !req.baseUrl.endsWith('/support');
  if (staffWrite && lapsed(user.organization)) throw new ApiError(402, 'The subscription has expired, so this account is read-only');
  req.user = user;
  next();
};

const signedIn = async (req, res, next) => { req.user = await currentUser(req); next(); };

module.exports = { startSession, allow, signedIn, hashToken, publicUser, lapsed };
