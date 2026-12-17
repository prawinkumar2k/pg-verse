import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AnimatePresence, animate, motion, useReducedMotion } from 'motion/react';
import { Bell, Building2, CheckCircle2, Languages, LogOut, Settings, X, XCircle } from 'lucide-react';
import { api } from './api';
import { onOpen, tabFor } from './open';
import { otherLang, toggleLang } from './i18n';
import { AccountSettings } from './pages/Account';
import { NotificationPrompt } from './components/AppNotifications';
import { DesktopNotifications } from './components/DesktopNotifications';

export const inr = (n) => '₹' + Number(n).toLocaleString('en-IN');
export const day = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function useData(path) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const reload = useCallback(
    () => api(path).then((d) => { setData(d); setError(null); }).catch((e) => setError(e.message)),
    [path],
  );
  useEffect(() => { reload(); }, [reload]);
  return { data, error, reload };
}

const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function Toasts({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((message, ok = true) => {
    const id = Math.random();
    setItems((x) => [...x, { id, message, ok }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 3800);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-20 left-5 right-5 z-50 flex flex-col items-end gap-2 pointer-events-none md:bottom-5 md:left-auto md:max-w-md">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div key={t.id} layout initial={{ opacity: 0, x: 60, scale: 0.9 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: 60 }}
              className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm shadow-xl backdrop-blur ${t.ok ? 'border-lime-500/40 bg-lime-50/95 text-lime-800' : 'border-rose-400/30 bg-rose-50/95 text-rose-800'}`}>
              {t.ok ? <CheckCircle2 size={18} /> : <XCircle size={18} />}{t.message}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

export function CountUp({ value, money }) {
  const ref = useRef(null);
  const prev = useRef(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    const show = (v) => { if (ref.current) ref.current.textContent = money ? inr(Math.round(v)) : String(Math.round(v)); };
    if (reduced) { show(value); return; }
    const c = animate(prev.current, value, { duration: 1, ease: [0.16, 1, 0.3, 1], onUpdate: show });
    prev.current = value;
    return () => c.stop();
  }, [value, money, reduced]);
  return <span ref={ref} />;
}

export const Card = ({ className = '', delay = 0, ...p }) => (
  <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
    className={`rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-14px_rgba(15,23,42,0.14)] ${className}`} {...p} />
);

const tiles = {
  'text-lime-700': 'bg-lime-100', 'text-rose-700': 'bg-rose-100', 'text-amber-700': 'bg-amber-100', 'text-sky-700': 'bg-sky-100', 'text-violet-700': 'bg-violet-100', 'text-emerald-700': 'bg-emerald-100',
};
export function Stat({ label, value, money, icon: Icon, delay, accent = 'text-lime-700' }) {
  return (
    <Card delay={delay} whileHover={{ y: -4 }} className="relative overflow-hidden">
      <div className={`pointer-events-none absolute -right-6 -top-8 h-24 w-24 rounded-full opacity-60 blur-2xl ${tiles[accent] || 'bg-slate-100'}`} />
      <div className="relative flex items-center gap-3">
        {Icon && <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${tiles[accent] || 'bg-slate-100'} ${accent}`}><Icon size={21} /></span>}
        <div className="min-w-0">
          <div className="truncate text-xs text-slate-600">{label}</div>
          <div className="text-2xl font-bold tabular-nums tracking-tight"><CountUp value={value} money={money} /></div>
        </div>
      </div>
    </Card>
  );
}

// The coloured banner at the top of a dashboard.
export function Hero({ title, sub, children }) {
  return (
    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
      className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-900 p-6 text-white shadow-xl shadow-slate-900/10 md:p-8">
      <div className="aurora pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full bg-lime-400/30 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 left-1/3 h-60 w-60 rounded-full bg-sky-400/20 blur-3xl" />
      <div className="relative">
        <h1 className="!text-2xl md:!text-3xl">{title}</h1>
        {sub && <p className="mt-1.5 max-w-xl text-sm text-slate-300">{sub}</p>}
        {children && <div className="mt-5 flex flex-wrap items-center gap-3">{children}</div>}
      </div>
    </motion.div>
  );
}

