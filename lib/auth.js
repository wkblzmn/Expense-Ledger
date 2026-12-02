import crypto from 'node:crypto';
import { sendJson } from './http.js';

export const COOKIE_NAME = 'expense_ledger_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

export function isPasscodeConfigured() {
  return Boolean(process.env.LEDGER_PASSCODE && process.env.LEDGER_PASSCODE.length > 0);
}

function getSigningKey() {
  const passcode = process.env.LEDGER_PASSCODE || '';
  const extraSecret = process.env.SESSION_SECRET || '';
  return crypto
    .createHash('sha256')
    .update(`expense-ledger-session-v1:${extraSecret}:${passcode}`)
    .digest();
}

export function verifyPasscode(candidate) {
  if (!isPasscodeConfigured() || typeof candidate !== 'string') {
    return false;
  }
  const expected = process.env.LEDGER_PASSCODE;
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export function createSessionToken(nowSeconds = Math.floor(Date.now() / 1000)) {
  const payload = {
    v: 1,
    iat: nowSeconds,
    exp: nowSeconds + SESSION_TTL_SECONDS
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSigningKey())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${signature}`;
}

export function verifySessionToken(token, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!isPasscodeConfigured() || typeof token !== 'string') {
    return false;
  }

  const parts = token.split('.');
  if (parts.length !== 2) return false;

  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return false;

  try {
    const expectedSig = crypto
      .createHmac('sha256', getSigningKey())
      .update(payloadB64)
      .digest();
    const providedSig = Buffer.from(sigB64, 'base64url');

    if (providedSig.length !== expectedSig.length) return false;
    if (!crypto.timingSafeEqual(providedSig, expectedSig)) return false;

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!payload || payload.v !== 1 || typeof payload.exp !== 'number') {
      return false;
    }
    return payload.exp > nowSeconds;
  } catch {
    return false;
  }
}

export function parseCookies(cookieHeader = '') {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;

  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (name) {
      cookies[name] = decodeURIComponent(value);
    }
  }
  return cookies;
}

export function isAuthenticatedRequest(req) {
  const cookies = parseCookies(req.headers?.cookie || '');
  return verifySessionToken(cookies[COOKIE_NAME]);
}

function shouldUseSecureCookie(req) {
  const forwardedProto = String(req.headers?.['x-forwarded-proto'] || '').toLowerCase();
  if (forwardedProto === 'https') return true;
  if (process.env.VERCEL === '1') return true;
  return process.env.NODE_ENV === 'production';
}

export function setSessionCookie(req, res, token) {
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${SESSION_TTL_SECONDS}`
  ];
  if (shouldUseSecureCookie(req)) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req, res) {
  const parts = [
    `${COOKIE_NAME}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=0'
  ];
  if (shouldUseSecureCookie(req)) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function requireAuth(req, res) {
  if (!isPasscodeConfigured()) {
    sendJson(res, 503, {
      error: 'Server passcode is not configured. Set LEDGER_PASSCODE in your environment variables.'
    });
    return false;
  }

  if (!isAuthenticatedRequest(req)) {
    sendJson(res, 401, { error: 'Unauthorized. Please unlock the ledger with your passcode.' });
    return false;
  }

  return true;
}
