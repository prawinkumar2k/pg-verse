import { api } from './api';

export const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

// Chrome and Edge offer the install dialog through this event, often before any page asks for it.
let prompt = null;
const listeners = new Set();
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; listeners.forEach((f) => f()); });
window.addEventListener('appinstalled', () => { prompt = null; listeners.forEach((f) => f()); });
export const canInstall = () => !!prompt;
export const onInstallChange = (f) => { listeners.add(f); return () => listeners.delete(f); };
export async function install() {
  const p = prompt;
  prompt = null;
  await p.prompt();
  listeners.forEach((f) => f());
}

const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// Registers this device for the logged-in user. Safe to call again; overlapping calls share one registration.
let enabling = null;
export function enablePush() {
  enabling ??= register().finally(() => { enabling = null; });
  return enabling;
}

async function register() {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked. Allow them for this site in your browser settings');
  const reg = await navigator.serviceWorker.ready;
  const { key } = await api('/auth/push/key');
  const sub = (await reg.pushManager.getSubscription())
    || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }));
  await api('/auth/push/subscribe', { body: sub.toJSON() });
}

// On logout, so the next person to use this phone does not see this account's notifications.
export async function disablePush() {
  if (!supported) return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await api('/auth/push/unsubscribe', { body: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe();
}
