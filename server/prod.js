// Servidor de producción de Chess Global.
// Sirve la web ya compilada (dist/) y las APIs /api/* en el mismo origen.
// Las claves (OutNode, Supabase, Firebase) viven SOLO en variables de entorno
// de este proceso; el navegador nunca las recibe ni conoce la URL de Supabase.
import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createChessHandler } from './chess.js';
import { createCloudHandler } from './cloud.js';
import { createOnlineHandler } from './online.js';
import { applySecurityHeaders, sendJsonError, validateApiRequest } from './security.js';

const rootDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const distDir = resolve(rootDir, 'dist');

// Carga .env local como comodín si existe (en el hosting lo normal es configurar
// las variables en el panel). Nunca sobreescribe variables ya definidas.
function loadDotEnvFallback(file) {
  if (!existsSync(file)) return;
  let text = '';
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return;
  }
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (process.env[key] !== undefined) continue;
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

if (process.env.NODE_ENV !== 'test') loadDotEnvFallback(join(rootDir, '.env'));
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

const API_ROUTES = [
  ['/api/chess', chess],
  ['/api/cloud', cloud],
  ['/api/online', online],
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

function resolveStaticPath(pathname) {
  let decoded = '';
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const parts = decoded.split('/');
  if (parts.some((part) => part === '..' || (part.startsWith('.') && part !== '.'))) return null;
  const relative = pathname === '/' ? '/index.html' : pathname;
  const filePath = resolve(distDir, `.${relative}`);
  if (filePath !== distDir && !filePath.startsWith(distDir + sep)) return null;
  return filePath;
}

function sendPlain(res, status, text) {
  if (res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(text);
}

async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return sendPlain(res, 405, 'Método no permitido.');
  }
  let filePath = resolveStaticPath(pathname);
  if (!filePath) return sendPlain(res, 404, 'No encontrado.');
  let info = null;
  try {
    info = statSync(filePath);
  } catch {
    info = null;
  }
  if (info && info.isDirectory()) {
    filePath = join(filePath, 'index.html');
    try {
      info = statSync(filePath);
    } catch {
      info = null;
    }
  }
  if (!info || !info.isFile()) {
    // Fallback de SPA solo para rutas sin extensión (la app usa rutas con #).
    if (extname(pathname)) return sendPlain(res, 404, 'No encontrado.');
    filePath = join(distDir, 'index.html');
    try {
      info = statSync(filePath);
    } catch {
      return sendPlain(res, 404, 'No encontrado.');
    }
  }
  const ext = extname(filePath).toLowerCase();
  const isHashedAsset = filePath.startsWith(join(distDir, 'assets') + sep);
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
  res.setHeader('Content-Length', String(info.size));
  res.setHeader('Cache-Control', isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache');
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  await new Promise((resolvePromise, reject) => {
    const stream = createReadStream(filePath);
    stream.on('error', reject);
    stream.on('end', resolvePromise);
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  });
}

async function callApi(handler, req, res, prefix) {
  const original = req.url || '/';
  const rest = original.slice(prefix.length) || '/';
  req.url = rest.startsWith('/') ? rest : `/${rest}`;
  try {
    await handler(req, res);
  } catch (err) {
    console.error(`[prod] Error en ${prefix}:`, err?.message || 'error');
    if (!res.headersSent) sendJsonError(res, 500, 'server_error', 'Error interno del servidor.');
    else {
      try {
        res.end();
      } catch {
        // nada
      }
    }
  }
}

async function handleRequest(req, res) {
  applySecurityHeaders(req, res, { allowWs: false });
  let url;
  try {
    url = new URL(req.url || '/', 'http://localhost');
  } catch {
    return sendJsonError(res, 400, 'bad_request');
  }
  const pathname = url.pathname;
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    const verdict = validateApiRequest(req);
    if (!verdict.ok) return sendJsonError(res, verdict.status, verdict.error, verdict.message);
    const route = API_ROUTES.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`));
    if (!route) return sendJsonError(res, 404, 'not_found', 'API no encontrada.');
    return callApi(route[1], req, res, route[0]);
  }
  return serveStatic(req, res, pathname);
}

if (process.env.NODE_ENV !== 'test' && !existsSync(join(distDir, 'index.html'))) {
  console.error('[prod] Falta dist/index.html. Ejecuta "npm run build" antes de "npm start".');
  process.exit(1);
}

const PORT = Number(env.PORT) || 4173;
const HOST = env.HOST || '0.0.0.0';

const server = createServer((req, res) => {
  handleRequest(req, res).catch((err) => {
    console.error('[prod] Error inesperado:', err?.message || 'error');
    if (!res.headersSent) sendJsonError(res, 500, 'server_error', 'Error interno del servidor.');
    else {
      try {
        res.end();
      } catch {
        // nada
      }
    }
  });
});
server.headersTimeout = 20_000;
server.requestTimeout = 30_000;
server.keepAliveTimeout = 5_000;
server.on('clientError', (err, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});
server.listen(PORT, HOST, () => {
  const label = HOST === '0.0.0.0' || HOST === '::' ? 'localhost' : HOST;
  console.log(`[prod] Chess Global sirviendo en http://${label}:${PORT}`);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
