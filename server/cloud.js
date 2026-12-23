// Intermediario de cuentas (servidor de Vite): verifica el inicio de sesión con
// Google de Firebase y guarda/sincroniza el usuario en Supabase.
//
// La secret key de Supabase vive SOLO aquí (en el servidor) y nunca se envía al
// navegador. El cliente solo manda su idToken de Firebase.
import { clientIp, createRateLimiter, sendRateLimited } from './security.js';

const MAX_BODY_BYTES = 16 * 1024;
const FIREBASE_LOOKUP_URL = 'https://identitytoolkit.googleapis.com/v1/accounts:lookup';

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        const err = new Error('payload_too_large');
        err.code = 'payload_too_large';
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        const err = new Error('invalid_json');
        err.code = 'invalid_json';
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  if (res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

// Comprueba el idToken contra Firebase (Identity Toolkit) usando la Web API key
// pública del proyecto. Devuelve el usuario de Firebase o null si no es válido.
export async function verifyFirebaseToken(idToken, apiKey) {
  if (!idToken || !apiKey) return null;
  const res = await fetch(`${FIREBASE_LOOKUP_URL}?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  const user = Array.isArray(data?.users) ? data.users[0] : null;
  if (!user || typeof user.localId !== 'string' || !user.localId) return null;
  return user;
}

function supabaseHeaders(secretKey) {
  return {
    apikey: secretKey,
    Authorization: `Bearer ${secretKey}`,
    'Content-Type': 'application/json',
  };
}

async function findSupabaseUserByEmail(base, headers, email) {
  for (let page = 1; page <= 10; page += 1) {
    const res = await fetch(`${base}/auth/v1/admin/users?page=${page}&per_page=200`, { headers });
    if (!res.ok) throw new Error(`supabase_list_${res.status}`);
    const data = await res.json().catch(() => null);
    const users = Array.isArray(data?.users) ? data.users : [];
    const found = users.find((u) => String(u?.email || '').toLowerCase() === email);
    if (found) return found;
    if (users.length < 200) break;
  }
  return null;
}

// Crea o actualiza el usuario en Supabase Auth (tabla interna auth.users) con los
// datos de Google. No usa contraseñas: solo metadatos de la cuenta.
export async function upsertSupabaseUser(config, fbUser) {
  const base = String(config?.supabaseUrl || '').replace(/\/+$/, '');
  const secretKey = config?.supabaseSecretKey;
  if (!base || !secretKey) {
    const err = new Error('supabase_not_configured');
    err.code = 'supabase_not_configured';
    throw err;
  }
  const headers = supabaseHeaders(secretKey);
  const email = String(fbUser.email || `google_${fbUser.localId}@chessglobal.local`).trim().toLowerCase();
  const now = new Date().toISOString();
  const meta = {
    full_name: String(fbUser.displayName || '').slice(0, 80),
    avatar_url: String(fbUser.photoUrl || '').slice(0, 500),
    provider: 'google',
    firebase_uid: fbUser.localId,
    last_login_at: now,
  };

  const existing = await findSupabaseUserByEmail(base, headers, email);
  if (existing) {
    const res = await fetch(`${base}/auth/v1/admin/users/${encodeURIComponent(existing.id)}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        email,
        email_confirm: true,
        user_metadata: { ...(existing.user_metadata || {}), ...meta },
      }),
    });
    if (!res.ok) throw new Error(`supabase_update_${res.status}`);
    return await res.json();
  }

  const createRes = await fetch(`${base}/auth/v1/admin/users`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      email,
      email_confirm: true,
      user_metadata: meta,
      app_metadata: { provider: 'google', firebase_uid: fbUser.localId },
    }),
  });
  if (createRes.ok) return await createRes.json();
  // Si se creó a la vez en otra petición, se busca y se actualiza.
  const raced = await findSupabaseUserByEmail(base, headers, email).catch(() => null);
  if (!raced) throw new Error(`supabase_create_${createRes.status}`);
  const retry = await fetch(`${base}/auth/v1/admin/users/${encodeURIComponent(raced.id)}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      email,
      email_confirm: true,
      user_metadata: { ...(raced.user_metadata || {}), ...meta },
    }),
  });
  if (!retry.ok) throw new Error(`supabase_update_${retry.status}`);
  return await retry.json();
}

// ------------------------------------------------------------ perfil del jugador (chess_profiles)
const AVATAR_ICONS = ['peon', 'caballo', 'alfil', 'torre', 'dama', 'rey'];
const LOOKS = {
  piezasEstilo: ['clasico', 'contorno', 'neon', 'comic', 'sombra', 'aura', 'invertido', 'relieve'],
  piezas: ['clasicas', 'ambar', 'bosque', 'carmesi', 'oceano', 'violeta', 'rosa', 'dorado'],
  tableroEstilo: ['liso', 'madera', 'trama', 'puntos', 'rayas', 'cuadros', 'rombo', 'marco'],
  tablero: ['clasico', 'noche', 'bosque', 'piedra', 'oceano', 'desierto', 'berenjena', 'teja'],
};
const DEFAULT_LOOK = { piezasEstilo: 'clasico', piezas: 'clasicas', tableroEstilo: 'liso', tablero: 'clasico' };

function cleanProfileText(value, max) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function cleanCount(value) {
  const n = Math.floor(Number(value) || 0);
  return Math.min(100000000, Math.max(0, n));
}

function sanitizeProfile(raw, fallbackName) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const stats = src.stats && typeof src.stats === 'object' ? src.stats : {};
  const fallback = (cleanProfileText(fallbackName, 40).split(/\s+/)[0] || 'jugador').toLowerCase();
  const name = (cleanProfileText(src.name, 16) || fallback).toLowerCase();
  const title = cleanProfileText(src.title, 24);
  const desc = cleanProfileText(src.desc, 120);
  const icon = AVATAR_ICONS.includes(src.icon) ? src.icon : 'peon';
  const lookSrc = src.look && typeof src.look === 'object' ? src.look : {};
  const look = {};
  for (const key of Object.keys(DEFAULT_LOOK)) {
    look[key] = LOOKS[key].includes(lookSrc[key]) ? lookSrc[key] : DEFAULT_LOOK[key];
  }
  return {
    name,
    title,
    desc,
    icon,
    look,
    stats: {
      followers: cleanCount(stats.followers ?? src.followers),
      played: cleanCount(stats.played ?? src.played),
      wins: cleanCount(stats.wins ?? src.wins),
      losses: cleanCount(stats.losses ?? src.losses),
      draws: cleanCount(stats.draws ?? src.draws),
    },
  };
}

function rowToProfile(row) {
  return {
    name: typeof row.name === 'string' ? row.name : 'jugador',
    title: typeof row.title === 'string' ? row.title : '',
    desc: typeof row.description === 'string' ? row.description : '',
    icon: AVATAR_ICONS.includes(row.icon) ? row.icon : 'peon',
    look: row.look && typeof row.look === 'object' ? row.look : { ...DEFAULT_LOOK },
    stats: {
      followers: cleanCount(row.followers),
      played: cleanCount(row.played),
      wins: cleanCount(row.wins),
      losses: cleanCount(row.losses),
      draws: cleanCount(row.draws),
    },
  };
}

export async function supabaseRest(config, path, { method = 'GET', body, prefer } = {}) {
  const base = String(config?.supabaseUrl || '').replace(/\/+$/, '');
  const secretKey = config?.supabaseSecretKey;
  if (!base || !secretKey) throw new Error('supabase_not_configured');
  const headers = supabaseHeaders(secretKey);
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${base}/rest/v1/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text().catch(() => '');
  if (!res.ok) {
    const err = new Error(`supabase_rest_${res.status}:${text.slice(0, 180)}`);
    err.status = res.status;
    throw err;
  }
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function isMissingTableError(err) {
  const message = String(err?.message || '');
  // 42P01/PGRST205 = tabla que no existe; 42703 = columna nueva que aún no existe
  // (esquema antiguo sin ejecutar supabase/schema.sql).
  return (
    message.includes('PGRST205')
    || message.includes('42P01')
    || message.includes('42703')
    || message.includes('schema cache')
  );
}

function isUniqueViolation(err) {
  const message = String(err?.message || '');
  return err?.status === 409 || message.includes('23505') || message.includes('duplicate key');
}

const enc = (value) => encodeURIComponent(String(value ?? ''));

async function fetchCloudProfile(config, firebaseUid) {
  const rows = await supabaseRest(
    config,
    `chess_profiles?firebase_uid=eq.${enc(firebaseUid)}&select=*&limit=1`,
  );
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

// Seguidores reales (filas de chess_follows que siguen a este perfil).
async function countFollowers(config, firebaseUid) {
  const rows = await supabaseRest(
    config,
    `chess_follows?following_uid=eq.${enc(firebaseUid)}&select=follower_uid`,
  );
  return Array.isArray(rows) ? rows.length : 0;
}

// ¿Otro perfil usa ya este nombre de usuario? (sin distinguir mayúsculas)
async function isNameTaken(config, name, exceptUid) {
  const rows = await supabaseRest(
    config,
    `chess_profiles?name=eq.${enc(String(name).toLowerCase())}&firebase_uid=neq.${enc(exceptUid)}&select=firebase_uid&limit=1`,
  );
  return Array.isArray(rows) && rows.length > 0;
}

// Nombre libre para una cuenta nueva: si el deseado está ocupado, añade 2, 3…
async function uniqueNameFor(config, desired, uid) {
  const base = cleanProfileText(desired, 16).toLowerCase() || 'jugador';
  let candidate = base;
  for (let n = 2; n <= 999 && (await isNameTaken(config, candidate, uid)); n += 1) {
    const suffix = String(n);
    candidate = `${base.slice(0, Math.max(1, 16 - suffix.length))}${suffix}`;
  }
  return candidate;
}

async function upsertCloudProfile(config, firebaseUid, email, profile) {
  const row = {
    firebase_uid: firebaseUid,
    email,
    name: profile.name,
    title: profile.title,
    description: profile.desc,
    icon: profile.icon,
    look: profile.look,
    followers: profile.stats.followers,
    played: profile.stats.played,
    wins: profile.stats.wins,
    losses: profile.stats.losses,
    draws: profile.stats.draws,
    updated_at: new Date().toISOString(),
  };
  const saved = await supabaseRest(config, 'chess_profiles?on_conflict=firebase_uid', {
    method: 'POST',
    body: row,
    prefer: 'resolution=merge-duplicates,return=representation',
  });
  return Array.isArray(saved) && saved[0] ? saved[0] : row;
}

export function createCloudHandler(config = {}) {
  const loginIpLimiter = createRateLimiter({ windowMs: 60_000, max: 40 });
  const userLimiter = createRateLimiter({ windowMs: 60_000, max: 240 });
  const checkNameLimiter = createRateLimiter({ windowMs: 60_000, max: 120 });

  return async function cloudHandler(req, res) {
    const pathname = (new URL(req.url || '/', 'http://localhost').pathname.replace(/\/+$/, '') || '/');
    if (req.method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, {
        ok: true,
        service: 'chess-cloud',
        supabaseConfigured: Boolean(config.supabaseUrl && config.supabaseSecretKey),
        firebaseConfigured: Boolean(config.firebaseApiKey),
      });
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
    }
    if (pathname !== '/login' && pathname !== '/profile' && pathname !== '/check-name') {
      return sendJson(res, 404, { ok: false, error: 'not_found' });
    }
    if (pathname === '/login') {
      const limited = loginIpLimiter.check(clientIp(req));
      if (!limited.ok) return sendRateLimited(res, limited.retryAfterMs);
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendJson(res, err?.code === 'payload_too_large' ? 413 : 400, { ok: false, error: 'bad_request' });
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return sendJson(res, 400, { ok: false, error: 'bad_request' });
    }
    const idToken = typeof body.idToken === 'string' ? body.idToken.trim() : '';
    if (!idToken) return sendJson(res, 400, { ok: false, error: 'missing_token' });
    if (idToken.length > 4096) return sendJson(res, 401, { ok: false, error: 'invalid_token' });

    let fbUser = null;
    try {
      const verify = typeof config.verifyToken === 'function' ? config.verifyToken : verifyFirebaseToken;
      fbUser = await verify(idToken, config.firebaseApiKey);
    } catch (err) {
      console.warn('[cloud] No se pudo verificar el token de Firebase:', err?.message || 'error');
    }
    if (!fbUser || typeof fbUser.localId !== 'string' || fbUser.localId.length < 1 || fbUser.localId.length > 128) {
      return sendJson(res, 401, { ok: false, error: 'invalid_token' });
    }
    const userLimited = userLimiter.check(fbUser.localId);
    if (!userLimited.ok) return sendRateLimited(res, userLimited.retryAfterMs);
    if (pathname === '/check-name') {
      const checkLimited = checkNameLimiter.check(fbUser.localId);
      if (!checkLimited.ok) return sendRateLimited(res, checkLimited.retryAfterMs);
    }

    const email = String(fbUser.email || `google_${fbUser.localId}@chessglobal.local`).trim().toLowerCase();
    const baseUser = {
      uid: fbUser.localId,
      email: fbUser.email || '',
      name: fbUser.displayName || '',
      avatar: fbUser.photoUrl || '',
    };

    // Comprobar si un nombre de usuario está libre (para el lápiz del perfil).
    if (pathname === '/check-name') {
      const wanted = cleanProfileText(body?.name, 16).toLowerCase();
      if (!wanted) return sendJson(res, 400, { ok: false, error: 'invalid_name' });
      try {
        const available = !(await isNameTaken(config, wanted, fbUser.localId));
        return sendJson(res, 200, { ok: true, name: wanted, available });
      } catch (err) {
        if (isMissingTableError(err)) {
          // Sin tabla todavía: no se puede comprobar, se deja guardar en local.
          return sendJson(res, 200, { ok: true, name: wanted, available: true, unchecked: true });
        }
        return sendJson(res, 502, { ok: false, error: 'cloud_unavailable' });
      }
    }

    // Guardar cambios del perfil (nombre, título, descripción, pieza, ropa, stats).
    if (pathname === '/profile') {
      if (!body?.profile || typeof body.profile !== 'object') {
        return sendJson(res, 400, { ok: false, error: 'missing_profile' });
      }
      const clean = sanitizeProfile(body.profile, fbUser.displayName || baseUser.name || 'Jugador');
      // Los seguidores son siempre los reales (filas de chess_follows), nunca los
      // que mande el cliente: así editar el perfil no pisa seguidores de otros.
      try {
        clean.stats.followers = await countFollowers(config, fbUser.localId);
      } catch {
        // Tabla de seguidores aún no creada: se conserva el valor recibido.
      }
      try {
        // Asegura que la cuenta exista también en Supabase Auth (mejor esfuerzo).
        upsertSupabaseUser(config, fbUser).catch(() => {});
        const row = await upsertCloudProfile(config, fbUser.localId, email, clean);
        return sendJson(res, 200, { ok: true, user: baseUser, profile: rowToProfile(row), cloud: { profileSynced: true } });
      } catch (err) {
        if (isUniqueViolation(err)) {
          return sendJson(res, 409, {
            ok: false,
            error: 'name_taken',
            message: 'Ese nombre de usuario ya está en uso.',
          });
        }
        console.warn('[cloud] No se pudo guardar el perfil en Supabase:', err?.message || 'error');
        return sendJson(res, 502, { ok: false, error: 'cloud_unavailable' });
      }
    }

    // Login: crea/actualiza la cuenta de Supabase y guarda o recupera su perfil.
    let cloud = { synced: false, profileSynced: false };
    try {
      const supaUser = await upsertSupabaseUser(config, fbUser);
      cloud = { synced: true, id: supaUser?.id || null, profileSynced: false };
    } catch (err) {
      console.warn('[cloud] Supabase Auth no disponible:', err?.message || 'error');
    }

    let profileOut = null;
    let settingsOut = null;
    try {
      let row = await fetchCloudProfile(config, fbUser.localId);
      if (!row) {
        // Cuenta nueva: se crea con su perfil local (si el usuario ya está cogido,
        // se le añade un número para que el nombre sea único).
        const clean = sanitizeProfile(body?.profile, fbUser.displayName || 'Jugador');
        clean.name = await uniqueNameFor(config, clean.name, fbUser.localId);
        row = await upsertCloudProfile(config, fbUser.localId, email, clean);
      }
      if (row) {
        profileOut = rowToProfile(row);
        // Sincroniza el contador de seguidores con la tabla real de seguidores.
        try {
          const realFollowers = await countFollowers(config, fbUser.localId);
          if (realFollowers !== profileOut.stats.followers) {
            profileOut.stats.followers = realFollowers;
            supabaseRest(config, `chess_profiles?firebase_uid=eq.${enc(fbUser.localId)}`, {
              method: 'PATCH',
              body: { followers: realFollowers },
              prefer: 'return=minimal',
            }).catch(() => {});
          }
        } catch {
          // Tabla de seguidores aún no creada: se usa el valor guardado.
        }
        // Última conexión (para borrar salas abandonadas tras 2 días sin conectarse).
        supabaseRest(config, `chess_profiles?firebase_uid=eq.${enc(fbUser.localId)}`, {
          method: 'PATCH',
          body: { last_seen_at: new Date().toISOString() },
          prefer: 'return=minimal',
        }).catch(() => {});
        settingsOut = {
          multiplayerMode: row.multiplayer_mode === true,
          allowInvites: row.allow_invites !== false,
          roomsEnabled: row.rooms_enabled !== false,
        };
        cloud.profileSynced = true;
      }
    } catch (err) {
      if (isMissingTableError(err)) {
        console.warn('[cloud] Falta la tabla chess_profiles: ejecuta supabase/schema.sql.');
      } else {
        console.warn('[cloud] No se pudo leer/guardar el perfil en Supabase:', err?.message || 'error');
      }
    }

    return sendJson(res, 200, {
      ok: true,
      user: baseUser,
      profile: profileOut,
      settings: settingsOut,
      cloud,
    });
  };
}
