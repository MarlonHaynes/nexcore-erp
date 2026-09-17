import { config } from '../config.js';
import { migrate } from './migrate.js';
import { pool, withTransaction } from './pool.js';
import { seedDemoData } from './seed.js';

// Development helper: drop EVERYTHING, re-run all migrations, re-seed.
// Useful after editing a migration file locally. Refuses to run in production.
if (config.isProduction && !process.argv.includes('--force')) {
  console.error('Refusing to reset a production database (pass --force if you really mean it).');
  process.exit(1);
}

try {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate();
  await withTransaction((tx) => seedDemoData(tx));
  console.log('Database reset and seeded.');
} catch (err) {
  console.error('Reset failed:', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
