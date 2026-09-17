import { config } from './config.js';
import { createApp } from './app.js';
import { migrate } from './db/migrate.js';
import { pool } from './db/pool.js';

// Apply pending migrations on boot, so a fresh deploy never runs new code
// against an old schema. (The advisory lock in migrate() makes this safe when
// several instances start at once.)
await migrate({ log: (msg) => console.log(`[migrate] ${msg.trim()}`) });

const server = createApp().listen(config.PORT, () => {
  console.log(`NexCore API listening on http://localhost:${config.PORT} (${config.NODE_ENV})`);
});

// Graceful shutdown: stop accepting requests, let in-flight ones finish,
// then close database connections.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => pool.end().then(() => process.exit(0)));
  });
}
