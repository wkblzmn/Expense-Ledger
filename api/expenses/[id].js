import { requireAuth } from '../../lib/auth.js';
import { ensureSchema, getSql, serializeExpense } from '../../lib/db.js';
import { handleApiError, readJsonBody, sendJson, sendMethodNotAllowed } from '../../lib/http.js';
import { isValidUuid, validateExpensePayload } from '../../lib/validation.js';

function extractExpenseId(req) {
  if (req.query?.id) {
    return Array.isArray(req.query.id) ? req.query.id[0] : req.query.id;
  }
  if (req.url) {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const match = /^\/api\/expenses\/([^/]+)\/?$/.exec(pathname);
    if (match) {
      return decodeURIComponent(match[1]);
    }
  }
  return '';
}

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return;

  const id = extractExpenseId(req);
  if (!isValidUuid(id)) {
    return sendJson(res, 400, { error: 'Invalid expense ID.' });
  }

  try {
    const sql = getSql();
    await ensureSchema(sql);

    if (req.method === 'PATCH' || req.method === 'PUT') {
      const body = await readJsonBody(req);
      const result = validateExpensePayload(body);
      if (!result.ok) {
        return sendJson(res, 400, { error: result.error });
      }

      const { description, amount, category, date, note } = result.data;
      const rows = await sql`
        UPDATE expenses
        SET
          description = ${description},
          amount = ${amount},
          category = ${category},
          expense_date = ${date}::date,
          note = ${note},
          updated_at = NOW()
        WHERE id = ${id}::uuid
        RETURNING
          id,
          description,
          amount,
          category,
          TO_CHAR(expense_date, 'YYYY-MM-DD') AS date,
          note,
          created_at
      `;

      if (rows.length === 0) {
        return sendJson(res, 404, { error: 'Expense entry not found.' });
      }

      return sendJson(res, 200, {
        expense: serializeExpense(rows[0])
      });
    }

    if (req.method === 'DELETE') {
      const rows = await sql`
        DELETE FROM expenses
        WHERE id = ${id}::uuid
        RETURNING id
      `;

      if (rows.length === 0) {
        return sendJson(res, 404, { error: 'Expense entry not found.' });
      }

      return sendJson(res, 200, { deleted: true, id: rows[0].id });
    }

    return sendMethodNotAllowed(res, ['PATCH', 'PUT', 'DELETE']);
  } catch (err) {
    return handleApiError(res, err);
  }
}
