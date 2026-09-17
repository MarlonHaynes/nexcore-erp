import { z } from 'zod';

// Validate environment variables once at startup. A missing JWT secret should
// crash the server immediately with a clear message, not surface later as a
// confusing runtime error on the first login.
const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required (see server/.env.example)'),
  // "true" for hosted Postgres such as Supabase, which requires TLS.
  DATABASE_SSL: z.enum(['true', 'false']).default('false'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('8h'),
  // Business dates ("today", "overdue") follow the company's timezone, not the
  // database server's (hosted Postgres usually runs in UTC).
  APP_TIMEZONE: z.string().default('America/Toronto'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) console.error(`  ${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}

export const config = {
  ...parsed.data,
  isProduction: parsed.data.NODE_ENV === 'production',
};
