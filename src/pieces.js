// Piezas de ajedrez: arte SVG (pieces-art.js) y utilidades para pintarlas.
// El color y el estilo (clásico, neón, contorno…) se controlan con variables CSS
// (--art-fill, --art-line, --art-sw, --art-shadow) que se heredan dentro del SVG.
import { PIECE_ART } from './pieces-art.js';

export const PIECE_TYPES = ['k', 'q', 'r', 'b', 'n', 'p'];

const PIECE_TYPE_BY_ICON = {
  peon: 'p',
  caballo: 'n',
  alfil: 'b',
  torre: 'r',
  dama: 'q',
  rey: 'k',
};

export function pieceTypeFromIcon(iconId) {
  return PIECE_TYPE_BY_ICON[iconId] || 'p';
}

export function pieceArt(type) {
  const body = PIECE_ART[type] || PIECE_ART.p;
  return `<svg class="piece-art" viewBox="0 0 40 40" aria-hidden="true" focusable="false">${body}</svg>`;
}
