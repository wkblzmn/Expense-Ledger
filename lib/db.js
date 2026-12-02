import { neon } from '@neondatabase/serverless';

let cachedUrl = null;
let cachedSql = null;
let schemaReadyUrl = null;
let schemaPromise = null;
let testSqlOverride = null;

export function setSqlForTest(fn) {
  testSqlOverride = fn;
  schemaReadyUrl = null;
  schemaPromise = null;
}

export function isDatabaseConfigured() {
  return Boolean(testSqlOverride || (process.env.DATABASE_URL && process.env.DATABASE_URL.trim()));
}

export function getSql() {
  if (testSqlOverride) {
    return testSqlOverride;
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    const err = new Error('DATABASE_URL environment variable is not configured.');
    err.code = 'DB_NOT_CONFIGURED';
    throw err;
  }

  if (cachedSql && cachedUrl === databaseUrl) {
    return cachedSql;
  }

  cachedUrl = databaseUrl;
  cachedSql = neon(databaseUrl);
  schemaReadyUrl = null;
  schemaPromise = null;
  return cachedSql;
}

export async function ensureSchema(sql = getSql()) {
  const activeKey = testSqlOverride ? '__test__' : process.env.DATABASE_URL?.trim();
  if (schemaReadyUrl === activeKey) {
    return;
  }

  if (!schemaPromise) {
    schemaPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS expenses (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          description TEXT NOT NULL,
          amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
          category TEXT NOT NULL DEFAULT 'Other',
          expense_date DATE NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      await sql`
        CREATE INDEX IF NOT EXISTS idx_expenses_date_created
          ON expenses (expense_date DESC, created_at DESC)
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS ledger_settings (
          id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
          currency TEXT NOT NULL DEFAULT 'BDT',
          budgets JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      await sql`
        INSERT INTO ledger_settings (id, currency, budgets)
        VALUES (1, 'BDT', '{}'::jsonb)
        ON CONFLICT (id) DO NOTHING
      `;

      schemaReadyUrl = activeKey;
    })().catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }

  await schemaPromise;
}

export function serializeExpense(row) {
  return {
    id: row.id,
    description: row.description,
    amount: Number(row.amount),
    category: row.category || 'Other',
    date: row.date,
    note: row.note || '',
    createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now()
  };
}
