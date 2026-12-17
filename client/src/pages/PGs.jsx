// The PG businesses on the platform. Super Admin and Admin both use this to onboard PGs; only Super Admin can suspend or reset an owner login.
import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { BedDouble, Building2, Check, Copy, Megaphone, Plus, Search, Sparkles, Store, UserRound } from 'lucide-react';
import { api } from '../api';
import { Area, Badge, Button, Card, Field, Loading, Modal, Select, Stat, day, inr, useData, useToast } from '../ui';

const plans = ['Trial', 'Starter', 'Growth', 'Professional', 'Enterprise'];
const categories = ['Men', 'Women', 'Co-ed', 'Family'];
const blankProperty = { name: '', city: '', category: 'Men', upiId: '', payeeName: '', floors: 2, roomsPerFloor: 5, bedsPerRoom: 3, rent: '', deposit: '' };
const tempPassword = () => {
  const chars = 'abcdefghjkmnpqrstuvwxyzACDEFGHJKLMNPQRTUVWXY23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) => chars[n % chars.length]).join('');
};

function PropertyFields({ value, onChange }) {
  const bind = (k, extra = {}) => ({ value: value[k], onChange: (e) => onChange({ ...value, [k]: e.target.value }), required: true, ...extra });
  const beds = (Number(value.floors) || 0) * (Number(value.roomsPerFloor) || 0) * (Number(value.bedsPerRoom) || 0);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="PG name" {...bind('name')} />
        <Field label="City" {...bind('city')} />
        <Select label="Type" {...bind('category')} options={categories} />
        <Field label="Rent per bed / month (₹)" type="number" min="1" {...bind('rent')} />
        <Field label="Deposit per bed (₹)" type="number" min="0" {...bind('deposit')} />
        <Field label="Rent UPI ID" placeholder="name@bank" {...bind('upiId')} />
        <Field label="Name on that UPI account" {...bind('payeeName')} />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Floors" type="number" min="1" max="30" {...bind('floors')} />
        <Field label="Rooms / floor" type="number" min="1" max="50" {...bind('roomsPerFloor')} />
        <Field label="Beds / room" type="number" min="1" max="12" {...bind('bedsPerRoom')} />
      </div>
      <p className="rounded-xl bg-lime-50 px-3 py-2 text-xs text-lime-800">This creates <b>{beds}</b> beds. The owner can rename, add or remove rooms later. Tenants pay rent to this UPI ID, so check it with the owner.</p>
    </div>
  );
}

function Created({ info, close }) {
  const toast = useToast();
  const text = `PGVERSE login\nWebsite: ${window.location.origin}/login\nEmail: ${info.email}\nTemporary password: ${info.password}\n(You will be asked to choose your own password.)`;
  const copy = () => navigator.clipboard.writeText(text).then(() => toast('Login details copied'), () => toast('Could not copy', false));
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 rounded-2xl bg-lime-50 p-4 text-lime-900"><span className="grid h-10 w-10 place-items-center rounded-full bg-lime-300"><Check size={20} /></span><div><div className="font-medium">{info.business} is live</div><div className="text-xs">Send these login details to the owner.</div></div></div>
      <pre className="whitespace-pre-wrap rounded-xl bg-slate-900 p-4 text-xs leading-6 text-slate-100">{text}</pre>
      <div className="flex gap-2"><Button className="flex-1" onClick={copy}><Copy size={16} />Copy details</Button><Button variant="ghost" onClick={close}>Done</Button></div>
    </div>
  );
}

