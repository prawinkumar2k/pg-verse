// Tells the platform admins when something breaks, at most once every 15 minutes.
let last = 0;

function alertAdmins(where, err) {
  if (Date.now() - last < 15 * 60 * 1000) return;
  last = Date.now();
  // Only the place and the kind of error. Error messages can contain tenant data, so they stay in the server log.
  const kind = [err?.name, err?.code].filter(Boolean).join(' ') || 'Error';
  const { notifyUsers } = require('./notify');
  notifyUsers({ role: 'super_admin' }, 'PGVERSE: something broke', `${where} · ${kind}. Check the server log.`, { email: true })
    .catch((e) => console.error('Could not send the error alert:', e.message));
}

const reset = () => { last = 0; };

module.exports = { alertAdmins, reset };
