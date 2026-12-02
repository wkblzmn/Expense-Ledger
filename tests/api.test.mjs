import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createAppServer } from '../scripts/dev-server.mjs';
import { ensureSchema, normalizeDatabaseUrl, setSqlForTest, validateDatabaseUrl } from '../lib/db.js';
import { createSessionToken, verifySessionToken } from '../lib/auth.js';
import {
  isValidIsoDate,
  isValidUuid,
  validateExpensePayload,
  validateSettingsPayload
} from '../lib/validation.js';

function createMockNeonSql() {
  const expenses = new Map();
  let settings = { currency: 'BDT', budgets: {} };

  async function mockSql(strings, ...values) {
    const query = strings.join('?').replace(/\s+/g, ' ').trim();

    if (query.startsWith('SELECT 1')) {
      return [{ ok: 1 }];
    }
    if (query.includes('to_regclass')) {
      return [{ has_expenses: false, has_settings: false }];
    }
    if (
      query.startsWith('CREATE TABLE') ||
      query.startsWith('CREATE INDEX') ||
      query.startsWith('INSERT INTO ledger_settings (id, currency, budgets) VALUES (1, \'BDT\'')
    ) {
      return [];
    }

    // SELECT expenses
    if (query.startsWith('SELECT id, description, amount, category, TO_CHAR(expense_date')) {
      let list = [...expenses.values()];
      if (query.includes("WHERE TO_CHAR(expense_date, 'YYYY-MM') = ?")) {
        const month = values[0];
        list = list.filter((e) => e.date.startsWith(month));
      }
      list.sort((a, b) => {
        if (b.date !== a.date) return b.date.localeCompare(a.date);
        return b.created_at.getTime() - a.created_at.getTime();
      });
      return list.map((e) => ({ ...e, amount: e.amount.toFixed(2) }));
    }

    // INSERT expense
    if (query.startsWith('INSERT INTO expenses')) {
      const [description, amount, category, date, note] = values;
      const row = {
        id: crypto.randomUUID(),
        description,
        amount: Number(amount),
        category,
        date,
        note,
        created_at: new Date()
      };
      expenses.set(row.id, row);
      return [{ ...row, amount: row.amount.toFixed(2) }];
    }

    // UPDATE expense
    if (query.startsWith('UPDATE expenses')) {
      const [description, amount, category, date, note, id] = values;
      const existing = expenses.get(id);
      if (!existing) return [];
      const updated = {
        ...existing,
        description,
        amount: Number(amount),
        category,
        date,
        note
      };
      expenses.set(id, updated);
      return [{ ...updated, amount: updated.amount.toFixed(2) }];
    }

    // DELETE expense
    if (query.startsWith('DELETE FROM expenses')) {
      const [id] = values;
      if (!expenses.has(id)) return [];
      expenses.delete(id);
      return [{ id }];
    }

    // SELECT settings
    if (query.startsWith('SELECT currency, budgets FROM ledger_settings')) {
      return [{ currency: settings.currency, budgets: { ...settings.budgets } }];
    }

    // UPSERT settings
    if (query.startsWith('INSERT INTO ledger_settings (id, currency, budgets, updated_at)')) {
      const [currency, budgetsJson] = values;
      settings = { currency, budgets: JSON.parse(budgetsJson) };
      return [{ currency: settings.currency, budgets: { ...settings.budgets } }];
    }

    throw new Error(`Unexpected SQL query in mock: ${query}`);
  }

  return mockSql;
}

test('database URL normalization strips psql/quotes and schema bootstrap tolerates concurrent 23505 races', async () => {
  const clean = 'postgresql://user:pass@ep-cool.us-east-2.aws.neon.tech/neondb?sslmode=require';
  assert.equal(normalizeDatabaseUrl(`psql '${clean}'`), clean);
  assert.equal(normalizeDatabaseUrl(`"${clean}"`), clean);
  assert.equal(normalizeDatabaseUrl(`DATABASE_URL="${clean}"`), clean);
  assert.equal(validateDatabaseUrl(clean), true);
  assert.equal(validateDatabaseUrl('not-a-url'), false);

  let ddlCalls = 0;
  const raceSql = async (strings) => {
    const q = strings.join('?').replace(/\s+/g, ' ').trim();
    if (q.includes('to_regclass')) {
      return [{ has_expenses: false, has_settings: false }];
    }
    ddlCalls += 1;
    if (q.startsWith('CREATE TABLE IF NOT EXISTS expenses')) {
      const err = new Error('duplicate key value violates unique constraint "pg_type_typname_nsp_index"');
      err.code = '23505';
      throw err;
    }
    return [];
  };

  setSqlForTest(raceSql);
  try {
    await ensureSchema(raceSql);
    assert.ok(ddlCalls >= 4);
  } finally {
    setSqlForTest(null);
  }
});

