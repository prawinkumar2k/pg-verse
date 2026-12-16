// Web push: delivers notifications to phones and desktops that installed the app, even when it is closed.
const crypto = require('crypto');
const webpush = require('web-push');
const { db } = require('./db');
const fcm = require('./fcm');

let keys;
// The VAPID key pair is made once and kept in the database, so there is nothing to configure.
async function vapid() {
  if (keys) return keys;
  let row = await db.appSetting.findUnique({ where: { key: 'vapid' } });
  if (!row) {
    await db.appSetting.createMany({ skipDuplicates: true, data: [{ key: 'vapid', value: JSON.stringify(webpush.generateVAPIDKeys()) }] });
    row = await db.appSetting.findUnique({ where: { key: 'vapid' } }); // another process may have won
  }
  return (keys = JSON.parse(row.value));
}

// The server makes requests to the endpoint a browser gives us, so only known push services are accepted.
const SERVICES = ['fcm.googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];
function allowed(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password
      && SERVICES.some((s) => u.hostname === s || u.hostname.endsWith(`.${s}`));
  } catch { return false; }
}

const hashOf = (endpoint) => crypto.createHash('sha256').update(endpoint).digest('hex');

async function save(userId, { endpoint, keys: k }) {
  const data = { userId, endpoint, p256dh: k.p256dh, auth: k.auth };
  // A phone belongs to whoever logged in on it last.
  await db.pushSubscription.upsert({ where: { endpointHash: hashOf(endpoint) }, create: { endpointHash: hashOf(endpoint), ...data }, update: data });
}
const remove = (userId, endpoint) => db.pushSubscription.deleteMany({ where: { userId, endpointHash: hashOf(endpoint) } });

async function send(userIds, title, body) {
  const subs = await db.pushSubscription.findMany({ where: { userId: { in: userIds } } });
  if (!subs.length) return;
  const text = String(body).slice(0, 300);
  const phones = subs.filter((s) => s.endpoint.startsWith('fcm:'));
  await Promise.all(phones.map(async (s) => {
    try {
      if (!(await fcm.send(s.endpoint.slice(4), title, text))) await db.pushSubscription.deleteMany({ where: { id: s.id } });
    } catch (e) { console.error(e.message); }
  }));
  const browsers = subs.filter((s) => !s.endpoint.startsWith('fcm:'));
  if (!browsers.length) return;
  const { publicKey, privateKey } = await vapid();
  const app = process.env.APP_URL || '';
  const options = {
    TTL: 86400, urgency: 'high', timeout: 10000,
    vapidDetails: { subject: app.startsWith('https://') ? app : 'mailto:noreply@pgverse.app', publicKey, privateKey },
  };
  const payload = JSON.stringify({ title, body: text });
  await Promise.all(browsers.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, options);
    } catch (e) {
      // 404 and 410 mean the app was uninstalled or permission was taken back.
      if (e.statusCode === 404 || e.statusCode === 410) await db.pushSubscription.deleteMany({ where: { id: s.id } });
      else console.error('Push failed:', e.statusCode || e.message);
    }
  }));
}

module.exports = { vapid, allowed, save, remove, send };
