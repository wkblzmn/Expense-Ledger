const MAX_BODY_BYTES = 64 * 1024;

export function sendJson(res, statusCode, payload) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (typeof res.status === 'function' && typeof res.json === 'function') {
    return res.status(statusCode).json(payload);
  }

  res.statusCode = statusCode;
  res.end(JSON.stringify(payload));
}

export function sendMethodNotAllowed(res, allowedMethods) {
  res.setHeader('Allow', allowedMethods.join(', '));
  return sendJson(res, 405, {
    error: `Method not allowed. Allowed: ${allowedMethods.join(', ')}`
  });
}

export async function readJsonBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return req.body;
    }
    if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) {
      const text = req.body.toString('utf8').trim();
      if (!text) return {};
      try {
        return JSON.parse(text);
      } catch {
        const err = new Error('Request body must be valid JSON.');
        err.code = 'INVALID_JSON';
        throw err;
      }
    }
  }

  const chunks = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      const err = new Error('Request body is too large.');
      err.code = 'PAYLOAD_TOO_LARGE';
      throw err;
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};

  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('Request body must be valid JSON.');
    err.code = 'INVALID_JSON';
    throw err;
  }
}

export function describeDatabaseError(err) {
  const code = err?.code || err?.sourceError?.code || err?.cause?.code || '';
  const msg = String(err?.message || '');

  if (code === 'DB_NOT_CONFIGURED') {
    return {
      status: 503,
      code: 'DB_NOT_CONFIGURED',
      message: 'DATABASE_URL is not configured in Vercel Environment Variables.'
    };
  }
  if (code === 'INVALID_DB_URL') {
    return {
      status: 503,
      code: 'INVALID_DB_URL',
      message: 'DATABASE_URL format is invalid. Paste only the postgresql://... URL.'
    };
  }
  if (code === '28P01' || /password authentication failed/i.test(msg)) {
    return {
      status: 503,
      code: 'DB_AUTH_FAILED',
      message: 'Neon authentication failed. Check the username/password in DATABASE_URL.'
    };
  }
  if (code === '3D000' || /database .* does not exist/i.test(msg)) {
    return {
      status: 503,
      code: 'DB_NOT_FOUND',
      message: 'Target Neon database does not exist. Verify the database name in DATABASE_URL.'
    };
  }
  if (code === 'ENOTFOUND' || /fetch failed|getaddrinfo/i.test(msg)) {
    return {
      status: 503,
      code: 'DB_UNREACHABLE',
      message: 'Could not reach Neon host. Verify DATABASE_URL and Neon project status.'
    };
  }

  return {
    status: 500,
    code: code || 'DB_ERROR',
    message: 'Database request failed. Check /api/health and Vercel Function logs.'
  };
}

export function handleApiError(res, err) {
  if (err?.code === 'INVALID_JSON') {
    return sendJson(res, 400, { error: err.message });
  }
  if (err?.code === 'PAYLOAD_TOO_LARGE') {
    return sendJson(res, 413, { error: err.message });
  }

  const info = describeDatabaseError(err);
  console.error('API Error:', info.code, err?.message || err);
  return sendJson(res, info.status, {
    error: info.message,
    code: info.code
  });
}
