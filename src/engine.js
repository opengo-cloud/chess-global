// Motor local de respaldo. Cada personaje usa su propio nivel (profundidad, tiempo,
// margen de variedad y estilo). Ian es el más fuerte: más profundidad y búsqueda de
// quietud (quiescence) más larga para no caer en errores tácticos de horizonte.
import { Chess } from 'chess.js';

const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const MATE = 100000;

// Tablas posicionales (vista de las blancas; fila 0 = rango 8).
const PST = {
  p: [
      0,   0,   0,   0,   0,   0,   0,   0,
     50,  50,  50,  50,  50,  50,  50,  50,
     10,  10,  20,  30,  30,  20,  10,  10,
      5,   5,  10,  25,  25,  10,   5,   5,
      0,   0,   0,  20,  20,   0,   0,   0,
      5,  -5, -10,   0,   0, -10,  -5,   5,
      5,  10,  10, -20, -20,  10,  10,   5,
      0,   0,   0,   0,   0,   0,   0,   0,
  ],
  n: [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20,   0,   0,   0,   0, -20, -40,
    -30,   0,  10,  15,  15,  10,   0, -30,
    -30,   5,  15,  20,  20,  15,   5, -30,
    -30,   0,  15,  20,  20,  15,   0, -30,
    -30,   5,  10,  15,  15,  10,   5, -30,
    -40, -20,   0,   5,   5,   0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
  ],
  b: [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10,   0,   0,   0,   0,   0,   0, -10,
    -10,   0,   5,  10,  10,   5,   0, -10,
    -10,   5,   5,  10,  10,   5,   5, -10,
    -10,   0,  10,  10,  10,  10,   0, -10,
    -10,  10,  10,  10,  10,  10,  10, -10,
    -10,   5,   0,   0,   0,   0,   5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
  ],
  r: [
      0,   0,   0,   0,   0,   0,   0,   0,
      5,  10,  10,  10,  10,  10,  10,   5,
     -5,   0,   0,   0,   0,   0,   0,  -5,
     -5,   0,   0,   0,   0,   0,   0,  -5,
     -5,   0,   0,   0,   0,   0,   0,  -5,
     -5,   0,   0,   0,   0,   0,   0,  -5,
     -5,   0,   0,   0,   0,   0,   0,  -5,
      0,   0,   0,   5,   5,   0,   0,   0,
  ],
  q: [
    -20, -10, -10,  -5,  -5, -10, -10, -20,
    -10,   0,   0,   0,   0,   0,   0, -10,
    -10,   0,   5,   5,   5,   5,   0, -10,
     -5,   0,   5,   5,   5,   5,   0,  -5,
      0,   0,   5,   5,   5,   5,   0,  -5,
    -10,   5,   5,   5,   5,   5,   0, -10,
    -10,   0,   5,   0,   0,   0,   0, -10,
    -20, -10, -10,  -5,  -5, -10, -10, -20,
  ],
  k: [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
     20,  20,   0,   0,   0,   0,  20,  20,
     20,  30,  10,   0,   0,  10,  30,  20,
  ],
};

function evaluate(game) {
  let score = 0;
  const board = game.board();
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      const cell = board[row][col];
      if (!cell) continue;
      const idx = cell.color === 'w' ? row * 8 + col : (7 - row) * 8 + col;
      const value = VALUE[cell.type] + PST[cell.type][idx];
      score += cell.color === 'w' ? value : -value;
    }
  }
  return score;
}

function sideEval(game) {
  const score = evaluate(game);
  return game.turn() === 'w' ? score : -score;
}

