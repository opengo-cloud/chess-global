// Ropa: estilos y colores de las piezas y del tablero. La ropa es de cada perfil
// (se guarda con profiles.js) y se aplica con atributos CSS sobre <html>
// (data-piezas, data-tablero, data-piezas-estilo, data-tablero-estilo).
import { getActiveLook, setActiveLook } from './profiles.js';
import { pieceArt } from './pieces.js';

export const PIECE_STYLES = [
  { id: 'clasico', name: 'Clásico', glyph: '♞' },
  { id: 'contorno', name: 'Contorno', glyph: '♞' },
  { id: 'neon', name: 'Neón', glyph: '♞' },
  { id: 'comic', name: 'Cómic', glyph: '♞' },
  { id: 'sombra', name: 'Sombra', glyph: '♞' },
  { id: 'aura', name: 'Aura', glyph: '♞' },
  { id: 'invertido', name: 'Invertido', glyph: '♞' },
  { id: 'relieve', name: 'Relieve', glyph: '♞' },
];

export const PIECE_SKINS = [
  { id: 'clasicas', name: 'Clásicas', glyph: '♞' },
  { id: 'ambar', name: 'Ámbar', glyph: '♞' },
  { id: 'bosque', name: 'Bosque', glyph: '♞' },
  { id: 'carmesi', name: 'Carmesí', glyph: '♞' },
  { id: 'oceano', name: 'Océano', glyph: '♞' },
  { id: 'violeta', name: 'Violeta', glyph: '♞' },
  { id: 'rosa', name: 'Rosa', glyph: '♞' },
  { id: 'dorado', name: 'Dorado', glyph: '♞' },
];

export const BOARD_STYLES = [
  { id: 'liso', name: 'Liso' },
  { id: 'madera', name: 'Madera' },
  { id: 'trama', name: 'Trama' },
  { id: 'puntos', name: 'Puntos' },
  { id: 'rayas', name: 'Rayas' },
  { id: 'cuadros', name: 'Cuadros' },
  { id: 'rombo', name: 'Rombo' },
  { id: 'marco', name: 'Marco' },
];

export const BOARD_SKINS = [
  { id: 'clasico', name: 'Clásico' },
  { id: 'noche', name: 'Noche' },
  { id: 'bosque', name: 'Bosque' },
  { id: 'piedra', name: 'Piedra' },
  { id: 'oceano', name: 'Océano' },
  { id: 'desierto', name: 'Desierto' },
  { id: 'berenjena', name: 'Berenjena' },
  { id: 'teja', name: 'Teja' },
];

const BOARD_MINI = `
  <span class="ropa-board-pv">
    <i class="l"></i><i class="d"></i><i class="l"></i><i class="d"></i>
    <i class="d"></i><i class="l"></i><i class="d"></i><i class="l"></i>
  </span>`;

// Ejemplo en vivo (2x2 = solo 4 cuadros): 2 piezas del rival (siempre clásicas,
// arriba) y 2 tuyas (con el estilo y color elegidos, abajo), una por cuadro.
const PREVIEW_ROWS = [
  ['b:n', 'b:p'],
  ['w:q', 'w:n'],
];

function buildPreviewHtml() {
  let html = '';
  for (let row = 0; row < PREVIEW_ROWS.length; row += 1) {
    for (let col = 0; col < PREVIEW_ROWS[row].length; col += 1) {
      const item = PREVIEW_ROWS[row][col];
      const shade = (row + col) % 2 === 0 ? 'light' : 'dark';
      const piece = item
        ? `<span class="piece ${item.slice(0, 1)}">${pieceArt(item.slice(2))}</span>`
        : '';
      html += `<div class="sq ${shade}">${piece}</div>`;
    }
  }
  return html;
}

