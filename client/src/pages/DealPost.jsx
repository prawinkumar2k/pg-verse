import { useCallback, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Calculator, IndianRupee, KanbanSquare, Plus, ReceiptText, TrendingUp, Users } from 'lucide-react';
import { api } from '../api';
import { Badge, Button, Card, CountUp, Field, Hero, Loading, Modal, Select, Shell, Stat, day, inr, useData, useToast } from '../ui';
import { PGPanel } from './PGs';

const stages = ['new', 'demo', 'quotation', 'negotiation', 'converted'];

function Leads({ leads, reload, onboard }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({});
  const bind = (k) => ({ value: form[k] ?? '', onChange: (e) => setForm({ ...form, [k]: e.target.value }) });
  async function add(e) {
    e.preventDefault();
    try { await api('/dealpost/leads', { body: { ...form, beds: Number(form.beds) } }); toast('Lead added'); setOpen(false); setForm({}); reload(); }
    catch (err) { toast(err.message, false); }
  }
  async function move(l, stage) {
    try { await api(`/dealpost/leads/${l.id}`, { method: 'PATCH', body: { stage } }); reload(); }
    catch (err) { toast(err.message, false); }
  }
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-semibold">Sales pipeline</h1><Button onClick={() => setOpen(true)}><Plus size={16} />Add lead</Button></div>
      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-5">
        {stages.map((s, si) => (
          <div key={s} className="min-h-40 rounded-2xl border border-slate-200 bg-slate-100/70 p-3">
            <div className="mb-3 flex justify-between text-xs capitalize text-slate-600">{s}<span>{leads.filter((l) => l.stage === s).length}</span></div>
            <div className="space-y-2">
              {leads.filter((l) => l.stage === s).map((l) => (
                <motion.div key={l.id} layoutId={`lead-${l.id}`} transition={{ type: 'spring', stiffness: 300, damping: 28 }} className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-sm font-medium">{l.name}</div>
                  <div className="mt-1 text-[11px] text-slate-600">{l.city} · {l.beds} beds · {l.phone}</div>
                  {l.stage === 'converted' && <button onClick={() => onboard(l)} className="mt-2 flex items-center gap-1 text-[11px] font-medium text-lime-700 hover:underline"><Plus size={12} />Create PG and owner login</button>}
                  {si < stages.length - 1 && (
                    <button onClick={() => move(l, stages[si + 1])} className="mt-2 flex items-center gap-1 text-[11px] capitalize text-lime-700 hover:underline">Move to {stages[si + 1]}<ArrowRight size={12} /></button>
                  )}
                </motion.div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="New lead">
        <form onSubmit={add} className="space-y-3">
          <Field label="PG / hostel name" {...bind('name')} required />
          <Field label="City" {...bind('city')} required />
          <Field label="Mobile (10 digits)" {...bind('phone')} required />
          <Field label="Approx. beds" type="number" min="1" {...bind('beds')} required />
          <Button className="w-full">Add lead</Button>
        </form>
      </Modal>
    </div>
  );
}

function Revenue() {
  const [v, setV] = useState({ clients: 50, fee: 1999, costs: 10000, share: 50 });
  const sliders = [['clients', 'Paying PG clients', 1, 500, 1], ['fee', 'Average monthly fee (₹)', 499, 9999, 100], ['costs', 'Hosting + direct costs (₹)', 0, 100000, 500], ['share', 'Technical partner share (%)', 10, 90, 5]];
  const gross = v.clients * v.fee;
  const net = Math.max(gross - v.costs, 0);
  const tech = Math.round((net * v.share) / 100);
  return (
    <div className="max-w-4xl space-y-5">
      <div><h1 className="text-2xl font-semibold">Revenue share calculator</h1><p className="mt-1 text-sm text-slate-600">A projection for partner discussions. Excludes GST, refunds and bad debts.</p></div>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="space-y-6">
          {sliders.map(([k, label, min, max, step]) => (
            <label key={k} className="block text-xs text-slate-600">
              <span className="flex justify-between">{label}<b className="text-slate-900">{v[k].toLocaleString('en-IN')}</b></span>
              <input type="range" min={min} max={max} step={step} value={v[k]} onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })} className="mt-2 w-full accent-lime-600" />
            </label>
          ))}
        </Card>
        <Card delay={0.1} className="space-y-5">
          <div><div className="text-xs text-slate-600">Collected per month</div><div className="text-2xl font-semibold"><CountUp value={gross} money /></div></div>
          <div><div className="text-xs text-slate-600">Distributable</div><div className="text-2xl font-semibold"><CountUp value={net} money /></div></div>
          <div className="flex h-4 overflow-hidden rounded-full bg-slate-900/[0.06]">
            <motion.div className="bg-lime-300" animate={{ width: `${v.share}%` }} /><div className="flex-1 bg-violet-500" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-lime-300/10 p-4"><div className="text-xs text-lime-700">Technical partner · {v.share}%</div><div className="mt-1 text-xl font-semibold"><CountUp value={tech} money /></div></div>
            <div className="rounded-xl bg-violet-500/15 p-4"><div className="text-xs text-violet-700">Deal Post · {100 - v.share}%</div><div className="mt-1 text-xl font-semibold"><CountUp value={net - tech} money /></div></div>
          </div>
        </Card>
      </div>
    </div>
  );
}

const month = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()).slice(0, 7);

function Billing({ data, reload }) {
  const toast = useToast();
  const [form, setForm] = useState(null);
  const bind = (k) => ({ value: form[k] ?? '', onChange: (e) => setForm({ ...form, [k]: e.target.value }), required: true });
  const titles = { invoice: 'New subscription invoice', paid: 'Mark invoice paid', cost: 'Record a platform cost' };
  async function save(e) {
    e.preventDefault();
    const { kind, id, ...body } = form;
    const path = { invoice: '/dealpost/invoices', paid: `/dealpost/invoices/${id}/paid`, cost: '/dealpost/costs' }[kind];
    try { await api(path, { body }); toast('Saved'); setForm(null); reload(); } catch (err) { toast(err.message, false); }
  }
  return (
    <div className="max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-semibold">Billing</h1><p className="mt-1 text-sm text-slate-600">Service is up · {data.service.openTickets} open support {data.service.openTickets === 1 ? 'ticket' : 'tickets'}</p></div>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => setForm({ kind: 'cost', period: month(), label: '', amount: '' })}>Add cost</Button>
          <Button disabled={!data.clients.length} onClick={() => setForm({ kind: 'invoice', organizationId: data.clients[0].id, period: month(), amount: Number(data.clients[0].monthlyFee) })}><Plus size={16} />New invoice</Button>
        </div>
      </div>
      <Card>
        <h2 className="mb-3 font-medium">Monthly statement</h2>
        {data.statements.length === 0 && <p className="text-sm text-slate-500">Paid invoices and costs will add up here, month by month.</p>}
        <ul className="divide-y divide-slate-100">
          {data.statements.map((s) => {
            const net = s.collected - s.costs;
            return (
              <li key={s.period} className="grid grid-cols-2 gap-2 py-3 text-sm sm:grid-cols-5">
                <span className="font-medium">{s.period}</span>
                <span className="text-slate-600">Collected {inr(s.collected)}</span>
                <span className="text-slate-600">Costs {inr(s.costs)}</span>
                <span>Net {inr(net)}</span>
                <span className="text-lime-700">50% each {inr(Math.max(net, 0) / 2)}</span>
              </li>
            );
          })}
        </ul>
      </Card>
      {data.invoices.map((i, n) => (
        <Card key={i.id} delay={Math.min(n * 0.05, 0.4)} className="flex flex-wrap items-center gap-3 !p-4">
          <div className="min-w-0 flex-1"><div className="text-sm font-medium">{i.client}</div><div className="text-xs text-slate-600">{i.period} · {inr(i.amount)}{i.reference && ` · ${i.reference}`}{i.paidAt && ` · paid ${day(i.paidAt)}`}</div></div>
          <Badge status={i.status} />
          {i.status === 'due' && <Button onClick={() => setForm({ kind: 'paid', id: i.id, reference: '' })}>Mark paid</Button>}
        </Card>
      ))}
      <Modal open={!!form} onClose={() => setForm(null)} title={titles[form?.kind]}>
        {form && (
          <form onSubmit={save} className="space-y-3">
            {form.kind === 'invoice' && <Select label="Client" {...bind('organizationId')} options={data.clients.map((c) => [c.id, c.name])} />}
            {form.kind !== 'paid' && <Field label="Month" type="month" {...bind('period')} />}
            {form.kind === 'cost' && <Field label="What for" placeholder="Hosting, SMS, ads…" {...bind('label')} />}
            {form.kind !== 'paid' && <Field label="Amount (₹)" type="number" min="1" step="0.01" {...bind('amount')} />}
            {form.kind === 'paid' && <Field label="UTR or payment reference" {...bind('reference')} />}
            <Button className="w-full">Save</Button>
          </form>
        )}
      </Modal>
    </div>
  );
}