export function Button({ variant = 'primary', className = '', ...p }) {
  const styles = {
    primary: 'bg-gradient-to-b from-lime-300 to-lime-400 text-slate-950 shadow-sm shadow-lime-600/25 hover:from-lime-300 hover:to-lime-300',
    ghost: 'border border-slate-300 text-slate-800 hover:bg-slate-900/[0.06]',
    danger: 'border border-rose-400/30 text-rose-700 hover:bg-rose-500/15',
  };
  return <motion.button whileTap={{ scale: 0.96 }} className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-colors disabled:opacity-40 ${styles[variant]} ${className}`} {...p} />;
}

export function Field({ label, ...p }) {
  return (
    <label className="block text-xs text-slate-600">{label}
      <input className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-lime-600 focus:ring-2 focus:ring-lime-500/20" {...p} />
    </label>
  );
}

export function Area({ label, ...p }) {
  return (
    <label className="block text-xs text-slate-600">{label}
      <textarea className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-lime-600 focus:ring-2 focus:ring-lime-500/20" {...p} />
    </label>
  );
}

export function Select({ label, options, ...p }) {
  return (
    <label className="block text-xs text-slate-600">{label}
      <select className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-lime-600" {...p}>
        {options.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, String(o).replace(/_/g, ' ')]; return <option key={v} value={v}>{t}</option>; })}
      </select>
    </label>
  );
}

const good = 'bg-lime-400/15 text-lime-700', wait = 'bg-amber-400/15 text-amber-700', bad = 'bg-rose-400/15 text-rose-700';
const tones = {
  approved: good, active: good, paid: good, resolved: good, done: good, available: good, present: good, delivered: good, confirmed: good,
  pending: wait, requested: wait, open: wait, assigned: wait, in_progress: wait, held: wait, due: wait, unpaid: wait, scheduled: wait, new: wait,
  rejected: bad, suspended: bad, denied: bad, lost: bad, absent: bad, expired: bad, cancelled: bad, unavailable: bad,
};
export function Badge({ status }) {
  return <span className={`rounded-full px-2.5 py-1 text-[11px] font-medium capitalize ${tones[status] || 'bg-slate-900/[0.06]'}`}>{String(status).replace(/_/g, ' ')}</span>;
}

function Notifications({ onPick }) {
  const { data, reload } = useData('/auth/notifications');
  const [open, setOpen] = useState(false);
  useEffect(() => { const t = setInterval(reload, 20000); return () => clearInterval(t); }, [reload]);
  const unread = data?.filter((n) => !n.readAt).length || 0;
  const close = async () => {
    setOpen(false);
    if (unread) { await api('/auth/notifications/read', { method: 'POST' }).catch(() => {}); reload(); }
  };
  return (
    <>
      <button onClick={() => setOpen(true)} aria-label="Notifications" className="relative rounded-lg p-2 hover:bg-slate-900/[0.06] md:hover:bg-white/10">
        <motion.span key={unread} className="block" animate={unread ? { rotate: [0, -18, 16, -10, 6, 0] } : {}} transition={{ duration: 0.7 }}><Bell size={18} /></motion.span>
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-rose-500 text-white px-1 text-[10px] font-semibold">{unread}</span>}
      </button>
      <Modal open={open} onClose={close} title="Notifications">
        {!data?.length && <p className="text-sm text-slate-500">Nothing new.</p>}
        <ul className="space-y-2">
          {data?.map((n) => (
            <li key={n.id} role="button" tabIndex={0} onClick={() => { close(); onPick(n.title); }} onKeyDown={(e) => { if (e.key === 'Enter') { close(); onPick(n.title); } }}
              className={`cursor-pointer rounded-xl border p-3 transition-colors hover:border-lime-600 ${n.readAt ? 'border-slate-100' : 'border-lime-500/40 bg-lime-300/5'}`}>
              <div className="text-sm font-medium">{n.title}</div>
              <div className="mt-0.5 break-words text-xs text-slate-600">{n.body}</div>
              <div className="mt-1 text-[10px] text-slate-500">{day(n.createdAt)}</div>
            </li>
          ))}
        </ul>
      </Modal>
    </>
  );
}

export function Modal({ open, onClose, title, children, size = 'md' }) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-40 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div initial={{ scale: 0.92, y: 24 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, opacity: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 26 }}
            className={`max-h-[90dvh] w-full overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl ${size === 'lg' ? 'max-w-2xl' : 'max-w-md'}`} onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold">{title}</h3>
              <button onClick={onClose} aria-label="Close" className="rounded-lg p-1 hover:bg-slate-900/[0.06]"><X size={18} /></button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Loading({ error }) {
  if (error) return <div className="p-10 text-center text-rose-700">{error}</div>;
  return (
    <div className="grid place-items-center p-20">
      <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: 'linear' }} className="h-9 w-9 rounded-full border-2 border-slate-200 border-t-lime-600" />
    </div>
  );
}

export const Logo = () => (
  <div className="flex items-center gap-2 font-semibold tracking-wide">
    <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-lime-300 to-emerald-400 text-slate-950 shadow-md shadow-lime-500/30"><Building2 size={20} /></span>
    PGVERSE
  </div>
);

export function Shell({ user, onLogout, tabs, tab, setTab, children }) {
  const [settings, setSettings] = useState(false);
  const latest = useRef();
  latest.current = (title) => { const id = tabFor(title, tabs); if (id) setTab(id); };
  useEffect(() => onOpen((title) => latest.current(title)), []);
  return (
    <div className="min-h-screen md:flex">
      <aside className="flex flex-col gap-6 p-4 md:sticky md:top-0 md:h-dvh md:w-64 md:shrink-0 md:self-start md:bg-gradient-to-b md:from-slate-900 md:via-slate-900 md:to-emerald-950 md:text-slate-200">
        <div className="flex items-center justify-between"><Logo /><div className="flex items-center"><button onClick={toggleLang} data-no-i18n className="flex items-center gap-1 rounded-lg p-2 text-[11px] text-slate-600 hover:bg-slate-900/[0.06] md:text-slate-300 md:hover:bg-white/10"><Languages size={16} />{otherLang}</button><Notifications onPick={(t) => latest.current(t)} /></div></div>
        <nav className="fixed inset-x-0 bottom-0 z-30 flex gap-1 overflow-x-auto border-t border-slate-200 bg-white px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] [scrollbar-width:none] md:static md:min-h-0 md:flex-1 md:flex-col md:overflow-x-hidden md:overflow-y-auto md:border-0 md:bg-transparent md:p-0">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => setTab(id)} className={`relative flex min-w-[4.75rem] shrink-0 flex-col items-center gap-1 whitespace-nowrap rounded-xl px-2 py-1.5 text-[10px] transition-colors md:min-w-0 md:flex-row md:gap-3 md:px-3 md:py-2.5 md:text-sm ${tab === id ? 'text-slate-950' : 'text-slate-600 hover:text-slate-900 md:text-slate-300 md:hover:bg-white/[0.07] md:hover:text-white'}`}>
              {tab === id && <motion.span layoutId="nav" className="absolute inset-0 rounded-xl bg-gradient-to-r from-lime-300 to-lime-400 shadow-md shadow-lime-500/20" transition={{ type: 'spring', stiffness: 400, damping: 32 }} />}
              <Icon size={18} className="relative" /><span className="relative">{label}</span>
            </button>
          ))}
        </nav>
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 p-3 md:mt-auto md:border-white/10 md:bg-white/[0.06]">
          <div className="min-w-0">
            <div className="truncate text-sm font-medium md:text-white">{user.name}</div>
            <div className="text-[11px] capitalize text-slate-600 md:text-lime-300">{{ super_admin: 'Super Admin', dealpost_admin: 'Admin', owner: 'PG Owner' }[user.role] || user.role.replace('_', ' ')}</div>
          </div>
          <div className="flex">
            <button onClick={() => setSettings(true)} aria-label="Account settings" className="rounded-lg p-2 hover:bg-slate-900/[0.06] md:hover:bg-white/10"><Settings size={18} /></button>
            <button onClick={onLogout} aria-label="Log out" className="rounded-lg p-2 hover:bg-slate-900/[0.06] md:hover:bg-white/10"><LogOut size={18} /></button>
          </div>
        </div>
      </aside>
      <Modal open={settings} onClose={() => setSettings(false)} title="Account & security">
        <AccountSettings user={user} />
      </Modal>
      <main className="min-w-0 flex-1 p-4 pb-28 md:p-8">
        <NotificationPrompt />
        <DesktopNotifications />
        <AnimatePresence mode="wait">
          <motion.div key={tab} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.22 }}>
            {children}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
