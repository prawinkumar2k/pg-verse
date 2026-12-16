import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { Apple, ArrowLeft, Bell, CheckCircle2, Download as DownloadIcon, Monitor, Smartphone } from 'lucide-react';
import { Button, Card, Logo } from '../ui';
import { canInstall, install, isInstalled, onInstallChange } from '../push';

const guides = [
  [Smartphone, 'Android', ['Open this page in Chrome', 'Tap Install app above, or the ⋮ menu and then Install app', 'Open PGVERSE from your home screen']],
  [Apple, 'iPhone / iPad', ['Open this page in Safari (iOS 16.4 or newer)', 'Tap the Share button', 'Tap Add to Home Screen, then Add', 'Open PGVERSE from your home screen. Notifications work only from there']],
  [Monitor, 'Windows / Mac', ['Open this page in Chrome or Edge', 'Click Install app above, or the install icon in the address bar', 'PGVERSE opens in its own window']],
];

export default function Download() {
  const ready = useSyncExternalStore(onInstallChange, canInstall);
  const [file, setFile] = useState(null);
  useEffect(() => {
    if (isInstalled()) return;
    const f = /Windows/i.test(navigator.userAgent) ? { href: '/downloads/PGVERSE-Setup.exe', label: 'Download for Windows (.exe)', Icon: Monitor }
      : /Android/i.test(navigator.userAgent) ? { href: '/downloads/PGVERSE.apk', label: 'Download for Android (.apk)', Icon: Smartphone } : null;
    if (!f) return;
    // Shown only if that file has actually been built and put on the server.
    fetch(f.href, { method: 'HEAD' })
      .then((r) => { if (r.ok && !(r.headers.get('content-type') || '').includes('html')) setFile(f); }, () => {});
  }, []);
  return (
    <div className="mx-auto min-h-screen max-w-5xl p-6">
      <header className="flex items-center justify-between">
        <Link to="/"><Logo /></Link>
        <Link to="/" className="inline-flex items-center gap-2 text-sm text-slate-600 hover:text-lime-700"><ArrowLeft size={16} />Back</Link>
      </header>
      <div className="py-14 text-center">
        <img src="/icon-192.png" alt="" className="mx-auto h-24 w-24 rounded-3xl shadow-lg" />
        <h1 className="mt-6 text-4xl font-semibold">Get the PGVERSE app</h1>
        <p className="mx-auto mt-3 max-w-md text-slate-600">Free, straight from this website. No Play Store or App Store needed.</p>
        <div className="mt-7 flex flex-col items-center gap-3">
          {isInstalled() ? (
            <Link to="/app"><Button><CheckCircle2 size={18} />You are using the app. Open dashboard</Button></Link>
          ) : ready ? (
            <Button className="px-7 py-3 text-base" onClick={install}><DownloadIcon size={20} />Install app</Button>
          ) : (
            <p className="rounded-2xl bg-lime-300/20 px-5 py-3 text-sm text-lime-800">Follow the steps for your device below. If you already installed it, open it from your home screen.</p>
          )}
          {file && (
            <a href={file.href} download className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium transition hover:border-lime-600">
              <file.Icon size={18} />{file.label}
            </a>
          )}
          <p className="flex items-center gap-2 text-xs text-slate-500"><Bell size={14} />Rent reminders, payment approvals and messages arrive as notifications</p>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {guides.map(([Icon, title, steps], i) => (
          <Card key={title} delay={i * 0.08}>
            <Icon className="text-lime-700" />
            <h2 className="mt-3 font-medium">{title}</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-4 text-sm text-slate-600">
              {steps.map((s) => <li key={s}>{s}</li>)}
            </ol>
          </Card>
        ))}
      </div>
    </div>
  );
}
