// The Windows and Android apps have no web push, so they check for new notifications themselves
// and hand them to the system. On Windows this keeps going from the system tray; on Android, while the app is running.
import { useEffect } from 'react';
import { api } from '../api';
import { isAndroidApp } from '../push';

const local = (method, options = {}) => window.Capacitor.nativePromise('LocalNotifications', method, options);

function show(n) {
  if (isAndroidApp) return local('schedule', { notifications: [{ id: n.id, title: n.title, body: n.body }] }).catch(() => {});
  const toast = new Notification(n.title, { body: n.body, icon: '/icon-192.png' });
  toast.onclick = () => window.pgverseDesktop.show();
}

export function DesktopNotifications() {
  useEffect(() => {
    if (!window.pgverseDesktop && !isAndroidApp) return;
    if (isAndroidApp) local('requestPermissions').catch(() => {});
    let seen = null;
    let stopped = false;
    const check = async () => {
      const list = await api('/auth/notifications').catch(() => null);
      if (!list || stopped) return;
      const newest = list[0]?.id ?? 0;
      // The first answer is the starting point: old notifications are not replayed at login.
      const fresh = seen === null ? [] : list.filter((n) => n.id > seen && !n.readAt).slice(0, 3).reverse();
      seen = Math.max(seen ?? 0, newest);
      fresh.forEach(show);
    };
    check();
    const timer = setInterval(check, 15000);
    return () => { stopped = true; clearInterval(timer); };
  }, []);
  return null;
}
