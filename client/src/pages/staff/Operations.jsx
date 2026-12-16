import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../../api';
import { Badge, Button, Card, Field, Loading, Modal, Select, day, inr, useData, useToast } from '../../ui';

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

const M = ['owner', 'manager'];
const F = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });
const S = (key, label, options) => ({ key, label, options });
const modules = [
  { id: 'announcements', label: 'Notice board', read: [...M, 'warden', 'receptionist'], write: [...M, 'warden'], fields: [F('title', 'Title'), F('body', 'Message')] },
  { id: 'visitors', label: 'Visitors', read: [...M, 'guard', 'warden', 'receptionist'], write: [...M, 'warden', 'guard', 'receptionist'], fields: [F('name', 'Visitor name'), F('phone', 'Mobile (10 digits)'), F('visiting', 'Visiting whom / which room'), F('purpose', 'Purpose', 'text', { optional: true }), S('status', 'Status', ['inside', 'left', 'denied'])] },
  { id: 'maintenance', label: 'Maintenance', read: [...M, 'warden', 'maintenance', 'accountant'], write: [...M, 'warden', 'maintenance'], fields: [F('title', 'Job'), F('category', 'Category'), F('dueOn', 'Due date', 'date'), F('vendor', 'Vendor', 'text', { optional: true }), F('cost', 'Cost (₹)', 'number'), S('status', 'Status', ['scheduled', 'in_progress', 'done'])] },
  { id: 'utilities', label: 'Utilities', read: [...M, 'warden', 'accountant', 'maintenance'], write: [...M, 'warden', 'maintenance'], fields: [S('kind', 'Type', ['Water', 'Electricity', 'Wi-Fi', 'Generator']), F('title', 'Title'), F('date', 'Date', 'date'), F('amount', 'Amount (₹)', 'number'), F('notes', 'Notes', 'text', { optional: true })] },
  { id: 'menus', label: 'Food menu', read: [...M, 'warden', 'kitchen'], write: [...M, 'warden', 'kitchen'], fields: [F('date', 'Date', 'date'), S('meal', 'Meal', ['Breakfast', 'Lunch', 'Snacks', 'Dinner']), F('items', 'What is served')] },
  { id: 'laundry', label: 'Laundry', read: [...M, 'warden', 'housekeeping'], write: [...M, 'warden', 'housekeeping'], fields: [F('customer', 'Tenant / room'), F('items', 'Number of items', 'number'), F('charge', 'Charge (₹)', 'number'), S('status', 'Status', ['received', 'washing', 'ready', 'delivered', 'lost'])] },
  { id: 'inventory', label: 'Inventory', read: [...M, 'warden', 'kitchen', 'housekeeping', 'accountant'], write: [...M, 'warden', 'kitchen', 'housekeeping'], fields: [F('name', 'Item'), F('unit', 'Unit (kg, pcs…)'), F('quantity', 'In stock', 'number'), F('minimum', 'Reorder below', 'number'), F('vendor', 'Vendor', 'text', { optional: true })] },
  { id: 'amenities', label: 'Amenities', read: [...M, 'warden', 'receptionist'], write: M, fields: [F('name', 'Amenity'), F('price', 'Price (₹)', 'number'), F('timings', 'Timings', 'text', { optional: true }), S('status', 'Status', ['available', 'unavailable'])] },
  { id: 'expenses', label: 'Expenses', read: ['owner', 'accountant'], write: ['owner', 'accountant'], fields: [F('category', 'Category'), F('date', 'Date', 'date'), F('amount', 'Amount (₹)', 'number'), F('vendor', 'Paid to', 'text', { optional: true }), F('notes', 'Notes', 'text', { optional: true })] },
  { id: 'attendance', label: 'Staff attendance', read: [...M, 'warden'], write: [...M, 'warden'], fields: [F('staff', 'Staff name'), F('date', 'Date', 'date'), S('shift', 'Shift', ['Full day', 'Morning', 'Evening', 'Night']), S('status', 'Status', ['present', 'absent', 'leave', 'half_day'])] },
  { id: 'payroll', label: 'Payroll', read: ['owner', 'accountant'], write: ['owner', 'accountant'], fields: [F('staff', 'Staff name'), F('date', 'Date', 'date'), F('salary', 'Salary (₹)', 'number'), F('advance', 'Advance given (₹)', 'number'), F('overtime', 'Overtime (₹)', 'number'), S('status', 'Status', ['unpaid', 'paid'])] },
];
export const modulesFor = (role) => modules.filter((m) => m.read.includes(role));

const show = (f, v) => {
  if (f.type === 'date') return day(v);
  if (f.label.includes('₹')) return inr(v);
  return String(v ?? '');
};

function MealCount() {
  const [date, setDate] = useState(today());
  const { data } = useData(`/ops/meal-count?date=${date}`);
  return (
    <Card>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="font-medium">How many are eating</h2>
        <div className="w-44"><Field label="Day" type="date" value={date} onChange={(e) => setDate(e.target.value || today())} /></div>
      </div>
      {data?.map((p) => (
        <div key={p.property} className="mt-4">
          <div className="mb-2 text-xs text-slate-600">{p.property}</div>
          <div className="grid grid-cols-4 gap-2">
            {['Breakfast', 'Lunch', 'Snacks', 'Dinner'].map((m) => (
              <div key={m} className="rounded-xl bg-lime-300/10 p-3 text-center"><div className="text-xl font-semibold tabular-nums">{p[m]}</div><div className="text-[10px] text-slate-600">{m}</div></div>
            ))}
          </div>
        </div>
      ))}
    </Card>
  );
}