export function createWardrobe({ pieceStylesEl, piecesEl, boardStylesEl, boardsEl, previewEl, onChange } = {}) {
  if (!pieceStylesEl || !piecesEl || !boardStylesEl || !boardsEl) return { show() {} };

  let look = getActiveLook(); // ropa del perfil activo
  const groups = [
    { el: pieceStylesEl, attr: 'piezasEstilo', key: 'piezasEstilo', items: PIECE_STYLES },
    { el: piecesEl, attr: 'piezas', key: 'piezas', items: PIECE_SKINS },
    { el: boardStylesEl, attr: 'tableroEstilo', key: 'tableroEstilo', items: BOARD_STYLES },
    { el: boardsEl, attr: 'tablero', key: 'tablero', items: BOARD_SKINS },
  ];

  // Ejemplo en vivo (usa las mismas clases .sq/.piece que la partida, así refleja
  // al instante el estilo y color elegidos).
  function updatePreviewSize() {
    if (!previewEl) return;
    const size = previewEl.clientWidth / PREVIEW_ROWS[0].length;
    if (size > 0) previewEl.style.setProperty('--sq', `${size}px`);
  }

  if (previewEl) {
    previewEl.innerHTML = buildPreviewHtml();
    if ('ResizeObserver' in window) {
      new ResizeObserver(updatePreviewSize).observe(previewEl);
    } else {
      window.addEventListener('resize', updatePreviewSize);
    }
  }

  // Tarjetas de estilo de piezas (solo tus piezas; muestra el estilo con color clásico).
  pieceStylesEl.innerHTML = PIECE_STYLES.map((style) => `
    <button type="button" class="ropa-card" role="radio" data-piezas-estilo="${style.id}" aria-checked="false">
      <span class="ropa-check" aria-hidden="true">✓</span>
      <span class="ropa-preview" aria-hidden="true">
        <span class="ropa-pv is-white">${pieceArt('n')}</span>
      </span>
      <span class="ropa-card-name">${style.name}</span>
    </button>`).join('');

  // Tarjetas de color de piezas (solo tus piezas).
  piecesEl.innerHTML = PIECE_SKINS.map((skin) => `
    <button type="button" class="ropa-card" role="radio" data-piezas="${skin.id}" aria-checked="false">
      <span class="ropa-check" aria-hidden="true">✓</span>
      <span class="ropa-preview" aria-hidden="true">
        <span class="ropa-pv is-white">${pieceArt('n')}</span>
      </span>
      <span class="ropa-card-name">${skin.name}</span>
    </button>`).join('');

  // Tarjetas de estilo de tablero (muestran la trama con los colores clásicos).
  boardStylesEl.innerHTML = BOARD_STYLES.map((style) => `
    <button type="button" class="ropa-card" role="radio" data-tablero-estilo="${style.id}" aria-checked="false">
      <span class="ropa-check" aria-hidden="true">✓</span>
      <span class="ropa-preview" aria-hidden="true">${BOARD_MINI.replace('class="ropa-board-pv"', `class="ropa-board-pv is-${style.id}"`)}</span>
      <span class="ropa-card-name">${style.name}</span>
    </button>`).join('');

  // Tarjetas de color de tablero.
  boardsEl.innerHTML = BOARD_SKINS.map((skin) => `
    <button type="button" class="ropa-card" role="radio" data-tablero="${skin.id}" aria-checked="false">
      <span class="ropa-check" aria-hidden="true">✓</span>
      <span class="ropa-preview" aria-hidden="true">${BOARD_MINI}</span>
      <span class="ropa-card-name">${skin.name}</span>
    </button>`).join('');

  function renderChecks() {
    for (const group of groups) {
      for (const btn of group.el.querySelectorAll(`[data-${group.attr.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}]`)) {
        const attrName = btn.dataset[group.attr];
        const active = attrName === look[group.key];
        btn.classList.toggle('is-selected', active);
        btn.setAttribute('aria-checked', String(active));
      }
    }
  }

  function select(group, id) {
    if (!group.items.some((item) => item.id === id)) return;
    look[group.key] = id;
    look = setActiveLook(look); // guarda la ropa en el perfil activo y la aplica
    renderChecks();
    if (typeof onChange === 'function') onChange(look);
  }

  for (const group of groups) {
    group.el.addEventListener('click', (event) => {
      const btn = event.target.closest ? event.target.closest('.ropa-card') : null;
      if (btn) select(group, btn.dataset[group.attr]);
    });
  }

  renderChecks();

  return {
    show() {
      look = getActiveLook(); // por si se cambió de perfil
      renderChecks();
      updatePreviewSize();
    },
  };
}