export function PGPanel({ canManage, prefill, clearPrefill, onChanged = () => {} }) {
  const { data, error, reload } = useData('/platform/pgs');
  const toast = useToast();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (prefill) {
      setForm({ business: prefill.name, ownerName: '', ownerEmail: '', password: tempPassword(), plan: 'Trial', monthlyFee: 0, property: { ...blankProperty, name: prefill.name, city: prefill.city } });
      setModal({ kind: 'add' });
      clearPrefill?.();
    }
  }, [prefill, clearPrefill]);

  if (!data) return <Loading error={error} />;
  const pgs = data.pgs;
  const beds = pgs.reduce((s, p) => s + p.beds, 0), occupied = pgs.reduce((s, p) => s + p.occupied, 0);
  const shown = pgs.filter((p) => (filter === 'all' || p.status === filter)
    && `${p.name} ${p.owner?.name || ''} ${p.owner?.email || ''} ${p.properties.map((x) => `${x.name} ${x.city}`).join(' ')}`.toLowerCase().includes(q.toLowerCase()));
  const pending = pgs.filter((p) => p.status === 'pending').length;
  const close = () => { setModal(null); setForm({}); };
  const changed = () => { reload(); onChanged(); };
  const send = (fn) => async (e) => {
    e.preventDefault(); setBusy(true);
    try { await fn(); } catch (err) { toast(err.message, false); }
    setBusy(false);
  };
  const openAdd = () => { setForm({ business: '', ownerName: '', ownerEmail: '', password: tempPassword(), plan: 'Trial', monthlyFee: 0, property: { ...blankProperty } }); setModal({ kind: 'add' }); };
  const setStatus = async (pg, status) => {
    try { await api(`/admin/orgs/${pg.id}/status`, { body: { status } }); toast(`${pg.name} is now ${status}`); changed(); } catch (err) { toast(err.message, false); }
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="PG businesses" value={pgs.length} icon={Store} />
        <Stat label="Properties" value={pgs.reduce((s, p) => s + p.properties.length, 0)} icon={Building2} delay={0.06} accent="text-sky-700" />
        <Stat label="Total beds" value={beds} icon={BedDouble} delay={0.12} accent="text-violet-700" />
        <Stat label="Beds occupied" value={occupied} icon={BedDouble} delay={0.18} accent="text-amber-700" />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-52 flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search PG, owner, city or email" className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-lime-600 focus:ring-2 focus:ring-lime-500/20" />
        </label>
        <div className="flex gap-1 rounded-xl border border-slate-200 bg-white p-1 text-xs">
          {[['all', 'All'], ['active', 'Active'], ['pending', `Pending${pending ? ` · ${pending}` : ''}`], ['suspended', 'Suspended']].map(([k, label]) => (
            <button key={k} onClick={() => setFilter(k)} className={`rounded-lg px-3 py-1.5 transition ${filter === k ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{label}</button>
          ))}
        </div>
        <Button variant="ghost" onClick={() => { setForm({ title: '', body: '' }); setModal({ kind: 'notice' }); }}><Megaphone size={16} />Notice to owners</Button>
        <Button onClick={openAdd}><Plus size={16} />Add PG</Button>
      </div>

      {pgs.length === 0 && (
        <Card className="grid place-items-center gap-3 !py-14 text-center">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-lime-100 text-lime-700"><Sparkles size={26} /></div>
          <div className="font-medium">No PGs yet</div><p className="max-w-sm text-sm text-slate-600">Add your first PG. You create the owner login and the rooms, and the owner takes it from there.</p>
          <Button onClick={openAdd}><Plus size={16} />Add PG</Button>
        </Card>
      )}
      {pgs.length > 0 && shown.length === 0 && <p className="py-8 text-center text-sm text-slate-500">No PG matches that.</p>}

      <div className="grid gap-4 xl:grid-cols-2">
        {shown.map((p, i) => {
          const pct = p.beds ? Math.round((p.occupied / p.beds) * 100) : 0;
          return (
            <Card key={p.id} delay={Math.min(i * 0.05, 0.4)} className="space-y-4 !p-5">
              <div className="flex items-start gap-3">
                <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-lime-300 to-emerald-500 text-lg font-bold text-slate-950">{p.name[0]}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2"><span className="truncate text-base font-semibold">{p.name}</span><Badge status={p.status} /></div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-600"><UserRound size={13} />{p.owner ? `${p.owner.name} · ${p.owner.email}` : 'No owner login'}</div>
                </div>
                <div className="text-right text-xs text-slate-600"><div className="font-medium text-slate-900">{p.plan}</div><div>{p.monthlyFee ? `${inr(p.monthlyFee)}/mo` : 'Free'}</div></div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {p.properties.length === 0 && <span className="text-xs text-slate-500">No property yet</span>}
                {p.properties.map((x) => <span key={x.id} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-700">{x.name} · {x.city} · {x.category}</span>)}
              </div>
              <div>
                <div className="mb-1 flex justify-between text-[11px] text-slate-600"><span>{p.occupied} of {p.beds} beds occupied</span><span>{pct}%</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100"><motion.div className="h-full rounded-full bg-gradient-to-r from-lime-400 to-emerald-500" initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }} /></div>
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                <Button variant="ghost" className="!px-3 !py-1.5 !text-xs" onClick={() => { setForm({ ...blankProperty }); setModal({ kind: 'branch', pg: p }); }}><Plus size={14} />Add branch</Button>
                <Button variant="ghost" className="!px-3 !py-1.5 !text-xs" onClick={() => { setForm({ plan: p.plan, monthlyFee: p.monthlyFee }); setModal({ kind: 'plan', pg: p }); }}>Plan & fee</Button>
                {canManage && <Button variant="ghost" className="!px-3 !py-1.5 !text-xs" onClick={() => { setForm({ email: p.owner?.email || '', password: tempPassword(), resetTwoStep: false }); setModal({ kind: 'reset', pg: p }); }}>Reset owner login</Button>}
                <span className="ml-auto text-[11px] text-slate-500">since {day(p.createdAt)}</span>
                {canManage && (p.status === 'active'
                  ? <Button variant="danger" className="!px-3 !py-1.5 !text-xs" onClick={() => setStatus(p, 'suspended')}>Suspend</Button>
                  : <Button className="!px-3 !py-1.5 !text-xs" onClick={() => setStatus(p, 'active')}>{p.status === 'pending' ? 'Approve' : 'Reactivate'}</Button>)}
              </div>
            </Card>
          );
        })}
      </div>

      <Modal size="lg" open={modal?.kind === 'add'} onClose={close} title="Add a PG">
        {modal?.kind === 'add' && form.property && (
          <form onSubmit={send(async () => {
            await api('/platform/pgs', { body: { business: form.business, ownerName: form.ownerName, ownerEmail: form.ownerEmail, password: form.password, plan: form.plan, monthlyFee: form.monthlyFee, property: form.property } });
            changed(); setModal({ kind: 'done', info: { business: form.business, email: form.ownerEmail, password: form.password } });
          })} className="space-y-5">
            <section className="space-y-3">
              <h4 className="text-sm font-semibold">1 · The owner</h4>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Business name" value={form.business} onChange={(e) => setForm({ ...form, business: e.target.value })} required />
                <Field label="Owner name" value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} required />
                <Field label="Owner login email" type="email" value={form.ownerEmail} onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })} required />
                <label className="block text-xs text-slate-600">Temporary password
                  <div className="mt-1 flex gap-2"><input className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-sm outline-none focus:border-lime-600" minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
                    <Button type="button" variant="ghost" className="shrink-0 !px-3" onClick={() => setForm({ ...form, password: tempPassword() })}>New</Button></div>
                </label>
                <Select label="Plan" value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })} options={plans} />
                <Field label="Monthly fee (₹)" type="number" min="0" value={form.monthlyFee} onChange={(e) => setForm({ ...form, monthlyFee: e.target.value })} required />
              </div>
            </section>
            <section className="space-y-3">
              <h4 className="text-sm font-semibold">2 · The first PG</h4>
              <PropertyFields value={form.property} onChange={(property) => setForm({ ...form, property })} />
            </section>
            <Button className="w-full" disabled={busy}>{busy ? 'Creating…' : 'Create PG and owner login'}</Button>
          </form>
        )}
      </Modal>
      <Modal open={modal?.kind === 'done'} onClose={close} title="Done">{modal?.kind === 'done' && <Created info={modal.info} close={close} />}</Modal>

      <Modal size="lg" open={modal?.kind === 'branch'} onClose={close} title={`Add a branch · ${modal?.pg?.name}`}>
        {modal?.kind === 'branch' && (
          <form onSubmit={send(async () => { await api(`/platform/pgs/${modal.pg.id}/properties`, { body: form }); toast('Branch added'); changed(); close(); })} className="space-y-4">
            <PropertyFields value={form} onChange={setForm} />
            <Button className="w-full" disabled={busy}>{busy ? 'Adding…' : 'Add branch'}</Button>
          </form>
        )}
      </Modal>

      <Modal open={modal?.kind === 'plan'} onClose={close} title={`Plan & fee · ${modal?.pg?.name}`}>
        {modal?.kind === 'plan' && (
          <form onSubmit={send(async () => { await api(`/platform/pgs/${modal.pg.id}`, { method: 'PATCH', body: form }); toast('Saved'); changed(); close(); })} className="space-y-3">
            <Select label="Plan" value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })} options={plans} />
            <Field label="Monthly fee (₹)" type="number" min="0" value={form.monthlyFee} onChange={(e) => setForm({ ...form, monthlyFee: e.target.value })} required />
            <Button className="w-full" disabled={busy}>Save</Button>
          </form>
        )}
      </Modal>

      <Modal open={modal?.kind === 'reset'} onClose={close} title={`Reset owner login · ${modal?.pg?.name}`}>
        {modal?.kind === 'reset' && (
          <form onSubmit={send(async () => { await api(`/admin/orgs/${modal.pg.id}/password`, { body: { email: form.email, password: form.password, resetTwoStep: !!form.resetTwoStep } }); toast('Done. Tell the owner the temporary password'); close(); })} className="space-y-3">
            <p className="text-xs text-slate-600">Only do this after you have confirmed you are talking to the owner. They are signed out everywhere and choose their own password at next login.</p>
            <Field label="Owner's login email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
            <Field label="Temporary password (8+ characters)" minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
            <label className="flex items-start gap-2 text-xs text-slate-700">
              <input type="checkbox" className="mt-0.5 accent-lime-600" checked={!!form.resetTwoStep} onChange={(e) => setForm({ ...form, resetTwoStep: e.target.checked })} />
              The owner also lost their phone and recovery codes: turn off two-step login
            </label>
            <Button className="w-full" disabled={busy}>Reset login</Button>
          </form>
        )}
      </Modal>

      <Modal open={modal?.kind === 'notice'} onClose={close} title="Notice to all PG owners">
        {modal?.kind === 'notice' && (
          <form onSubmit={send(async () => { const r = await api('/platform/broadcast', { body: form }); toast(`Sent to ${r.sent} owner${r.sent === 1 ? '' : 's'}`); close(); })} className="space-y-3">
            <p className="text-xs text-slate-600">Every active PG owner gets this as an app notification.</p>
            <Field label="Title" maxLength={100} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
            <Area label="Message" maxLength={450} rows={4} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} required />
            <Button className="w-full" disabled={busy}><Megaphone size={16} />Send to owners</Button>
          </form>
        )}
      </Modal>
    </div>
  );
}
