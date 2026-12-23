// Seguridad HTTP: cabeceras defensivas, validación de origen/tipo de las APIs y
// límites de peticiones para frenar abusos y fuerza bruta.

function cspPolicy(allowWs = false) {
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "script-src 'self' https://apis.google.com https://accounts.google.com https://www.gstatic.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.googleusercontent.com https://*.gstatic.com https://*.google.com",
    "font-src 'self' data:",
    `connect-src 'self' https://*.googleapis.com https://*.google.com https://*.firebaseio.com${allowWs ? ' wss: ws:' : ''}`,
    "frame-src 'self' https://accounts.google.com https://apis.google.com https://www.google.com https://*.firebaseapp.com",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ].join('; ');
}

const PERMISSIONS_POLICY = [
  'accelerometer=()',
  'camera=()',
  'geolocation=()',
  'gyroscope=()',
  'magnetometer=()',
  'microphone=()',
  'payment=()',
  'usb=()',
].join(', ');

// Aplica cabeceras de seguridad a cualquier respuesta (HTML, assets y APIs).
// allowWs solo se activa en desarrollo (HMR de Vite); en producción no se permite.
export function applySecurityHeaders(req, res, { allowWs = false } = {}) {
  if (!res || res.headersSent) return;
  const set = (name, value) => {
    if (!res.hasHeader || !res.hasHeader(name)) res.setHeader(name, value);
  };
  set('X-Content-Type-Options', 'nosniff');
  set('X-Frame-Options', 'DENY');
  set('Referrer-Policy', 'strict-origin-when-cross-origin');
  set('Permissions-Policy', PERMISSIONS_POLICY);
  set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  set('Cross-Origin-Resource-Policy', 'same-origin');
  set('X-Permitted-Cross-Domain-Policies', 'none');
  set('Content-Security-Policy', cspPolicy(allowWs));
  const proto = String((req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim().toLowerCase();
  if ((req.socket && req.socket.encrypted) || proto === 'https') {
    set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
}

export function sendJsonError(res, status, error, message = '') {
  if (!res || res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ ok: false, error, ...(message ? { message } : {}) }));
}

// Comprueba que las llamadas a /api sean del mismo origen, en JSON y de tamaño
// razonable. Las peticiones sin navegador (tests/servidor a servidor) no traen
// Origin y siguen permitidas.
export function validateApiRequest(req) {
  const method = String(req.method || 'GET').toUpperCase();
  const contentLength = Number(req.headers && req.headers['content-length']);
  if (Number.isFinite(contentLength) && contentLength > 256 * 1024) {
    return { ok: false, status: 413, error: 'payload_too_large', message: 'La petición es demasiado grande.' };
  }
  if (method === 'POST') {
    const contentType = String((req.headers && req.headers['content-type']) || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (contentType !== 'application/json') {
      return { ok: false, status: 415, error: 'unsupported_media_type', message: 'Formato no permitido.' };
    }
  }
  const headers = req.headers || {};
  const fetchSite = String(headers['sec-fetch-site'] || '').toLowerCase();
  if (fetchSite === 'cross-site') {
    return { ok: false, status: 403, error: 'forbidden_origin', message: 'Origen no permitido.' };
  }
  const origin = headers.origin;
  if (origin) {
    let originHost = '';
    try {
      originHost = new URL(String(origin)).host.toLowerCase();
    } catch {
      originHost = '';
    }
    const host = String(headers.host || '').toLowerCase();
    if (!originHost || !host || originHost !== host) {
      return { ok: false, status: 403, error: 'forbidden_origin', message: 'Origen no permitido.' };
    }
  }
  return { ok: true };
}

// Límite de peticiones por ventana fija (en memoria, con limpieza periódica).
export function createRateLimiter({ windowMs = 60_000, max = 60, maxEntries = 10_000 } = {}) {
  const buckets = new Map();
  let lastSweep = 0;

  function sweep(now) {
    for (const [key, bucket] of buckets) {
      if (bucket.reset <= now) buckets.delete(key);
    }
    if (buckets.size > maxEntries) {
      let remove = buckets.size - maxEntries;
      for (const key of buckets.keys()) {
        buckets.delete(key);
        remove -= 1;
        if (remove <= 0) break;
      }
    }
  }

  return {
    check(key) {
      const now = Date.now();
      if (now - lastSweep >= Math.min(windowMs, 30_000) || buckets.size > maxEntries) {
        lastSweep = now;
        sweep(now);
      }
      const id = String(key || 'unknown');
      let bucket = buckets.get(id);
      if (!bucket || bucket.reset <= now) {
        bucket = { count: 0, reset: now + windowMs };
        buckets.set(id, bucket);
      }
      bucket.count += 1;
      if (bucket.count > max) {
        return { ok: false, retryAfterMs: Math.max(0, bucket.reset - now), remaining: 0 };
      }
      return { ok: true, retryAfterMs: 0, remaining: max - bucket.count };
    },
    reset() {
      buckets.clear();
      lastSweep = 0;
    },
  };
}

export function sendRateLimited(res, retryAfterMs = 60_000) {
  if (!res || res.writableEnded) return;
  const seconds = Math.max(1, Math.ceil(Number(retryAfterMs || 0) / 1000));
  res.setHeader('Retry-After', String(seconds));
  sendJsonError(res, 429, 'rate_limited', 'Demasiadas peticiones. Espera un momento e inténtalo de nuevo.');
}

export function clientIp(req) {
  // Detrás de un proxy inverso de confianza se puede activar TRUST_PROXY=1 para
  // usar la IP real del cliente (X-Forwarded-For). Sin él no se confía en cabeceras.
  const trustProxy = process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true';
  if (trustProxy) {
    const forwarded = String((req.headers && req.headers['x-forwarded-for']) || '').split(',')[0].trim();
    if (forwarded) return forwarded.slice(0, 64);
  }
  const raw = String((req.socket && req.socket.remoteAddress) || (req.connection && req.connection.remoteAddress) || 'unknown');
  return raw.startsWith('::ffff:') ? raw.slice(7) : raw;
}
