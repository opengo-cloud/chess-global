// Partida de ajedrez de fondo para los menús: dos IAs juegan solas (blancas vs
// negras) en un tablero decorativo detrás de la interfaz. Reutiliza las clases y
// animaciones de la partida real (saltos, capturas, puntos de destino, último
// movimiento, jaque…). Solo se mueve mientras estás en un menú: al entrar a una
// partida se pausa y se oculta para no gastar CPU.
import { Chess } from 'chess.js';
import { pieceArt } from './pieces.js';
import { moveRisk } from './safety.js';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const STYLES = ['classic', 'positional', 'aggressive', 'tricky', 'strategic'];
const CAPTURE_POP_MS = 340;
const CONFIG_KEY = 'gamebit:config';

// Ajustes guardados en este navegador (por ahora: partida de fondo del inicio).
export function loadBackgroundEnabled() {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    const cfg = raw ? JSON.parse(raw) : null;
    return !cfg || cfg.backgroundGame !== false;
  } catch {
    return true;
  }
}

export function saveBackgroundEnabled(enabled) {
  try {
    let cfg = {};
    try {
      cfg = JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}') || {};
    } catch {
      cfg = {};
    }
    cfg.backgroundGame = Boolean(enabled);
    localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // sin almacenamiento
  }
}