test('validation helpers validate dates, UUIDs, expenses, and settings', () => {
  assert.equal(isValidIsoDate('2026-12-02'), true);
  assert.equal(isValidIsoDate('2026-02-28'), true);
  assert.equal(isValidIsoDate('2026-02-31'), false);
  assert.equal(isValidIsoDate('not-a-date'), false);

  assert.equal(isValidUuid(crypto.randomUUID()), true);
  assert.equal(isValidUuid('12345'), false);

  const validExp = validateExpensePayload({
    description: '  Lunch  ',
    amount: '245.5',
    category: 'Food',
    date: '2026-12-02',
    note: '  bKash  '
  });
  assert.equal(validExp.ok, true);
  assert.deepEqual(validExp.data, {
    description: 'Lunch',
    amount: 245.5,
    category: 'Food',
    date: '2026-12-02',
    note: 'bKash'
  });

  assert.equal(validateExpensePayload({ description: '', amount: 10, date: '2026-12-02' }).ok, false);
  assert.equal(validateExpensePayload({ description: 'Coffee', amount: -5, date: '2026-12-02' }).ok, false);
  assert.equal(validateExpensePayload({ description: 'Coffee', amount: 10, date: '2026-02-30' }).ok, false);

  assert.equal(validateSettingsPayload({ currency: 'USD' }).ok, true);
  assert.equal(validateSettingsPayload({ currency: 'XYZ' }).ok, false);
  assert.equal(validateSettingsPayload({ budgets: { '2026-12': 25000 } }).ok, true);
  assert.equal(validateSettingsPayload({ budgets: {} }).ok, true);
  assert.equal(validateSettingsPayload({ budgets: { '2026-13': 100 } }).ok, false);
});

test('session tokens verify, expire, reject tampering, and revoke on passcode rotation', () => {
  process.env.LEDGER_PASSCODE = 'secret-pass-1';
  const now = 1_800_000_000;
  const token = createSessionToken(now);

  assert.equal(verifySessionToken(token, now + 60), true);
  assert.equal(verifySessionToken(token, now + 60 * 60 * 24 * 31), false);
  assert.equal(verifySessionToken(`${token}tampered`, now + 60), false);

  process.env.LEDGER_PASSCODE = 'rotated-pass-2';
  assert.equal(verifySessionToken(token, now + 60), false);
});

