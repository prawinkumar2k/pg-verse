// SMS through MSG91's Flow API. Indian SMS needs a DLT-approved template per message type,
// so each kind has its own template id. With nothing configured, nothing is sent.
const templates = { otp: 'MSG91_OTP_TEMPLATE_ID', reminder: 'MSG91_REMINDER_TEMPLATE_ID' };

const enabled = (kind) => !!(process.env.MSG91_AUTH_KEY && process.env[templates[kind]]);

async function send(kind, phone, variables) {
  const res = await fetch('https://control.msg91.com/api/v5/flow/', {
    method: 'POST',
    headers: { authkey: process.env.MSG91_AUTH_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ template_id: process.env[templates[kind]], recipients: [{ mobiles: `91${phone}`, ...variables }] }),
    signal: AbortSignal.timeout(10000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.type === 'error') throw new Error(`SMS failed: ${body.message || res.status}`);
}

module.exports = { enabled, send };
