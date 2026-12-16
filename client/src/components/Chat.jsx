import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Send } from 'lucide-react';
import { api } from '../api';
import { Button, Card, Loading, useData, useToast } from '../ui';

const time = (d) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function Conversation({ path, me, canSend = true }) {
  const { data, error, reload } = useData(path);
  const toast = useToast();
  const [text, setText] = useState('');
  const end = useRef(null);
  useEffect(() => { const t = setInterval(reload, 5000); return () => clearInterval(t); }, [reload]);
  const count = data?.length;
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [count]);
  if (!data) return <Loading error={error} />;
  async function send(e) {
    e.preventDefault();
    if (!text.trim()) return;
    try { await api(path, { body: { body: text } }); setText(''); reload(); } catch (err) { toast(err.message, false); }
  }
  return (
    <Card className="!p-0">
      <div className="h-[52vh] space-y-3 overflow-y-auto p-4">
        {data.length === 0 && <p className="pt-10 text-center text-sm text-slate-500">No messages yet. Say vanakkam 👋</p>}
        <AnimatePresence initial={false}>
          {data.map((m) => {
            const mine = m.senderId === me.id;
            return (
              <motion.div key={m.id} layout initial={{ opacity: 0, y: 14, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[80%] rounded-2xl px-4 py-2.5 ${mine ? 'rounded-br-md bg-lime-300 text-slate-950' : 'rounded-bl-md bg-slate-900/[0.06]'}`}>
                  {!mine && <div className="text-[10px] font-medium capitalize text-lime-700">{m.senderName} · {m.senderRole}</div>}
                  <div className="whitespace-pre-wrap break-words text-sm">{m.body}</div>
                  <div className={`mt-1 text-right text-[10px] ${mine ? 'text-slate-700' : 'text-slate-500'}`}>{time(m.createdAt)}</div>
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
        <div ref={end} />
      </div>
      {canSend && (
        <form onSubmit={send} className="flex gap-2 border-t border-slate-200 p-3">
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder="Type a message…" aria-label="Message"
            className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-lime-600" />
          <Button aria-label="Send"><Send size={16} /></Button>
        </form>
      )}
    </Card>
  );
}

export function TenantChat({ user, active }) {
  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Messages</h1>
        <p className="mt-1 text-sm text-slate-600">Your owner, manager and warden can all see and reply here.</p>
      </div>
      <Conversation path="/messages/mine" me={user} canSend={active} />
    </div>
  );
}

export function StaffChat({ user }) {
  const { data, error, reload } = useData('/messages/threads');
  const [open, setOpen] = useState(null);
  useEffect(() => { const t = setInterval(reload, 8000); return () => clearInterval(t); }, [reload]);
  if (!data) return <Loading error={error} />;
  if (open) {
    return (
      <div className="max-w-3xl space-y-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" onClick={() => { setOpen(null); reload(); }} aria-label="Back"><ArrowLeft size={16} /></Button>
          <div><div className="font-semibold">{open.name}</div><div className="text-xs text-slate-600">{open.place}</div></div>
        </div>
        <Conversation key={open.tenantId} path={`/messages/threads/${open.tenantId}`} me={user} />
      </div>
    );
  }
  return (
    <div className="max-w-3xl space-y-5">
      <h1 className="text-2xl font-semibold">Messages</h1>
      {data.length === 0 && <Card><p className="text-sm text-slate-600">Conversations appear here once you have tenants.</p></Card>}
      {data.map((t, i) => (
        <motion.button key={t.tenantId} onClick={() => setOpen(t)} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i * 0.04, 0.4) }} whileHover={{ x: 4 }}
          className="flex w-full items-center gap-4 rounded-2xl border border-slate-200 bg-white shadow-sm p-4 text-left">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-lime-300 to-emerald-500 font-semibold text-slate-950">{t.name[0]}</div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">{t.name} <span className="font-normal text-slate-500">· {t.place}</span></div>
            <div className="truncate text-xs text-slate-600">{t.last?.body || 'Start a conversation'}</div>
          </div>
          {t.unread > 0 && <span className="grid h-6 min-w-6 place-items-center rounded-full bg-rose-500 text-white px-1.5 text-xs font-semibold">{t.unread}</span>}
        </motion.button>
      ))}
    </div>
  );
}
