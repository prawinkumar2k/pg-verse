import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowRight, BedDouble, Building2, Download, ReceiptIndianRupee, ShieldCheck } from 'lucide-react';
import { Logo } from '../ui';

const features = [
  [Building2, 'Every PG in one place', 'Properties, floors, rooms and beds, with live occupancy.'],
  [BedDouble, 'No double bookings', 'One bed, one tenant. The database itself refuses a second one.'],
  [ReceiptIndianRupee, 'Rent without chasing', 'Tenants pay by UPI, upload proof, you approve. Receipt is instant.'],
  [ShieldCheck, 'Your data stays yours', 'Each owner sees only their own properties, tenants and money.'],
];

function Tower() {
  return (
    <motion.div initial={{ opacity: 0, rotateY: -35, y: 40 }} animate={{ opacity: 1, rotateY: -16, y: [0, -12, 0] }}
      transition={{ duration: 1.2, y: { duration: 6, repeat: Infinity, ease: 'easeInOut' } }}
      className="relative mx-auto w-72 rounded-t-[2.5rem] rounded-b-2xl border border-slate-200 bg-gradient-to-b from-white to-lime-50 p-6 shadow-[0_40px_120px_-20px_rgba(101,163,13,0.28)]"
      style={{ transformPerspective: 900 }}>
      <div className="mb-5 text-center text-xs tracking-[0.35em] text-lime-700">GREEN NEST PG</div>
      <div className="grid grid-cols-4 gap-3">
        {Array.from({ length: 28 }, (_, i) => (
          <motion.div key={i} className="aspect-[4/5] rounded-md"
            initial={{ backgroundColor: '#e2e8f0' }}
            animate={{ backgroundColor: ['#e2e8f0', '#a3e635', '#a3e635', '#e2e8f0'] }}
            transition={{ duration: 5 + (i % 5), delay: (i * 7 % 28) * 0.11, repeat: Infinity, times: [0, 0.15, 0.8, 1] }} />
        ))}
      </div>
      <motion.div initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 1.3, type: 'spring' }}
        className="absolute -right-20 top-28 rounded-2xl border border-lime-500/40 bg-white/95 px-4 py-3 text-xs shadow-xl backdrop-blur">
        <div className="text-slate-600">Rent approved</div><div className="text-lg font-semibold text-lime-700">+ ₹7,500</div>
      </motion.div>
      <motion.div initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 1.7, type: 'spring' }}
        className="absolute -left-20 bottom-16 rounded-2xl border border-slate-300 bg-white/95 px-4 py-3 text-xs shadow-xl backdrop-blur">
        <div className="text-slate-600">Room 204 · Bed B</div><div className="text-sm font-semibold">Checked in</div>
      </motion.div>
    </motion.div>
  );
}

export default function Landing({ user }) {
  const words = 'Run your entire PG from one screen.'.split(' ');
  return (
    <div className="relative min-h-screen overflow-hidden">
      <div className="aurora pointer-events-none absolute -left-40 -top-40 h-[34rem] w-[34rem] rounded-full bg-lime-400/15 blur-3xl" />
      <div className="aurora pointer-events-none absolute -right-40 top-40 h-[30rem] w-[30rem] rounded-full bg-violet-600/20 blur-3xl" style={{ animationDelay: '-8s' }} />
      <header className="relative mx-auto flex max-w-6xl items-center justify-between p-6">
        <Logo />
        <Link to="/pgs" className="ml-auto mr-2 rounded-xl px-4 py-2 text-sm text-slate-700 hover:text-lime-700">Find a PG</Link>
        <Link to={user ? '/app' : '/login'} className="rounded-xl border border-slate-300 px-4 py-2 text-sm hover:bg-slate-900/[0.06]">{user ? 'Open dashboard' : 'Log in'}</Link>
      </header>
      <section className="relative mx-auto grid max-w-6xl items-center gap-16 px-6 py-12 lg:grid-cols-2 lg:py-20">
        <div>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-xs tracking-[0.3em] text-lime-700">A DEAL POST PRODUCT</motion.div>
          <h1 className="mt-4 text-5xl font-semibold leading-[1.08] md:text-6xl">
            {words.map((w, i) => (
              <motion.span key={i} className="mr-3 inline-block" initial={{ opacity: 0, y: 30, filter: 'blur(8px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} transition={{ delay: i * 0.08, duration: 0.6 }}>{w}</motion.span>
            ))}
          </h1>
          <motion.p initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.7 }} className="mt-6 max-w-md text-lg text-slate-600">
            Beds, tenants, rent and receipts for PG and hostel owners. UPI payments verified by you, with no payment gateway fees.
          </motion.p>
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.9 }} className="mt-8 flex flex-wrap gap-3">
            <Link to="/download" className="inline-flex items-center gap-2 rounded-2xl border border-slate-300 bg-white px-6 py-3 font-medium text-slate-900 transition hover:border-lime-600"><Download size={18} />Download app</Link>
            <Link to={user ? '/app' : import.meta.env.DEV ? '/login' : '/signup'} className="group inline-flex items-center gap-2 rounded-2xl bg-lime-300 px-6 py-3 font-medium text-slate-950 transition hover:bg-lime-400">
              {user ? 'Open dashboard' : import.meta.env.DEV ? 'Try the demo' : 'List your PG'}<ArrowRight size={18} className="transition-transform group-hover:translate-x-1" />
            </Link>
          </motion.div>
        </div>
        <div className="hidden sm:block"><Tower /></div>
      </section>
      <section className="relative mx-auto grid max-w-6xl gap-4 px-6 pb-20 sm:grid-cols-2 lg:grid-cols-4">
        {features.map(([Icon, title, text], i) => (
          <motion.div key={title} initial={{ opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.1 }} whileHover={{ y: -6 }}
            className="rounded-3xl border border-slate-200 bg-white shadow-sm p-6">
            <Icon className="text-lime-700" />
            <div className="mt-4 font-medium">{title}</div>
            <p className="mt-2 text-sm text-slate-600">{text}</p>
          </motion.div>
        ))}
      </section>
      <footer className="relative mx-auto flex max-w-6xl flex-wrap justify-between gap-3 border-t border-slate-200 px-6 py-6 text-xs text-slate-500">
        <span>PGVERSE · A Deal Post product</span>
        <span className="flex gap-4">
          <Link to="/privacy" className="hover:text-lime-700">Privacy policy</Link>
          <Link to="/terms" className="hover:text-lime-700">Terms of use</Link>
        </span>
      </footer>
    </div>
  );
}
