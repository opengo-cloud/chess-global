// Perfiles locales: cada perfil guarda su nombre, la pieza que usa como foto y su
// propia ropa (estilo y color de piezas y tablero). La foto del perfil se ve con la
// ropa del perfil: así se decora el usuario en «Ropa». El juego en línea llegará
// más adelante; por ahora los perfiles se guardan en este navegador.
const KEY_PROFILES = 'gamebit:perfiles';
const KEY_ACTIVE = 'gamebit:perfil-activo';
const KEY_OLD_LOOK = 'gamebit:ropa'; // ropa guardada por versiones anteriores
const KEY_OWNER = 'gamebit:cuenta-uid'; // cuenta de Google dueña del perfil local

export const AVATAR_ICONS = [
  { id: 'peon', name: 'Peón', glyph: '♟' },
  { id: 'caballo', name: 'Caballo', glyph: '♞' },
  { id: 'alfil', name: 'Alfil', glyph: '♝' },
  { id: 'torre', name: 'Torre', glyph: '♜' },
  { id: 'dama', name: 'Dama', glyph: '♛' },
  { id: 'rey', name: 'Rey', glyph: '♚' },
];

export const DEFAULT_LOOK = {
  piezasEstilo: 'clasico',
  piezas: 'clasicas',
  tableroEstilo: 'liso',
  tablero: 'clasico',
};

function cleanLook(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const str = (value, fallback) => (typeof value === 'string' && value ? value : fallback);
  return {
    piezasEstilo: str(src.piezasEstilo, DEFAULT_LOOK.piezasEstilo),
    piezas: str(src.piezas, DEFAULT_LOOK.piezas),
    tableroEstilo: str(src.tableroEstilo, DEFAULT_LOOK.tableroEstilo),
    tablero: str(src.tablero, DEFAULT_LOOK.tablero),
  };
}

export function applyLook(look) {
  const clean = cleanLook(look);
  const root = document.documentElement;
  root.dataset.piezasEstilo = clean.piezasEstilo;
  root.dataset.piezas = clean.piezas;
  root.dataset.tableroEstilo = clean.tableroEstilo;
  root.dataset.tablero = clean.tablero;
}

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) ?? fallback) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Sin almacenamiento disponible: los perfiles siguen funcionando en esta sesión.
  }
}

export function avatarGlyph(iconId) {
  return (AVATAR_ICONS.find((icon) => icon.id === iconId) || AVATAR_ICONS[0]).glyph;
}

function cleanText(value, max) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function cleanStats(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const count = (value) => Math.max(0, Math.floor(Number(value) || 0));
  return {
    followers: count(src.followers),
    played: count(src.played),
    wins: count(src.wins),
    losses: count(src.losses),
    draws: count(src.draws),
  };
}

// Semilla de estadísticas: suma las partidas guardadas de versiones anteriores
// (la memoria de cada rival) para que el perfil no empiece en cero si ya jugaste.
function statsSeed() {
  const seed = cleanStats(null);
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith('gambito-nova:v2:memory:')) continue;
      let mem = null;
      try {
        mem = JSON.parse(localStorage.getItem(key));
      } catch {
        mem = null;
      }
      if (!mem || typeof mem !== 'object') continue;
      const wins = Math.max(0, Math.floor(Number(mem.wins) || 0));
      const losses = Math.max(0, Math.floor(Number(mem.losses) || 0));
      const draws = Math.max(0, Math.floor(Number(mem.draws) || 0));
      seed.wins += wins;
      seed.losses += losses;
      seed.draws += draws;
      seed.played += wins + losses + draws;
    }
  } catch {
    // sin almacenamiento
  }
  return seed;
}

function cleanProfile(raw, index, fallbackStats = null) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const icon = AVATAR_ICONS.some((i) => i.id === src.icon) ? src.icon : 'peon';
  // El nombre de usuario siempre en minúsculas, aunque se escriba con mayúsculas.
  const name = (cleanText(src.name, 16) || `jugador ${index + 1}`).toLowerCase();
  return {
    id: typeof src.id === 'string' && src.id ? src.id : `p${index}-${Date.now().toString(36)}`,
    name,
    title: cleanText(src.title, 24),
    desc: cleanText(src.desc, 120),
    icon,
    owner: src.owner === true,
    look: cleanLook(src.look),
    stats: src.stats && typeof src.stats === 'object' ? cleanStats(src.stats) : cleanStats(fallbackStats),
  };
}

let profiles = null;
let activeId = null;

function load() {
  if (profiles) return;
  const stored = read(KEY_PROFILES, null);
  if (Array.isArray(stored) && stored.length > 0) {
    // Perfiles ya guardados: si alguno no tenía estadísticas, se siembran con lo jugado.
    const seed = statsSeed();
    profiles = stored.map((raw, index) => cleanProfile(raw, index, index === 0 ? seed : null));
  } else {
    // Migración: si existía la ropa de antes, pasa a ser la del perfil «Tú».
    const oldLook = read(KEY_OLD_LOOK, null);
    profiles = [cleanProfile({
      id: 'yo',
      name: 'tú',
      icon: 'peon',
      owner: true,
      look: oldLook || DEFAULT_LOOK,
    }, 0, statsSeed())];
    try {
      localStorage.removeItem(KEY_OLD_LOOK);
    } catch {
      // nada
    }
  }
  write(KEY_PROFILES, profiles);
  const savedActive = read(KEY_ACTIVE, null);
  activeId = profiles.some((p) => p.id === savedActive) ? savedActive : profiles[0].id;
}

export function getProfiles() {
  load();
  return profiles;
}

