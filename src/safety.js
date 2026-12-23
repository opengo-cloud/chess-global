// Evalúa el riesgo de las casillas de destino mientras se arrastra una pieza.
// - 'caution' (rojo): hay peligro o es probable que lo haya (el rival puede
//   capturar ganando material o forzando un cambio).
// - 'safe'    (blanco): el rival no saca provecho de capturar ahí.
import { Chess } from 'chess.js';

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export const RISK_LABEL = { safe: 'seguro', caution: 'en peligro' };

// Ganancia material (>= 0) para el bando que mueve si inicia una secuencia de
// capturas sobre `square` (evaluación estática tipo SEE). Solo prueba las piezas
// que atacan esa casilla y usa mover/deshacer sobre la misma posición (sin crear
// instancias nuevas ni generar todas las jugadas en cada nodo).
function captureGain(pos, square) {
  let best = 0;
  for (const from of pos.attackers(square)) {
    let cap;
    try {
      cap = pos.move({ from, to: square, promotion: 'q' });
    } catch {
      continue; // esa captura no es legal (pieza clavada, rey expuesto, etc.)
    }
    const gain = VALUE[cap.captured] - captureGain(pos, square);
    pos.undo();
    if (gain > best) best = gain;
  }
  return best;
}

// Caché por posición: mientras no cambie el tablero, volver a coger una pieza
// reutiliza los riesgos ya calculados.
const riskCache = new Map(); // FEN -> Map(jugada -> riesgo)

export function moveRisk(baseFen, move) {
  let byMove = riskCache.get(baseFen);
  if (!byMove) {
    byMove = new Map();
    riskCache.set(baseFen, byMove);
    if (riskCache.size > 24) riskCache.delete(riskCache.keys().next().value);
  }
  const key = `${move.from}${move.to}${move.promotion || ''}`;
  const cached = byMove.get(key);
  if (cached) return cached;

  const sim = new Chess(baseFen);
  let played;
  try {
    played = sim.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
  } catch {
    return 'safe';
  }
  const capturedValue = played.captured ? VALUE[played.captured] : 0;

  // Ganancia del rival si captura en el destino (la mejor para él; puede ser negativa).
  let bestForced = null;
  for (const from of sim.attackers(move.to)) {
    let cap;
    try {
      cap = sim.move({ from, to: move.to, promotion: 'q' });
    } catch {
      continue;
    }
    const gain = VALUE[cap.captured] - captureGain(sim, move.to);
    sim.undo();
    if (bestForced === null || gain > bestForced) bestForced = gain;
  }

  let risk = 'safe';
  if (bestForced !== null) {
    const netForUs = capturedValue - bestForced;
    // Rojo si perdemos material con la captura o si el rival puede cambiarlo todo.
    if (netForUs < 0 || bestForced >= 0) risk = 'caution';
  }
  byMove.set(key, risk);
  return risk;
}
