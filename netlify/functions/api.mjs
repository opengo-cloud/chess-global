// Función serverless de Netlify (Functions v2) para todas las APIs /api/*.
// Usa exactamente los mismos handlers que server/prod.js, pero adaptados al
// formato Request/Response de Netlify. Las claves viven SOLO en las variables
// de entorno del sitio de Netlify (nunca llegan al navegador).
import { EventEmitter } from 'node:events';
import { createChessHandler } from '../../server/chess.js';
import { createCloudHandler } from '../../server/cloud.js';
import { createOnlineHandler } from '../../server/online.js';
import { applySecurityHeaders, sendJsonError, validateApiRequest } from '../../server/security.js';

export const config = {
  path: '/api/*',
};

const env = process.env;
const DEFAULT_OUTNODE_BASE = 'https://iqctqgqdpbbxfrrasztf.supabase.co/functions/v1/outnode-api/v1';

const chess = createChessHandler({
  apiKey: env.OUTNODE_API_KEY,
  baseUrl: env.OUTNODE_BASE_URL || DEFAULT_OUTNODE_BASE,
  model: env.OUTNODE_MODEL || 'outnode/nexus-default',
});
const cloudConfig = {
  supabaseUrl: env.SUPABASE_URL,
  supabaseSecretKey: env.SUPABASE_SECRET_KEY,
  firebaseApiKey: env.FIREBASE_API_KEY,
};
const cloud = createCloudHandler(cloudConfig);
const online = createOnlineHandler({
  ...cloudConfig,
  presenceTimeoutMs: Number(env.PRESENCE_TIMEOUT_MS) || undefined,
  turnTimeMs: Number(env.TURN_TIME_MS) || undefined,
});

const ROUTES = [
  ['/api/chess', chess],
  ['/api/cloud', cloud],
  ['/api/online', online],
];

function buildReq(request, url, bodyBuffer) {
  const req = new EventEmitter();
  req.method = request.method;
  req.url = `${url.pathname}${url.search}`;
  req.headers = {};
  for (const [key, value] of request.headers.entries()) {
    req.headers[key.toLowerCase()] = value;
  }
  if (!req.headers.host) req.headers.host = url.host;
  const forwardedIp = String(req.headers['x-nf-client-connection-ip'] || req.headers['x-forwarded-for'] || 'unknown')
    .split(',')[0]
    .trim();
  req.socket = { remoteAddress: forwardedIp || 'unknown', encrypted: url.protocol === 'https:' };
  req.connection = req.socket;
  req.destroy = () => {};
  setImmediate(() => {
    if (bodyBuffer && bodyBuffer.length) req.emit('data', bodyBuffer);
    req.emit('end');
  });
  return req;
}

function buildRes() {
  let resolveDone;
  const done = new Promise((resolve) => {
    resolveDone = resolve;
  });
  const chunks = [];
  const headers = new Headers();
  let ended = false;
  const res = {
    statusCode: 200,
    get writableEnded() {
      return ended;
    },
    get headersSent() {
      return ended;
    },
    setHeader(name, value) {
      if (value === undefined) return;
      if (Array.isArray(value)) {
        headers.delete(name);
        for (const item of value) headers.append(name, String(item));
      } else {
        headers.set(name, String(value));
      }
    },
    getHeader(name) {
      return headers.get(name);
    },
    hasHeader(name) {
      return headers.has(name);
    },
    removeHeader(name) {
      headers.delete(name);
    },
    write(chunk) {
      if (chunk !== undefined && chunk !== null) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      return true;
    },
    end(chunk) {
      if (ended) return this;
      this.write(chunk);
      ended = true;
      resolveDone();
      return this;
    },
  };
  return {
    res,
    done,
    headers,
    body: () => Buffer.concat(chunks),
  };
}

export default async function handler(request) {
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'bad_request' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  const method = String(request.method || 'GET').toUpperCase();
  let bodyBuffer = null;
  if (method !== 'GET' && method !== 'HEAD') {
    try {
      bodyBuffer = Buffer.from(await request.arrayBuffer());
    } catch {
      bodyBuffer = Buffer.alloc(0);
    }
  }

  const req = buildReq(request, url, bodyBuffer);
  const mock = buildRes();
  const { res, headers } = mock;
  applySecurityHeaders(req, res, { allowWs: false });

  const pathname = url.pathname;
  const verdict = validateApiRequest(req);
  if (!verdict.ok) {
    sendJsonError(res, verdict.status, verdict.error, verdict.message);
  } else if (pathname === '/api' || pathname.startsWith('/api/')) {
    const route = ROUTES.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`));
    if (!route) {
      sendJsonError(res, 404, 'not_found', 'API no encontrada.');
    } else {
      const [prefix, routeHandler] = route;
      const original = req.url;
      const rest = original.slice(prefix.length) || '/';
      req.url = rest.startsWith('/') ? rest : `/${rest}`;
      try {
        await routeHandler(req, res);
      } catch (err) {
        console.error(`[netlify] Error en ${prefix}:`, err?.message || 'error');
        if (!res.writableEnded) sendJsonError(res, 500, 'server_error', 'Error interno del servidor.');
      }
    }
  } else {
    sendJsonError(res, 404, 'not_found');
  }
  if (!res.writableEnded) res.end();
  await mock.done;
  const body = mock.body();
  return new Response(body.length ? body : null, {
    status: res.statusCode || 200,
    headers,
  });
}
