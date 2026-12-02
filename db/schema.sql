-- Expense Ledger schema for Neon PostgreSQL
-- Safe to run multiple times (idempotent).

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  description TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  category TEXT NOT NULL DEFAULT 'Other',
  expense_date DATE NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expenses_date_created
  ON expenses (expense_date DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS ledger_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  currency TEXT NOT NULL DEFAULT 'BDT',
  budgets JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO ledger_settings (id, currency, budgets)
VALUES (1, 'BDT', '{}'::jsonb)
ON CONFLICT (id) DO NOTHING;
