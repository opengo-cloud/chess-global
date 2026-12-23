import { defineConfig, loadEnv } from 'vite';
import { createChessHandler } from './server/chess.js';
import { createCloudHandler } from './server/cloud.js';
import { createOnlineHandler } from './server/online.js';
import { applySecurityHeaders, sendJsonError, validateApiRequest } from './server/security.js';

// Las API keys se leen aquí, en el servidor de Vite, y nunca se exponen al navegador.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const chess = createChessHandler({
    apiKey: env.OUTNODE_API_KEY,
    baseUrl: env.OUTNODE_BASE_URL || 'https://iqctqgqdpbbxfrrasztf.supabase.co/functions/v1/outnode-api/v1',
    model: env.OUTNODE_MODEL || 'outnode/nexus-default',
  });
  // Supabase (cuentas, perfiles, seguidores, multijugador): la secret key solo se
  // usa en este servidor y nunca se envía al navegador.
  const cloudConfig = {
    supabaseUrl: env.SUPABASE_URL,
    supabaseSecretKey: env.SUPABASE_SECRET_KEY,
    firebaseApiKey: env.FIREBASE_API_KEY,
  };
  const cloud = createCloudHandler(cloudConfig);
  const online = createOnlineHandler({
    ...cloudConfig,
    // Tiempo sin señales para considerar a alguien desconectado (25 s por defecto).
    presenceTimeoutMs: Number(env.PRESENCE_TIMEOUT_MS) || undefined,
    // Tiempo por turno en partidas online (30 s por defecto).
    turnTimeMs: Number(env.TURN_TIME_MS) || undefined,
  });

  function installSecurity(server, { allowWs = false } = {}) {
    server.middlewares.use((req, res, next) => {
      applySecurityHeaders(req, res, { allowWs });
      if (String(req.url || '').startsWith('/api/')) {
        const verdict = validateApiRequest(req);
        if (!verdict.ok) {
          sendJsonError(res, verdict.status, verdict.error, verdict.message);
          return;
        }
      }
      next();
    });
  }

  return {
    // cors: false evita que otros orígenes lean recursos del servidor de desarrollo.
    server: { host: '127.0.0.1', port: 5173, cors: false },
    preview: { host: '127.0.0.1', port: 4173, cors: false },
    // Salida compatible con navegadores algo antiguos (equipos poco potentes).
    // Sin sourcemaps para no publicar código fuente del servidor/cliente.
    build: { target: 'es2020', sourcemap: false },
    plugins: [
      {
        name: 'gambito-chess-api',
        configureServer(server) {
          installSecurity(server, { allowWs: true });
          server.middlewares.use('/api/chess', chess);
          server.middlewares.use('/api/cloud', cloud);
          server.middlewares.use('/api/online', online);
        },
        configurePreviewServer(server) {
          installSecurity(server, { allowWs: false });
          server.middlewares.use('/api/chess', chess);
          server.middlewares.use('/api/cloud', cloud);
          server.middlewares.use('/api/online', online);
        },
      },
    ],
  };
});