export function createBackgroundChess(container) {
  if (!container) return { setActive() {} };

  container.innerHTML = `
    <div class="bg-board-wrap">
      <div class="board bg-board" id="bgBoard" aria-hidden="true"></div>
    </div>`;
  const boardEl = container.querySelector('#bgBoard');
  const lowPower = () => document.documentElement.classList.contains('is-low-power');
  const reduceMotion = () => Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  let game = new Chess();
  let lastMove = null;
  let selectedSquare = null;
  let legalTargets = new Map();
  let menuActive = false;
  let enabled = loadBackgroundEnabled();
  let active = false;
  let started = false;
  let timer = 0;
  let runId = 0;
  let bgSqPx = 40;
  let whiteStyle = 'classic';
  let blackStyle = 'positional';

  // ---------------------------------------------------------------- tamaño del tablero
  function updateBoardSize() {
    const size = boardEl.clientWidth / 8;
    if (!size) return;
    bgSqPx = size;
    boardEl.style.setProperty('--sq', `${size}px`);
  }
  if ('ResizeObserver' in window) {
    new ResizeObserver(updateBoardSize).observe(boardEl);
  } else {
    window.addEventListener('resize', updateBoardSize);
  }

  // ---------------------------------------------------------------- motor (worker propio)
  let worker = null;
  let workerFailed = false;
  let reqSeq = 0;
  const pending = new Map();

  function randomMove(fen) {
    try {
      const pos = new Chess(fen);
      const moves = pos.moves({ verbose: true });
      if (!moves.length) return null;
      const m = moves[Math.floor(Math.random() * moves.length)];
      return { from: m.from, to: m.to, promotion: m.promotion };
    } catch {
      return null;
    }
  }

  function getWorker() {
    if (worker || workerFailed || typeof Worker === 'undefined') return worker;
    try {
      worker = new Worker(new URL('./engine.worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (event) => {
        const { id, move } = event.data || {};
        const resolve = pending.get(id);
        if (resolve) {
          pending.delete(id);
          resolve(move || null);
        }
      };
      worker.onerror = () => {
        workerFailed = true;
        const old = worker;
        worker = null;
        try {
          old?.terminate();
        } catch {
          // nada
        }
        for (const resolve of pending.values()) resolve(null);
        pending.clear();
      };
    } catch {
      workerFailed = true;
      worker = null;
    }
    return worker;
  }

  function askEngine(fen, config) {
    const w = getWorker();
    if (!w) return Promise.resolve(null);
    return new Promise((resolve) => {
      const id = ++reqSeq;
      pending.set(id, resolve);
      try {
        w.postMessage({ id, fen, config });
      } catch {
        pending.delete(id);
        resolve(null);
      }
    });
  }

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // ---------------------------------------------------------------- animación de salto
  function hopPath(fxX, fxY) {
    const ax = Math.abs(fxX);
    const ay = Math.abs(fxY);
    const points = [[fxX, fxY]];
    if (ax === 0 || ay === 0 || ax === ay) {
      const n = Math.max(ax, ay);
      for (let i = 1; i <= n; i += 1) points.push([(fxX * (n - i)) / n, (fxY * (n - i)) / n]);
      return points;
    }
    const longX = ax > ay;
    let x = fxX;
    let y = fxY;
    const stepX = -Math.sign(fxX);
    const stepY = -Math.sign(fxY);
    if (longX) {
      while (x !== 0) {
        x += stepX;
        points.push([x, y]);
      }
      while (y !== 0) {
        y += stepY;
        points.push([x, y]);
      }
    } else {
      while (y !== 0) {
        y += stepY;
        points.push([x, y]);
      }
      while (x !== 0) {
        x += stepX;
        points.push([x, y]);
      }
    }
    return points;
  }

  function animateHop(el) {
    const fxX = Math.round(Number(el.style.getPropertyValue('--fx-x')) || 0);
    const fxY = Math.round(Number(el.style.getPropertyValue('--fx-y')) || 0);
    const cleanup = () => {
      el.style.removeProperty('--fx-x');
      el.style.removeProperty('--fx-y');
    };
    if (reduceMotion()) {
      cleanup();
      return 0;
    }
    const points = hopPath(fxX, fxY);
    if (points.length < 2) {
      cleanup();
      return 0;
    }
    const steps = points.length - 1;
    const sq = bgSqPx || 40;
    const lift = sq * 0.17;
    const baseHold = 150;
    const baseMove = 100;
    const rawTotal = steps * (baseHold + baseMove);
    const maxTotal = 800;
    const scale = rawTotal > maxTotal ? maxTotal / rawTotal : 1;
    const moveMs = Math.max(50, Math.round(baseMove * scale));
    const holdMs = Math.max(60, Math.round(baseHold * scale));
    const cycle = holdMs + moveMs;
    const total = steps * cycle;
    const at = (offset, hop) => `translate(${(offset[0] * sq).toFixed(1)}px, ${(offset[1] * sq - hop).toFixed(1)}px)`;
    const frames = [{ offset: 0, transform: at(points[0], 0) }];
    for (let i = 0; i < steps; i += 1) {
      const from = points[i];
      const to = points[i + 1];
      const mid = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
      frames.push({ offset: (i * cycle + holdMs) / total, transform: at(from, 0) });
      frames.push({ offset: (i * cycle + holdMs + moveMs / 2) / total, transform: at(mid, lift) });
      frames.push({ offset: ((i + 1) * cycle) / total, transform: at(to, 0) });
    }
    const anim = el.animate(frames, { duration: total, easing: 'linear', fill: 'both' });
    anim.addEventListener('finish', cleanup);
    anim.addEventListener('cancel', cleanup);
    return total;
  }

  // ---------------------------------------------------------------- dibujo
  function renderBoard(fx = null) {
    const grid = game.board();
    const inCheckNow = game.inCheck();
    const turn = game.turn();
    let html = '';

    for (let row = 0; row < 8; row += 1) {
      for (let col = 0; col < 8; col += 1) {
        const square = FILES[col] + (8 - row);
        const cell = grid[row][col];
        const cls = ['sq', (row + col) % 2 === 0 ? 'light' : 'dark'];

        if (lastMove && (lastMove.from === square || lastMove.to === square)) cls.push('is-last');
        if (inCheckNow && cell && cell.type === 'k' && cell.color === turn) cls.push('is-check');
        if (selectedSquare === square) cls.push('is-origin');

        let markers = '';
        let risk = null;
        let markDelay = 0;
        if (selectedSquare && legalTargets.has(square)) {
          const target = legalTargets.get(square);
          risk = target.risk || 'safe';
          cls.push('is-target', target.captured ? 'is-capture' : 'is-empty', `is-${risk}`);
          const fromFile = FILES.indexOf(target.from[0]);
          const fromRow = 8 - Number(target.from[1]);
          const dist = Math.max(Math.abs(col - fromFile), Math.abs(row - fromRow));
          markDelay = Math.max(0, dist - 1) * 24;
          if (!target.captured) markers = `<span class="target-dot" style="--dot-delay:${markDelay}ms"></span>`;
        }

        let pieceHtml = '';
        if (cell) {
          let slide = null;
          if (fx) {
            slide = fx.slides.find((sl) => sl.to === square && sl.color === cell.color && (sl.type === cell.type || sl.type === 'p'));
          }
          if (slide) {
            const fxX = FILES.indexOf(slide.from[0]) - FILES.indexOf(slide.to[0]);
            const fxY = Number(slide.to[1]) - Number(slide.from[1]);
            pieceHtml = `<span class="piece ${cell.color} is-sliding" style="--fx-x:${fxX};--fx-y:${fxY}">${pieceArt(cell.type)}</span>`;
          } else {
            const markStyle = risk ? ` style="--mark-delay:${markDelay}ms"` : '';
            pieceHtml = `<span class="piece ${cell.color}"${markStyle}>${pieceArt(cell.type)}</span>`;
          }
        }
        html += `<div class="${cls.join(' ')}" data-square="${square}" aria-hidden="true">${markers}${pieceHtml}</div>`;
      }
    }

    // Piezas capturadas: se quedan hasta que llega la que se mueve y hacen pop.
    if (fx && fx.captures.length) {
      for (const cap of fx.captures) {
        const file = FILES.indexOf(cap.square[0]);
        const row = 8 - Number(cap.square[1]);
        if (file < 0 || row < 0 || row > 7) continue;
        const left = ((file + 0.5) / 8) * 100;
        const top = ((row + 0.5) / 8) * 100;
        html += `<span class="fx-piece ${cap.color}" style="left:${left}%;top:${top}%" aria-hidden="true">${pieceArt(cap.type)}</span>`;
      }
    }

    boardEl.innerHTML = html;
    updateBoardSize();

    let hopMs = 0;
    boardEl.querySelectorAll('.piece.is-sliding').forEach((el) => {
      hopMs = Math.max(hopMs, animateHop(el));
    });
    if (fx && fx.captures.length) {
      boardEl.querySelectorAll('.fx-piece').forEach((el) => {
        el.style.animationDelay = `${hopMs}ms`;
      });
      return hopMs + CAPTURE_POP_MS;
    }
    return hopMs;
  }

  function targetsFor(from, baseFen) {
    const map = new Map();
    const moves = game.moves({ square: from, verbose: true });
    const light = lowPower();
    for (const move of moves) {
      if (map.has(move.to)) continue;
      const captured = Boolean(move.captured) || Boolean(move.isEnPassant?.());
      const risk = light ? (captured ? 'caution' : 'safe') : moveRisk(baseFen, move);
      map.set(move.to, { from, to: move.to, captured, risk });
    }
    return map;
  }

  function showTargets(from, baseFen) {
    selectedSquare = from;
    legalTargets = targetsFor(from, baseFen);
    renderBoard();
  }

  function moveFxFor(played) {
    const slides = [{ from: played.from, to: played.to, color: played.color, type: played.piece }];
    if (played.san === 'O-O') {
      slides.push({ from: played.color === 'w' ? 'h1' : 'h8', to: played.color === 'w' ? 'f1' : 'f8', color: played.color, type: 'r' });
    } else if (played.san === 'O-O-O') {
      slides.push({ from: played.color === 'w' ? 'a1' : 'a8', to: played.color === 'w' ? 'd1' : 'd8', color: played.color, type: 'r' });
    }
    const captures = [];
    if (played.captured) {
      const enPassant = played.isEnPassant?.() || String(played.flags || '').includes('e');
      const square = enPassant ? `${played.to[0]}${played.from[1]}` : played.to;
      captures.push({ square, color: played.color === 'w' ? 'b' : 'w', type: played.captured });
    }
    return { slides, captures };
  }

  // ---------------------------------------------------------------- bucle de juego
  function pickStyles() {
    whiteStyle = STYLES[Math.floor(Math.random() * STYLES.length)];
    do {
      blackStyle = STYLES[Math.floor(Math.random() * STYLES.length)];
    } while (blackStyle === whiteStyle);
  }

  function resetGame() {
    game = new Chess();
    lastMove = null;
    selectedSquare = null;
    legalTargets = new Map();
    pickStyles();
    renderBoard();
  }

  function stopTimer() {
    if (timer) {
      clearTimeout(timer);
      timer = 0;
    }
  }

  function scheduleNext(ms) {
    stopTimer();
    if (!active) return;
    const my = ++runId;
    timer = setTimeout(() => {
      timer = 0;
      if (active && my === runId) playTurn(my);
    }, ms);
  }

  async function playTurn(my) {
    if (!active || my !== runId) return;
    if (game.isGameOver()) {
      resetGame();
      scheduleNext(900);
      return;
    }

    const turn = game.turn();
    const baseFen = game.fen();
    const style = turn === 'w' ? whiteStyle : blackStyle;
    const config = lowPower()
      ? { depth: 1, budgetMs: 150, margin: 55, qLimit: 2, style }
      : { depth: 2, budgetMs: 170, margin: 45, qLimit: 3, style };

    const thinkMs = lowPower() ? 1300 : 820 + Math.floor(Math.random() * 420);
    const dotsMs = lowPower() ? 480 : 620 + Math.floor(Math.random() * 180);

    let move = await askEngine(baseFen, config);
    await wait(thinkMs);
    if (!active || my !== runId) return;
    if (!move) move = randomMove(baseFen);

    const legal = game.moves({ verbose: true });
    if (!legal.length) {
      scheduleNext(1200);
      return;
    }
    let chosen = null;
    if (move) {
      chosen = legal.find((m) => m.from === move.from && m.to === move.to && (m.promotion || '') === (move.promotion || ''))
        || legal.find((m) => m.from === move.from && m.to === move.to);
    }
    if (!chosen) chosen = legal[Math.floor(Math.random() * legal.length)];

    // 1) Mostrar puntos de destino / bordes de captura y la casilla de origen.
    showTargets(chosen.from, baseFen);
    await wait(dotsMs);
    if (!active || my !== runId) return;

    // 2) Jugar la jugada con salto, captura y resaltado de último movimiento.
    const opts = { from: chosen.from, to: chosen.to };
    if (chosen.promotion) opts.promotion = chosen.promotion;
    let played = null;
    try {
      played = game.move(opts);
    } catch {
      played = null;
    }
    if (!played) {
      selectedSquare = null;
      legalTargets = new Map();
      renderBoard();
      scheduleNext(900);
      return;
    }

    selectedSquare = null;
    legalTargets = new Map();
    lastMove = { from: played.from, to: played.to };
    const fx = moveFxFor(played);
    const animMs = renderBoard(fx);

    if (game.isGameOver()) {
      scheduleNext(animMs + 2600);
    } else {
      scheduleNext(animMs + (lowPower() ? 950 : 620 + Math.floor(Math.random() * 260)));
    }
  }

  // Solo se juega si el ajuste está activado Y estamos en el menú de inicio.
  function applyState() {
    const on = Boolean(menuActive && enabled);
    container.classList.toggle('is-hidden', !on);
    if (active === on) return;
    active = on;
    if (!active) {
      runId += 1;
      stopTimer();
      return;
    }
    if (!started) {
      started = true;
      resetGame();
    }
    scheduleNext(650);
  }

  function setActive(next) {
    menuActive = Boolean(next);
    applyState();
  }

  function setEnabled(next) {
    enabled = Boolean(next);
    saveBackgroundEnabled(enabled);
    applyState();
    return enabled;
  }

  // Primer tablero (oculto hasta que el menú lo activa).
  resetGame();
  updateBoardSize();

  return {
    setActive,
    setEnabled,
    isEnabled: () => enabled,
  };
}
