// The Windows app has no web push, and neither does the Android app until Firebase is set up,
// so they check for new notifications themselves and hand them to the system.
import { useEffect } from 'react';
import { api } from '../api';
import { isAndroidApp, setupAndroidNotifications, showLocal } from '../native';
import { openFor } from '../open';

function show(n) {
  if (isAndroidApp) return showLocal(n);
  const toast = new Notification(n.title, { body: n.body, icon: '/icon-192.png' });
  toast.onclick = () => { window.pgverseDesktop.show(); openFor(n.title); };
}

export function DesktopNotifications() {
  useEffect(() => {
    if (!window.pgverseDesktop && !isAndroidApp) return;
    let seen = null;
    let stopped = false;
    let timer = null;
    const check = async () => {
      const list = await api('/auth/notifications').catch(() => null);
      if (!list || stopped) return;
      const newest = list[0]?.id ?? 0;
      // The first answer is the starting point: old notifications are not replayed at login.
      const fresh = seen === null ? [] : list.filter((n) => n.id > seen && !n.readAt).slice(0, 3).reverse();
      seen = Math.max(seen ?? 0, newest);
      fresh.forEach(show);
    };
    (isAndroidApp ? setupAndroidNotifications() : Promise.resolve(false)).then((pushed) => {
      if (pushed || stopped) return;
      check();
      timer = setInterval(check, 15000);
    });
    return () => { stopped = true; clearInterval(timer); };
  }, []);
  return null;
}