function Module({ mod, role, properties }) {
  const { data, error, reload } = useData(`/ops/${mod.id}`);
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [removing, setRemoving] = useState(null);
  if (!data) return <Loading error={error} />;
  const canWrite = mod.write.includes(role);
  const canDelete = canWrite && [...M, 'accountant'].includes(role);
  const blank = () => ({ propertyId: properties[0]?.id, ...Object.fromEntries(mod.fields.map((f) => [f.key, f.options ? f.options[0] : f.type === 'date' ? today() : f.type === 'number' ? 0 : ''])) });
  const edit = (row) => setForm({ id: row.id, propertyId: row.propertyId, ...Object.fromEntries(mod.fields.map((f) => [f.key, f.type === 'date' ? String(row[f.key]).slice(0, 10) : row[f.key]])) });

  async function save(e) {
    e.preventDefault();
    const { id, ...rest } = form;
    try {
      await api(`/ops/${mod.id}${id ? `/${id}` : ''}`, { method: id ? 'PATCH' : 'POST', body: { ...rest, propertyId: Number(rest.propertyId) } });
      toast('Saved'); setForm(null); reload();
    } catch (err) { toast(err.message, false); }
  }
  async function remove() {
    try { await api(`/ops/${mod.id}/${removing.id}`, { method: 'DELETE' }); toast('Deleted'); reload(); }
    catch (err) { toast(err.message, false); }
    setRemoving(null);
  }
  const [first, ...others] = mod.fields.filter((f) => f.key !== 'status');
  return (
    <div className="space-y-3">
      {mod.id === 'menus' && <MealCount />}
      {canWrite && properties.length > 0 && <Button onClick={() => setForm(blank())}><Plus size={16} />Add</Button>}
      {data.length === 0 && <Card><p className="text-sm text-slate-600">Nothing here yet.</p></Card>}
      <AnimatePresence initial={false}>
        {data.map((row) => (
          <motion.div key={row.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 80 }}
            className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white shadow-sm p-4">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{show(first, row[first.key])}</div>
              <div className="mt-1 break-words text-xs text-slate-600">
                {[properties.find((p) => p.id === row.propertyId)?.name, ...others.filter((f) => row[f.key] !== '').map((f) => `${f.label.replace(' (₹)', '')}: ${show(f, row[f.key])}`)].filter(Boolean).join(' · ')}
              </div>
            </div>
            {row.status && <Badge status={row.status} />}
            {canWrite && <Button variant="ghost" className="!px-3 !py-1.5 !text-xs" onClick={() => edit(row)}>Edit</Button>}
            {canDelete && <button aria-label="Delete" onClick={() => setRemoving(row)} className="rounded-lg p-2 text-slate-500 hover:bg-rose-500/15 hover:text-rose-700"><Trash2 size={16} /></button>}
          </motion.div>
        ))}
      </AnimatePresence>
      <Modal open={!!form} onClose={() => setForm(null)} title={`${form?.id ? 'Edit' : 'Add'} · ${mod.label}`}>
        {form && (
          <form onSubmit={save} className="space-y-3">
            {!form.id && <Select label="Property" value={form.propertyId} onChange={(e) => setForm({ ...form, propertyId: e.target.value })} options={properties.map((p) => [p.id, p.name])} />}
            {mod.fields.map((f) => {
              const bind = { key: f.key, label: f.label, value: form[f.key] ?? '', onChange: (e) => setForm({ ...form, [f.key]: e.target.value }) };
              return f.options
                ? <Select {...bind} key={f.key} options={f.options} />
                : <Field {...bind} key={f.key} type={f.type} {...(f.type === 'number' && { min: 0, step: 'any' })} required={!f.optional} />;
            })}
            <Button className="w-full">Save</Button>
          </form>
        )}
      </Modal>
      <Modal open={!!removing} onClose={() => setRemoving(null)} title="Delete this record?">
        <p className="text-sm text-slate-600">This cannot be undone.</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setRemoving(null)}>Cancel</Button>
          <Button variant="danger" onClick={remove}>Delete</Button>
        </div>
      </Modal>
    </div>
  );
}

export default function Operations({ role }) {
  const list = modulesFor(role);
  const [active, setActive] = useState(list[0]?.id);
  const { data: properties, error } = useData('/ops/properties');
  if (!properties) return <Loading error={error} />;
  const mod = list.find((m) => m.id === active);
  return (
    <div className="max-w-4xl space-y-5">
      <h1 className="text-2xl font-semibold">Operations</h1>
      {properties.length === 0 && <Card><p className="text-sm text-slate-600">You are not assigned to a property yet. Ask the owner.</p></Card>}
      <div className="flex flex-wrap gap-2">
        {list.map((m) => <Button key={m.id} variant={m.id === active ? 'primary' : 'ghost'} className="!py-1.5 !text-xs" onClick={() => setActive(m.id)}>{m.label}</Button>)}
      </div>
      {mod && <Module key={mod.id} mod={mod} role={role} properties={properties} />}
    </div>
  );
}
