import { useState } from 'react';
import { Home } from 'lucide-react';
import { Card, CountUp, Loading, Shell, day, inr, useData } from '../ui';

export default function Guardian({ user, onLogout }) {
  const [tab, setTab] = useState('home');
  const { data, error } = useData('/tenant/ward');
  return (
    <Shell {...{ user, onLogout, tab, setTab }} tabs={[{ id: 'home', label: 'Overview', icon: Home }]}>
      {!data ? <Loading error={error} /> : (
        <div className="max-w-3xl space-y-5">
          <h1 className="text-2xl font-semibold">{data.name}'s stay{data.property && ` at ${data.property}`}</h1>
          <Card className="!border-lime-500/40 !p-7">
            <div className="text-xs text-slate-600">{data.due > 0 ? 'Outstanding dues' : 'All paid up'}</div>
            <div className="mt-1 text-5xl font-semibold tabular-nums"><CountUp value={data.due} money /></div>
          </Card>
          <Card delay={0.1}>
            <h2 className="mb-3 font-medium">Invoices</h2>
            {data.invoices.length === 0 && <p className="text-sm text-slate-500">No invoices yet.</p>}
            <ul className="divide-y divide-slate-100">
              {data.invoices.map((i) => (
                <li key={i.id} className="flex justify-between gap-3 py-2.5 text-sm">
                  <span>{i.description || 'Rent'} <span className="text-slate-500">· {i.period}</span></span>
                  <span className="tabular-nums text-slate-600">{inr(i.paid)} paid of {inr(i.amount)}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card delay={0.2}>
            <h2 className="mb-3 font-medium">Notice board</h2>
            {data.announcements.length === 0 && <p className="text-sm text-slate-500">No notices.</p>}
            <ul className="space-y-3">
              {data.announcements.map((a) => (
                <li key={a.id} className="rounded-xl bg-slate-50 p-3">
                  <div className="flex justify-between gap-3 text-sm font-medium">{a.title}<span className="text-xs font-normal text-slate-500">{day(a.createdAt)}</span></div>
                  <p className="mt-1 text-xs text-slate-600">{a.body}</p>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
    </Shell>
  );
}
