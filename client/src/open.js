// Which screen a notification belongs to. The first tab in the list that this user actually has is opened.
const routes = [
  [/^Message from /, ['messages']],
  [/^(Payment waiting for approval|New payment proof)$/, ['proofs']],
  [/^Payment (approved|proof rejected)$/, ['payments']],
  [/^(Payment reminder|Rent due|Rent overdue|New charge)$/, ['home']],
  [/^(New complaint|Complaint assigned to you)$/, ['complaints']],
  [/^(Complaint resolved|Request (approved|rejected))$/, ['help']],
  [/ request$/, ['enquiries', 'requests']],
  [/^New enquiry$/, ['enquiries']],
  [/^Maintenance due/, ['operations']],
  [/^(Subscription renewal|Support replied)/, ['support']],
  [/^Upload your ID proof$/, ['profile']],
  [/^New PG owner waiting/, ['owners']],
  [/^New support ticket$/, ['tickets']],
];

export function tabFor(title, tabs) {
  // "New booking request" goes to enquiries; a tenant's "Leave request" goes to requests.
  if (title === 'New booking request') return tabs.find((t) => t.id === 'enquiries')?.id;
  const ids = routes.find(([pattern]) => pattern.test(title))?.[1] || [];
  const order = / request$/.test(title) ? ['requests', ...ids] : ids;
  return order.find((id) => tabs.some((t) => t.id === id));
}

const EVENT = 'pgverse:open';
let waiting = null; // a tap that arrived before the dashboard was on screen

export function openFor(title) {
  waiting = title;
  window.dispatchEvent(new Event(EVENT));
}

export function onOpen(handler) {
  const run = () => { if (waiting) { const t = waiting; waiting = null; handler(t); } };
  window.addEventListener(EVENT, run);
  run();
  return () => window.removeEventListener(EVENT, run);
}

// A tapped web notification arrives as a message from the service worker, or in the address when the app was closed.
navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.open) openFor(String(e.data.open)); });
if (window.location.hash.startsWith('#n=')) {
  try { waiting = decodeURIComponent(window.location.hash.slice(3)); } catch { /* ignore a mangled link */ }
  history.replaceState(null, '', window.location.pathname);
}
