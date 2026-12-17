// Staff portal. The tabs depend on the role; the server enforces the same rules.
import { useState } from 'react';
import { motion } from 'motion/react';
import { BarChart3, BedDouble, BellRing, IdCard, Upload, Building2, Clock, FileCheck2, IndianRupee, Inbox, LayoutDashboard, LifeBuoy, MessageCircle, MessageSquareWarning, Pencil, Plus, ReceiptText, Settings2, ShieldCheck, Users, Wallet, Wrench, ClipboardList } from 'lucide-react';
import { api, apiBlob } from '../api';
import { StaffChat } from '../components/Chat';
import { Badge, Button, Card, Field, Hero, Loading, Modal, Select, Shell, Stat, day, inr, useData, useToast } from '../ui';
import { Complaints, Enquiries, Requests } from './staff/Desk';
import { Invoices, Proofs, Reports } from './staff/Money';
import Operations, { modulesFor, today } from './staff/Operations';

function Ring({ pct }) {
  return (
    <div className="relative mx-auto h-44 w-44">
      <svg viewBox="0 0 120 120" className="-rotate-90">
        <circle cx="60" cy="60" r="50" fill="none" strokeWidth="11" className="stroke-slate-200" />
        <motion.circle cx="60" cy="60" r="50" fill="none" strokeWidth="11" strokeLinecap="round" className="stroke-lime-500"
          initial={{ pathLength: 0 }} animate={{ pathLength: Math.max(pct / 100, 0.001) }} transition={{ duration: 1.3, ease: [0.16, 1, 0.3, 1] }} />
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center">
        <div className="text-3xl font-semibold">{pct}%</div><div className="text-xs text-slate-600">occupied</div>
      </div>
    </div>
  );
}

