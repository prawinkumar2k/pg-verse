import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { MotionConfig } from 'motion/react';
import './index.css';
import './i18n';
import { forgetAndroidDevice } from './native';
import { logout, refresh } from './api';
import { Loading, Toasts } from './ui';
import Landing from './pages/Landing';
import Login from './pages/Login';
import Owner from './pages/Owner';
import Tenant from './pages/Tenant';
import Guardian from './pages/Guardian';
import Admin from './pages/Admin';
import DealPost from './pages/DealPost';
import { PgPage, PgSearch } from './pages/Public';
import { Privacy, Terms } from './pages/Legal';
import Download from './pages/Download';
import { disablePush } from './push';
import { ForcePassword, ForceTwoStep, Forgot, Reset, Signup } from './pages/Account';

const portals = {
  owner: Owner, manager: Owner, accountant: Owner, warden: Owner, receptionist: Owner, guard: Owner, kitchen: Owner, housekeeping: Owner, maintenance: Owner,
  tenant: Tenant, guardian: Guardian, super_admin: Admin, support_admin: Admin, dealpost_admin: DealPost,
};

function App() {
  const [user, setUser] = useState(undefined);
  const nav = useNavigate();
  useEffect(() => { refresh().then(setUser, () => setUser(null)); }, []);
  if (user === undefined) return <Loading />;
  const out = async () => { await disablePush().catch(() => {}); await forgetAndroidDevice().catch(() => {}); await logout(); setUser(null); nav('/login'); };
  let app = <Navigate to="/login" replace />;
  if (user) {
    const Portal = portals[user.role];
    if (user.mustChangePassword) app = <ForcePassword onDone={setUser} onLogout={out} />;
    else if (user.mfaRequired) app = <ForceTwoStep user={user} onDone={setUser} onLogout={out} />;
    else app = <Portal key={user.id} user={user} onLogout={out} />;
  }
  return (
    <Routes>
      <Route path="/" element={<Landing user={user} />} />
      <Route path="/pgs" element={<PgSearch />} />
      <Route path="/pgs/:id" element={<PgPage />} />
      <Route path="/download" element={<Download />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/terms" element={<Terms />} />
      <Route path="/signup" element={<Signup />} />
      <Route path="/forgot" element={<Forgot />} />
      <Route path="/reset" element={<Reset />} />
      <Route path="/login" element={user ? <Navigate to="/app" replace /> : <Login onLogin={setUser} />} />
      <Route path="/app" element={app} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <BrowserRouter><Toasts><App /></Toasts></BrowserRouter>
    </MotionConfig>
  </StrictMode>,
);
