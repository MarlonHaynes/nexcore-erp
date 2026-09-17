import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { db } from '../db/pool.js';
import { forbidden, unauthorized } from '../lib/httpError.js';

export const AUTH_COOKIE = 'nc_token';

// The JWT lives in an httpOnly cookie: page JavaScript cannot read it, so an
// XSS bug cannot steal the session. SameSite=Lax means browsers do not attach
// it to cross-site POSTs, which blocks CSRF against our state-changing routes.
export const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: config.isProduction, // HTTPS-only in production
  path: '/',
};

export function signToken(user) {
  return jwt.sign({ sub: String(user.id), role: user.role }, config.JWT_SECRET, {
    expiresIn: config.JWT_EXPIRES_IN,
    algorithm: 'HS256',
  });
}

export function publicUser(u) {
  const avatar = u.name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  return { id: u.id, name: u.name, email: u.email, role: u.role, avatar };
}

/**
 * Verifies the session cookie and loads the user into req.user.
 * The user is re-read from the database on each request (a cheap primary-key
 * lookup) so a deleted user or changed role takes effect immediately, instead
 * of whatever the token said when it was issued.
 */
export async function requireAuth(req, res, next) {
  const token = req.cookies?.[AUTH_COOKIE];
  if (!token) throw unauthorized();

  let payload;
  try {
    payload = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    res.clearCookie(AUTH_COOKIE, cookieOptions);
    throw unauthorized('Your session has expired. Please sign in again.');
  }

  const user = await db.one('SELECT id, name, email, role FROM users WHERE id = $1', [Number(payload.sub)]);
  if (!user) {
    res.clearCookie(AUTH_COOKIE, cookieOptions);
    throw unauthorized();
  }
  req.user = user;
  next();
}

/** Role gate, e.g. requireRole('admin'). Hiding a button in the UI is not security; this is. */
export const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user?.role)) throw forbidden();
  next();
};
