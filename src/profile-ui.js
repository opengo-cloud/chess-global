// Piezas compartidas de la interfaz de perfiles: avatar (pieza + ropa del perfil),
// escape de HTML, tablero de ejemplo y descripción de la ropa. Se usan en el perfil
// propio, en los perfiles públicos (buscador / router) y en las salas.
import { DEFAULT_LOOK } from './profiles.js';
import { pieceArt, pieceTypeFromIcon } from './pieces.js';
import { BOARD_SKINS, BOARD_STYLES, PIECE_SKINS, PIECE_STYLES } from './wardrobe.js';

export function escHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function cleanLookIds(look) {
  const src = look && typeof look === 'object' ? look : {};
  const pick = (value, list, fallback) => {
    const found = list.find((item) => item.id === value);
    return found ? found.id : fallback;
  };
  return {
    piezasEstilo: pick(src.piezasEstilo, PIECE_STYLES, DEFAULT_LOOK.piezasEstilo),
    piezas: pick(src.piezas, PIECE_SKINS, DEFAULT_LOOK.piezas),
    tableroEstilo: pick(src.tableroEstilo, BOARD_STYLES, DEFAULT_LOOK.tableroEstilo),
    tablero: pick(src.tablero, BOARD_SKINS, DEFAULT_LOOK.tablero),
  };
}

// Pinta la foto de perfil: la pieza elegida con la ropa del perfil (estilo/color de
// piezas) sobre una casilla de su tablero decorado (color y trama).
export function paintAvatar(el, profile, look = profile?.look) {
  if (!el || !profile) return;
  const style = cleanLookIds(look || profile.look);
  el.dataset.piezasEstilo = style.piezasEstilo;
  el.dataset.piezas = style.piezas;
  el.dataset.tableroEstilo = style.tableroEstilo;
  el.dataset.tablero = style.tablero;
  el.innerHTML = `<span class="piece w" aria-hidden="true">${pieceArt(pieceTypeFromIcon(profile.icon))}</span>`;
}

// Devuelve el HTML de un avatar de perfil ya pintado (para listas y barras).
export function avatarHtml(profile, sizeClass = 'is-sm', extraClass = '') {
  const style = cleanLookIds(profile?.look);
  const piece = pieceArt(pieceTypeFromIcon(profile?.icon));
  const cls = ['perfil-avatar', sizeClass, extraClass].filter(Boolean).join(' ');
  return `<span class="${cls}" data-piezas-estilo="${style.piezasEstilo}" data-piezas="${style.piezas}" data-tablero-estilo="${style.tableroEstilo}" data-tablero="${style.tablero}" aria-hidden="true"><span class="piece w">${piece}</span></span>`;
}

// Tablero de ejemplo para la vista de Perfil: posición inicial completa, pintada
// con las mismas clases .sq/.piece que la partida (así se ve tal cual jugaría).
const START_ROWS = [
  'rnbqkbnr',
  'pppppppp',
  '........',
  '........',
  '........',
  '........',
  'PPPPPPPP',
  'RNBQKBNR',
];

export function buildProfileBoardHtml() {
  let html = '';
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      const code = START_ROWS[row][col];
      const light = (row + col) % 2 === 0;
      let piece = '';
      if (code !== '.') {
        const white = code === code.toUpperCase();
        piece = `<span class="piece ${white ? 'w' : 'b'}">${pieceArt(code.toLowerCase())}</span>`;
      }
      html += `<div class="sq ${light ? 'light' : 'dark'}" aria-hidden="true">${piece}</div>`;
    }
  }
  return html;
}

// Texto que resume la ropa de un perfil.
export function describeLook(look) {
  const l = cleanLookIds(look);
  const boardStyle = (BOARD_STYLES.find((x) => x.id === l.tableroEstilo) || {}).name || 'Liso';
  const boardSkin = (BOARD_SKINS.find((x) => x.id === l.tablero) || {}).name || 'Clásico';
  const pieceStyle = (PIECE_STYLES.find((x) => x.id === l.piezasEstilo) || {}).name || 'Clásico';
  const pieceSkin = (PIECE_SKINS.find((x) => x.id === l.piezas) || {}).name || 'Clásicas';
  return `Tablero ${boardStyle} · ${boardSkin} — Tus piezas: ${pieceStyle} · ${pieceSkin}`;
}

// Aplica la ropa de un perfil a un tablero de ejemplo (para perfiles públicos).
export function applyLookToElement(el, look) {
  if (!el) return;
  const style = cleanLookIds(look);
  el.dataset.piezasEstilo = style.piezasEstilo;
  el.dataset.piezas = style.piezas;
  el.dataset.tableroEstilo = style.tableroEstilo;
  el.dataset.tablero = style.tablero;
}

// Ficha de estadísticas (Seguidores / Partidas / Ganadas / Perdidas / Tablas).
export function statsHtml(stats) {
  const s = stats && typeof stats === 'object' ? stats : {};
  const num = (v) => Math.max(0, Math.floor(Number(v) || 0));
  return `
    <div class="perfil-stats" role="list" aria-label="Estadísticas del perfil">
      <div class="perfil-stat is-followers" role="listitem">
        <span class="perfil-stat-value">${num(s.followers)}</span>
        <span class="perfil-stat-label">Seguidores</span>
      </div>
      <div class="perfil-stat" role="listitem" title="Partidas jugadas">
        <span class="perfil-stat-value">${num(s.played)}</span>
        <span class="perfil-stat-label">Partidas</span>
      </div>
      <div class="perfil-stat is-wins" role="listitem">
        <span class="perfil-stat-value">${num(s.wins)}</span>
        <span class="perfil-stat-label">Ganadas</span>
      </div>
      <div class="perfil-stat is-losses" role="listitem">
        <span class="perfil-stat-value">${num(s.losses)}</span>
        <span class="perfil-stat-label">Perdidas</span>
      </div>
      <div class="perfil-stat" role="listitem">
        <span class="perfil-stat-value">${num(s.draws)}</span>
        <span class="perfil-stat-label">Tablas</span>
      </div>
    </div>`;
}
