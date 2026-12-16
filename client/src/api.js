let token = null;
let refreshing = null;

// One refresh at a time: the server rotates the cookie on every call.
export function refresh() {
  refreshing ??= fetch('/api/v1/auth/refresh', { method: 'POST' })
    .then(async (r) => {
      if (!r.ok) { token = null; return null; }
      const d = await r.json();
      token = d.accessToken;
      return d.user;
    })
    .finally(() => { refreshing = null; });
  return refreshing;
}

export async function login(email, password, code) {
  const d = await api('/auth/login', { body: { email, password, ...(code && { code }) } });
  token = d.accessToken;
  return d.user;
}

export async function changePassword(current, password) {
  const d = await api('/auth/password', { body: { current, password } });
  token = d.accessToken;
  return d.user;
}

export async function logout() {
  await fetch('/api/v1/auth/logout', { method: 'POST' });
  token = null;
}

async function raw(path, { body, method }, retried = false) {
  const form = body instanceof FormData;
  const res = await fetch(`/api/v1${path}`, {
    method: method || (body ? 'POST' : 'GET'),
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body && !form && { 'Content-Type': 'application/json' }),
    },
    body: body && (form ? body : JSON.stringify(body)),
  });
  if (res.status === 401 && !retried && !path.startsWith('/auth') && (await refresh())) {
    return raw(path, { body, method }, true);
  }
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw Object.assign(new Error(d.error || 'Request failed'), { code: d.code, status: res.status });
  }
  return res;
}

export const api = (path, opts = {}) => raw(path, opts).then((r) => r.json());
export const apiBlob = (path) => raw(path, {}).then((r) => r.blob());
