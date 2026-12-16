// Everything the Android app (Capacitor) needs that a browser does by itself.
import { registerPlugin } from '@capacitor/core';
import { api } from './api';
import { openFor } from './open';

export const isAndroidApp = !!window.Capacitor?.isNativePlatform?.();
const plugin = (name) => registerPlugin(name);
const LocalNotifications = isAndroidApp ? plugin('LocalNotifications') : null;
const Filesystem = isAndroidApp ? plugin('Filesystem') : null;
const Share = isAndroidApp ? plugin('Share') : null;
const Push = isAndroidApp ? plugin('PushNotifications') : null;

const base64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result.slice(r.result.indexOf(',') + 1));
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

const extensions = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg' };

// Android's WebView cannot download a file, so it is handed to the share sheet: save it, or open it in any app.
export async function shareFile(blob, name) {
  const safe = (name || `pgverse.${extensions[blob.type] || 'bin'}`).replace(/[\\/:*?"<>|]/g, '_');
  const { uri } = await Filesystem.writeFile({ path: safe, data: await base64(blob), directory: 'CACHE' });
  await Share.share({ title: safe, files: [uri] }).catch((e) => { if (!/cancel/i.test(e?.message)) throw e; });
}

function handleLink(a) {
  if (!a?.href?.startsWith('blob:')) return false;
  const name = a.download;
  fetch(a.href).then((r) => r.blob()).then((b) => shareFile(b, name)).catch((e) => window.alert(`Could not open the file: ${e.message}`));
  return true;
}

// There is no printing in the WebView either, so a receipt is shared as a picture.
function shareReceipt() {
  const lines = (document.querySelector('.printable')?.innerText || '').split('\n').filter((l) => l.trim());
  if (!lines.length) return;
  const canvas = Object.assign(document.createElement('canvas'), { width: 900, height: 140 + lines.length * 64 });
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#0f172a'; g.font = '34px sans-serif';
  lines.forEach((line, i) => g.fillText(line, 60, 110 + i * 64, 780));
  canvas.toBlob((b) => shareFile(b, 'pgverse-receipt.png').catch((e) => window.alert(e.message)), 'image/png');
}

if (isAndroidApp) {
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (!handleLink(this)) click.call(this); };
  document.addEventListener('click', (e) => { if (handleLink(e.target.closest?.('a'))) e.preventDefault(); }, true);
  window.print = shareReceipt;
  LocalNotifications.addListener('localNotificationActionPerformed', (e) => openFor(e.notification.title));
  Push.addListener('pushNotificationActionPerformed', (e) => { const t = e.notification.data?.title; if (t) openFor(t); });
}

// True when this APK was built with Firebase and the server has Firebase keys: then push replaces polling.
let registering = null;
export function setupAndroidNotifications() {
  registering ??= (async () => {
    const { fcm } = await api('/auth/push/key');
    if (!fcm || !navigator.userAgent.includes('PGVERSE-FCM')) {
      await LocalNotifications.requestPermissions();
      return false;
    }
    if ((await Push.requestPermissions()).receive !== 'granted') return true;
    await Push.removeAllListeners();
    Push.addListener('pushNotificationActionPerformed', (e) => { const t = e.notification.data?.title; if (t) openFor(t); });
    Push.addListener('registration', ({ value }) => {
      localStorage.setItem('fcmToken', value);
      api('/auth/push/device', { body: { token: value } }).catch(() => {});
    });
    await Push.register();
    return true;
  })().catch(() => { registering = null; return false; });
  return registering;
}

export async function forgetAndroidDevice() {
  registering = null;
  const token = isAndroidApp && localStorage.getItem('fcmToken');
  if (!token) return;
  await api('/auth/push/unsubscribe', { body: { endpoint: `fcm:${token}` } });
  localStorage.removeItem('fcmToken');
}

export const showLocal = (n) => LocalNotifications.schedule({ notifications: [{ id: n.id, title: n.title, body: n.body }] }).catch(() => {});
