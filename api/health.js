import { isPasscodeConfigured } from '../lib/auth.js';
import { getSql, isDatabaseConfigured } from '../lib/db.js';
import { sendJson, sendMethodNotAllowed } from '../lib/http.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendMethodNotAllowed(res, ['GET']);
  }

  const authConfigured = isPasscodeConfigured();
  const dbConfigured = isDatabaseConfigured();

  if (!dbConfigured) {
    return sendJson(res, 200, {
      ok: false,
      database: 'unconfigured',
      authConfigured
    });
  }

  try {
    const sql = getSql();
    await sql`SELECT 1 AS ok`;
    return sendJson(res, 200, {
      ok: authConfigured,
      database: 'connected',
      authConfigured
    });
  } catch (err) {
    console.error('Health check DB error:', err.message);
    return sendJson(res, 503, {
      ok: false,
      database: 'error',
      authConfigured
    });
  }
}
