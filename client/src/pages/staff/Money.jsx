// Rent invoices, payment verification, refunds and reports.
import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Download, Eye, MessageCircle, ReceiptText, TrendingDown, TrendingUp, Wallet, X, Zap } from 'lucide-react';
import { api, apiBlob } from '../../api';
import { Badge, Button, Card, Field, Loading, Modal, Select, Stat, day, inr, useData, useToast } from '../../ui';
import { today } from './Operations';

export function Invoices() {
  const { data, error, reload } = useData('/owner/invoices');
  const { data: properties } = useData('/owner/properties');
  const toast = useToast();
  const [credit, setCredit] = useState(null);
  const [power, setPower] = useState(null);
  if (!data) return <Loading error={error} />;
  const rooms = (properties || []).flatMap((p) => p.rooms.filter((r) => r.beds.some((b) => b.allocations.length)).map((r) => [r.id, `${p.name} · Room ${r.number}`]));
  const run = async (fn) => {
    try { toast(await fn()); setCredit(null); setPower(null); reload(); } catch (err) { toast(err.message, false); }
  };
  const generate = () => run(async () => {
    const r = await api('/owner/invoices/generate', { method: 'POST' });
    return r.created ? `${r.created} invoices created for ${r.period}` : `All invoices for ${r.period} already exist`;
  });
  const saveCredit = (e) => {
    e.preventDefault();
    run(async () => { await api(`/money/invoices/${credit.id}/credit`, { body: { amount: credit.amount, reason: credit.reason } }); return 'Credit note added'; });
  };
  const savePower = (e) => {
    e.preventDefault();
    run(async () => {
      const r = await api('/money/electricity', { body: { roomId: Number(power.roomId), units: power.units } });
      return `${inr(r.total)} split between ${r.tenants} ${r.tenants === 1 ? 'tenant' : 'tenants'}`;
    });
  };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Rent & invoices</h1>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" disabled={!rooms.length} onClick={() => setPower({ roomId: rooms[0][0], units: '' })}><Zap size={16} />Bill electricity</Button>
          <Button onClick={generate}><ReceiptText size={16} />Generate this month</Button>
        </div>
      </div>
      <Card className="overflow-x-auto !p-0">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-left text-xs text-slate-600"><tr>{['Tenant', 'For', 'Month', 'Amount', 'Paid', 'Unpaid', ''].map((h, i) => <th key={i} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
          <tbody>
            {data.map((i) => {
              const unpaid = (Math.round(i.amount * 100) - Math.round(i.paid * 100) - Math.round(i.credited * 100)) / 100;
              return (
                <tr key={i.id} className="border-t border-slate-100">
                  <td className="px-4 py-3">{i.tenant.user.name}</td>
                  <td className="max-w-52 px-4 py-3 text-slate-600">{i.description || 'Rent'}</td>
                  <td className="px-4 py-3 text-slate-600">{i.period}</td>
                  <td className="px-4 py-3 tabular-nums">{inr(i.amount)}</td>
                  <td className="px-4 py-3 tabular-nums">{inr(i.paid)}</td>
                  <td className={`px-4 py-3 tabular-nums ${unpaid > 0 ? 'text-rose-700' : 'text-lime-700'}`}>{inr(unpaid)}</td>
                  <td className="px-4 py-3">{unpaid > 0 && <button className="text-xs text-slate-500 hover:text-lime-700" onClick={() => setCredit({ id: i.id, amount: unpaid, reason: '' })}>Credit note</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      <Modal open={!!credit} onClose={() => setCredit(null)} title="Credit note">
        {credit && (
          <form onSubmit={saveCredit} className="space-y-3">
            <p className="text-xs text-slate-600">Invoices are never edited. A credit note reduces what the tenant owes and stays on record.</p>
            <Field label="Amount to take off (₹)" type="number" min="0.01" step="0.01" value={credit.amount} onChange={(e) => setCredit({ ...credit, amount: e.target.value })} required />
            <Field label="Reason" value={credit.reason} onChange={(e) => setCredit({ ...credit, reason: e.target.value })} required />
            <Button className="w-full">Add credit note</Button>
          </form>
        )}
      </Modal>
      <Modal open={!!power} onClose={() => setPower(null)} title="Bill electricity">
        {power && (
          <form onSubmit={savePower} className="space-y-3">
            <p className="text-xs text-slate-600">Units × the price per unit from property settings, split equally between the people staying in the room.</p>
            <Select label="Room" value={power.roomId} onChange={(e) => setPower({ ...power, roomId: e.target.value })} options={rooms} />
            <Field label="Units used" type="number" min="0.1" step="any" value={power.units} onChange={(e) => setPower({ ...power, units: e.target.value })} required />
            <Button className="w-full">Create bills</Button>
          </form>
        )}
      </Modal>
    </div>
  );
}

export function Proofs() {
  const { data, error, reload } = useData('/owner/proofs');
  const toast = useToast();
  const [rejecting, setRejecting] = useState(null);
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState(null);
  if (!data) return <Loading error={error} />;

  async function act(p, what, body) {
    try {
      await api(`/owner/proofs/${p.id}/${what}`, { method: 'POST', body });
      toast(what === 'approve' ? `${inr(p.amount)} approved, receipt created` : 'Payment rejected');
      setRejecting(null); setReason('');
    } catch (err) { toast(err.message, false); }
    reload();
  }
  async function view(p) {
    try { const b = await apiBlob(`/owner/proofs/${p.id}/file`); setPreview({ url: URL.createObjectURL(b), pdf: b.type === 'application/pdf' }); }
    catch (err) { toast(err.message, false); }
  }
  const closePreview = () => { URL.revokeObjectURL(preview.url); setPreview(null); };
  const pending = data.filter((p) => p.status === 'pending');
  const done = data.filter((p) => p.status !== 'pending');
  const ref = (p) => (p.mode === 'cash' ? 'Cash' : p.utr);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Payment approvals</h1>
        <p className="mt-1 text-sm text-slate-600">Check the UTR against your bank statement, or count the cash, before you approve.</p>
      </div>
      {pending.length === 0 && <Card><p className="text-sm text-slate-600">Nothing waiting for verification.</p></Card>}
      <AnimatePresence initial={false}>
        {pending.map((p) => (
          <motion.div key={p.id} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 120, scale: 0.9 }}
            className="flex flex-wrap items-center gap-4 rounded-2xl border border-amber-300 bg-amber-50 p-4">
            <div className="min-w-0 flex-1">
              <div className="font-medium">{p.tenant.user.name} <span className="text-lime-700">· {inr(p.amount)}</span>{p.purpose === 'deposit' && <span className="ml-2 text-xs font-normal text-sky-700">deposit</span>}</div>
              <div className="mt-1 text-xs text-slate-600"><span className="font-mono text-slate-800">{ref(p)}</span> · paid {day(p.paidOn)}</div>
            </div>
            {p.hasFile && <Button variant="ghost" onClick={() => view(p)}><Eye size={16} />Screenshot</Button>}
            <Button variant="danger" onClick={() => setRejecting(p)}><X size={16} />Reject</Button>
            <Button onClick={() => act(p, 'approve', {})}><Check size={16} />Approve</Button>
          </motion.div>
        ))}
      </AnimatePresence>
      {done.length > 0 && (
        <Card>
          <h2 className="mb-3 font-medium">History</h2>
          <ul className="divide-y divide-slate-100">
            {done.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0 truncate">{p.tenant.user.name} <span className="text-slate-500">· {ref(p)}{p.purpose === 'deposit' && ' · deposit'}{p.rejectReason && ` · ${p.rejectReason}`}</span></span>
                <span className="flex shrink-0 items-center gap-3 tabular-nums">{inr(p.amount)}<Badge status={p.status} /></span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Modal open={!!rejecting} onClose={() => setRejecting(null)} title="Reject this payment">
        <form onSubmit={(e) => { e.preventDefault(); act(rejecting, 'reject', { reason }); }} className="space-y-4">
          <Field label="Reason (the tenant will see this)" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Money not received in bank" required />
          <Button variant="danger" className="w-full">Reject</Button>
        </form>
      </Modal>
      <Modal open={!!preview} onClose={closePreview} title="Payment screenshot">
        {preview && (preview.pdf
          ? <a className="text-lime-700 underline" href={preview.url} target="_blank" rel="noreferrer">Open PDF</a>
          : <img src={preview.url} alt="Payment screenshot" className="w-full rounded-xl" />)}
      </Modal>
    </div>
  );
}

function Refunds() {
  const { data, error, reload } = useData('/money/refunds');
  const toast = useToast();
  const [paying, setPaying] = useState(null);
  const [reference, setReference] = useState('');
  if (!data) return <Loading error={error} />;
  async function save(e) {
    e.preventDefault();
    try { await api(`/money/refunds/${paying.id}/paid`, { body: { reference } }); toast('Refund marked paid'); setPaying(null); setReference(''); reload(); }
    catch (err) { toast(err.message, false); }
  }
  return (
    <div className="space-y-3">
      <h2 className="font-medium">Refunds to pay</h2>
      {data.length === 0 && <Card><p className="text-sm text-slate-600">Refunds appear here after a check-out.</p></Card>}
      {data.map((r) => (
        <Card key={r.id} className="flex flex-wrap items-center gap-3 !p-4">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">{r.name} <span className="text-lime-700">· {inr(Number(r.deposit) + Number(r.advance))}</span></div>
            <div className="text-xs text-slate-600">Deposit {inr(r.deposit)} · Advance {inr(r.advance)}{r.reference && ` · ${r.reference}`}</div>
          </div>
          <Badge status={r.status} />
          {r.status === 'pending' && <Button onClick={() => setPaying(r)}>Mark paid</Button>}
        </Card>
      ))}
      <Modal open={!!paying} onClose={() => setPaying(null)} title="Mark refund as paid">
        <form onSubmit={save} className="space-y-3">
          <p className="text-xs text-slate-600">Send the money from your bank or UPI app first, then record the reference here.</p>
          <Field label="UTR or how it was paid" value={reference} onChange={(e) => setReference(e.target.value)} required />
          <Button className="w-full">Mark paid</Button>
        </form>
      </Modal>
    </div>
  );
}

export function Reports() {
  const [period, setPeriod] = useState(today().slice(0, 7));
  const { data, error } = useData(`/money/reports?period=${period}`);
  const toast = useToast();
  function download() {
    apiBlob(`/money/reports.xlsx?period=${period}`).then((b) => {
      const url = URL.createObjectURL(b);
      Object.assign(document.createElement('a'), { href: url, download: `pgverse-${period}.xlsx` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, (err) => toast(err.message, false));
  }
  if (!data) return <Loading error={error} />;
  const max = Math.max(...data.byCategory.map((c) => c.amount), 1);
  return (
    <div className="max-w-5xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold">Reports & refunds</h1>
        <div className="flex items-end gap-2">
          <div className="w-44"><Field label="Month" type="month" value={period} onChange={(e) => e.target.value && setPeriod(e.target.value)} /></div>
          <Button variant="ghost" onClick={download}><Download size={16} />Excel</Button>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Rent collected" value={data.collected} money icon={TrendingUp} />
        <Stat label="Expenses + payroll" value={data.spent} money icon={TrendingDown} delay={0.06} accent="text-rose-700" />
        <Stat label="Profit" value={data.profit} money icon={Wallet} delay={0.12} />
        <Stat label="Deposits held" value={data.depositsHeld} money icon={Wallet} delay={0.18} accent="text-sky-700" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card delay={0.2}>
          <h2 className="mb-3 font-medium">Where the money went</h2>
          {data.byCategory.length === 0 && <p className="text-sm text-slate-500">No expenses recorded for this month.</p>}
          <div className="space-y-3">
            {data.byCategory.map((c) => (
              <div key={c.category}>
                <div className="mb-1 flex justify-between text-xs"><span>{c.category}</span><span className="tabular-nums text-slate-600">{inr(c.amount)}</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-900/[0.06]"><motion.div className="h-full rounded-full bg-rose-400" initial={{ width: 0 }} animate={{ width: `${(c.amount / max) * 100}%` }} transition={{ duration: 0.8 }} /></div>
              </div>
            ))}
          </div>
        </Card>
        <Card delay={0.26}>
          <h2 className="mb-3 font-medium">Who owes money</h2>
          {data.dues.length === 0 && <p className="text-sm text-slate-500">No pending dues.</p>}
          <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto">
            {data.dues.map((d, i) => (
              <li key={i} className="flex justify-between py-2 text-sm"><span>{d.name} <a className="text-xs text-slate-500 hover:text-lime-700" href={`tel:${d.phone}`}>{d.phone}</a></span><span className="flex items-center gap-3"><span className="tabular-nums text-rose-700">{inr(d.due)}</span>
                <a target="_blank" rel="noreferrer" aria-label={`Remind ${d.name} on WhatsApp`} title="Remind on WhatsApp" className="rounded-lg p-1.5 text-emerald-700 hover:bg-emerald-50"
                  href={`https://wa.me/91${d.phone}?text=${encodeURIComponent(`Hi ${d.name}, a reminder that ${inr(d.due)} is pending for your PG stay. You can pay and upload the screenshot at ${window.location.origin}/app. Thank you!`)}`}><MessageCircle size={16} /></a>
              </span></li>
            ))}
          </ul>
        </Card>
      </div>
      <Refunds />
    </div>
  );
}