export default function DealPost({ user, onLogout }) {
  const [tab, setTab] = useState('clients');
  const [prefill, setPrefill] = useState(null);
  const clearPrefill = useCallback(() => setPrefill(null), []);
  const { data, error, reload } = useData('/dealpost/overview');
  const tabs = [{ id: 'clients', label: 'Clients', icon: Users }, { id: 'leads', label: 'Leads', icon: KanbanSquare }, { id: 'billing', label: 'Billing', icon: ReceiptText }, { id: 'revenue', label: 'Revenue share', icon: Calculator }];
  let body = <Loading error={error} />;
  if (data) {
    const active = data.clients.filter((c) => c.status === 'active');
    const mrr = active.reduce((s, c) => s + Number(c.monthlyFee), 0);
    body = tab === 'billing' ? <Billing data={data} reload={reload} /> : tab === 'leads' ? <Leads leads={data.leads} reload={reload} onboard={(l) => { setPrefill(l); setTab('clients'); }} /> : tab === 'revenue' ? <Revenue /> : (
      <div className="space-y-5">
        <Hero title="Clients" sub="Every PG on the platform, their plan, and the money they bring in.">
          <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium">{active.length} active · {inr(mrr)} a month</span>
        </Hero>
        <div className="grid gap-4 sm:grid-cols-3">
          <Stat label="Active clients" value={active.length} icon={Users} />
          <Stat label="MRR (by plan price)" value={mrr} money icon={IndianRupee} delay={0.06} />
          <Stat label="ARR (by plan price)" value={mrr * 12} money icon={TrendingUp} delay={0.12} />
        </div>
        <PGPanel canManage={false} prefill={prefill} clearPrefill={clearPrefill} onChanged={reload} />
      </div>
    );
  }
  return <Shell {...{ user, onLogout, tabs, tab, setTab }}>{body}</Shell>;
}
