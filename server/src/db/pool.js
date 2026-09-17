import pg from 'pg';
import { config } from '../config.js';

// ── Type parsing ─────────────────────────────────────────────────────────────
// NUMERIC (OID 1700): pg returns these as strings to avoid precision loss. We
// parse to JS numbers for the JSON API. That is safe here because money
// ARITHMETIC is always done in SQL; JS only transports and displays values,
// and a 2-decimal amount round-trips through a double exactly.
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
// BIGINT (OID 20): ledger ids. Returned as strings by default because int8 can
// exceed JS's safe integer range (2^53); ours never will, so use numbers.
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));
// DATE (OID 1082): keep 'YYYY-MM-DD'. The default converts to a JS Date at
// local midnight, which can shift the day when serialised as UTC.
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  // Hosted providers (Supabase) require TLS. rejectUnauthorized:false accepts
  // the provider's certificate without pinning its CA; pinning the CA is the
  // stricter option and can be added when deploying.
  ssl: config.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  max: 10,
  // Runs once per new connection, and the pool WAITS for it before handing the
  // connection out — so CURRENT_DATE and now() use the company's timezone for
  // every statement. (A fire-and-forget 'connect' listener would let the first
  // real query race the SET on the same connection.)
  onConnect: (client) => client.query(`SET TIME ZONE '${config.APP_TIMEZONE.replace(/'/g, "''")}'`),
});

// ── Helpers ──────────────────────────────────────────────────────────────────
const toCamel = (key) => key.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());

function camelizeRows(rows) {
  return rows.map((row) => {
    const out = {};
    for (const [k, v] of Object.entries(row)) out[toCamel(k)] = v;
    return out;
  });
}

// Wraps a pool or a transaction client with the same small API, so service
// functions work identically inside or outside a transaction.
function wrap(executor) {
  return {
    async query(text, params) {
      const result = await executor.query(text, params);
      return camelizeRows(result.rows);
    },
    async one(text, params) {
      const rows = await this.query(text, params);
      return rows[0] ?? null;
    },
  };
}

export const db = wrap(pool);

/**
 * Run `fn` inside a transaction. Either every statement commits or none do —
 * e.g. an invoice is never saved without its journal entry.
 * Deferred constraints (the ledger balance check) run at COMMIT; if they fail
 * the error propagates and everything is rolled back.
 */
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(wrap(client));
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