test('end-to-end HTTP flow for auth, expenses CRUD, settings, and static UI', async () => {
  process.env.NODE_ENV = 'test';
  process.env.LEDGER_PASSCODE = 'my-test-passcode';
  setSqlForTest(createMockNeonSql());

  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Static UI served at /
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /Expense Ledger/);
    assert.match(html, /Neon PostgreSQL/);

    // 2. Health check
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.deepEqual(await healthRes.json(), {
      ok: true,
      database: 'connected',
      authConfigured: true
    });

    // 3. Protected endpoint rejects unauthenticated request
    const unauthRes = await fetch(`${baseUrl}/api/expenses`);
    assert.equal(unauthRes.status, 401);

    // 4. Wrong passcode fails
    const badAuthRes = await fetch(`${baseUrl}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'wrong' })
    });
    assert.equal(badAuthRes.status, 401);

    // 5. Correct passcode succeeds & sets HttpOnly cookie
    const authRes = await fetch(`${baseUrl}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'my-test-passcode' })
    });
    assert.equal(authRes.status, 200);
    const setCookie = authRes.headers.get('set-cookie');
    assert.ok(setCookie && setCookie.includes('expense_ledger_session='));
    assert.ok(setCookie.includes('HttpOnly'));
    const cookieHeader = setCookie.split(';')[0];

    // 6. Auth status confirms session
    const statusRes = await fetch(`${baseUrl}/api/auth`, {
      headers: { Cookie: cookieHeader }
    });
    assert.equal((await statusRes.json()).authenticated, true);

    // 7. Create expenses
    const createRes = await fetch(`${baseUrl}/api/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({
        description: 'Lunch at Dhanmondi',
        amount: 320.5,
        category: 'Food',
        date: '2026-12-02',
        note: 'Paid via bKash'
      })
    });
    assert.equal(createRes.status, 201);
    const { expense } = await createRes.json();
    assert.ok(isValidUuid(expense.id));
    assert.equal(expense.amount, 320.5);
    assert.equal(expense.date, '2026-12-02');

    // 8. List expenses & filter by month
    const listRes = await fetch(`${baseUrl}/api/expenses?month=2026-12`, {
      headers: { Cookie: cookieHeader }
    });
    assert.equal(listRes.status, 200);
    const listData = await listRes.json();
    assert.equal(listData.expenses.length, 1);
    assert.equal(listData.expenses[0].description, 'Lunch at Dhanmondi');

    const otherMonthRes = await fetch(`${baseUrl}/api/expenses?month=2026-11`, {
      headers: { Cookie: cookieHeader }
    });
    assert.equal((await otherMonthRes.json()).expenses.length, 0);

    // 9. Update expense
    const updateRes = await fetch(`${baseUrl}/api/expenses/${expense.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({
        description: 'Lunch & Coffee',
        amount: 450,
        category: 'Food',
        date: '2026-12-02',
        note: 'Updated note'
      })
    });
    assert.equal(updateRes.status, 200);
    const updatedData = await updateRes.json();
    assert.equal(updatedData.expense.description, 'Lunch & Coffee');
    assert.equal(updatedData.expense.amount, 450);

    // Invalid UUID -> 400; missing UUID -> 404
    const invalidIdRes = await fetch(`${baseUrl}/api/expenses/not-a-uuid`, {
      method: 'DELETE',
      headers: { Cookie: cookieHeader }
    });
    assert.equal(invalidIdRes.status, 400);

    const missingIdRes = await fetch(`${baseUrl}/api/expenses/${crypto.randomUUID()}`, {
      method: 'DELETE',
      headers: { Cookie: cookieHeader }
    });
    assert.equal(missingIdRes.status, 404);

    // 10. Delete expense
    const deleteRes = await fetch(`${baseUrl}/api/expenses/${expense.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookieHeader }
    });
    assert.equal(deleteRes.status, 200);
    assert.deepEqual(await deleteRes.json(), { deleted: true, id: expense.id });

    // 11. Settings partial updates preserve untouched fields
    const initialSettings = await (
      await fetch(`${baseUrl}/api/settings`, { headers: { Cookie: cookieHeader } })
    ).json();
    assert.deepEqual(initialSettings, { currency: 'BDT', budgets: {} });

    const setCurrency = await (
      await fetch(`${baseUrl}/api/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
        body: JSON.stringify({ currency: 'USD' })
      })
    ).json();
    assert.deepEqual(setCurrency, { currency: 'USD', budgets: {} });

    const setBudgets = await (
      await fetch(`${baseUrl}/api/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
        body: JSON.stringify({ budgets: { '2026-12': 25000 } })
      })
    ).json();
    assert.deepEqual(setBudgets, { currency: 'USD', budgets: { '2026-12': 25000 } });

    const clearBudgets = await (
      await fetch(`${baseUrl}/api/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
        body: JSON.stringify({ budgets: {} })
      })
    ).json();
    assert.deepEqual(clearBudgets, { currency: 'USD', budgets: {} });

    // 12. Logout clears cookie
    const logoutRes = await fetch(`${baseUrl}/api/auth`, {
      method: 'DELETE',
      headers: { Cookie: cookieHeader }
    });
    assert.equal(logoutRes.status, 200);
    const clearedCookie = logoutRes.headers.get('set-cookie');
    assert.ok(clearedCookie && clearedCookie.includes('Max-Age=0'));
  } finally {
    setSqlForTest(null);
    await new Promise((resolve) => server.close(resolve));
  }
});
