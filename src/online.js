// Cliente del multijugador (seguidores/amistad, perfiles públicos, emparejamiento,
// partidas online y salas). Todas las peticiones van al servidor de Vite
// (/api/online), que verifica el idToken de Firebase y habla con Supabase usando
// la secret key, que nunca llega al navegador.

let currentUser = null;
let cachedToken = ''; // último idToken conocido (para los avisos al cerrar la pestaña)
let settings = { multiplayerMode: false, allowInvites: true, roomsEnabled: true };

export function setOnlineUser(user) {
  currentUser = user || null;
  cachedToken = '';
  if (!currentUser) {
    settings = { multiplayerMode: false, allowInvites: true, roomsEnabled: true };
    return;
  }
  // Se guarda el token en cuanto se pueda para poder usarlo en sendBeacon.
  try {
    Promise.resolve(user.getIdToken && user.getIdToken())
      .then((token) => {
        if (currentUser === user && token) cachedToken = token;
      })
      .catch(() => {});
  } catch {
    // sin token
  }
}

export function isOnlineSignedIn() {
  return Boolean(currentUser);
}

export function getOnlineSettings() {
  return { ...settings };
}

// Aplica ajustes MultiJugador que vienen del servidor (login) o de un cambio local.
export function applyOnlineSettings(raw) {
  if (!raw || typeof raw !== 'object') return getOnlineSettings();
  if (typeof raw.multiplayerMode === 'boolean') settings.multiplayerMode = raw.multiplayerMode;
  if (typeof raw.allowInvites === 'boolean') settings.allowInvites = raw.allowInvites;
  if (typeof raw.roomsEnabled === 'boolean') settings.roomsEnabled = raw.roomsEnabled;
  return getOnlineSettings();
}

// Tiempo máximo de espera de una petición online. En móvil una conexión puede
// quedarse colgada sin responder; sin este límite el sondeo de la partida se
// bloqueaba para siempre y no se veían las jugadas del rival.
const REQUEST_TIMEOUT_MS = 10000;

export async function onlineRequest(path, payload = {}) {
  const user = currentUser;
  if (!user) return { ok: false, error: 'no_auth' };
  let idToken = '';
  try {
    idToken = await user.getIdToken();
    if (idToken) cachedToken = idToken;
  } catch {
    return { ok: false, error: 'no_auth' };
  }
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
  let res;
  try {
    res = await fetch(`/api/online${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, idToken }),
      cache: 'no-store',
      signal: controller ? controller.signal : undefined,
    });
  } catch {
    return { ok: false, error: 'network' };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || !data?.ok) {
    return {
      ok: false,
      status: res.status,
      error: data?.error || 'server_error',
      message: data?.message || '',
    };
  }
  return data;
}

// Mensaje en español para los errores más habituales del servidor.
export function onlineErrorMessage(res, fallback = 'No se pudo conectar con el servidor. Inténtalo de nuevo.') {
  if (!res) return fallback;
  if (res.message) return res.message;
  switch (res.error) {
    case 'network':
      return 'No hay conexión con el servidor. Revisa tu internet e inténtalo otra vez.';
    case 'db_not_ready':
      return 'El multijugador aún no está activado. Falta ejecutar el SQL en Supabase.';
    case 'no_auth':
      return 'Inicia sesión con Google para usar el multijugador.';
    case 'not_found':
      return 'No se encontró ese perfil.';
    case 'not_friends':
      return 'Solo puedes invitar a personas con las que tengas Amistad.';
    case 'invites_disabled':
      return 'Este usuario no acepta invitaciones.';
    default:
      return fallback;
  }
}

// ---------------------------------------------------------------- ajustes MultiJugador
export async function fetchOnlineSettings() {
  return onlineRequest('/settings', {});
}

export async function saveOnlineSettings(patch) {
  applyOnlineSettings(patch);
  const res = await onlineRequest('/settings', { settings: patch });
  if (res?.ok && res.settings) applyOnlineSettings(res.settings);
  return res;
}

// ---------------------------------------------------------------- perfiles / social
export async function searchProfiles(query = '') {
  return onlineRequest('/profiles/search', { q: query });
}

export async function viewProfile({ username = '', uid = '' } = {}) {
  return onlineRequest('/profiles/view', { username, uid });
}

export async function setFollow(targetUid, follow) {
  return onlineRequest('/follow', { targetUid, follow: Boolean(follow) });
}

export async function fetchSocial() {
  return onlineRequest('/friends', {});
}

// ---------------------------------------------------------------- emparejamiento
export async function startMatch() {
  return onlineRequest('/match/start', {});
}

export async function pollMatch() {
  return onlineRequest('/match/status', {});
}

export async function cancelMatch() {
  return onlineRequest('/match/cancel', {});
}

// ---------------------------------------------------------------- partida online
export async function fetchActiveGame() {
  return onlineRequest('/game/active', {});
}

export async function fetchGameState(gameId) {
  return onlineRequest('/game/state', { gameId });
}

// Abandona una partida en curso (recarga, cierre de pestaña…). La partida se cancela.
export async function leaveGame(gameId) {
  return onlineRequest('/game/leave', { gameId });
}

export async function sendGameMove(gameId, move) {
  return onlineRequest('/game/move', {
    gameId,
    from: move.from,
    to: move.to,
    promotion: move.promotion,
  });
}

// Aviso inmediato al servidor al cerrar/recargar la página (sendBeacon o fetch
// keepalive, que siguen funcionando aunque la página se esté descargando).
function sendLeaveBeacon(path, payload) {
  if (!currentUser || !cachedToken) return false;
  const body = JSON.stringify({ ...payload, idToken: cachedToken });
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'application/json' });
      if (navigator.sendBeacon(path, blob)) return true;
    }
  } catch {
    // se intenta con fetch keepalive
  }
  try {
    fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export function sendGameLeaveBeacon(gameId) {
  if (!gameId) return false;
  return sendLeaveBeacon('/api/online/game/leave', { gameId });
}

export function sendRoomLeaveBeacon(roomId) {
  if (!roomId) return false;
  return sendLeaveBeacon('/api/online/rooms/leave', { roomId });
}

// ---------------------------------------------------------------- salas e invitaciones
export async function inviteToRoom(targetUid) {
  return onlineRequest('/rooms/invite', { targetUid });
}

export async function fetchPendingRooms() {
  return onlineRequest('/rooms/pending', {});
}

// Mi sala activa (para recuperarla al recargar o volver a abrir la app).
export async function fetchMyRoom() {
  return onlineRequest('/rooms/mine', {});
}

export async function acceptRoom(roomId) {
  return onlineRequest('/rooms/accept', { roomId });
}

export async function declineRoom(roomId) {
  return onlineRequest('/rooms/decline', { roomId });
}

export async function fetchRoomState(roomId) {
  return onlineRequest('/rooms/state', { roomId });
}

export async function markRoomReady(roomId) {
  return onlineRequest('/rooms/ready', { roomId });
}

export async function cancelRoom(roomId) {
  return onlineRequest('/rooms/cancel', { roomId });
}

// ---------------------------------------------------------------- notificaciones / buzón
export async function fetchNotifications() {
  return onlineRequest('/notifications/list', {});
}

export async function markNotificationsRead(all = true, id = '') {
  return onlineRequest('/notifications/read', all || !id ? { all: true } : { id });
}

export async function clearNotifications() {
  return onlineRequest('/notifications/clear', {});
}
