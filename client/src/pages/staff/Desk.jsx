// Complaints, tenant requests, enquiries and online bookings.
import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Eye, Phone, X } from 'lucide-react';
import { api, apiBlob } from '../../api';
import { Badge, Button, Card, Field, Loading, Modal, Select, day, useData, useToast } from '../../ui';

export function Complaints({ user }) {
  const { data, error, reload } = useData('/ops/complaints');
  const toast = useToast();
  const [open, setOpen] = useState(null);
  const [photo, setPhoto] = useState(null);
  if (!data) return <Loading error={error} />;
  const canAssign = !['housekeeping', 'maintenance'].includes(user.role);
  async function save(e) {
    e.preventDefault();
    const body = { status: open.status === 'closed' ? undefined : open.status, priority: open.priority, resolution: open.resolution || '' };
    if (canAssign && open.assignedTo !== open.was) {
      body.assignedTo = open.assignedTo ? Number(open.assignedTo) : null;
      if (body.status === 'open' && body.assignedTo) body.status = 'assigned';
    }
    try { await api(`/ops/complaints/${open.id}`, { method: 'PATCH', body }); toast('Complaint updated'); setOpen(null); reload(); }
    catch (err) { toast(err.message, false); }
  }
  async function view(c) {
    try { const b = await apiBlob(`/ops/complaints/${c.id}/file`); setPhoto({ url: URL.createObjectURL(b), pdf: b.type === 'application/pdf' }); }
    catch (err) { toast(err.message, false); }
  }
  const closePhoto = () => { URL.revokeObjectURL(photo.url); setPhoto(null); };
  return (
    <div className="max-w-4xl space-y-4">
      <h1 className="text-2xl font-semibold">Complaints</h1>
      {data.items.length === 0 && <Card><p className="text-sm text-slate-600">No complaints.</p></Card>}
      <AnimatePresence initial={false}>
        {data.items.map((c) => (
          <motion.div key={c.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white shadow-sm p-4">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{c.category} <span className="font-normal text-slate-500">· {c.tenant} · {day(c.createdAt)} · {c.priority}</span></div>
              <div className="mt-1 break-words text-xs text-slate-600">{c.description}</div>
              {c.resolution && <div className="mt-1 text-xs text-lime-700">Reply: {c.resolution}</div>}
            </div>
            <Badge status={c.status} />
            {c.hasFile && <Button variant="ghost" onClick={() => view(c)}><Eye size={16} />Photo</Button>}
            <Button variant="ghost" onClick={() => setOpen({ ...c, assignedTo: c.assignedTo || '', was: c.assignedTo || '' })}>Update</Button>
          </motion.div>
        ))}
      </AnimatePresence>
      <Modal open={!!open} onClose={() => setOpen(null)} title="Update complaint">
        {open && (
          <form onSubmit={save} className="space-y-3">
            <p className="text-sm text-slate-600">{open.description}</p>
            {open.status !== 'closed' && <Select label="Status" value={open.status} onChange={(e) => setOpen({ ...open, status: e.target.value })} options={['open', 'assigned', 'in_progress', 'resolved']} />}
            <Select label="Priority" value={open.priority} onChange={(e) => setOpen({ ...open, priority: e.target.value })} options={['low', 'normal', 'high', 'urgent']} />
            {canAssign && <Select label="Assigned to" value={open.assignedTo} onChange={(e) => setOpen({ ...open, assignedTo: e.target.value })}
              options={[['', 'Nobody'], ...data.assignees.filter((a) => a.properties.some((p) => p.propertyId === open.propertyId)).map((a) => [a.id, `${a.name} (${a.role})`])]} />}
            <Field label="Reply to the tenant" value={open.resolution || ''} onChange={(e) => setOpen({ ...open, resolution: e.target.value })} />
            <Button className="w-full">Save</Button>
          </form>
        )}
      </Modal>
      <Modal open={!!photo} onClose={closePhoto} title="Attachment">
        {photo && (photo.pdf
          ? <a className="text-lime-700 underline" href={photo.url} target="_blank" rel="noreferrer">Open PDF</a>
          : <img src={photo.url} alt="Complaint attachment" className="w-full rounded-xl" />)}
      </Modal>
    </div>
  );
}

export function Requests({ role }) {
  const { data, error, reload } = useData('/ops/requests');
  const { data: properties, reload: reloadBeds } = useData('/owner/properties');
  const toast = useToast();
  const [moving, setMoving] = useState(null);
  const [bedId, setBedId] = useState('');
  if (!data) return <Loading error={error} />;
  async function answer(r, status, extra = {}) {
    try {
      await api(`/ops/requests/${r.id}`, { method: 'PATCH', body: { status, ...extra } });
      toast(extra.bedId ? `${r.tenant} moved to the new bed` : `Request ${status}`);
      setMoving(null); setBedId('');
    } catch (err) { toast(err.message, false); }
    reload(); reloadBeds();
  }
  const freeBeds = moving ? (properties || []).filter((p) => p.id === moving.propertyId).flatMap((p) => p.rooms.flatMap((room) => room.beds
    .filter((b) => !b.allocations.length && !b.bookings.length)
    .map((b) => [b.id, `Room ${room.number}, Bed ${b.label}`]))) : [];
  const canApprove = (r) => r.kind !== 'Room change' || ['owner', 'manager'].includes(role);
  return (
    <div className="max-w-4xl space-y-4">
      <h1 className="text-2xl font-semibold">Tenant requests</h1>
      {data.length === 0 && <Card><p className="text-sm text-slate-600">No requests.</p></Card>}
      <AnimatePresence initial={false}>
        {data.map((r) => (
          <motion.div key={r.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white shadow-sm p-4">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{r.kind} <span className="font-normal text-slate-500">· {r.tenant} · {day(r.createdAt)}</span></div>
              <div className="mt-1 break-words text-xs text-slate-600">{r.detail}</div>
            </div>
            {r.status === 'pending' ? (
              <>
                <Button variant="danger" onClick={() => answer(r, 'rejected')}><X size={16} />Reject</Button>
                {canApprove(r)
                  ? <Button onClick={() => (r.kind === 'Room change' ? setMoving(r) : answer(r, 'approved'))}><Check size={16} />{r.kind === 'Room change' ? 'Approve & move' : 'Approve'}</Button>
                  : <span className="text-xs text-slate-500">Owner or manager approves this</span>}
              </>
            ) : <Badge status={r.status} />}
          </motion.div>
        ))}
      </AnimatePresence>
      <Modal open={!!moving} onClose={() => setMoving(null)} title={`Move ${moving?.tenant}`}>
        {moving && (freeBeds.length ? (
          <form onSubmit={(e) => { e.preventDefault(); answer(moving, 'approved', { bedId: Number(bedId || freeBeds[0][0]) }); }} className="space-y-3">
            <p className="text-xs text-slate-600">They asked: {moving.detail}</p>
            <Select label="Move to" value={bedId} onChange={(e) => setBedId(e.target.value)} options={freeBeds} />
            <Button className="w-full">Approve and move</Button>
          </form>
        ) : <p className="text-sm text-slate-600">There is no free bed in this PG right now.</p>)}
      </Modal>
    </div>
  );
}

export function Enquiries() {
  const { data, error, reload } = useData('/ops/enquiries');
  const toast = useToast();
  if (!data) return <Loading error={error} />;
  const run = async (fn, message) => {
    try { await fn(); toast(message); } catch (err) { toast(err.message, false); }
    reload();
  };
  return (
    <div className="max-w-4xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Enquiries & bookings</h1>
        <p className="mt-1 text-sm text-slate-600">These come from your public listing. Call the person, then accept their request to hold the bed for 24 hours. When they arrive, check them in on that bed in Rooms & beds.</p>
      </div>
      <h2 className="text-sm font-medium text-slate-700">Online bookings</h2>
      {data.bookings.length === 0 && <Card><p className="text-sm text-slate-600">No bookings yet.</p></Card>}
      {data.bookings.map((b) => {
        const status = b.status === 'held' && new Date(b.expiresAt) < new Date() ? 'expired' : b.status;
        return (
          <Card key={b.id} className="flex flex-wrap items-center gap-3 !p-4">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{b.name} <span className="font-normal text-slate-500">· Room {b.bed.room.number}, Bed {b.bed.label}</span></div>
              <div className="mt-1 text-xs text-slate-600"><a className="hover:text-lime-700" href={`tel:${b.phone}`}>{b.phone}</a> · moving in {day(b.startsOn)}</div>
            </div>
            <Badge status={status} />
            {status === 'requested' && <Button onClick={() => run(() => api(`/ops/bookings/${b.id}/accept`, { method: 'POST' }), 'Accepted. The bed is held for 24 hours')}>Accept</Button>}
            {(status === 'requested' || status === 'held') && <Button variant="danger" onClick={() => run(() => api(`/ops/bookings/${b.id}/cancel`, { method: 'POST' }), 'Booking cancelled')}>{status === 'held' ? 'Cancel hold' : 'Decline'}</Button>}
          </Card>
        );
      })}
      <h2 className="text-sm font-medium text-slate-700">Enquiries</h2>
      {data.enquiries.length === 0 && <Card><p className="text-sm text-slate-600">No enquiries yet.</p></Card>}
      {data.enquiries.map((e) => (
        <Card key={e.id} className="flex flex-wrap items-center gap-3 !p-4">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">{e.name} <span className="font-normal text-slate-500">· {day(e.createdAt)}</span></div>
            <div className="mt-1 break-words text-xs text-slate-600">{e.message}</div>
            <a className="mt-1 inline-flex items-center gap-1 text-xs text-lime-700" href={`tel:${e.phone}`}><Phone size={12} />{e.phone}</a>
          </div>
          <div className="w-36"><Select value={e.status} aria-label="Enquiry status" onChange={(x) => run(() => api(`/ops/enquiries/${e.id}`, { method: 'PATCH', body: { status: x.target.value } }), 'Updated')} options={['new', 'contacted', 'visit', 'waitlist', 'closed']} /></div>
        </Card>
      ))}
    </div>
  );
}