function isTactical(move) {
  return Boolean(move.captured) || Boolean(move.promotion) || /[+#]/.test(move.san || '');
}

function orderMoves(moves) {
  return moves
    .map((move) => {
      let score = 0;
      if (move.captured) score += 10 * VALUE[move.captured] - VALUE[move.piece];
      if (move.promotion) score += VALUE[move.promotion] * 4;
      if (move.isKingsideCastle?.() || move.isQueensideCastle?.()) score += 60;
      if (/[+#]/.test(move.san || '')) score += 45;
      return { move, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((item) => item.move);
}

// Búsqueda de quietud: en el horizonte solo se siguen capturas, promociones y jaques
// (y todas las evasiones si el rey está en jaque) para no regalar material.
function quiesce(game, alpha, beta, ply, ctx) {
  ctx.nodes += 1;
  if ((ctx.nodes & 15) === 0 && Date.now() > ctx.deadline) {
    ctx.aborted = true;
    return 0;
  }
  const inCheck = game.inCheck();
  let best;
  if (!inCheck) {
    best = sideEval(game);
    if (best >= beta) return best;
    if (best > alpha) alpha = best;
    if (ply >= ctx.qLimit) return best;
  } else {
    if (ply >= ctx.qLimit) return sideEval(game);
    best = -Infinity;
  }

  const all = game.moves({ verbose: true });
  const moves = orderMoves(inCheck ? all : all.filter(isTactical));
  if (moves.length === 0) return inCheck ? -MATE + ply : best;

  for (const move of moves) {
    game.move(move);
    const score = -quiesce(game, -beta, -alpha, ply + 1, ctx);
    game.undo();
    if (ctx.aborted) return 0;
    if (score > best) best = score;
    if (best >= beta) return best;
    if (best > alpha) alpha = best;
  }
  return best;
}

function negamax(game, depth, alpha, beta, ply, ctx) {
  ctx.nodes += 1;
  if ((ctx.nodes & 15) === 0 && Date.now() > ctx.deadline) {
    ctx.aborted = true;
    return 0;
  }
  const inCheck = game.inCheck();
  const moves = orderMoves(game.moves({ verbose: true }));
  if (moves.length === 0) return inCheck ? -MATE + ply : 0;
  if (depth <= 0) return quiesce(game, alpha, beta, ply, ctx);

  // Extensión de jaque: si el rey está en jaque se gana un ply (hasta un límite).
  const nextDepth = inCheck && ply < 6 ? depth : depth - 1;
  let best = -Infinity;
  for (const move of moves) {
    game.move(move);
    const score = -negamax(game, nextDepth, -beta, -alpha, ply + 1, ctx);
    game.undo();
    if (ctx.aborted) return 0;
    if (score > best) best = score;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

// Pequeño sesgo de estilo para las jugadas candidatas en la raíz.
function styleBonus(move, style) {
  const check = /[+#]/.test(move.san || '');
  if (style === 'aggressive') return (check ? 38 : 0) + (move.captured ? 26 : 0) + (move.promotion ? 70 : 0);
  if (style === 'tricky') return (check ? 46 : 0) + (move.captured ? 10 : 0);
  if (style === 'positional') return (move.isKingsideCastle?.() || move.isQueensideCastle?.() ? 25 : 0) + (check ? 8 : 0);
  if (style === 'strategic') return (check ? 12 : 0) + (move.isKingsideCastle?.() || move.isQueensideCastle?.() ? 18 : 0);
  return 0;
}

/**
 * Elige una jugada para el bando que tiene el turno.
 * @param {Chess|string} position Instancia de Chess o FEN.
 * @param {number|{depth?:number,budgetMs?:number,margin?:number,style?:string,qLimit?:number}} config
 * @returns {{from: string, to: string, promotion?: string}|null}
 */
export function chooseLocalMove(position, config = {}) {
  const opts = typeof config === 'number' ? { budgetMs: config } : (config || {});
  const maxDepth = Math.max(1, Math.min(4, opts.depth || 3));
  const budgetMs = Math.max(150, opts.budgetMs || 1000);
  const margin = Math.max(0, opts.margin ?? 14);
  const style = opts.style || 'classic';
  const qLimit = Math.max(2, Math.min(8, opts.qLimit ?? (style === 'strategic' ? 8 : 4)));

  const sim = new Chess(typeof position === 'string' ? position : position.fen());
  const rootMoves = orderMoves(sim.moves({ verbose: true }));
  if (rootMoves.length === 0) return null;
  if (rootMoves.length === 1) {
    const only = rootMoves[0];
    return { from: only.from, to: only.to, promotion: only.promotion };
  }

  const ctx = { deadline: Date.now() + budgetMs, nodes: 0, aborted: false, qLimit };
  let best = rootMoves[0];

  for (let depth = 1; depth <= maxDepth; depth += 1) {
    let alpha = -Infinity;
    const scored = [];
    for (const move of rootMoves) {
      sim.move(move);
      let score = -negamax(sim, depth - 1, -Infinity, -alpha, 1, ctx);
      sim.undo();
      if (ctx.aborted) break;
      score += styleBonus(move, style);
      scored.push({ move, score });
      if (score > alpha) alpha = score;
    }
    if (ctx.aborted || scored.length === 0) break;

    scored.sort((a, b) => b.score - a.score);
    // Variedad: entre las jugadas casi óptimas, elegir al azar (los niveles altos casi no varían).
    const wobble = depth === 1 ? Math.max(margin, 20) : margin;
    const top = scored.filter((item) => item.score >= scored[0].score - wobble);
    best = top[Math.floor(Math.random() * top.length)].move;
    if (Math.abs(scored[0].score) > MATE - 1000) break; // jaque mate forzado encontrado
  }

  return { from: best.from, to: best.to, promotion: best.promotion };
}
