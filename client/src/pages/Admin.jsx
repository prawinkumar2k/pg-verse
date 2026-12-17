import { useState } from 'react';
import { LayoutDashboard, LifeBuoy, ScrollText } from 'lucide-react';
import { api } from '../api';
import { Badge, Button, Card, Field, Hero, Loading, Modal, Shell, day, useData, useToast } from '../ui';
import { PGPanel } from './PGs';

export default function Admin({ user, onLogout }) {
  const [tab, setTab] = useState('owners');
  const { data, error, reload } = useData('/admin/overview');
  const toast = useToast();
  const [ticket, setTicket] = useState(null);
  const isSuper = user.role === 'super_admin';
  const tabs = [
    { id: 'owners', label: 'PGs', icon: LayoutDashboard }, { id: 'tickets', label: 'Support', icon: LifeBuoy },
    ...(isSuper ? [{ id: 'audit', label: 'Audit log', icon: ScrollText }] : []),
  ];
  async function reply(e) {
    e.preventDefault();
    try { await api(`/admin/tickets/${ticket.id}`, { method: 'PATCH', body: { reply: ticket.reply, status: 'closed' } }); toast('Reply sent'); setTicket(null); reload(); }
    catch (err) { toast(err.message, false); }
  }
  let body = <Loading error={error} />;
  const waiting = data?.orgs.filter((o) => o.status === 'pending').length || 0;
  if (data && tab === 'owners') body = (
    <div className="space-y-5">
      <Hero title={`Hello, ${user.name}`} sub={isSuper ? 'Add PGs, approve new sign-ups and look after every PG owner on the platform.' : 'Add PGs and look after every PG owner on the platform.'}>
        {waiting > 0 && <span className="rounded-full bg-amber-300 px-3 py-1 text-xs font-semibold text-amber-950">{waiting} waiting for approval</span>}
        {data.tickets.filter((t) => t.status === 'open').length > 0 && <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium">{data.tickets.filter((t) => t.status === 'open').length} open support tickets</span>}
      </Hero>
      <PGPanel canManage={isSuper} onChanged={reload} />
    </div>
  );
  if (data && tab === 'tickets') body = (
    <div className="max-w-4xl space-y-4">
      <h1 className="text-2xl font-semibold">Support tickets</h1>
      {data.tickets.length === 0 && <Card><p className="text-sm text-slate-600">No tickets.</p></Card>}
      {data.tickets.map((t) => (
        <Card key={t.id} className="!p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1"><div className="text-sm font-medium">{t.subject}</div><div className="text-xs text-slate-500">{t.org} · {day(t.createdAt)}</div></div>
            <Badge status={t.status} />
            <Button variant="ghost" onClick={() => setTicket({ id: t.id, reply: t.reply || '' })}>Reply</Button>
          </div>
          <p className="mt-2 text-xs text-slate-600">{t.body}</p>
          {t.reply && <p className="mt-2 rounded-xl bg-lime-300/10 p-3 text-xs text-lime-800">{t.reply}</p>}
        </Card>
      ))}
    </div>
  );
  if (data && tab === 'audit') body = (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Audit log</h1>
      <Card>
        {data.logs.length === 0 && <p className="text-sm text-slate-500">No activity yet.</p>}
        <ul className="divide-y divide-slate-100">
          {data.logs.map((l) => (
            <li key={l.id} className="flex justify-between gap-3 py-2.5 text-sm">
              <span><span className="text-lime-700">{l.action}</span> <span className="text-slate-600">{l.detail}</span></span>
              <span className="shrink-0 text-xs text-slate-500">user #{l.userId} · {day(l.createdAt)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
  return (
    <Shell {...{ user, onLogout, tabs, tab, setTab }}>
      {body}
      <Modal open={!!ticket} onClose={() => setTicket(null)} title="Reply and close">
        {ticket && (
          <form onSubmit={reply} className="space-y-3">
            <Field label="Reply to the owner" value={ticket.reply} onChange={(e) => setTicket({ ...ticket, reply: e.target.value })} required />
            <Button className="w-full">Send reply</Button>
          </form>
        )}
      </Modal>
    </Shell>
  );
}
