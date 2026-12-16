import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowLeft, BedDouble, MapPin, Search } from 'lucide-react';
import { api } from '../api';
import { Button, Card, Field, Loading, Logo, Modal, inr, useData, useToast } from '../ui';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

const Page = ({ children }) => (
  <div className="relative min-h-screen overflow-hidden">
    <div className="aurora pointer-events-none absolute left-1/3 -top-40 h-[30rem] w-[30rem] rounded-full bg-lime-400/10 blur-3xl" />
    <div className="relative mx-auto max-w-5xl p-5 md:p-8">
      <header className="mb-8 flex items-center justify-between">
        <Link to="/"><Logo /></Link>
        <Link to="/login" className="rounded-xl border border-slate-300 px-4 py-2 text-sm hover:bg-slate-900/[0.06]">Log in</Link>
      </header>
      {children}
    </div>
  </div>
);

export function PgSearch() {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const { data, error } = useData(`/public/properties?q=${encodeURIComponent(q)}`);
  return (
    <Page>
      <h1 className="text-3xl font-semibold md:text-4xl">Find your next PG</h1>
      <form onSubmit={(e) => { e.preventDefault(); setQ(text.trim()); }} className="mt-6 flex gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 focus-within:border-lime-600">
          <Search size={18} className="text-slate-600" />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="City, area or PG name" aria-label="Search PGs" className="min-w-0 flex-1 bg-transparent py-3 text-sm outline-none" />
        </div>
        <Button>Search</Button>
      </form>
      {!data ? <Loading error={error} /> : (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.length === 0 && <p className="text-sm text-slate-600">No listed PGs match that yet.</p>}
          {data.map((p, i) => (
            <Link key={p.id} to={`/pgs/${p.id}`}>
              <Card delay={Math.min(i * 0.06, 0.5)} whileHover={{ y: -6 }} className="h-full">
                <div className="flex justify-between text-xs"><span className="text-lime-700">{p.category}</span><span className={p.free ? 'text-slate-600' : 'text-rose-700'}>{p.free ? `${p.free} beds free` : 'Full'}</span></div>
                <h2 className="mt-3 font-medium">{p.name}</h2>
                <div className="mt-1 flex items-center gap-1 text-xs text-slate-600"><MapPin size={12} />{[p.locality, p.city].filter(Boolean).join(', ')}</div>
                <div className="mt-4 text-sm">from <span className="text-lg font-semibold">{inr(p.from)}</span><span className="text-slate-600"> / month</span></div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </Page>
  );
}

export function PgPage() {
  const { id } = useParams();
  const { data, error, reload } = useData(`/public/properties/${id}`);
  const toast = useToast();
  const [bed, setBed] = useState(null);
  const [form, setForm] = useState({ name: '', phone: '', startsOn: today() });
  const [ask, setAsk] = useState({ name: '', phone: '', message: '' });
  const [sent, setSent] = useState(null);
  const [code, setCode] = useState('');
  const bind = (state, set) => (k) => ({ value: state[k], onChange: (e) => set({ ...state, [k]: e.target.value }), required: true });
  const book = bind(form, setForm), enquiry = bind(ask, setAsk);
  async function hold(e) {
    e.preventDefault();
    try {
      if (!sent || sent.phone !== form.phone) {
        const r = await api('/public/otp', { body: { phone: form.phone } });
        setSent({ phone: form.phone, devCode: r.devCode }); setCode('');
        return;
      }
      await api(`/public/properties/${id}/bookings`, { body: { ...form, code, bedId: bed.id } });
      toast('Bed held for 24 hours. The PG will call you'); setBed(null); setSent(null); setCode('');
    } catch (err) { toast(err.message, false); }
    reload();
  }
  async function send(e) {
    e.preventDefault();
    try { await api(`/public/properties/${id}/enquiries`, { body: ask }); toast('Sent. The PG will call you back'); setAsk({ name: '', phone: '', message: '' }); }
    catch (err) { toast(err.message, false); }
  }
  return (
    <Page>
      <Link to="/pgs" className="mb-5 inline-flex items-center gap-2 text-sm text-slate-600 hover:text-lime-700"><ArrowLeft size={16} />All PGs</Link>
      {!data ? <Loading error={error} /> : (
        <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
          <div className="space-y-5">
            <div>
              <h1 className="text-3xl font-semibold">{data.name}</h1>
              <div className="mt-2 flex items-center gap-1 text-sm text-slate-600"><MapPin size={14} />{[data.locality, data.city].filter(Boolean).join(', ')} · {data.category}</div>
              {data.description && <p className="mt-4 text-sm text-slate-700">{data.description}</p>}
              {data.amenities && <div className="mt-4 flex flex-wrap gap-2">{data.amenities.split(',').map((a, i) => <span key={i} className="rounded-full bg-slate-900/[0.06] px-3 py-1 text-xs">{a.trim()}</span>)}</div>}
            </div>
            <h2 className="font-medium">Available beds</h2>
            {data.rooms.length === 0 && <Card><p className="text-sm text-slate-600">No beds are free right now. Send an enquiry to join the waiting list.</p></Card>}
            <div className="grid gap-3 sm:grid-cols-2">
              {data.rooms.map((r, i) => (
                <Card key={r.number} delay={Math.min(i * 0.05, 0.5)}>
                  <div className="flex justify-between text-sm"><span className="font-medium">Room {r.number}</span><span>{inr(r.rent)}<span className="text-xs text-slate-600"> / month</span></span></div>
                  <div className="mt-1 text-xs text-slate-500">Floor {r.floor} · Deposit {inr(r.deposit)}</div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {r.beds.map((b) => (
                      <motion.button key={b.id} whileHover={{ y: -3 }} whileTap={{ scale: 0.94 }} onClick={() => setBed({ ...b, room: r.number })}
                        className="flex items-center gap-2 rounded-lg border border-dashed border-lime-600/50 px-3 py-2 text-xs text-lime-700 hover:bg-lime-300/10"><BedDouble size={15} />Book bed {b.label}</motion.button>
                    ))}
                  </div>
                </Card>
              ))}
            </div>
          </div>
          <Card delay={0.15} className="h-fit">
            <h2 className="mb-3 font-medium">Ask the PG a question</h2>
            <form onSubmit={send} className="space-y-3">
              <Field label="Your name" {...enquiry('name')} />
              <Field label="Mobile (10 digits)" {...enquiry('phone')} />
              <Field label="Message" {...enquiry('message')} placeholder="Is food included?" />
              <Button className="w-full">Send enquiry</Button>
            </form>
          </Card>
        </div>
      )}
      <Modal open={!!bed} onClose={() => setBed(null)} title={bed ? `Book Room ${bed.room}, Bed ${bed.label}` : ''}>
        <form onSubmit={hold} className="space-y-3">
          <p className="text-xs text-slate-600">No payment now. The bed is held for 24 hours while the PG calls you to confirm.</p>
          <Field label="Your name" {...book('name')} />
          <Field label="Mobile (10 digits)" {...book('phone')} />
          <Field label="Move-in date" type="date" min={today()} {...book('startsOn')} />
          {sent?.phone === form.phone && (
            <>
              <Field label={`6-digit code sent to ${form.phone}`} inputMode="numeric" maxLength={6} autoComplete="one-time-code" autoFocus value={code} onChange={(e) => setCode(e.target.value)} required />
              {sent.devCode && <p className="rounded-xl bg-amber-50 p-2 text-xs text-amber-800">Development mode, no SMS provider set. Your code is <b>{sent.devCode}</b></p>}
            </>
          )}
          <Button className="w-full">{sent?.phone === form.phone ? 'Verify and hold this bed' : 'Send code to my mobile'}</Button>
        </form>
      </Modal>
    </Page>
  );
}
