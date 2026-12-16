// The logins this product offers. The other roles still exist in the code but are switched off.
// ENABLED_ROLES in the environment overrides the list: a comma-separated list of roles, or "all".
const DEFAULT = ['super_admin', 'dealpost_admin', 'owner', 'warden', 'tenant'];
const ALL = [...DEFAULT, 'support_admin', 'manager', 'accountant', 'receptionist', 'guard', 'kitchen', 'housekeeping', 'maintenance', 'guardian'];

function enabledRoles() {
  const v = (process.env.ENABLED_ROLES || '').trim();
  if (v === 'all') return ALL;
  return v ? v.split(',').map((r) => r.trim()).filter((r) => ALL.includes(r)) : DEFAULT;
}
const isEnabled = (role) => enabledRoles().includes(role);

module.exports = { enabledRoles, isEnabled };