function Overview({ user }) {
  const { data, error } = useData('/owner/overview');
  if (!data) return <Loading error={error} />;
  return (
    <div className="space-y-5">
      <Hero title={`Hello, ${user.name}`} sub={data.pendingProofs ? `${data.pendingProofs} payment${data.pendingProofs === 1 ? '' : 's'} waiting for your approval.` : 'Everything is up to date. Here is how your PG is doing.'} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Collected" value={data.collected} money icon={Wallet} />
        <Stat label="Outstanding" value={data.outstanding} money icon={IndianRupee} delay={0.06} accent="text-rose-700" />
        <Stat label="Payments to verify" value={data.pendingProofs} icon={Clock} delay={0.12} accent="text-amber-700" />
        <Stat label="Vacant beds" value={data.beds - data.occupied} icon={BedDouble} delay={0.18} accent="text-sky-700" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card delay={0.22}>
          <Ring pct={data.beds ? Math.round((data.occupied / data.beds) * 100) : 0} />
          <p className="mt-4 text-center text-sm text-slate-600">{data.occupied} of {data.beds} beds across {data.properties} {data.properties === 1 ? 'property' : 'properties'}</p>
        </Card>
        <Card delay={0.28}>
          <h2 className="font-medium">Recent activity</h2>
          {data.recent.length === 0 && <p className="mt-4 text-sm text-slate-500">Check-ins and approvals will appear here.</p>}
          <ul className="mt-3 space-y-3">
            {data.recent.map((r) => (
              <li key={r.id} className="flex justify-between gap-3 text-sm">
                <span><span className="text-lime-700">{r.action}</span> <span className="text-slate-600">{r.detail}</span></span>
                <span className="shrink-0 text-xs text-slate-500">{day(r.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

const can = (role, ...roles) => roles.includes(role);

function RoomForm({ property, room, onDone }) {
  const toast = useToast();
  const [form, setForm] = useState(room
    ? { rent: Number(room.rent), deposit: Number(room.deposit), applyToTenants: false }
    : { number: '', floor: 1, beds: 3, rent: '', deposit: '' });
  const bind = (k) => ({ value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }), required: true });
  const run = async (fn, message, close) => {
    try { await fn(); toast(message); onDone(close); } catch (err) { toast(err.message, false); }
  };
  function save(e) {
    e.preventDefault();
    run(() => (room
      ? api(`/owner/rooms/${room.id}`, { method: 'PATCH', body: form })
      : api(`/owner/properties/${property.id}/rooms`, { body: form })), room ? 'Room updated' : 'Room added', true);
  }
  return (
    <form onSubmit={save} className="space-y-3">
      {!room && (
        <div className="grid grid-cols-3 gap-2">
          <Field label="Room number" placeholder="401" {...bind('number')} />
          <Field label="Floor" type="number" min="0" {...bind('floor')} />
          <Field label="Beds" type="number" min="1" max="26" {...bind('beds')} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Rent per bed / month (₹)" type="number" min="1" {...bind('rent')} />
        <Field label="Deposit (₹)" type="number" min="0" {...bind('deposit')} />
      </div>
      {room && (
        <label className="flex items-start gap-2 text-xs text-slate-600">
          <input type="checkbox" className="mt-0.5 accent-lime-600" checked={form.applyToTenants} onChange={(e) => setForm({ ...form, applyToTenants: e.target.checked })} />
          Also change the rent for the people already staying in this room, from their next bill. Leave this off to apply the new rent to new tenants only.
        </label>
      )}
      <Button className="w-full">{room ? 'Save' : 'Add room'}</Button>
      {room && (
        <div className="border-t border-slate-100 pt-4">
          <div className="mb-2 text-xs text-slate-600">Beds in this room</div>
          <div className="flex flex-wrap gap-2">
            {room.beds.map((b) => {
              const busy = b.allocations.length || b.bookings.length;
              return (
                <span key={b.id} className="flex items-center gap-1 rounded-lg border border-slate-200 py-1 pl-3 pr-1 text-xs">
                  Bed {b.label}
                  <button type="button" disabled={!!busy} aria-label={`Remove bed ${b.label}`} title={busy ? 'This bed is in use' : 'Remove bed'}
                    onClick={() => run(() => api(`/owner/beds/${b.id}`, { method: 'DELETE' }), `Bed ${b.label} removed`)}
                    className="rounded-md px-2 py-1 text-slate-500 enabled:hover:bg-rose-500/15 enabled:hover:text-rose-700 disabled:opacity-30">✕</button>
                </span>
              );
            })}
            <Button type="button" variant="ghost" className="!px-3 !py-1.5 !text-xs" onClick={() => run(() => api(`/owner/rooms/${room.id}/beds`, { method: 'POST' }), 'Bed added')}><Plus size={14} />Add bed</Button>
          </div>
        </div>
      )}
    </form>
  );
}

function Properties({ role }) {
  const { data, error, reload } = useData('/owner/properties');
  const toast = useToast();
  const [pid, setPid] = useState(null);
  const [bed, setBed] = useState(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({});
  const [roomModal, setRoomModal] = useState(null);
  if (!data) return <Loading error={error} />;
  const property = data.find((p) => p.id === pid) || data[0];
  const bind = (k) => ({ value: form[k] ?? '', onChange: (e) => setForm({ ...form, [k]: e.target.value }) });
  const close = () => { setBed(null); setAdding(false); setForm({}); };
  const canCheckIn = can(role, 'owner', 'manager', 'warden', 'receptionist');

  function pick(b, room) {
    const hold = b.bookings[0];
    setForm(hold ? { name: hold.name } : {});
    setBed({ ...b, room: room.number, bookingId: hold?.id });
  }
  async function checkin(e) {
    e.preventDefault();
    try {
      const { rent, cycle = 'monthly', ...rest } = form;
      await api('/owner/checkins', { body: { ...rest, cycle, ...(cycle !== 'monthly' && { rent }), startsOn: form.startsOn || today(), bedId: bed.id, bookingId: bed.bookingId } });
      toast(`${form.name} checked in. Share the email and temporary password with them`); close(); reload();
    } catch (err) { toast(err.message, false); reload(); }
  }
  async function create(e) {
    e.preventDefault();
    const n = (k) => Number(form[k]);
    try {
      const p = await api('/owner/properties', { body: { ...form, category: form.category || 'Men', floors: n('floors'), roomsPerFloor: n('roomsPerFloor'), bedsPerRoom: n('bedsPerRoom'), rent: n('rent'), deposit: n('deposit') } });
      toast(`${p.name} is ready`); close(); setPid(p.id); reload();
    } catch (err) { toast(err.message, false); }
  }

  const floors = property ? [...new Set(property.rooms.map((r) => r.floor))] : [];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Rooms & beds</h1>
        <div className="flex flex-wrap gap-2">
          {property && can(role, 'owner', 'manager') && <Button variant="ghost" onClick={() => setRoomModal({})}><Plus size={16} />Add room</Button>}
          {role === 'owner' && <Button onClick={() => setAdding(true)}><Plus size={16} />Add property</Button>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {data.map((p) => (
          <Button key={p.id} variant={p.id === property.id ? 'primary' : 'ghost'} onClick={() => setPid(p.id)}><Building2 size={16} />{p.name}</Button>
        ))}
      </div>
      {!property && <Card><p className="text-sm text-slate-600">No properties yet.</p></Card>}
      {property && (
        <>
          <div className="flex flex-wrap gap-4 text-xs text-slate-600">
            <span className="flex items-center gap-2"><i className="h-3 w-3 rounded bg-lime-300" />Occupied</span>
            <span className="flex items-center gap-2"><i className="h-3 w-3 rounded bg-amber-300" />Booked online</span>
            <span className="flex items-center gap-2"><i className="h-3 w-3 rounded border border-dashed border-slate-400" />Available</span>
          </div>
          {floors.map((f, fi) => (
            <Card key={`${property.id}-${f}`} delay={fi * 0.08}>
              <h2 className="mb-4 text-sm font-medium text-slate-700">Floor {f}</h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {property.rooms.filter((r) => r.floor === f).map((room) => (
                  <div key={room.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="mb-3 flex items-center justify-between text-xs">
                      <span className="font-medium">Room {room.number}</span>
                      <span className="flex items-center gap-1 text-slate-600">{inr(room.rent)} / bed
                        {can(role, 'owner', 'manager') && <button onClick={() => setRoomModal({ id: room.id })} aria-label={`Edit room ${room.number}`} className="rounded-lg p-1.5 hover:bg-slate-900/[0.06] hover:text-lime-700"><Pencil size={14} /></button>}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {room.beds.map((b, i) => {
                        const t = b.allocations[0]?.tenant;
                        const hold = b.bookings[0];
                        return (
                          <motion.button key={b.id} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: fi * 0.08 + i * 0.05, type: 'spring' }}
                            whileHover={{ y: -3 }} whileTap={{ scale: 0.94 }} disabled={!!t || !canCheckIn}
                            onClick={() => pick(b, room)}
                            title={t ? t.user.name : hold ? `Booked by ${hold.name}` : 'Available'}
                            className={`flex min-w-0 flex-col items-center gap-1 rounded-lg px-1 py-2 text-[11px] ${t ? 'bg-lime-300 text-slate-950' : hold ? 'bg-amber-300 text-slate-950' : 'border border-dashed border-slate-300 text-slate-600 enabled:hover:border-lime-600 enabled:hover:text-lime-700'}`}>
                            <BedDouble size={18} /><span className="w-full truncate text-center">{t ? t.user.name : hold ? hold.name : `Bed ${b.label}`}</span>
                          </motion.button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </>
      )}
      <Modal open={!!bed} onClose={close} title={bed ? `Check in · Room ${bed.room}, Bed ${bed.label}` : ''}>
        <form onSubmit={checkin} className="space-y-3">
          <p className="text-xs text-slate-600">This also creates the tenant's login. They will be asked to choose their own password the first time.</p>
          <Field label="Tenant name" {...bind('name')} required />
          <Field label="Mobile (10 digits)" {...bind('phone')} required />
          <Field label="Email (their login)" type="email" {...bind('email')} required />
          <Field label="Temporary password (8+ characters)" minLength={8} {...bind('password')} required />
          <Field label="Check-in date" type="date" {...bind('startsOn')} value={form.startsOn ?? today()} required />
          <Select label="Rent is charged" {...bind('cycle')} options={[['monthly', 'Every month, at the room rent'], ['weekly', 'Every week'], ['daily', 'Every day']]} />
          {['weekly', 'daily'].includes(form.cycle) && <Field label={`Rent per ${form.cycle === 'daily' ? 'day' : 'week'} (₹)`} type="number" min="1" {...bind('rent')} required />}
          <Button className="w-full">Check in & create login</Button>
        </form>
      </Modal>
      <Modal open={!!roomModal} onClose={() => setRoomModal(null)} title={roomModal?.id ? 'Edit room' : 'Add room'}>
        {roomModal && property && <RoomForm key={roomModal.id || 'new'} property={property} room={property.rooms.find((r) => r.id === roomModal.id)}
          onDone={(shut) => { if (shut) setRoomModal(null); reload(); }} />}
      </Modal>
      <Modal open={adding} onClose={close} title="Add property">
        <form onSubmit={create} className="space-y-3">
          <Field label="PG name" {...bind('name')} required />
          <Field label="City" {...bind('city')} required />
          <Select label="Category" {...bind('category')} options={['Men', 'Women', 'Co-ed', 'Family']} />
          <Field label="UPI ID for rent" placeholder="name@bank" {...bind('upiId')} required />
          <Field label="Payee name" {...bind('payeeName')} required />
          <div className="grid grid-cols-3 gap-2">
            <Field label="Floors" type="number" min="1" {...bind('floors')} required />
            <Field label="Rooms / floor" type="number" min="1" {...bind('roomsPerFloor')} required />
            <Field label="Beds / room" type="number" min="1" {...bind('bedsPerRoom')} required />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Rent per bed (₹)" type="number" min="1" {...bind('rent')} required />
            <Field label="Deposit (₹)" type="number" min="0" {...bind('deposit')} required />
          </div>
          <Button className="w-full">Create property</Button>
        </form>
      </Modal>
    </div>
  );
}

function Documents({ tenant, role, changed }) {
  const { data, error, reload } = useData(`/ops/tenants/${tenant.id}/documents`);
  const toast = useToast();
  const [form, setForm] = useState({ kind: 'Aadhaar', file: null, consent: false });
  const [busy, setBusy] = useState(false);
  if (!data) return <Loading error={error} />;
  async function add(e) {
    e.preventDefault();
    if (!form.file) return toast('Choose the document photo or PDF', false);
    const body = new FormData();
    body.append('kind', form.kind); body.append('consent', form.consent ? 'yes' : 'no'); body.append('file', form.file);
    setBusy(true);
    try { await api(`/ops/tenants/${tenant.id}/documents`, { body }); toast('ID proof added'); setForm({ kind: 'Aadhaar', file: null, consent: false }); reload(); changed(); }
    catch (err) { toast(err.message, false); }
    setBusy(false);
  }
  async function remind() {
    try { await api('/ops/documents/remind', { body: { tenantId: tenant.id } }); toast(`Reminder sent to ${tenant.name}`); } catch (err) { toast(err.message, false); }
  }
  async function open(d) {
    try {
      const url = URL.createObjectURL(await apiBlob(`/ops/documents/${d.id}/file`));
      Object.assign(document.createElement('a'), { href: url, download: `${tenant.name}-${d.kind}.${d.mime.split('/')[1]}` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) { toast(err.message, false); }
  }
  async function remove(d) {
    if (!window.confirm(`Permanently delete ${tenant.name}'s ${d.kind}?`)) return;
    try { await api(`/ops/documents/${d.id}`, { method: 'DELETE' }); toast('Document deleted'); reload(); } catch (err) { toast(err.message, false); }
  }
  return (
    <div className="space-y-2">
      {data.length === 0 && (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          <span>{tenant.name} has not given any ID proof yet.</span>
          <Button variant="ghost" className="!px-3 !py-1.5 !text-xs" onClick={remind}><BellRing size={14} />Remind</Button>
        </div>
      )}
      {data.map((d) => (
        <div key={d.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-sm">
          <span>{d.kind} <span className="text-xs text-slate-500">· {day(d.createdAt)}</span></span>
          <span className="flex gap-2">
            <Button variant="ghost" className="!px-3 !py-1.5 !text-xs" onClick={() => open(d)}>Download</Button>
            {can(role, 'owner', 'manager') && <Button variant="danger" className="!px-3 !py-1.5 !text-xs" onClick={() => remove(d)}>Delete</Button>}
          </span>
        </div>
      ))}
      <form onSubmit={add} className="space-y-3 border-t border-slate-100 pt-4">
        <div className="text-xs font-medium text-slate-700">Tenant gave the document in person? Add it here</div>
        <Select label="Document" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} options={['Aadhaar', 'PAN', 'Passport', 'Driving licence', 'College or company ID']} />
        <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 p-3 text-sm text-slate-600 transition hover:border-lime-600">
          <Upload size={18} className="text-lime-700" /><span className="min-w-0 truncate">{form.file ? form.file.name : 'Choose photo or PDF (max 5 MB)'}</span>
          <input type="file" accept=".png,.jpg,.jpeg,.pdf" className="hidden" onChange={(e) => setForm({ ...form, file: e.target.files[0] || null })} />
        </label>
        <label className="flex items-start gap-2 text-xs text-slate-600">
          <input type="checkbox" className="mt-0.5 accent-lime-600" checked={form.consent} onChange={(e) => setForm({ ...form, consent: e.target.checked })} />
          {tenant.name} has agreed to this PG storing this document to verify their identity. It is encrypted, and every view is recorded.
        </label>
        <Button className="w-full" disabled={busy}>{busy ? 'Saving…' : 'Add ID proof'}</Button>
      </form>
    </div>
  );
}

function Tenants({ role }) {
  const { data, error, reload } = useData('/owner/tenants');
  const { data: properties } = useData('/owner/properties');
  const toast = useToast();
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState({});
  const [onlyMissing, setOnlyMissing] = useState(false);
  if (!data) return <Loading error={error} />;
  const bind = (k) => ({ value: form[k] ?? '', onChange: (e) => setForm({ ...form, [k]: e.target.value }) });
  const missing = data.filter((x) => !x.ids.length);
  const shown = onlyMissing ? missing : data;
  const canKyc = can(role, 'owner', 'manager', 'warden', 'receptionist');
  async function remindAll() {
    try { const r = await api('/ops/documents/remind', { body: {} }); toast(r.reminded ? `Reminder sent to ${r.reminded} tenant${r.reminded === 1 ? '' : 's'}` : 'Everyone has given an ID proof'); } catch (err) { toast(err.message, false); }
  }
  const open = (kind, t, initial = {}) => { setForm(initial); setModal({ kind, t }); };
  const close = () => { setModal(null); setForm({}); };
  const t = modal?.t;
  const submit = (fn) => async (e) => {
    e.preventDefault();
    try { toast(await fn()); close(); reload(); } catch (err) { toast(err.message, false); }
  };
  function agreement(x) {
    apiBlob(`/ops/tenants/${x.id}/agreement`).then((b) => {
      const url = URL.createObjectURL(b);
      Object.assign(document.createElement('a'), { href: url, download: `agreement-${x.name}.pdf` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, (err) => toast(err.message, false));
  }
  const freeBeds = t ? (properties || []).filter((p) => p.id === t.propertyId).flatMap((p) => p.rooms.flatMap((r) => r.beds
    .filter((b) => !b.allocations.length && !b.bookings.length)
    .map((b) => [b.id, `Room ${r.number}, Bed ${b.label} · ${inr(r.rent)}`]))) : [];
  const link = 'text-[11px] text-slate-600 transition hover:text-lime-700';
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Tenants</h1>
      {canKyc && data.length > 0 && (
        <Card className="flex flex-wrap items-center gap-3 !p-4">
          <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${missing.length ? 'bg-amber-100 text-amber-700' : 'bg-lime-100 text-lime-700'}`}><IdCard size={20} /></div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">ID proofs: {data.length - missing.length} of {data.length} tenants have given one</div>
            <div className="text-xs text-slate-600">{missing.length ? `${missing.length} still missing, such as Aadhaar. Remind them or add it yourself.` : 'Everyone is covered.'}</div>
          </div>
          {missing.length > 0 && <>
            <Button variant="ghost" onClick={() => setOnlyMissing(!onlyMissing)}>{onlyMissing ? 'Show everyone' : 'Show missing only'}</Button>
            <Button onClick={remindAll}><BellRing size={16} />Remind {missing.length}</Button>
          </>}
        </Card>
      )}
      {data.length === 0 && <Card><p className="text-sm text-slate-600">No tenants yet. Pick an empty bed in Rooms & beds to check someone in.</p></Card>}
      <div className="grid gap-3 xl:grid-cols-2">
        {shown.map((x, i) => (
          <Card key={x.id} delay={Math.min(i * 0.04, 0.4)} className="!p-4">
            <div className="flex items-center gap-4">
              <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-lime-300 to-emerald-500 font-semibold text-slate-950">{x.name[0]}</div>
              <div className="min-w-0 flex-1">
                <div className="font-medium">{x.name}</div>
                <div className="text-xs text-slate-600">{x.property} · {x.room}{x.bed} · {x.phone} · since {day(x.since)}{x.cycle !== 'monthly' && ` · ${x.cycle} stay`}</div>
                <div className="truncate text-xs text-slate-500">{x.email}</div>
                {canKyc && (x.ids.length
                  ? <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-lime-400/15 px-2 py-0.5 text-[11px] font-medium text-lime-700"><IdCard size={12} />{x.ids.join(', ')}</span>
                  : <button onClick={() => open('documents', x)} className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-400/15 px-2 py-0.5 text-[11px] font-medium text-amber-700"><IdCard size={12} />ID proof missing</button>)}
              </div>
              {x.due !== undefined && (
                <div className="text-right">
                  <div className={`text-sm font-medium ${x.due > 0 ? 'text-rose-700' : 'text-lime-700'}`}>{x.due > 0 ? `${inr(x.due)} due` : 'No dues'}</div>
                  <div className="text-[11px] text-slate-500">deposit held {inr(x.depositHeld)}</div>
                </div>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-100 pt-3">
              {can(role, 'owner', 'accountant', 'manager', 'receptionist') && <button className={link} onClick={() => open('payment', x, { purpose: 'rent', mode: 'cash', amount: x.due || '' })}>Record payment</button>}
              {can(role, 'owner', 'accountant') && <button className={link} onClick={() => open('charge', x)}>Add charge</button>}
              {can(role, 'owner', 'manager', 'warden', 'receptionist') && <button className={link} onClick={() => open('password', x)}>Reset login</button>}
              {can(role, 'owner', 'manager', 'warden', 'receptionist') && <><button className={link} onClick={() => open('documents', x)}>ID proofs</button><button className={link} onClick={() => agreement(x)}>Agreement PDF</button></>}
              {can(role, 'owner', 'manager') && <><button className={link} onClick={() => open('transfer', x)}>Change bed</button><button className="text-[11px] text-slate-600 transition hover:text-rose-700" onClick={() => open('checkout', x)}>Check out</button></>}
            </div>
          </Card>
        ))}
      </div>
      <Modal open={modal?.kind === 'payment'} onClose={close} title={`Record payment · ${t?.name}`}>
        {modal?.kind === 'payment' && (
          <form onSubmit={submit(async () => { await api('/money/payments', { body: { tenantId: t.id, amount: form.amount, purpose: form.purpose, mode: form.mode, ...(form.mode === 'bank' && { reference: form.reference }) } }); return 'Recorded. It counts once it is approved'; })} className="space-y-3">
            <Select label="For" {...bind('purpose')} options={[['rent', 'Rent and other dues'], ['deposit', 'Security deposit']]} />
            <Select label="Received as" {...bind('mode')} options={[['cash', 'Cash'], ['bank', 'Bank / UPI (I can see it in the statement)']]} />
            {form.mode === 'bank' && <Field label="UTR / reference" {...bind('reference')} required />}
            <Field label="Amount (₹)" type="number" min="1" step="0.01" {...bind('amount')} required />
            <Button className="w-full">Record payment</Button>
          </form>
        )}
      </Modal>
      <Modal open={modal?.kind === 'charge'} onClose={close} title={`Add charge · ${t?.name}`}>
        {modal?.kind === 'charge' && (
          <form onSubmit={submit(async () => { await api('/money/charges', { body: { tenantId: t.id, amount: form.amount, description: form.description } }); return 'Charge added'; })} className="space-y-3">
            <Field label="What is it for?" {...bind('description')} placeholder="Laundry, parking…" required />
            <Field label="Amount (₹)" type="number" min="1" step="0.01" {...bind('amount')} required />
            <Button className="w-full">Add charge</Button>
          </form>
        )}
      </Modal>
      <Modal open={modal?.kind === 'password'} onClose={close} title={`New login password · ${t?.name}`}>
        {modal?.kind === 'password' && (
          <form onSubmit={submit(async () => { await api(`/owner/tenants/${t.id}/password`, { body: { password: form.password } }); return `Done. Tell ${t.name} the temporary password`; })} className="space-y-3">
            <p className="text-xs text-slate-600">They log in with <span className="text-slate-800">{t.email}</span> and this temporary password, then choose their own. They are signed out everywhere now.</p>
            <Field label="Temporary password (8+ characters)" minLength={8} {...bind('password')} required />
            <Button className="w-full">Reset login</Button>
          </form>
        )}
      </Modal>
      <Modal open={modal?.kind === 'documents'} onClose={close} title={`ID proofs · ${t?.name}`}>
        {modal?.kind === 'documents' && <Documents tenant={t} role={role} changed={reload} />}
      </Modal>
      <Modal open={modal?.kind === 'transfer'} onClose={close} title={`Change bed · ${t?.name}`}>
        {modal?.kind === 'transfer' && (freeBeds.length ? (
          <form onSubmit={submit(async () => { await api('/owner/transfers', { body: { tenantId: t.id, bedId: Number(form.bedId || freeBeds[0][0]) } }); return `${t.name} moved`; })} className="space-y-3">
            <Select label="Move to" {...bind('bedId')} options={freeBeds} />
            <Button className="w-full">Move</Button>
          </form>
        ) : <p className="text-sm text-slate-600">There is no free bed in {t.property}.</p>)}
      </Modal>
      <Modal open={modal?.kind === 'checkout'} onClose={close} title={`Check out ${t?.name}`}>
        {modal?.kind === 'checkout' && (
          <form onSubmit={submit(async () => {
            const r = await api('/owner/checkouts', { body: { tenantId: t.id, damage: Number(form.damage || 0), damageReason: form.damageReason || '' } });
            return r.refund > 0 ? `${t.name} checked out. Refund to pay: ${inr(r.refund)}` : `${t.name} checked out`;
          })} className="space-y-3">
            <p className="text-xs text-slate-600">Unpaid dues are taken from the deposit and the rest becomes a refund for you to pay. The bed becomes available. Payment history is kept.</p>
            <Field label="Damage deduction (₹, leave empty for none)" type="number" min="0" {...bind('damage')} />
            {Number(form.damage) > 0 && <Field label="What was damaged?" {...bind('damageReason')} required />}
            <Button variant="danger" className="w-full">Settle and check out</Button>
          </form>
        )}
      </Modal>
    </div>
  );
}

const staffRoles = ['warden'];

function Staff() {
  const { data, error, reload } = useData('/ops/staff');
  const { data: properties } = useData('/ops/properties');
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [reset, setReset] = useState(null);
  if (!data || !properties) return <Loading error={error} />;
  const bind = (k) => ({ value: form[k] ?? '', onChange: (e) => setForm({ ...form, [k]: e.target.value }) });
  async function resetPassword(e) {
    e.preventDefault();
    try { await api(`/ops/staff/${reset.id}/password`, { body: { password: reset.password, resetTwoStep: !!reset.resetTwoStep } }); toast(`Done. Tell ${reset.name} the temporary password`); setReset(null); }
    catch (err) { toast(err.message, false); }
  }
  async function save(e) {
    e.preventDefault();
    const { id, name, email, password, role, propertyIds } = form;
    try {
      await api(`/ops/staff${id ? `/${id}` : ''}`, { method: id ? 'PATCH' : 'POST', body: id ? { role, propertyIds } : { name, email, password, role, propertyIds } });
      toast(id ? 'Saved. They will need to log in again' : 'Login created. Share the temporary password with them'); setForm(null); reload();
    } catch (err) { toast(err.message, false); }
  }
  async function toggle(u) {
    try { await api(`/ops/staff/${u.id}`, { method: 'PATCH', body: { active: !u.active } }); toast(u.active ? `${u.name} can no longer log in` : `${u.name} can log in again`); reload(); }
    catch (err) { toast(err.message, false); }
  }
  const flip = (pid) => setForm({ ...form, propertyIds: form.propertyIds.includes(pid) ? form.propertyIds.filter((x) => x !== pid) : [...form.propertyIds, pid] });
  return (
    <div className="max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Warden logins</h1>
        <Button onClick={() => setForm({ role: 'warden', propertyIds: properties.map((p) => p.id) })}><Plus size={16} />Add warden</Button>
      </div>
      {data.length === 0 && <Card><p className="text-sm text-slate-600">Create a login for each of your wardens.</p></Card>}
      {data.map((u, i) => (
        <Card key={u.id} delay={i * 0.05} className="flex flex-wrap items-center gap-3 !p-4">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">{u.name} <span className="font-normal capitalize text-lime-700">· {u.role}</span></div>
            <div className="truncate text-xs text-slate-600">{u.email} · {properties.filter((p) => u.properties.some((x) => x.propertyId === p.id)).map((p) => p.name).join(', ')}</div>
          </div>
          <Badge status={u.active ? 'active' : 'suspended'} />
          <Button variant="ghost" onClick={() => setForm({ id: u.id, role: u.role, propertyIds: u.properties.map((x) => x.propertyId) })}>Edit</Button>
          <Button variant="ghost" onClick={() => setReset({ id: u.id, name: u.name, password: '' })}>Reset login</Button>
          <Button variant={u.active ? 'danger' : 'primary'} onClick={() => toggle(u)}>{u.active ? 'Disable' : 'Enable'}</Button>
        </Card>
      ))}
      <Modal open={!!reset} onClose={() => setReset(null)} title={reset ? `New login password · ${reset.name}` : ''}>
        {reset && (
          <form onSubmit={resetPassword} className="space-y-3">
            <p className="text-xs text-slate-600">They log in with this temporary password, then choose their own. They are signed out everywhere now.</p>
            <Field label="Temporary password (8+ characters)" minLength={8} value={reset.password} onChange={(e) => setReset({ ...reset, password: e.target.value })} required />
            <label className="flex items-start gap-2 text-xs text-slate-700">
              <input type="checkbox" className="mt-0.5 accent-lime-600" checked={!!reset.resetTwoStep} onChange={(e) => setReset({ ...reset, resetTwoStep: e.target.checked })} />
              They also lost their phone and recovery codes: turn off two-step login
            </label>
            <Button className="w-full">Reset login</Button>
          </form>
        )}
      </Modal>
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Edit warden' : 'New warden login'}>
        {form && (
          <form onSubmit={save} className="space-y-3">
            {!form.id && <>
              <Field label="Name" {...bind('name')} required />
              <Field label="Email (their login)" type="email" {...bind('email')} required />
              <Field label="Temporary password (8+ characters)" minLength={8} {...bind('password')} required />
            </>}
            <Select label="Role" {...bind('role')} options={staffRoles} />
            <fieldset className="text-xs text-slate-600">Properties they can see
              <div className="mt-2 space-y-2">
                {properties.map((p) => (
                  <label key={p.id} className="flex items-center gap-2 text-sm text-slate-800">
                    <input type="checkbox" className="accent-lime-600" checked={form.propertyIds.includes(p.id)} onChange={() => flip(p.id)} />{p.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <Button className="w-full">Save</Button>
          </form>
        )}
      </Modal>
    </div>
  );
}

function PropertySettings({ role }) {
  const { data, error, reload } = useData('/owner/properties');
  const toast = useToast();
  const [form, setForm] = useState(null);
  if (!data) return <Loading error={error} />;
  const bind = (k) => ({ value: form[k] ?? '', onChange: (e) => setForm({ ...form, [k]: e.target.value }) });
  async function save(e) {
    e.preventDefault();
    const { kind, id, ...body } = form;
    try {
      await api(`/owner/properties/${id}${kind === 'wifi' ? '/wifi' : ''}`, { method: kind === 'wifi' ? 'PUT' : 'PATCH', body });
      toast('Saved'); setForm(null); reload();
    } catch (err) { toast(err.message, false); }
  }
  const pickFields = (p) => Object.fromEntries(['name', 'city', 'locality', 'category', 'upiId', 'payeeName', 'description', 'amenities', 'listed', 'lateFee', 'graceDays', 'unitPrice'].map((k) => [k, p[k]]));
  return (
    <div className="max-w-4xl space-y-4">
      <h1 className="text-2xl font-semibold">WiFi & PG settings</h1>
      {data.length === 0 && <Card><p className="text-sm text-slate-600">No properties yet.</p></Card>}
      {data.map((p, i) => (
        <Card key={p.id} delay={i * 0.06}>
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="font-medium">{p.name}</div>
              <div className="mt-1 text-xs text-slate-600">WiFi: {p.wifiName ? <><span className="text-slate-800">{p.wifiName}</span> · <span className="font-mono text-slate-800">{p.wifiPassword || 'no password'}</span></> : 'not set'}</div>
              <div className="mt-1 text-xs text-slate-500">UPI {p.upiId} · {p.listed ? 'Listed publicly' : 'Not listed publicly'}</div>
            </div>
            <Button variant="ghost" onClick={() => setForm({ kind: 'wifi', id: p.id, wifiName: p.wifiName, wifiPassword: p.wifiPassword })}>Set WiFi</Button>
            {role === 'owner' && <Button variant="ghost" onClick={() => setForm({ kind: 'all', id: p.id, ...pickFields(p) })}>PG settings</Button>}
          </div>
        </Card>
      ))}
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.kind === 'wifi' ? 'PG WiFi' : 'PG settings'}>
        {form?.kind === 'wifi' && (
          <form onSubmit={save} className="space-y-3">
            <p className="text-xs text-slate-600">Tenants see the password only after their latest rent bill is fully paid. Leave the name empty to hide WiFi.</p>
            <Field label="WiFi name" {...bind('wifiName')} />
            <Field label="WiFi password" {...bind('wifiPassword')} />
            <Button className="w-full">Save</Button>
          </form>
        )}
        {form?.kind === 'all' && (
          <form onSubmit={save} className="space-y-3">
            <Field label="PG name" {...bind('name')} required />
            <div className="grid grid-cols-2 gap-2"><Field label="City" {...bind('city')} required /><Field label="Area / locality" {...bind('locality')} /></div>
            <Select label="Category" {...bind('category')} options={['Men', 'Women', 'Co-ed', 'Family']} />
            <Field label="UPI ID for rent" {...bind('upiId')} required />
            <Field label="Payee name" {...bind('payeeName')} required />
            <Field label="Description for your public page" {...bind('description')} />
            <Field label="Amenities, separated by commas" {...bind('amenities')} placeholder="WiFi, Food, Laundry" />
            <div className="grid grid-cols-3 gap-2">
              <Field label="Late fee (₹)" type="number" min="0" {...bind('lateFee')} />
              <Field label="Grace days" type="number" min="0" {...bind('graceDays')} />
              <Field label="₹ per unit" type="number" min="0" step="any" {...bind('unitPrice')} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="accent-lime-600" checked={!!form.listed} onChange={(e) => setForm({ ...form, listed: e.target.checked })} />
              Show this PG in public search and accept online bookings
            </label>
            <Button className="w-full">Save</Button>
          </form>
        )}
      </Modal>
    </div>
  );
}

function Support() {
  const { data, error, reload } = useData('/support');
  const toast = useToast();
  const [form, setForm] = useState({ subject: '', body: '' });
  if (!data) return <Loading error={error} />;
  async function send(e) {
    e.preventDefault();
    try { await api('/support', { body: form }); toast('Ticket sent'); setForm({ subject: '', body: '' }); reload(); } catch (err) { toast(err.message, false); }
  }
  return (
    <div className="max-w-4xl space-y-4">
      <h1 className="text-2xl font-semibold">Plan & support</h1>
      <Card>
        <div className="text-xs text-slate-600">Your plan</div>
        <div className="mt-1 text-xl font-semibold">{data.plan} · {inr(data.monthlyFee)}/month</div>
        <div className="mt-1 text-xs text-slate-600">{data.paidUntil ? `Paid until ${day(data.paidUntil)}` : 'No end date set'}</div>
        {data.invoices.length > 0 && (
          <ul className="mt-4 divide-y divide-slate-100">
            {data.invoices.map((i) => <li key={i.id} className="flex items-center justify-between py-2 text-sm"><span>{i.period}</span><span className="flex items-center gap-3 tabular-nums">{inr(i.amount)}<Badge status={i.status} /></span></li>)}
          </ul>
        )}
      </Card>
      <Card delay={0.08}>
        <h2 className="mb-3 font-medium">Contact support</h2>
        <form onSubmit={send} className="space-y-3">
          <Field label="Subject" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} required />
          <Field label="What do you need help with?" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} required />
          <Button>Send ticket</Button>
        </form>
      </Card>
      {data.tickets.map((t) => (
        <Card key={t.id} className="!p-4">
          <div className="flex items-center justify-between gap-3"><span className="text-sm font-medium">{t.subject}</span><Badge status={t.status} /></div>
          <p className="mt-1 text-xs text-slate-600">{t.body}</p>
          {t.reply && <p className="mt-2 rounded-xl bg-lime-300/10 p-3 text-xs text-lime-800">{t.reply}</p>}
        </Card>
      ))}
    </div>
  );
}

export default function Owner({ user, onLogout }) {
  const role = user.role;
  const all = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard, roles: ['owner', 'manager', 'accountant'], page: <Overview user={user} /> },
    { id: 'beds', label: 'Rooms & beds', icon: BedDouble, roles: ['owner', 'manager', 'accountant', 'warden', 'receptionist'], page: <Properties role={role} /> },
    { id: 'tenants', label: 'Tenants', icon: Users, roles: ['owner', 'manager', 'accountant', 'warden', 'receptionist'], page: <Tenants role={role} /> },
    { id: 'messages', label: 'Messages', icon: MessageCircle, roles: ['owner', 'manager', 'warden'], page: <StaffChat user={user} /> },
    { id: 'invoices', label: 'Rent', icon: ReceiptText, roles: ['owner', 'accountant'], page: <Invoices /> },
    { id: 'proofs', label: 'Payment approvals', icon: FileCheck2, roles: ['owner', 'accountant'], page: <Proofs /> },
    { id: 'complaints', label: 'Complaints', icon: MessageSquareWarning, roles: ['owner', 'manager', 'warden', 'housekeeping', 'maintenance'], page: <Complaints user={user} /> },
    { id: 'requests', label: 'Requests', icon: ClipboardList, roles: ['owner', 'manager', 'warden'], page: <Requests role={role} /> },
    { id: 'enquiries', label: 'Enquiries', icon: Inbox, roles: ['owner', 'manager', 'warden', 'receptionist'], page: <Enquiries /> },
    { id: 'operations', label: 'Operations', icon: Wrench, roles: modulesFor(role).length ? [role] : [], page: <Operations role={role} /> },
    { id: 'reports', label: 'Reports', icon: BarChart3, roles: ['owner', 'accountant'], page: <Reports /> },
    { id: 'staff', label: 'Wardens', icon: ShieldCheck, roles: ['owner'], page: <Staff /> },
    { id: 'settings', label: 'WiFi & settings', icon: Settings2, roles: ['owner', 'manager', 'warden'], page: <PropertySettings role={role} /> },
    { id: 'support', label: 'Plan & support', icon: LifeBuoy, roles: ['owner'], page: <Support /> },
  ];
  const tabs = all.filter((t) => t.roles.includes(role));
  const [tab, setTab] = useState(tabs[0]?.id);
  return <Shell {...{ user, onLogout, tabs, tab, setTab }}>{tabs.find((t) => t.id === tab)?.page}</Shell>;
}
