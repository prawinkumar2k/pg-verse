import { useState } from 'react';
import { BedDouble, Building2, LayoutDashboard, LifeBuoy, ScrollText, Users } from 'lucide-react';
import { api } from '../api';
import { Badge, Button, Card, Field, Loading, Modal, Shell, Stat, day, useData, useToast } from '../ui';

export default function Admin({ user, onLogout }) {
  const [tab, setTab] = useState('owners');
  const { data, error, reload } = useData('/admin/overview');
  const toast = useToast();
  const [ticket, setTicket] = useState(null);
  const [reset, setReset] = useState(null);
  async function resetPassword(e) {
    e.preventDefault();
    try { await api(`/admin/orgs/${reset.id}/password`, { body: { email: reset.email, password: reset.password, resetTwoStep: !!reset.resetTwoStep } }); toast('Done. Tell the owner the temporary password'); setReset(null); }
    catch (err) { toast(err.message, false); }
  }
  const isSuper = user.role === 'super_admin';
  const tabs = [
    { id: 'owners', label: 'PG owners', icon: LayoutDashboard }, { id: 'tickets', label: 'Support', icon: LifeBuoy },
    ...(isSuper ? [{ id: 'audit', label: 'Audit log', icon: ScrollText }] : []),
  ];
  async function set(org, status) {
    try { await api(`/admin/orgs/${org.id}/status`, { body: { status } }); toast(`${org.name} is now ${status}`); reload(); }
    catch (err) { toast(err.message, false); }
  }
  async function reply(e) {
    e.preventDefault();
    try { await api(`/admin/tickets/${ticket.id}`, { method: 'PATCH', body: { reply: ticket.reply, status: 'closed' } }); toast('Reply sent'); setTicket(null); reload(); }
    catch (err) { toast(err.message, false); }
  }
  let body = <Loading error={error} />;
  if (data && tab === 'owners') body = (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Platform overview</h1>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="PG businesses" value={data.orgs.length} icon={Users} />
        <Stat label="Properties" value={data.properties} icon={Building2} delay={0.06} />
        <Stat label="Total beds" value={data.beds} icon={BedDouble} delay={0.12} />
        <Stat label="Occupied beds" value={data.occupied} icon={BedDouble} delay={0.18} />
      </div>
      {data.orgs.map((o, i) => (
        <Card key={o.id} delay={0.2 + i * 0.06} className="flex flex-wrap items-center gap-3 !p-4">
          <div className="min-w-0 flex-1">
            <div className="font-medium">{o.name}</div>
            <div className="text-xs text-slate-600">{o.plan} · {o._count.properties} properties · joined {day(o.createdAt)}</div>
          </div>
          <Badge status={o.status} />
          {isSuper && <Button variant="ghost" onClick={() => setReset({ id: o.id, name: o.name, email: '', password: '' })}>Reset owner login</Button>}
          {isSuper && (o.status === 'active'
            ? <Button variant="danger" onClick={() => set(o, 'suspended')}>Suspend</Button>
            : <Button onClick={() => set(o, 'active')}>{o.status === 'pending' ? 'Approve' : 'Reactivate'}</Button>)}
        </Card>
      ))}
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
      <Modal open={!!reset} onClose={() => setReset(null)} title={reset ? `Reset owner login · ${reset.name}` : ''}>
        {reset && (
          <form onSubmit={resetPassword} className="space-y-3">
            <p className="text-xs text-slate-600">Only do this after you have confirmed you are talking to the owner. They are signed out everywhere and choose their own password at next login.</p>
            <Field label="Owner's login email" type="email" value={reset.email} onChange={(e) => setReset({ ...reset, email: e.target.value })} required />
            <Field label="Temporary password (8+ characters)" minLength={8} value={reset.password} onChange={(e) => setReset({ ...reset, password: e.target.value })} required />
            <label className="flex items-start gap-2 text-xs text-slate-700">
              <input type="checkbox" className="mt-0.5 accent-lime-600" checked={!!reset.resetTwoStep} onChange={(e) => setReset({ ...reset, resetTwoStep: e.target.checked })} />
              The owner also lost their phone and recovery codes: turn off two-step login
            </label>
            <Button className="w-full">Reset login</Button>
          </form>
        )}
      </Modal>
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
