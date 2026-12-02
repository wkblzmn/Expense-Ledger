import { loadLocalEnv } from '../lib/env.js';
import { ensureSchema, getSql } from '../lib/db.js';

loadLocalEnv();

async function main() {
  const sql = getSql();
  console.log('Connecting to Neon PostgreSQL...');
  await ensureSchema(sql);

  const tables = await sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name IN ('expenses', 'ledger_settings')
    ORDER BY table_name
  `;

  console.log(
    'Neon schema ready. Verified tables:',
    tables.map((t) => t.table_name).join(', ')
  );
}

main().catch((err) => {
  console.error('Failed to initialize Neon database:', err.message);
  process.exit(1);
});
