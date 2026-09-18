import axios from 'axios';

// One configured HTTP client for the whole app. Requests go to /api on the
// same origin (Vite proxies it in dev), and the browser attaches the httpOnly
// session cookie automatically — no token handling in JavaScript at all.
//
// The base URL is deliberately relative and must stay that way. In production
// a Vercel rewrite forwards /api/* to the Render server, so the browser only
// ever sees the Vercel origin. Do NOT read VITE_API_URL (or any other absolute
// URL) here: baking in https://nexcore-erp.onrender.com makes every request
// cross-origin, which fails CORS and drops the SameSite=Lax session cookie.
export const api = axios.create({ baseURL: '/api' });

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
  window.open(`/api${path}`, '_blank', 'noopener');
}
