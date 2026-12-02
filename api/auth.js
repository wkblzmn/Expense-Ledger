import {
  clearSessionCookie,
  createSessionToken,
  isAuthenticatedRequest,
  isPasscodeConfigured,
  setSessionCookie,
  verifyPasscode
} from '../lib/auth.js';
import { isDatabaseConfigured } from '../lib/db.js';
import { handleApiError, readJsonBody, sendJson, sendMethodNotAllowed } from '../lib/http.js';

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      return sendJson(res, 200, {
        authenticated: isAuthenticatedRequest(req),
        configured: isPasscodeConfigured(),
        databaseConfigured: isDatabaseConfigured()
      });
    }

    if (req.method === 'POST') {
      if (!isPasscodeConfigured()) {
        return sendJson(res, 503, {
          error: 'LEDGER_PASSCODE is not configured on the server.'
        });
      }

      const body = await readJsonBody(req);
      const passcode = typeof body.passcode === 'string' ? body.passcode : '';

      if (!verifyPasscode(passcode)) {
        if (process.env.NODE_ENV !== 'test') {
          await delay(350);
        }
        return sendJson(res, 401, { error: 'Incorrect passcode.' });
      }

      const token = createSessionToken();
      setSessionCookie(req, res, token);
      return sendJson(res, 200, { authenticated: true });
    }

    if (req.method === 'DELETE') {
      clearSessionCookie(req, res);
      return sendJson(res, 200, { authenticated: false });
    }

    return sendMethodNotAllowed(res, ['GET', 'POST', 'DELETE']);
  } catch (err) {
    return handleApiError(res, err);
  }
}
