import { neon } from '@neondatabase/serverless';

let cachedUrl = null;
let cachedSql = null;
let schemaReadyUrl = null;
let schemaPromise = null;
let testSqlOverride = null;

const DB_ENV_CANDIDATES = [
  'DATABASE_URL',
  'POSTGRES_URL',
  'DATABASE_URL_UNPOOLED',
  'POSTGRES_URL_NON_POOLING',
  'NEON_DATABASE_URL'
];

export function setSqlForTest(fn) {
  testSqlOverride = fn;
  schemaReadyUrl = null;
  schemaPromise = null;
}

export function normalizeDatabaseUrl(raw) {
  if (typeof raw !== 'string') return '';
  let value = raw.trim();
  if (!value) return '';

  // Handle accidental copy-paste like: DATABASE_URL="postgresql://..."
  value = value.replace(/^[A-Z0-9_]+\s*=\s*/, '').trim();

  // Handle accidental copy-paste from Neon Console like: psql 'postgresql://...'
  if (/^psql\s+/i.test(value)) {
    value = value.replace(/^psql\s+/i, '').trim();
  }

  // Strip surrounding single or double quotes (which Vercel UI keeps literally)
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim();
  }

  return value;
}

export function resolveDatabaseEnv() {
  for (const name of DB_ENV_CANDIDATES) {
    const raw = process.env[name];
    if (raw && raw.trim()) {
      return { name, url: normalizeDatabaseUrl(raw) };
    }
  }
  return { name: null, url: '' };
}

export function validateDatabaseUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
      return false;
    }
    return Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function isDatabaseConfigured() {
  if (testSqlOverride) return true;
  const { url } = resolveDatabaseEnv();
  return Boolean(url);
}

export function getSql() {
  if (testSqlOverride) {
    return testSqlOverride;
  }

  const { url: databaseUrl } = resolveDatabaseEnv();
  if (!databaseUrl) {
    const err = new Error('DATABASE_URL environment variable is not configured.');
    err.code = 'DB_NOT_CONFIGURED';
    throw err;
  }

  if (!validateDatabaseUrl(databaseUrl)) {
    const err = new Error(
      'DATABASE_URL format is invalid. Paste only the postgresql://... connection string.'
    );
    err.code = 'INVALID_DB_URL';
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

async function runIdempotentDdl(fn) {
  try {
    await fn();
  } catch (err) {
    // PostgreSQL can raise 23505 (pg_type_typname_nsp_index / pg_class_relname_nsp_index)
    // or 42P07 (duplicate_table) when two serverless instances run CREATE TABLE IF NOT EXISTS concurrently.
    const code = err?.code || err?.sourceError?.code;
    if (code === '23505' || code === '42P07') {
      return;
    }
    throw err;
  }
}

async function tablesAlreadyExist(sql) {
  try {
    const rows = await sql`
      SELECT
        to_regclass('public.expenses') IS NOT NULL AS has_expenses,
        to_regclass('public.ledger_settings') IS NOT NULL AS has_settings
    `;
    return Boolean(rows[0]?.has_expenses && rows[0]?.has_settings);
  } catch {
    return false;
  }
}

export async function ensureSchema(sql = getSql()) {
  const activeKey = testSqlOverride ? '__test__' : resolveDatabaseEnv().url;
  if (schemaReadyUrl === activeKey) {
    return;
  }

  if (!schemaPromise) {
    schemaPromise = (async () => {
      if (await tablesAlreadyExist(sql)) {
        schemaReadyUrl = activeKey;
        return;
      }

      await runIdempotentDdl(() => sql`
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
      `);

      await runIdempotentDdl(() => sql`
        CREATE INDEX IF NOT EXISTS idx_expenses_date_created
          ON expenses (expense_date DESC, created_at DESC)
      `);

      await runIdempotentDdl(() => sql`
        CREATE TABLE IF NOT EXISTS ledger_settings (
          id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
          currency TEXT NOT NULL DEFAULT 'BDT',
          budgets JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      await runIdempotentDdl(() => sql`
        INSERT INTO ledger_settings (id, currency, budgets)
        VALUES (1, 'BDT', '{}'::jsonb)
        ON CONFLICT (id) DO NOTHING
      `);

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
