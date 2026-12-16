import { useEffect, useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { api } from '../api';
import { Button, useToast } from '../ui';
import { enablePush, isAndroidApp, isIOS, isInstalled, supported } from '../push';

function useEnable() {
  const toast = useToast();
  const [permission, setPermission] = useState(supported ? Notification.permission : 'unsupported');
  const enable = async () => {
    try { await enablePush(); toast('Notifications are on for this device'); }
    catch (e) { toast(e.message || 'Could not turn on notifications', false); }
    setPermission(Notification.permission);
  };
  return { permission, enable, toast };
}

// Asked once, on the dashboard. A device that already said yes is re-registered for whoever just logged in.
export function NotificationPrompt() {
  const { permission, enable } = useEnable();
  const [hidden, setHidden] = useState(() => localStorage.getItem('pushPromptDismissed') === '1');
  useEffect(() => {
    if (supported && Notification.permission === 'granted') enablePush().catch(() => {});
  }, []);
  if (!supported || permission !== 'default' || hidden) return null;
  const dismiss = () => { localStorage.setItem('pushPromptDismissed', '1'); setHidden(true); };
  return (
    <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-lime-500/40 bg-lime-50 p-3">
      <BellRing size={20} className="text-lime-700" />
      <p className="min-w-40 flex-1 text-sm text-slate-700">Get rent, payment and message alerts on this device, even when the app is closed.</p>
      <Button onClick={enable}>Turn on</Button>
      <button onClick={dismiss} aria-label="Not now" className="rounded-lg p-2 hover:bg-slate-900/[0.06]"><X size={16} /></button>
    </div>
  );
}

export function NotificationSettings() {
  const { permission, enable, toast } = useEnable();
  const test = async () => {
    try { await enablePush(); await api('/auth/push/test', { method: 'POST' }); toast('Sent. It should appear in a few seconds'); }
    catch (e) { toast(e.message, false); }
  };
  return (
    <div>
      <h4 className="text-sm font-medium">App notifications</h4>
      {window.pgverseDesktop || isAndroidApp ? (
        <p className="mt-2 text-xs text-slate-600">{isAndroidApp ? 'You get notifications while PGVERSE is running on this phone. Allow them when Android asks.' : 'Notifications are on. Keep PGVERSE running in the system tray to receive them.'}</p>
      ) : permission === 'unsupported' ? (
        <p className="mt-2 text-xs text-slate-600">{isIOS && !isInstalled() ? 'On iPhone, first add PGVERSE to your home screen (see the Download page), then open it from there.' : 'This browser cannot show app notifications.'}</p>
      ) : permission === 'denied' ? (
        <p className="mt-2 text-xs text-slate-600">Notifications are blocked. Allow them for this site in your browser settings.</p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {permission === 'granted'
            ? <Button type="button" variant="ghost" onClick={test}>Send a test notification</Button>
            : <Button type="button" onClick={enable}>Turn on for this device</Button>}
        </div>
      )}
    </div>
  );
}
