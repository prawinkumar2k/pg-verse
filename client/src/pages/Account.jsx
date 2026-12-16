import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import { api, changePassword } from '../api';
import { Button, Field, Logo, useToast } from '../ui';

const Screen = ({ title, note, children }) => (
  <div className="relative grid min-h-screen place-items-center overflow-hidden p-4">
    <div className="aurora pointer-events-none absolute left-1/4 top-0 h-[30rem] w-[30rem] rounded-full bg-lime-400/15 blur-3xl" />
    <motion.div initial={{ opacity: 0, y: 30, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 220, damping: 24 }}
      className="relative w-full max-w-sm rounded-3xl border border-slate-200 bg-white/90 shadow-xl p-7 backdrop-blur">
      <Logo />
      <h1 className="mt-6 text-2xl font-semibold">{title}</h1>
      {note && <p className="mt-2 text-sm text-slate-600">{note}</p>}
      <div className="mt-5">{children}</div>
    </motion.div>
  </div>
);

function PasswordForm({ onDone }) {
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  async function submit(e) {
    e.preventDefault();
    try {
      const user = await changePassword(current, password);
      toast('Password changed');
      setCurrent(''); setPassword('');
      onDone?.(user);
    } catch (err) { toast(err.message, false); }
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="Current password" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
      <Field label="New password (8+ characters)" type="password" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
      <Button className="w-full">Change password</Button>
    </form>
  );
}

function TwoStep({ user, onDone }) {
  const toast = useToast();
  const [on, setOn] = useState(user.mfaEnabled);
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState('');
  async function start() {
    try { setSetup(await api('/auth/mfa/setup', { method: 'POST' })); } catch (err) { toast(err.message, false); }
  }
  async function confirm(e) {
    e.preventDefault();
    try {
      const u = await api(`/auth/mfa/${on ? 'disable' : 'enable'}`, { body: { code } });
      toast(u.mfaEnabled ? 'Two-step login is on' : 'Two-step login is off');
      setOn(u.mfaEnabled); setSetup(null); setCode('');
      onDone?.(u);
    } catch (err) { toast(err.message, false); }
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">{on ? 'Two-step login is on. Enter a code from your app to turn it off.' : 'Add a 6-digit code from Google Authenticator or any similar app to your login.'}</p>
      {!on && !setup && <Button variant="ghost" type="button" onClick={start}>Set up two-step login</Button>}
      {setup && !on && (
        <>
          <div className="mx-auto w-fit rounded-2xl bg-white p-3"><QRCodeSVG value={setup.uri} size={150} /></div>
          <p className="break-all text-center font-mono text-[11px] text-slate-600">{setup.secret}</p>
        </>
      )}
      {(on || setup) && (
        <form onSubmit={confirm} className="space-y-3">
          <Field label="6-digit code" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} required />
          <Button className="w-full" variant={on ? 'danger' : 'primary'}>{on ? 'Turn off' : 'Turn on'}</Button>
        </form>
      )}
    </div>
  );
}

export function AccountSettings({ user }) {
  return (
    <div className="space-y-6">
      <PasswordForm />
      {!['tenant', 'guardian'].includes(user.role) && <div className="border-t border-slate-200 pt-5"><TwoStep user={user} /></div>}
    </div>
  );
}

export function ForcePassword({ onDone, onLogout }) {
  return (
    <Screen title="Set your own password" note="You logged in with a temporary password. Choose one only you know.">
      <PasswordForm onDone={onDone} />
      <button onClick={onLogout} className="mt-4 w-full text-xs text-slate-500 hover:text-slate-900">Log out</button>
    </Screen>
  );
}

export function ForceTwoStep({ user, onDone, onLogout }) {
  return (
    <Screen title="Secure your account" note="This role needs two-step login before you can continue.">
      <TwoStep user={user} onDone={onDone} />
      <button onClick={onLogout} className="mt-4 w-full text-xs text-slate-500 hover:text-slate-900">Log out</button>
    </Screen>
  );
}

export function Signup() {
  const toast = useToast();
  const [form, setForm] = useState({ business: '', name: '', email: '', password: '' });
  const [done, setDone] = useState(false);
  const bind = (k) => ({ value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }), required: true });
  async function submit(e) {
    e.preventDefault();
    try { await api('/auth/signup', { body: form }); setDone(true); } catch (err) { toast(err.message, false); }
  }
  return (
    <Screen title={done ? 'Thanks, we got it' : 'List your PG on PGVERSE'} note={done ? 'Your account will open once our team approves it.' : null}>
      {!done && (
        <form onSubmit={submit} className="space-y-3">
          <Field label="PG / hostel business name" {...bind('business')} />
          <Field label="Your name" {...bind('name')} />
          <Field label="Email" type="email" {...bind('email')} />
          <Field label="Password (8+ characters)" type="password" minLength={8} {...bind('password')} />
          <Button className="w-full">Create owner account</Button>
        </form>
      )}
      <Link to="/login" className="mt-4 block text-center text-xs text-slate-600 hover:text-lime-700">Back to login</Link>
    </Screen>
  );
}

export function Forgot() {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(false);
  async function submit(e) {
    e.preventDefault();
    try { await api('/auth/forgot', { body: { email } }); setDone(true); } catch (err) { toast(err.message, false); }
  }
  return (
    <Screen title="Forgot your password?" note={done ? 'If that email has an account, a reset link is on its way.' : 'Tenants can also ask their owner or warden for a new password.'}>
      {!done && (
        <form onSubmit={submit} className="space-y-3">
          <Field label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <Button className="w-full">Send reset link</Button>
        </form>
      )}
      <Link to="/login" className="mt-4 block text-center text-xs text-slate-600 hover:text-lime-700">Back to login</Link>
    </Screen>
  );
}

export function Reset() {
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  async function submit(e) {
    e.preventDefault();
    try { await api('/auth/reset', { body: { token: window.location.hash.slice(1), password } }); setDone(true); } catch (err) { toast(err.message, false); }
  }
  return (
    <Screen title={done ? 'Password updated' : 'Choose a new password'}>
      {!done && (
        <form onSubmit={submit} className="space-y-3">
          <Field label="New password (8+ characters)" type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
          <Button className="w-full">Save password</Button>
        </form>
      )}
      <Link to="/login" className="mt-4 block text-center text-xs text-slate-600 hover:text-lime-700">Go to login</Link>
    </Screen>
  );
}
