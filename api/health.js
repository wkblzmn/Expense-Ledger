import { isPasscodeConfigured } from '../lib/auth.js';
import { getSql, isDatabaseConfigured, resolveDatabaseEnv } from '../lib/db.js';
import { describeDatabaseError, sendJson, sendMethodNotAllowed } from '../lib/http.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendMethodNotAllowed(res, ['GET']);
  }

  const authConfigured = isPasscodeConfigured();
  const dbConfigured = isDatabaseConfigured();
  const { name: envVar } = resolveDatabaseEnv();

  if (!dbConfigured) {
    return sendJson(res, 200, {
      ok: false,
      database: 'unconfigured',
      authConfigured,
      hint: 'Set DATABASE_URL in Vercel Project Settings -> Environment Variables, then redeploy.'
    });
  }

  try {
    const sql = getSql();
    await sql`SELECT 1 AS ok`;
    return sendJson(res, 200, {
      ok: authConfigured,
      database: 'connected',
      authConfigured,
      ...(envVar ? { envVar } : {})
    });
  } catch (err) {
    const info = describeDatabaseError(err);
    console.error('Health check DB error:', info.code, err?.message);
    return sendJson(res, 503, {
      ok: false,
      database: 'error',
      authConfigured,
      code: info.code,
      hint: info.message,
      ...(envVar ? { envVar } : {})
    });
  }
}
