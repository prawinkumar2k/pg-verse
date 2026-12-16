// One-time codes that prove a visitor owns the mobile number before they can hold a bed.
const crypto = require('crypto');
const { db } = require('./db');
const sms = require('./sms');
const { ApiError } = require('./util');

const hash = (phone, code) => crypto.createHmac('sha256', process.env.JWT_SECRET).update(`${phone}:${code}`).digest('hex');
const HOUR = 3600000;

async function request(phone) {
  const live = sms.enabled('otp');
  if (!live && process.env.NODE_ENV === 'production') throw new ApiError(503, 'Online booking is not available right now. Please send an enquiry instead');
  const now = new Date();
  const row = await db.otp.findUnique({ where: { phone } });
  const sameHour = row && now - row.windowStart < HOUR;
  if (row && now - row.sentAt < 30000) throw new ApiError(429, 'A code was just sent. Wait 30 seconds and try again');
  if (sameHour && row.sent >= 5) throw new ApiError(429, 'Too many codes for this number. Try again in an hour');
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const data = {
    codeHash: hash(phone, code), expiresAt: new Date(now.getTime() + 10 * 60000), attempts: 0, sentAt: now,
    sent: sameHour ? row.sent + 1 : 1, windowStart: sameHour ? row.windowStart : now,
  };
  await db.otp.upsert({ where: { phone }, create: { phone, ...data }, update: data });
  if (live) {
    try { await sms.send('otp', phone, { otp: code }); }
    catch (e) { console.error(e.message); throw new ApiError(502, 'We could not send the SMS. Try again in a minute'); }
    return {};
  }
  // Development only: with no SMS provider, the code is shown on screen.
  return { devCode: code };
}

async function verify(phone, code) {
  // Counting the attempt first, in one conditional update, keeps parallel guesses within the limit.
  const { count } = await db.otp.updateMany({ where: { phone, attempts: { lt: 5 }, expiresAt: { gt: new Date() } }, data: { attempts: { increment: 1 } } });
  if (!count) throw new ApiError(400, 'This code has expired. Ask for a new one');
  const row = await db.otp.findUnique({ where: { phone } });
  if (row?.codeHash !== hash(phone, code)) throw new ApiError(400, 'That code is not right');
  // Burn the code but keep the row, so the hourly send limit still counts.
  await db.otp.update({ where: { phone }, data: { expiresAt: new Date(0) } });
}

module.exports = { request, verify };
