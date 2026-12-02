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

export function handleApiError(res, err) {
  if (err?.code === 'INVALID_JSON') {
    return sendJson(res, 400, { error: err.message });
  }
  if (err?.code === 'PAYLOAD_TOO_LARGE') {
    return sendJson(res, 413, { error: err.message });
  }
  if (err?.code === 'DB_NOT_CONFIGURED') {
    return sendJson(res, 503, {
      error: 'Database is not configured. Set DATABASE_URL in your environment variables.'
    });
  }

  console.error('API Error:', err);
  return sendJson(res, 500, { error: 'Internal server error.' });
}
