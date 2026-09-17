import axios from 'axios';

// Where the API lives. By default it is /api on the same origin: Vite proxies
// that in dev and a Vercel rewrite proxies it in production, so the httpOnly
// session cookie stays first-party and no token handling happens in JavaScript.
//
// VITE_API_URL overrides the base for deployments that talk to the API
// directly (e.g. a preview build pointed at https://nexcore-erp.onrender.com).
// Vite inlines it at build time, so it must be set on the build environment —
// changing it means redeploying, not just restarting. Going cross-origin this
// way also needs CORS with credentials on the server and SameSite=None cookies;
// prefer the rewrite unless you have set both up.
export const API_BASE_URL = (import.meta.env.VITE_API_URL ?? '/api').replace(/\/+$/, '');

export const api = axios.create({ baseURL: API_BASE_URL, withCredentials: true });

// Pull the server's { error } message out of failures so pages can show it
// directly: `toast.error(errorMessage(err))`.
export function errorMessage(err) {
  return err?.response?.data?.error ?? err?.message ?? 'Something went wrong.';
}

// Field-level validation errors from the server, keyed by field name.
export function fieldErrors(err) {
  const details = err?.response?.data?.details;
  if (!Array.isArray(details)) return {};
  return Object.fromEntries(details.filter((d) => d.field).map((d) => [d.field, d.message]));
}

// If any request comes back 401 (e.g. the session expired while the tab was
// open), tell AuthContext to drop the session and show the login page.
api.interceptors.response.use(
  (res) => res,
  (err) => {
    const url = err.config?.url ?? '';
    if (err.response?.status === 401 && !url.startsWith('/auth/')) {
      window.dispatchEvent(new Event('auth:expired'));
    }
    return Promise.reject(err);
  },
);

/** Opens a server-generated PDF in a new tab. The session cookie authorizes it. */
export function openPdf(path) {
  window.open(`${API_BASE_URL}${path}`, '_blank', 'noopener');
}
