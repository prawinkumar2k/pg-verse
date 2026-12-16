// Push to the Android app through Firebase Cloud Messaging. Off until FCM_SERVICE_ACCOUNT points at a service account key file.
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');

let account, token = null, expires = 0;
function load() {
  if (account !== undefined) return account;
  const file = process.env.FCM_SERVICE_ACCOUNT;
  try { account = file ? JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8')) : null; }
  catch (e) { console.error('FCM_SERVICE_ACCOUNT could not be read:', e.code || e.name); account = null; }
  return account;
}
const enabled = () => !!load();
const reset = () => { account = undefined; token = null; expires = 0; };

async function accessToken() {
  if (token && Date.now() < expires) return token;
  const a = load();
  const assertion = jwt.sign(
    { scope: 'https://www.googleapis.com/auth/firebase.messaging' }, a.private_key,
    { algorithm: 'RS256', issuer: a.client_email, audience: 'https://oauth2.googleapis.com/token', expiresIn: '1h' },
  );
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!r.ok) throw new Error(`Firebase sign-in failed (${r.status})`);
  const d = await r.json();
  token = d.access_token;
  expires = Date.now() + (d.expires_in - 60) * 1000;
  return token;
}

// Returns false when Firebase says this device no longer exists, so the caller can forget it.
async function send(device, title, body) {
  if (!enabled()) return true;
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${load().project_id}/messages:send`, {
    method: 'POST', signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: { token: device, notification: { title, body }, data: { title }, android: { priority: 'HIGH' } } }),
  });
  if (r.status === 404) return false;
  if (!r.ok) throw new Error(`Firebase push failed (${r.status})`);
  return true;
}

module.exports = { enabled, send, reset, accessToken };