export function getActiveProfile() {
  load();
  return profiles.find((p) => p.id === activeId) || profiles[0];
}

export function getActiveLook() {
  return getActiveProfile().look;
}

export function setActiveProfile(id) {
  load();
  if (!profiles.some((p) => p.id === id)) return null;
  activeId = id;
  write(KEY_ACTIVE, id);
  const active = getActiveProfile();
  applyLook(active.look);
  return active;
}

// Guarda la ropa del perfil activo (la ropa es de cada perfil).
export function setActiveLook(look) {
  load();
  const active = getActiveProfile();
  active.look = cleanLook(look);
  applyLook(active.look);
  write(KEY_PROFILES, profiles);
  return active.look;
}

// Estadísticas del perfil activo: seguidores, partidas jugadas, ganadas, perdidas y tablas.
export function getActiveStats() {
  return { ...getActiveProfile().stats };
}

// Anota una partida terminada en el perfil activo. Los seguidores ya no se tocan
// aquí: son reales y se cuentan en el servidor (chess_follows).
export function recordProfileGame(outcome) {
  load();
  const stats = getActiveProfile().stats;
  stats.played += 1;
  if (outcome === 'playerWin') {
    stats.wins += 1;
  } else if (outcome === 'opponentWin') {
    stats.losses += 1;
  } else {
    stats.draws += 1;
  }
  write(KEY_PROFILES, profiles);
  return { ...stats };
}

// Fija los seguidores reales que llegan del servidor (sin pasar por la nube).
export function setActiveFollowers(count) {
  load();
  const n = Math.min(100000000, Math.max(0, Math.floor(Number(count) || 0)));
  const stats = getActiveProfile().stats;
  if (stats.followers === n) return false;
  stats.followers = n;
  write(KEY_PROFILES, profiles);
  return true;
}

// Solo el dueño de un perfil puede editarlo: usuario, título, descripción y pieza.
export function updateProfile(id, patch = {}) {
  load();
  const profile = profiles.find((p) => p.id === id);
  if (!profile || !profile.owner) return null;
  if (typeof patch.name === 'string' && patch.name.trim()) profile.name = cleanText(patch.name, 16).toLowerCase();
  if (typeof patch.title === 'string') profile.title = cleanText(patch.title, 24);
  if (typeof patch.desc === 'string') profile.desc = cleanText(patch.desc, 120);
  if (patch.icon && AVATAR_ICONS.some((i) => i.id === patch.icon)) profile.icon = patch.icon;
  write(KEY_PROFILES, profiles);
  return profile;
}

export function createProfile({ name, title, desc, icon } = {}) {
  load();
  const index = profiles.length;
  const profile = cleanProfile({
    id: `p${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`,
    name: name || `Jugador ${index + 1}`,
    title: title || '',
    desc: desc || '',
    icon: icon || 'peon',
    owner: true,
    look: DEFAULT_LOOK,
  }, index);
  profiles.push(profile);
  write(KEY_PROFILES, profiles);
  return profile;
}

// Cuenta de Google dueña del perfil guardado en este navegador. Sirve para no
// mezclar perfiles cuando se cambia de cuenta.
export function getProfileOwnerUid() {
  try {
    return localStorage.getItem(KEY_OWNER) || '';
  } catch {
    return '';
  }
}

export function setProfileOwnerUid(uid) {
  try {
    if (uid) localStorage.setItem(KEY_OWNER, String(uid));
    else localStorage.removeItem(KEY_OWNER);
  } catch {
    // sin almacenamiento
  }
}

// Perfil limpio para una cuenta nueva (no hereda nada de otra cuenta): nombre
// tomado del nombre de Google (en minúsculas) o «tú», sin título/descripción,
// pieza peón, ropa clásica y estadísticas a cero.
export function resetActiveProfileForAccount(googleName = '') {
  load();
  const p = getActiveProfile();
  if (!p) return null;
  const first = typeof googleName === 'string' ? googleName.trim().split(/\s+/)[0] || '' : '';
  p.name = cleanText(first, 16).toLowerCase() || 'tú';
  p.title = '';
  p.desc = '';
  p.icon = 'peon';
  p.look = { ...DEFAULT_LOOK };
  p.stats = cleanStats(null);
  write(KEY_PROFILES, profiles);
  applyLook(p.look);
  return p;
}

// Datos del perfil activo listos para guardarlos en la nube (Supabase).
export function exportActiveProfile() {
  const p = getActiveProfile();
  return {
    name: p.name,
    title: p.title,
    desc: p.desc,
    icon: p.icon,
    look: { ...p.look },
    stats: { ...p.stats },
  };
}

// Aplica el perfil que viene de la nube al perfil activo (al iniciar sesión en otro
// dispositivo o al recuperar la cuenta). Devuelve el perfil actualizado.
export function applyCloudProfile(data) {
  load();
  const p = getActiveProfile();
  if (!p || !data || typeof data !== 'object') return null;
  if (typeof data.name === 'string' && data.name.trim()) p.name = cleanText(data.name, 16).toLowerCase();
  if (typeof data.title === 'string') p.title = cleanText(data.title, 24);
  if (typeof data.desc === 'string') p.desc = cleanText(data.desc, 120);
  if (AVATAR_ICONS.some((i) => i.id === data.icon)) p.icon = data.icon;
  if (data.look && typeof data.look === 'object') p.look = cleanLook(data.look);
  if (data.stats && typeof data.stats === 'object') p.stats = cleanStats(data.stats);
  write(KEY_PROFILES, profiles);
  applyLook(p.look);
  return p;
}

// Aplica el aspecto del perfil activo en cuanto se carga el módulo (antes de pintar).
load();
applyLook(getActiveProfile().look);
