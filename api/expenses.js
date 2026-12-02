import { requireAuth } from '../lib/auth.js';
import { ensureSchema, getSql, serializeExpense } from '../lib/db.js';
import { handleApiError, readJsonBody, sendJson, sendMethodNotAllowed } from '../lib/http.js';
import { isValidMonthKey, validateExpensePayload } from '../lib/validation.js';

function getMonthQueryParam(req) {
  if (req.query && typeof req.query.month === 'string') {
    return req.query.month;
  }
  if (req.url) {
    const url = new URL(req.url, 'http://localhost');
    return url.searchParams.get('month');
  }
  return null;
}

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return;

  try {
    const sql = getSql();
    await ensureSchema(sql);

    if (req.method === 'GET') {
      const month = getMonthQueryParam(req);
      let rows;

      if (month) {
        if (!isValidMonthKey(month)) {
          return sendJson(res, 400, { error: 'Invalid month parameter. Expected YYYY-MM.' });
        }
        rows = await sql`
          SELECT
            id,
            description,
            amount,
            category,
            TO_CHAR(expense_date, 'YYYY-MM-DD') AS date,
            note,
            created_at
          FROM expenses
          WHERE TO_CHAR(expense_date, 'YYYY-MM') = ${month}
          ORDER BY expense_date DESC, created_at DESC
        `;
      } else {
        rows = await sql`
          SELECT
            id,
            description,
            amount,
            category,
            TO_CHAR(expense_date, 'YYYY-MM-DD') AS date,
            note,
            created_at
          FROM expenses
          ORDER BY expense_date DESC, created_at DESC
        `;
      }

      return sendJson(res, 200, {
        expenses: rows.map(serializeExpense)
      });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const result = validateExpensePayload(body);
      if (!result.ok) {
        return sendJson(res, 400, { error: result.error });
      }

      const { description, amount, category, date, note } = result.data;
      const rows = await sql`
        INSERT INTO expenses (description, amount, category, expense_date, note)
        VALUES (${description}, ${amount}, ${category}, ${date}::date, ${note})
        RETURNING
          id,
          description,
          amount,
          category,
          TO_CHAR(expense_date, 'YYYY-MM-DD') AS date,
          note,
          created_at
      `;

      return sendJson(res, 201, {
        expense: serializeExpense(rows[0])
      });
    }

    return sendMethodNotAllowed(res, ['GET', 'POST']);
  } catch (err) {
    return handleApiError(res, err);
  }
}
