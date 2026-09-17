import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { db } from '../db/pool.js';
import { unauthorized } from '../lib/httpError.js';
import { AUTH_COOKIE, cookieOptions, publicUser, requireAuth, signToken } from '../middleware/auth.js';

const router = Router();

// Slow down password guessing: 10 attempts per IP per 15 minutes.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Try again in a few minutes.' },
});

const loginSchema = z.object({
  email: z.email().transform((e) => e.toLowerCase()),
  password: z.string().min(1).max(200),
});

// Comparing against a real hash when the email does not exist makes "unknown
// email" take as long as "wrong password", so response timing doesn't reveal
// which emails have accounts. Generated once at startup.
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser-not-a-password', 10);

router.post('/login', loginLimiter, async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  const user = await db.one('SELECT id, name, email, role, password_hash FROM users WHERE email = $1', [email]);
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  // Same message for both cases, for the same reason as the dummy hash.
  if (!user || !ok) throw unauthorized('Invalid email or password.');

  res.cookie(AUTH_COOKIE, signToken(user), { ...cookieOptions, maxAge: 8 * 60 * 60 * 1000 });
  res.json({ user: publicUser(user) });
});

router.post('/logout', (req, res) => {
  res.clearCookie(AUTH_COOKIE, cookieOptions);
  res.status(204).end();
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

export default router;
