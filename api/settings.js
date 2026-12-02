import { requireAuth } from '../lib/auth.js';
import { ensureSchema, getSql } from '../lib/db.js';
import { handleApiError, readJsonBody, sendJson, sendMethodNotAllowed } from '../lib/http.js';
import { validateSettingsPayload } from '../lib/validation.js';

function normalizeSettingsRow(row) {
  let budgets = {};
  if (row?.budgets && typeof row.budgets === 'object' && !Array.isArray(row.budgets)) {
    budgets = row.budgets;
  } else if (typeof row?.budgets === 'string') {
    try {
      const parsed = JSON.parse(row.budgets);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        budgets = parsed;
      }
    } catch {
      budgets = {};
    }
  }

  return {
    currency: row?.currency || 'BDT',
    budgets
  };
}

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return;

  try {
    const sql = getSql();
    await ensureSchema(sql);

    if (req.method === 'GET') {
      const rows = await sql`
        SELECT currency, budgets
        FROM ledger_settings
        WHERE id = 1
      `;
      return sendJson(res, 200, normalizeSettingsRow(rows[0]));
    }

    if (req.method === 'PATCH' || req.method === 'PUT') {
      const body = await readJsonBody(req);
      const result = validateSettingsPayload(body);
      if (!result.ok) {
        return sendJson(res, 400, { error: result.error });
      }

      const existingRows = await sql`
        SELECT currency, budgets
        FROM ledger_settings
        WHERE id = 1
      `;
      const current = normalizeSettingsRow(existingRows[0]);

      const nextCurrency = result.data.currency ?? current.currency;
      const nextBudgets = result.data.budgets ?? current.budgets;
      const budgetsJson = JSON.stringify(nextBudgets);

      const rows = await sql`
        INSERT INTO ledger_settings (id, currency, budgets, updated_at)
        VALUES (1, ${nextCurrency}, ${budgetsJson}::jsonb, NOW())
        ON CONFLICT (id) DO UPDATE SET
          currency = EXCLUDED.currency,
          budgets = EXCLUDED.budgets,
          updated_at = NOW()
        RETURNING currency, budgets
      `;

      return sendJson(res, 200, normalizeSettingsRow(rows[0]));
    }

    return sendMethodNotAllowed(res, ['GET', 'PATCH', 'PUT']);
  } catch (err) {
    return handleApiError(res, err);
  }
}
