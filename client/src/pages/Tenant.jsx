import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import { BedDouble, Copy, Download, Home, IdCard, IndianRupee, Lock, MessageCircle, MessageSquareWarning, Printer, ReceiptText, Send, ShieldCheck, Upload, UserRound, UtensilsCrossed, Wifi } from 'lucide-react';
import { api, apiBlob } from '../api';
import { TenantChat } from '../components/Chat';
import { Badge, Button, Card, CountUp, Field, Loading, Modal, Select, Shell, day, inr, useData, useToast } from '../ui';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

function FilePick({ file, setFile, label }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-600 transition hover:border-lime-600">
      <Upload size={20} className="text-lime-700" />
      <span className="min-w-0 truncate">{file ? file.name : label}</span>
      <input type="file" accept=".png,.jpg,.jpeg,.pdf" className="hidden" onChange={(e) => setFile(e.target.files[0] || null)} />
    </label>
  );
}

function PayForm({ data, done }) {
  const toast = useToast();
  const [purpose, setPurpose] = useState('rent');
  const [amount, setAmount] = useState(data.due || data.stay.rent);
  const [utr, setUtr] = useState('');
  const [paidOn, setPaidOn] = useState(today());
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const link = `upi://pay?${new URLSearchParams({ pa: data.pay.upiId, pn: data.pay.payeeName, am: String(amount || ''), cu: 'INR' })}`;

  async function submit(e) {
    e.preventDefault();
    if (!file) return toast('Attach your payment screenshot', false);
    const body = new FormData();
    Object.entries({ purpose, amount, utr, paidOn, file }).forEach(([k, v]) => body.append(k, v));
    setBusy(true);
    try { await api('/tenant/proofs', { body }); toast('Sent for verification'); done(); }
    catch (err) { toast(err.message, false); setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <motion.div initial={{ rotateY: 90, opacity: 0 }} animate={{ rotateY: 0, opacity: 1 }} transition={{ duration: 0.6, delay: 0.15 }} className="mx-auto w-fit rounded-2xl bg-white p-3">
        <QRCodeSVG value={link} size={150} />
      </motion.div>
      <p className="text-center text-xs text-slate-600">Scan with any UPI app · <span className="text-slate-800">{data.pay.upiId}</span></p>
      <Select label="This payment is for" value={purpose} onChange={(e) => setPurpose(e.target.value)} options={[['rent', 'Rent and other dues'], ['deposit', 'Security deposit']]} />
      <Field label="Amount paid (₹)" type="number" min="1" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
      <Field label="UTR / transaction ID" value={utr} onChange={(e) => setUtr(e.target.value)} placeholder="412345678901" required />
      <Field label="Payment date" type="date" max={today()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} required />
      <FilePick file={file} setFile={setFile} label="Attach screenshot (PNG, JPG or PDF, max 5 MB)" />
      <Button className="w-full" disabled={busy}>{busy ? 'Sending…' : 'Submit for verification'}</Button>
    </form>
  );
}

function WifiCard({ wifi }) {
  const toast = useToast();
  if (!wifi) return null;
  const copy = () => navigator.clipboard.writeText(wifi.password).then(() => toast('WiFi password copied'), () => toast('Could not copy', false));
  return (
    <Card delay={0.25} className={wifi.locked ? '' : '!border-sky-300 !bg-sky-50'}>
      <div className="flex items-center gap-4">
        <motion.div className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${wifi.locked ? 'bg-slate-900/[0.06] text-slate-600' : 'bg-sky-300 text-slate-950'}`}
          animate={wifi.locked ? {} : { scale: [1, 1.12, 1] }} transition={{ repeat: Infinity, duration: 2.2 }}>
          {wifi.locked ? <Lock size={22} /> : <Wifi size={22} />}
        </motion.div>
        <div className="min-w-0 flex-1">
          <div className="text-xs text-slate-600">PG WiFi · {wifi.name}</div>
          {wifi.locked
            ? <div className="mt-1 text-sm">The password unlocks as soon as your rent payment is approved.</div>
            : <div className="mt-1 break-all font-mono text-lg">{wifi.password || 'No password'}</div>}
        </div>
        {!wifi.locked && wifi.password && <Button variant="ghost" onClick={copy}><Copy size={16} />Copy</Button>}
      </div>
    </Card>
  );
}

function HomeTab({ data, reload, goto }) {
  const [paying, setPaying] = useState(false);
  const waiting = data.proofs.filter((p) => p.status === 'pending');
  return (
    <div className="max-w-3xl space-y-5">
      <h1 className="text-2xl font-semibold">Vanakkam, {data.name} 👋</h1>
      {!data.active && <Card className="!border-amber-300"><p className="text-sm text-amber-800">You have checked out. Your invoices and receipts stay available here.</p></Card>}
      {data.active && data.documents.length === 0 && (
        <Card className="flex flex-wrap items-center gap-3 !border-amber-300 !bg-amber-50 !p-4">
          <IdCard size={22} className="shrink-0 text-amber-700" />
          <div className="min-w-0 flex-1"><div className="text-sm font-medium text-amber-900">Add your ID proof</div><div className="text-xs text-amber-800">Your PG needs your Aadhaar or another ID. It is stored encrypted.</div></div>
          <Button onClick={() => goto('profile')}>Upload now</Button>
        </Card>
      )}
      <Card className="relative overflow-hidden !border-lime-500/40 !p-7">
        <div className="aurora pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-lime-400/20 blur-3xl" />
        <div className="relative">
          <div className="text-xs text-slate-600">{data.due > 0 ? 'Outstanding dues' : 'You are all paid up'}</div>
          <div className={`mt-1 text-5xl font-semibold tabular-nums ${data.due > 0 ? 'text-slate-900' : 'text-lime-700'}`}><CountUp value={data.due} money /></div>
          {waiting.length > 0 && <p className="mt-3 text-sm text-amber-700">{inr(waiting.reduce((s, p) => s + Number(p.amount), 0))} is waiting for the owner to verify.</p>}
          {data.active && <Button className="mt-5" onClick={() => setPaying(true)}><IndianRupee size={16} />Pay & upload proof</Button>}
        </div>
      </Card>
      <WifiCard wifi={data.wifi} />
      <div className="grid gap-4 sm:grid-cols-3">
        {[[Home, data.stay.property, data.stay.city], [BedDouble, `Room ${data.stay.room} · Bed ${data.stay.bed}`, `Since ${day(data.stay.since)}`], [ShieldCheck, inr(data.stay.depositHeld), `Deposit held, of ${inr(data.stay.deposit)}`]].map(([Icon, a, b], i) => (
          <Card key={b} delay={0.1 + i * 0.07} whileHover={{ y: -4 }}>
            <Icon size={20} className="text-lime-700" />
            <div className="mt-3 text-sm font-medium">{a}</div><div className="text-xs text-slate-600">{b}</div>
          </Card>
        ))}
      </div>
      {data.announcements.length > 0 && (
        <Card delay={0.28}>
          <h2 className="mb-3 font-medium">Notice board</h2>
          <ul className="space-y-3">
            {data.announcements.map((a) => (
              <li key={a.id} className="rounded-xl bg-slate-50 p-3">
                <div className="flex justify-between gap-3 text-sm font-medium">{a.title}<span className="text-xs font-normal text-slate-500">{day(a.createdAt)}</span></div>
                <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{a.body}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card delay={0.3}>
        <h2 className="mb-3 font-medium">Invoices</h2>
        {data.invoices.length === 0 && <p className="text-sm text-slate-500">No invoices yet.</p>}
        <ul className="divide-y divide-slate-100">
          {data.invoices.map((i) => (
            <li key={i.id} className="flex justify-between gap-3 py-2.5 text-sm">
              <span>{i.description || 'Rent'} <span className="text-slate-500">· {i.period}</span></span>
              <span className="shrink-0 tabular-nums text-slate-600">{inr(i.paid)} paid of {inr(i.amount)}{Number(i.credited) > 0 && ` · ${inr(i.credited)} credited`}</span>
            </li>
          ))}
        </ul>
      </Card>
      <Modal open={paying} onClose={() => setPaying(false)} title="Pay">
        <PayForm data={data} done={() => { setPaying(false); reload(); }} />
      </Modal>
    </div>
  );
}

function Payments({ data }) {
  const [receipt, setReceipt] = useState(null);
  return (
    <div className="max-w-3xl space-y-5">
      <h1 className="text-2xl font-semibold">Payments & receipts</h1>
      {data.proofs.length === 0 && <Card><p className="text-sm text-slate-600">Payments you submit will appear here.</p></Card>}
      {data.refunds.map((r) => (
        <Card key={`r${r.id}`} className="flex items-center justify-between gap-3 !p-4">
          <div><div className="font-medium tabular-nums">Refund {inr(Number(r.deposit) + Number(r.advance))}</div><div className="text-xs text-slate-600">{r.reference ? `Reference ${r.reference}` : 'The owner will pay this out'}</div></div>
          <Badge status={r.status} />
        </Card>
      ))}
      {data.proofs.map((p, i) => (
        <Card key={p.id} delay={i * 0.06} className="flex flex-wrap items-center gap-3 !p-4">
          <div className="min-w-0 flex-1">
            <div className="font-medium tabular-nums">{inr(p.amount)} {p.purpose === 'deposit' && <span className="text-xs font-normal text-slate-600">· deposit</span>}</div>
            <div className="text-xs text-slate-600">{p.mode === 'cash' ? 'Cash' : `UTR ${p.utr}`} · {day(p.paidOn)}</div>
            {p.rejectReason && <div className="mt-1 text-xs text-rose-700">Reason: {p.rejectReason}</div>}
          </div>
          <Badge status={p.status} />
          {p.receipt && <Button variant="ghost" onClick={() => setReceipt(p)}><ReceiptText size={16} />Receipt</Button>}
        </Card>
      ))}
      <Modal open={!!receipt} onClose={() => setReceipt(null)} title="Receipt">
        {receipt && (
          <>
            <div className="printable rounded-2xl bg-white p-6 text-slate-900">
              <div className="text-xs tracking-widest">RECEIPT #{String(receipt.receipt.id).padStart(5, '0')}</div>
              <div className="mt-2 text-lg font-semibold">{data.stay.property}, {data.stay.city}</div>
              <div className="my-5 text-4xl font-semibold">{inr(receipt.amount)}</div>
              <dl className="space-y-1 text-sm">
                <div>Received from: {data.name}</div>
                <div>Room {data.stay.room}, Bed {data.stay.bed}</div>
                <div>For: {receipt.purpose === 'deposit' ? 'Security deposit' : 'Rent and dues'}</div>
                <div>{receipt.mode === 'cash' ? 'Paid in cash' : `UTR: ${receipt.utr}`}</div>
                <div>Paid on: {day(receipt.paidOn)}</div>
                <div>Approved on: {day(receipt.receipt.createdAt)}</div>
              </dl>
            </div>
            <Button className="mt-4 w-full" onClick={() => window.print()}><Printer size={16} />Print or save as PDF</Button>
          </>
        )}
      </Modal>
    </div>
  );
}

function Help({ data, reload }) {
  const toast = useToast();
  const [category, setCategory] = useState('Wi-Fi');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState(null);
  const [kind, setKind] = useState('Leave');
  const [detail, setDetail] = useState('');
  const run = async (fn, message) => {
    try { await fn(); toast(message); reload(); } catch (err) { toast(err.message, false); }
  };
  function complain(e) {
    e.preventDefault();
    const body = new FormData();
    body.append('category', category); body.append('description', description);
    if (file) body.append('file', file);
    run(async () => { await api('/tenant/complaints', { body }); setDescription(''); setFile(null); }, 'Complaint sent');
  }
  function request(e) {
    e.preventDefault();
    run(async () => { await api('/tenant/requests', { body: { kind, detail } }); setDetail(''); }, 'Request sent');
  }
  const act = (c, action) => run(() => api(`/tenant/complaints/${c.id}/${action}`, { method: 'POST' }), action === 'close' ? 'Complaint closed' : 'Complaint reopened');
  return (
    <div className="max-w-5xl space-y-5">
      <h1 className="text-2xl font-semibold">Complaints & requests</h1>
      {data.active && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <h2 className="mb-3 font-medium">Report a problem</h2>
            <form onSubmit={complain} className="space-y-3">
              <Select label="Category" value={category} onChange={(e) => setCategory(e.target.value)} options={['Wi-Fi', 'Water', 'Electricity', 'Food', 'Cleaning', 'Furniture', 'Safety', 'Other']} />
              <Field label="What is wrong?" value={description} onChange={(e) => setDescription(e.target.value)} required />
              <FilePick file={file} setFile={setFile} label="Add a photo (optional)" />
              <Button className="w-full"><Send size={16} />Send complaint</Button>
            </form>
          </Card>
          <Card delay={0.08}>
            <h2 className="mb-3 font-medium">Ask for something</h2>
            <form onSubmit={request} className="space-y-3">
              <Select label="Request" value={kind} onChange={(e) => setKind(e.target.value)} options={['Leave', 'Room change', 'Check-out', 'Data correction', 'Data deletion']} />
              <Field label="Details" value={detail} onChange={(e) => setDetail(e.target.value)} required />
              <Button className="w-full"><Send size={16} />Send request</Button>
            </form>
          </Card>
        </div>
      )}
      {!data.complaints.length && !data.requests.length && <Card><p className="text-sm text-slate-600">Nothing raised yet.</p></Card>}
      <AnimatePresence initial={false}>
        {data.complaints.map((c) => (
          <motion.div key={`c${c.id}`} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white shadow-sm p-4">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{c.category}</div>
              <div className="text-xs text-slate-600">{c.description} · {day(c.createdAt)}</div>
              {c.resolution && <div className="mt-1 text-xs text-lime-700">Reply: {c.resolution}</div>}
            </div>
            <Badge status={c.status} />
            {data.active && c.status === 'resolved' && (
              <>
                <Button variant="ghost" onClick={() => act(c, 'reopen')}>Not fixed</Button>
                <Button onClick={() => act(c, 'close')}>It's fixed</Button>
              </>
            )}
          </motion.div>
        ))}
        {data.requests.map((r) => (
          <motion.div key={`r${r.id}`} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white shadow-sm p-4">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{r.kind} request</div>
              <div className="text-xs text-slate-600">{r.detail} · {day(r.createdAt)}</div>
            </div>
            <Badge status={r.status} />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

function Food({ data, reload }) {
  const toast = useToast();
  const meals = ['Breakfast', 'Lunch', 'Snacks', 'Dinner'];
  const dates = Array.from({ length: 5 }, (_, i) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(Date.now() + i * 86400000));
  const same = (value, date) => String(value).slice(0, 10) === date;
  async function toggle(date, meal, skip) {
    try { await api('/tenant/meals', { body: { date, meal, skip } }); reload(); } catch (err) { toast(err.message, false); }
  }
  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Food</h1>
        <p className="mt-1 text-sm text-slate-600">Tap a meal to tell the kitchen you won't be eating it.</p>
      </div>
      {dates.map((date, i) => (
        <Card key={date} delay={i * 0.06}>
          <h2 className="mb-3 text-sm font-medium">{i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : day(date)}</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {meals.map((meal) => {
              const skipped = data.skips.some((s) => same(s.date, date) && s.meal === meal);
              const menu = data.menus.find((m) => same(m.date, date) && m.meal === meal);
              return (
                <motion.button key={meal} whileTap={{ scale: 0.93 }} disabled={!data.active} onClick={() => toggle(date, meal, !skipped)}
                  className={`rounded-xl border p-3 text-left transition-colors ${skipped ? 'border-slate-100 bg-slate-50 text-slate-500' : 'border-lime-500/40 bg-lime-300/10'}`}>
                  <div className="text-xs font-medium">{meal}</div>
                  <div className={`mt-1 text-[11px] ${skipped ? 'line-through' : 'text-slate-600'}`}>{menu?.items || 'Menu not set'}</div>
                  <div className="mt-2 text-[10px]">{skipped ? 'Skipping' : 'Eating'}</div>
                </motion.button>
              );
            })}
          </div>
        </Card>
      ))}
    </div>
  );
}

function Profile({ data, reload }) {
  const toast = useToast();
  const [kind, setKind] = useState('Aadhaar');
  const [file, setFile] = useState(null);
  const [consent, setConsent] = useState(false);
  const [g, setG] = useState({ name: '', email: '', password: '' });
  const bind = (k) => ({ value: g[k], onChange: (e) => setG({ ...g, [k]: e.target.value }), required: true });
  const run = async (fn, message) => {
    try { await fn(); toast(message); reload(); } catch (err) { toast(err.message, false); }
  };
  function upload(e) {
    e.preventDefault();
    const body = new FormData();
    body.append('kind', kind); body.append('consent', consent ? 'yes' : 'no');
    if (file) body.append('file', file);
    run(async () => { await api('/tenant/documents', { body }); setFile(null); }, 'Document uploaded');
  }
  function agreement() {
    apiBlob('/tenant/agreement').then((b) => {
      const url = URL.createObjectURL(b);
      Object.assign(document.createElement('a'), { href: url, download: 'pg-agreement.pdf' }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, (err) => toast(err.message, false));
  }
  function invite(e) {
    e.preventDefault();
    run(async () => { await api('/tenant/guardian', { body: g }); setG({ name: '', email: '', password: '' }); }, 'Guardian login created');
  }
  if (!data.active) return <Card><p className="text-sm text-slate-600">Documents are available while you are staying at the PG.</p></Card>;
  return (
    <div className="max-w-3xl space-y-5">
      <h1 className="text-2xl font-semibold">My documents</h1>
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div><div className="font-medium">Stay agreement</div><div className="text-xs text-slate-600">Room, rent, deposit and terms as a PDF</div></div>
        <Button variant="ghost" onClick={agreement}><Download size={16} />Download</Button>
      </Card>
      <Card delay={0.08}>
        <h2 className="mb-3 font-medium">ID proof</h2>
        <ul className="mb-4 space-y-1 text-sm">
          {data.documents.map((d) => <li key={d.id} className="flex justify-between text-slate-700">{d.kind}<span className="text-xs text-slate-500">uploaded {day(d.createdAt)}</span></li>)}
        </ul>
        <form onSubmit={upload} className="space-y-3">
          <Select label="Document" value={kind} onChange={(e) => setKind(e.target.value)} options={['Aadhaar', 'PAN', 'Passport', 'Driving licence', 'College or company ID']} />
          <FilePick file={file} setFile={setFile} label="Choose a file" />
          <label className="flex items-start gap-2 text-xs text-slate-600">
            <input type="checkbox" className="mt-0.5 accent-lime-600" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            I agree to this PG storing this document to verify my identity. It is encrypted, and staff views are recorded.
          </label>
          <Button className="w-full" disabled={!file || !consent}>Upload</Button>
        </form>
      </Card>
      {data.guardianLogins && <Card delay={0.16}>
        <h2 className="font-medium">Parent / guardian access</h2>
        {data.guardian ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm">{data.guardian.name} <span className="text-slate-500">· {data.guardian.email}</span></div>
            <Button variant="danger" onClick={() => run(() => api('/tenant/guardian', { method: 'DELETE' }), 'Guardian access removed')}>Remove access</Button>
          </div>
        ) : (
          <form onSubmit={invite} className="mt-2 space-y-3">
            <p className="text-xs text-slate-600">Optional. They will see your dues and the notice board, nothing else. You can remove them any time.</p>
            <Field label="Their name" {...bind('name')} />
            <Field label="Their email" type="email" {...bind('email')} />
            <Field label="Temporary password for them (8+ characters)" minLength={8} {...bind('password')} />
            <Button className="w-full">Give access</Button>
          </form>
        )}
      </Card>}
    </div>
  );
}

export default function Tenant({ user, onLogout }) {
  const [tab, setTab] = useState('home');
  const { data, error, reload } = useData('/tenant/home');
  const tabs = [
    { id: 'home', label: 'Home', icon: Home }, { id: 'payments', label: 'Payments', icon: ReceiptText },
    { id: 'messages', label: 'Messages', icon: MessageCircle }, { id: 'help', label: 'Complaints & requests', icon: MessageSquareWarning },
    { id: 'food', label: 'Food', icon: UtensilsCrossed }, { id: 'profile', label: 'My documents', icon: UserRound },
  ];
  const go = (t) => { setTab(t); reload(); };
  let body = <Loading error={error} />;
  if (data) {
    const p = { data, reload };
    body = { home: <HomeTab {...p} goto={go} />, payments: <Payments {...p} />, messages: <TenantChat user={user} active={data.active} />, help: <Help {...p} />, food: <Food {...p} />, profile: <Profile {...p} /> }[tab];
  }
  return <Shell {...{ user, onLogout, tabs, tab }} setTab={go}>{body}</Shell>;
}
