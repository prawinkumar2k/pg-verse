// RFC 6238 time-based one-time passwords (SHA-1, 6 digits, 30 seconds).
const crypto = require('crypto');
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const newSecret = () => Array.from(crypto.randomBytes(32), (b) => ALPHABET[b & 31]).join('');

function decode(secret) {
  let bits = '';
  for (const ch of secret) bits += ALPHABET.indexOf(ch).toString(2).padStart(5, '0');
  return Buffer.from((bits.match(/.{8}/g) || []).map((b) => parseInt(b, 2)));
}

function code(secret, step = Math.floor(Date.now() / 30000)) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', decode(secret)).update(msg).digest();
  const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

function verify(secret, input) {
  if (!secret || !/^\d{6}$/.test(input || '')) return false;
  const now = Math.floor(Date.now() / 30000);
  return [-1, 0, 1].some((d) => crypto.timingSafeEqual(Buffer.from(code(secret, now + d)), Buffer.from(input)));
}

module.exports = { newSecret, code, verify };
