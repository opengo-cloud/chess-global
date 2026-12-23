// Persistencia local: personaje elegido y registro básico de partidas de cada personaje.
// Cada personaje guarda sus propios datos (son independientes) y solo lo básico y útil:
// partidas jugadas, victorias del jugador, victorias del personaje y tablas.

import { CHARACTER_IDS, DEFAULT_CHARACTER_ID } from './characters.js';

const PREFIX = 'gambito-nova:v2:';
const KEY_SELECTED = `${PREFIX}selected`;
const KEY_MEMORY = (id) => `${PREFIX}memory:${id}`;

// Claves antiguas que ya no se usan (chats viejos, notas, gustos, etc.): se borran
// para no guardar cosas de más.
function pruneOldKeys() {
  try {
    const keep = (key) => key === KEY_SELECTED || CHARACTER_IDS.some((id) => key === KEY_MEMORY(id));
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith('gambito-nova:') && !keep(key)) localStorage.removeItem(key);
    }
  } catch {
    // Sin almacenamiento disponible.
  }
}
pruneOldKeys();

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const value = JSON.parse(raw);
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Sin almacenamiento disponible: la app sigue funcionando en memoria.
  }
}

// ---------------------------------------------------------------- personaje elegido
export function loadSelectedCharacterId() {
  const id = read(KEY_SELECTED, DEFAULT_CHARACTER_ID);
  return CHARACTER_IDS.includes(id) ? id : DEFAULT_CHARACTER_ID;
}

export function saveSelectedCharacterId(id) {
  if (CHARACTER_IDS.includes(id)) write(KEY_SELECTED, id);
}

// ---------------------------------------------------------------- memoria de cada personaje
function defaultMemory() {
  return {
    games: 0,
    wins: 0, // victorias del jugador
    losses: 0, // victorias del personaje
    draws: 0,
  };
}

// Solo se conservan los cuatro contadores básicos; cualquier otro dato viejo se descarta.
function cleanMemory(stored) {
  const src = stored && typeof stored === 'object' ? stored : {};
  const count = (value) => Math.max(0, Math.floor(Number(value) || 0));
  return {
    games: count(src.games),
    wins: count(src.wins),
    losses: count(src.losses),
    draws: count(src.draws),
  };
}

export function loadMemory(characterId) {
  const stored = read(KEY_MEMORY(characterId), null);
  const mem = cleanMemory(stored);
  if (stored && typeof stored === 'object' && JSON.stringify(stored) !== JSON.stringify(mem)) {
    // Había campos de más (de versiones anteriores): se guarda solo lo básico.
    write(KEY_MEMORY(characterId), mem);
  }
  return mem;
}

export function saveMemory(characterId, memory) {
  write(KEY_MEMORY(characterId), cleanMemory(memory));
}

// Devuelve el estado previo (para saludar con «otra vez por aquí») y anota una partida nueva.
export function beginGameMemory(characterId) {
  const mem = loadMemory(characterId);
  const previous = { ...mem };
  mem.games += 1;
  saveMemory(characterId, mem);
  return previous;
}

export function finishGameMemory(characterId, outcome) {
  const mem = loadMemory(characterId);
  if (outcome === 'playerWin') mem.wins += 1;
  else if (outcome === 'opponentWin') mem.losses += 1;
  else mem.draws += 1;
  saveMemory(characterId, mem);
  return mem;
}

// Versión compacta para enviarla al servidor (prompts de la IA): solo el balance básico.
export function toPublicMemory(mem) {
  const clean = cleanMemory(mem);
  return { stats: clean };
}
