import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { login } from '../api';
import { Button, Field, Logo } from '../ui';
import { otherLang, toggleLang } from '../i18n';

const demos = [
  ['PG Owner', 'owner@pgverse.test'], ['Tenant', 'tenant@pgverse.test'], ['Warden', 'warden@pgverse.test'], ['Manager', 'manager@pgverse.test'], ['Accountant', 'accountant@pgverse.test'],
  ['Receptionist', 'reception@pgverse.test'], ['Guard', 'guard@pgverse.test'], ['Kitchen', 'kitchen@pgverse.test'], ['Housekeeping', 'housekeeping@pgverse.test'], ['Maintenance', 'maintenance@pgverse.test'],
  ['Deal Post', 'dealpost@pgverse.test'], ['Super Admin', 'admin@pgverse.test'],
];

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  const [needCode, setNeedCode] = useState(false);
  const [busy, setBusy] = useState(false);

  async function go(e, em = email, pw = password) {
    e?.preventDefault();
    setBusy(true); setError('');
    try { onLogin(await login(em, pw, code)); } catch (err) {
      if (err.code === 'mfa') setNeedCode(true);
      setError(err.message); setBusy(false);
    }
  }

  return (
    <div className="relative grid min-h-screen place-items-center overflow-hidden p-4">
      <div className="aurora pointer-events-none absolute left-1/4 top-0 h-[30rem] w-[30rem] rounded-full bg-lime-400/15 blur-3xl" />
      <motion.div initial={{ opacity: 0, y: 30, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 220, damping: 24 }}
        className="relative w-full max-w-sm rounded-3xl border border-slate-200 bg-white/90 shadow-xl p-7 backdrop-blur">
        <div className="flex items-center justify-between"><Logo /><button type="button" onClick={toggleLang} data-no-i18n className="rounded-lg px-2 py-1 text-xs text-slate-600 hover:bg-slate-900/[0.06]">{otherLang}</button></div>
        <h1 className="mt-6 text-2xl font-semibold">Welcome back</h1>
        <form onSubmit={go} className="mt-5 space-y-3">
          <Field label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <Field label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          {needCode && <Field label="6-digit code, or a recovery code" maxLength={11} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} autoFocus required />}
          {error && (
            <motion.p key={error} initial={{ x: 0 }} animate={{ x: [0, -8, 8, -5, 5, 0] }} className="text-sm text-rose-700">{error}</motion.p>
          )}
          <Button className="w-full py-2.5" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</Button>
        </form>
        <div className="mt-4 flex justify-between text-xs text-slate-600">
          <Link to="/forgot" className="hover:text-lime-700">Forgot password?</Link>
          <Link to="/signup" className="hover:text-lime-700">PG owner? Sign up</Link>
        </div>
        {import.meta.env.DEV && (
          <div className="mt-6 border-t border-slate-200 pt-4">
            <div className="text-[11px] text-slate-500">Demo accounts (development only)</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {demos.map(([label, em]) => (
                <Button key={em} variant="ghost" className="!px-3 !py-1.5 !text-xs" disabled={busy} onClick={() => go(null, em, 'demo1234')}>{label}</Button>
              ))}
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}
