import { Chess } from 'chess.js';
import { requestOpponentMove } from './api.js';
import { chooseLocalMove } from './engine.js';
import { moveRisk, RISK_LABEL } from './safety.js';
import { getCharacter, avatarMarkup } from './characters.js';
import { localReply, localMoveQuip } from './banter.js';
import {
  loadMemory,
  beginGameMemory,
  finishGameMemory,
  toPublicMemory,
  saveSelectedCharacterId,
} from './memory.js';
import { createCommentBubble } from './comment.js';
import { createMenu } from './menu.js';
import {
  DEFAULT_LOOK,
  applyCloudProfile,
  exportActiveProfile,
  getActiveProfile,
  getProfileOwnerUid,
  recordProfileGame,
  resetActiveProfileForAccount,
  setActiveFollowers,
  setProfileOwnerUid,
} from './profiles.js';
import { pieceArt, pieceTypeFromIcon } from './pieces.js';
import { avatarHtml, cleanLookIds, escHtml } from './profile-ui.js';
import { createBackgroundChess } from './background-chess.js';
import {
  checkCloudUsername,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signOutGoogle,
  signUpWithEmail,
  syncCloudAccount,
  syncCloudProfile,
  watchAuth,
} from './auth.js';
import {
  applyOnlineSettings,
  cancelMatch,
  fetchActiveGame,
  fetchGameState,
  getOnlineSettings,
  isOnlineSignedIn,
  leaveGame,
  onlineErrorMessage,
  pollMatch,
  saveOnlineSettings,
  sendGameLeaveBeacon,
  sendGameMove,
  setOnlineUser,
  startMatch,
} from './online.js';
import { createSocial } from './social.js';
import { createRooms } from './rooms.js';
import { createNotifications } from './notifications.js';
import './style.css';

const PIECE_NAME = { k: 'rey', q: 'dama', r: 'torre', b: 'alfil', n: 'caballo', p: 'peón' };
const PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

// Reloj de turno: 30 s para cada bando. Si se agota, el turno pasa al otro.
const TURN_TIME_MS = 30000;
const LOW_TIME_MS = 10000;
// Comentario del rival si tardas en mover: como mucho uno por turno, con margen
// desde su último mensaje y con un límite de avisos por partida.
const SLOW_NUDGE_AT_MS = 20000;
const SLOW_NUDGE_GAP_MS = 45000;
const MAX_SLOW_NUDGES = 4;
// El rival no comenta todas sus jugadas: las capturas sí (sobre todo si te come
// una pieza), los jaques a veces y las jugadas normales de vez en cuando.
const QUIET_MOVE_QUIP_CHANCE = 0.35;
const CHECK_QUIP_CHANCE = 0.65;
const QUIET_QUIP_GAP_MS = 30000;
const CHECK_QUIP_GAP_MS = 12000;
// Duración del pop de escala con el que desaparece una pieza capturada.
const CAPTURE_POP_MS = 340;

const $ = (id) => document.getElementById(id);

// Equipos muy justos (pocos núcleos o poca memoria): se activa un modo ligero que
// mantiene todas las jugadas y animaciones, pero quita latidos y adornos infinitos.
if ((navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2)
  || (navigator.deviceMemory && navigator.deviceMemory <= 2)) {
  document.documentElement.classList.add('is-low-power');
}

const menuViewEl = $('menuView');
const gameViewEl = $('gameView');
const boardEl = $('board');
const promoEl = $('promo');
const resultEl = $('result');
const ghostEl = $('ghost');
// Partida de fondo IA vs IA que se ve detrás del menú de inicio.
const bgChess = createBackgroundChess($('bgChess'));

// Ajuste local (se guarda en este navegador, junto al de la partida de fondo):
// mostrar u ocultar los puntos rojos de peligro en tus partidas, también contra la IA.
const RISK_DOTS_CONFIG_KEY = 'gamebit:config';
function loadRiskDotsEnabled() {
  try {
    const raw = localStorage.getItem(RISK_DOTS_CONFIG_KEY);
    const cfg = raw ? JSON.parse(raw) : null;
    return !cfg || cfg.riskDots !== false;
  } catch {
    return true;
  }
}
function saveRiskDotsEnabled(enabled) {
  try {
    let cfg = {};
    try {
      cfg = JSON.parse(localStorage.getItem(RISK_DOTS_CONFIG_KEY) || '{}') || {};
    } catch {
      cfg = {};
    }
    cfg.riskDots = Boolean(enabled);
    localStorage.setItem(RISK_DOTS_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // sin almacenamiento
  }
}
let riskDotsEnabled = loadRiskDotsEnabled();
// Inicio de sesión (Google/Firebase) y cuenta sincronizada (Supabase).
const loginGateEl = $('loginGate');
const loginGoogleBtn = $('loginGoogleBtn');
const loginGoogleLabel = $('loginGoogleLabel');
const loginSubEl = $('loginSub');
const loginErrorEl = $('loginError');
const loginStatusEl = $('loginStatus');
const loginForm = $('loginForm');
const loginEmail = $('loginEmail');
const loginPassword = $('loginPassword');
const loginPasswordConfirm = $('loginPasswordConfirm');
const loginConfirmField = $('loginConfirmField');
const loginSubmitBtn = $('loginSubmitBtn');
const loginSubmitLabel = $('loginSubmitLabel');
const loginForgotRow = $('loginForgotRow');
const loginForgotBtn = $('loginForgotBtn');
const loginTabSignin = $('loginTabSignin');
const loginTabSignup = $('loginTabSignup');
const loginNoteEl = $('loginNote');
let authMode = 'signin'; // 'signin' | 'signup'
let authBusy = false;
let currentUser = null; // { uid, email, name, avatar }
let cloudSync = null; // respuesta del servidor (/api/cloud/login)
let syncedUid = null;
let profileSyncTimer = 0;
let social = null;
let rooms = null;
let notifications = null;
// Piezas dibujadas en los sitios estáticos: leyenda del tutorial y coronación.
document.querySelectorAll('.legend-piece').forEach((el) => {
  el.innerHTML = pieceArt('p');
});
document.querySelectorAll('.promo-btn').forEach((btn) => {
  const piece = btn.querySelector('.promo-piece');
  if (piece) piece.innerHTML = pieceArt(btn.dataset.piece || 'q');
});
const hintEl = $('hint');
const hintTextEl = $('hintText');
const barOpponentEl = $('barOpponent');
const barPlayerEl = $('barPlayer');
const oppBarAvatarEl = $('oppBarAvatar');
const playerBarAvatarEl = $('playerBarAvatar');
const oppBarNameEl = $('oppBarName');
const oppBarTagEl = $('oppBarTag');
const playerBarTagEl = $('playerBarTag');
const dotOpponentEl = $('dotOpponent');
const dotPlayerEl = $('dotPlayer');
const capturedByOpponentEl = $('capturedByOpponent');
const capturedByPlayerEl = $('capturedByPlayer');
const materialOpponentEl = $('materialOpponent');
const materialPlayerEl = $('materialPlayer');
const turnCounterEl = $('turnCounter');
const turnCounterLabelEl = $('turnCounterLabel');
const turnCounterTimeEl = $('turnCounterTime');
const roomEndBtn = $('roomEndGameBtn');

// ---------------------------------------------------------------- estado
let comment = null; // bocadillo de comentarios del rival
let menu = null;

let screen = 'menu'; // 'menu' | 'game'
let opponent = getCharacter('lucas');
let game = new Chess();
let gameId = 0; // cambia en cada partida/salida para invalidar jugadas asíncronas
let sessionId = 0; // cambia al empezar partida, volver a jugar o salir al menú
let phase = 'menu'; // 'menu' | 'player' | 'thinking' | 'promo' | 'over'
let gameOver = false;
let result = null;

// Modo de partida: contra la IA (por defecto) u online contra otra persona.
let gameMode = 'ai'; // 'ai' | 'online'
let playerColor = 'w'; // color del jugador local ('w' blancas, 'b' negras)
let boardFlipped = false; // true si juegas con negras (tablero girado)
let online = null; // { gameId, color, seq, appliedMoves, token, pollTimer, sending, failCount, recorded, ... }
let onlineToken = 0;

// Búsqueda de partida online (matchmaking).
let searchToken = 0;
let searchActive = false;
let searchPhase = 'idle'; // 'idle' | 'connecting' | 'searching' | 'matched'
let searchTimer = null;
let searchTicker = null;
let searchStartedAt = 0;
let searchNetFails = 0;
let profileRouteToken = 0;

let selectedSquare = null;
let legalTargets = new Map(); // destino -> { from, to, captured, promotion, risk }
let hoverSquare = null;
let dragging = false;
let activePointerId = null;
let activePointerType = 'mouse';

let pendingPromotion = null; // { from, to }
let lastMove = null; // { from, to }
let moveFx = null; // animación de la última jugada (pieza que se desliza, captura...)
let leavingDots = []; // puntos de destino que están desapareciendo tras soltar la pieza
let leavingDotsTimer = null;
let hopEndsAt = 0; // cuándo termina la animación de salto de casilla en casilla en curso
let lastPlayerMoveUci = '';
let movesSan = [];
let capturedByWhite = []; // piezas negras capturadas por el jugador
let capturedByBlack = []; // piezas blancas capturadas por el rival
let opponentAbort = null;

let resultTimer = null;
let hintFlashTimer = null;
let endSpeechTimer = null;
let slowNudgeTimer = null;
let idleStep = 0;
let lastOpponentSpeechAt = 0;

// Reloj de turno (30 s por jugada).
let turnTimer = null; // setTimeout que avisa cuando se agota el turno
let turnTicker = null; // setInterval que refresca la cuenta atrás en pantalla
let turnDeadline = 0; // Date.now() en el que se agota el turno
let turnPausedRemaining = null; // ms restantes mientras eliges pieza al coronar
let turnOwner = null; // 'player' | 'opponent' | null

// Últimas frases del rival, para no repetirse.
let recentOpponentLines = [];

// Si la IA falla o tarda demasiado, se usa el motor local durante un tiempo antes de reintentar.
const apiHealth = {
  moveCooldownUntil: 0,
  moveCooldownMs: 45000,
};
// Tiempo máximo que se espera a la IA antes de pasar al motor local (rápido).
const AI_MOVE_DEADLINE_MS = 3600;

// El motor local piensa en un Web Worker para que la página no se congele mientras
// calcula la jugada del rival (si el navegador no lo permite, se usa directamente).
let engineWorker = null;
let engineRequestId = 0;
const enginePending = new Map();

function dropEngineWorker() {
  const worker = engineWorker;
  engineWorker = null;
  const pending = [...enginePending.values()];
  enginePending.clear();
  for (const resolve of pending) resolve(null);
  try {
    worker?.terminate();
  } catch {
    // nada
  }
}

function chooseLocalMoveAsync(position, config) {
  if (typeof Worker === 'undefined') return Promise.resolve(chooseLocalMove(position, config));
  if (!engineWorker) {
    try {
      engineWorker = new Worker(new URL('./engine.worker.js', import.meta.url), { type: 'module' });
      engineWorker.onmessage = (event) => {
        const { id, move } = event.data || {};
        const resolve = enginePending.get(id);
        if (resolve) {
          enginePending.delete(id);
          resolve(move || null);
        }
      };
      engineWorker.onerror = () => dropEngineWorker();
    } catch {
      engineWorker = null;
      return Promise.resolve(chooseLocalMove(position, config));
    }
  }
  return new Promise((resolve) => {
    const id = ++engineRequestId;
    enginePending.set(id, resolve);
    engineWorker.postMessage({ id, fen: position.fen(), config });
  });
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------- utilidades
function toSpanishSan(san) {
  if (!san) return '';
  if (san === 'O-O' || san === 'O-O-O') return san;
  const map = { K: 'R', Q: 'D', R: 'T', B: 'A', N: 'C' };
  let out = san;
  if (map[out[0]]) out = map[out[0]] + out.slice(1);
  return out.replace(/x/g, '×');
}

let squarePx = 60; // tamaño actual de una casilla en px (lo mantiene el ResizeObserver)
let squareEls = new Map(); // casilla ("e4") -> elemento .sq del último dibujado
let boardRect = null; // rect del tablero cacheado mientras se arrastra

function updateSquareSize() {
  const size = (boardEl.clientWidth || 480) / 8;
  squarePx = size;
  boardRect = null;
  document.documentElement.style.setProperty('--sq', `${size}px`);
}

// Casilla bajo un punto, calculada con el rect del tablero (sin hit-testing del DOM).
function squareAtPoint(x, y) {
  if (!boardRect) boardRect = boardEl.getBoundingClientRect();
  const size = boardRect.width / 8;
  let col = Math.floor((x - boardRect.left) / size);
  let row = Math.floor((y - boardRect.top) / size);
  if (col < 0 || col > 7 || row < 0 || row > 7) return null;
  // Con el tablero girado (juegas con negras), la columna y la fila se invierten.
  if (boardFlipped) {
    col = 7 - col;
    row = 7 - row;
  }
  return FILES[col] + (8 - row);
}

function setSquareHover(square, on) {
  const el = squareEls.get(square);
  if (el) el.classList.toggle('is-hover', on);
}

function matchLegalMove(legalMoves, raw) {
  if (typeof raw !== 'string') return null;
  const norm = raw.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!norm) return null;
  return (
    legalMoves.find((m) => m.from + m.to + (m.promotion || '') === norm) ||
    legalMoves.find((m) => m.san.toLowerCase().replace(/[^a-z0-9]/g, '') === norm) ||
    null
  );
}

// Prepara la animación de una jugada recién hecha: la pieza que se desliza (y la
// torre si enroca) y la pieza capturada, que se desvanece en su casilla.
function prepareMoveFx(mv) {
  if (!mv) return;
  const slides = [{ from: mv.from, to: mv.to, color: mv.color, type: mv.piece }];
  if (mv.san === 'O-O') {
    slides.push({ from: mv.color === 'w' ? 'h1' : 'h8', to: mv.color === 'w' ? 'f1' : 'f8', color: mv.color, type: 'r' });
  } else if (mv.san === 'O-O-O') {
    slides.push({ from: mv.color === 'w' ? 'a1' : 'a8', to: mv.color === 'w' ? 'd1' : 'd8', color: mv.color, type: 'r' });
  }
  const captures = [];
  if (mv.captured) {
    const enPassant = mv.isEnPassant?.() || String(mv.flags || '').includes('e');
    const square = enPassant ? `${mv.to[0]}${mv.from[1]}` : mv.to;
    captures.push({ square, color: mv.color === 'w' ? 'b' : 'w', type: mv.captured });
  }
  moveFx = { slides, captures };
}

// ---------------------------------------------------------------- dibujo
function renderBoard() {
  if (screen !== 'game') return;
  const grid = game.board();
  const inCheckNow = game.inCheck();
  const turn = game.turn();
  const fx = moveFx;
  moveFx = null; // cada animación se reproduce una sola vez
  let html = '';
  // Con negras el tablero se gira para que tus piezas queden abajo.
  const orient = boardFlipped ? -1 : 1;

  for (let sr = 0; sr < 8; sr += 1) {
    for (let sc = 0; sc < 8; sc += 1) {
      const row = boardFlipped ? 7 - sr : sr;
      const col = boardFlipped ? 7 - sc : sc;
      const square = FILES[col] + (8 - row);
      const cell = grid[row][col];
      const cls = ['sq', (sr + sc) % 2 === 0 ? 'light' : 'dark'];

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
        if (hoverSquare === square) cls.push('is-hover');
        // Punto solo en casillas vacías: blanco si es seguro y rojo si hay o puede
        // haber peligro. Si el destino tiene una pieza rival, no se pone punto: la
        // propia pieza se marca con un borde brillante blanco o rojo. Todo aparece
        // con un pop escalonado según la distancia a la pieza que se mueve.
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
          const fxX = (FILES.indexOf(slide.from[0]) - FILES.indexOf(slide.to[0])) * orient;
          const fxY = (Number(slide.to[1]) - Number(slide.from[1])) * orient;
          pieceHtml = `<span class="piece ${cell.color} is-sliding" style="--fx-x:${fxX};--fx-y:${fxY}">${pieceArt(cell.type)}</span>`;
        } else {
          // La pieza rival marcada como destino recibe el desfase de su pop.
          const markStyle = risk ? ` style="--mark-delay:${markDelay}ms"` : '';
          pieceHtml = `<span class="piece ${cell.color}"${markStyle}>${pieceArt(cell.type)}</span>`;
        }
      }
      const coords = (sr === 7 ? `<span class="coord coord-file">${FILES[col]}</span>` : '')
        + (sc === 0 ? `<span class="coord coord-rank">${8 - row}</span>` : '');
      const label = cell
        ? `${square}, ${PIECE_NAME[cell.type]} ${cell.color === 'w' ? 'blanco' : 'negro'}`
        : `${square}, vacía`;
      const labelWithRisk = risk ? `${label}, destino ${RISK_LABEL[risk]}` : label;

      html += `<div class="${cls.join(' ')}" data-square="${square}" role="gridcell" aria-label="${labelWithRisk}">${markers}${pieceHtml}${coords}</div>`;
    }
  }

  // Puntos de destino que se están desvaneciendo (cuando se suelta la pieza).
  if (leavingDots.length) {
    const now = Date.now();
    for (const dot of leavingDots) {
      if (dot.expiresAt <= now) continue;
      const file = FILES.indexOf(dot.square[0]);
      const row = 8 - Number(dot.square[1]);
      const visFile = boardFlipped ? 7 - file : file;
      const visRow = boardFlipped ? 7 - row : row;
      const left = ((visFile + 0.5) / 8) * 100;
      const top = ((visRow + 0.5) / 8) * 100;
      html += `<span class="fx-dot${dot.risk === 'caution' ? ' is-caution' : ''}" style="left:${left}%;top:${top}%;--dot-delay:${dot.delay}ms" aria-hidden="true"></span>`;
    }
  }

  // Piezas capturadas: se quedan en su casilla mientras la pieza que se mueve
  // llega hasta ella y, justo al llegar, desaparecen con un pop de escala.
  if (fx && fx.captures.length) {
    for (const cap of fx.captures) {
      const file = FILES.indexOf(cap.square[0]);
      const row = 8 - Number(cap.square[1]);
      if (file < 0 || !(row >= 0 && row < 8)) continue;
      const visFile = boardFlipped ? 7 - file : file;
      const visRow = boardFlipped ? 7 - row : row;
      const left = ((visFile + 0.5) / 8) * 100;
      const top = ((visRow + 0.5) / 8) * 100;
      html += `<span class="fx-piece ${cap.color}" style="left:${left}%;top:${top}%" aria-hidden="true">${pieceArt(cap.type)}</span>`;
    }
  }

  boardEl.innerHTML = html;
  // Mapa de casillas para búsquedas rápidas sin querySelector por atributo.
  squareEls = new Map();
  boardEl.querySelectorAll('.sq').forEach((el) => squareEls.set(el.dataset.square, el));
  // Las piezas que se acaban de mover saltan de casilla en casilla hasta su destino.
  let hopMax = 0;
  boardEl.querySelectorAll('.piece.is-sliding').forEach((el) => {
    hopMax = Math.max(hopMax, animatePieceHop(el));
  });

  // El pop de la pieza capturada empieza cuando la que se mueve ya ha llegado.
  const reduceMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (fx && fx.captures.length && !reduceMotion) {
    boardEl.querySelectorAll('.fx-piece').forEach((el) => {
      el.style.animationDelay = `${hopMax}ms`;
    });
    if (hopMax > 0) hopMax += CAPTURE_POP_MS;
  }
  hopEndsAt = hopMax > 0 ? Date.now() + hopMax : 0;
}

// Casillas por las que pasa la pieza (desplazamientos en casillas respecto a su
// casilla de destino, desde el origen hasta (0, 0)):
// - Piezas que resbalan (recto o en diagonal): en línea recta, casilla a casilla.
// - Caballos: en L, primero el tramo largo de 2 casillas y luego el corto de 1,
//   así nunca cortan en diagonal directa hacia la esquina de destino.
function hopPath(fxX, fxY) {
  const ax = Math.abs(fxX);
  const ay = Math.abs(fxY);
  const points = [[fxX, fxY]];

  if (ax === 0 || ay === 0 || ax === ay) {
    const n = Math.max(ax, ay);
    for (let i = 1; i <= n; i += 1) points.push([(fxX * (n - i)) / n, (fxY * (n - i)) / n]);
    return points;
  }

  // Caballo: L desde el origen hasta el destino.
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

// Anima una pieza desde su casilla de origen hasta la de destino: hace una pausa
// breve en cada casilla y salta a la siguiente, sin tardar demasiado. Devuelve la duración (ms).
function animatePieceHop(el) {
  const fxX = Math.round(Number(el.style.getPropertyValue('--fx-x')) || 0);
  const fxY = Math.round(Number(el.style.getPropertyValue('--fx-y')) || 0);
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.style.removeProperty('--fx-x');
    el.style.removeProperty('--fx-y');
    return 0;
  }
  const points = hopPath(fxX, fxY);
  if (points.length < 2) {
    el.style.removeProperty('--fx-x');
    el.style.removeProperty('--fx-y');
    return 0;
  }
  const steps = points.length - 1;
  const sq = squarePx || (boardEl.clientWidth || 480) / 8;
  const lift = sq * 0.17;
  // Pausa muy breve por casilla y salto rápido; las jugadas largas se comprimen
  // para que ninguna pase de ~0,85 s (una de 2 casillas tarda ~0,54 s).
  const baseHold = 160;
  const baseMove = 110;
  const rawTotal = steps * (baseHold + baseMove);
  const maxTotal = 850;
  const scale = rawTotal > maxTotal ? maxTotal / rawTotal : 1;
  const moveMs = Math.max(55, Math.round(baseMove * scale));
  const holdMs = Math.max(65, Math.round(baseHold * scale));
  const cycle = holdMs + moveMs;
  const total = steps * cycle;
  const transformAt = (offset, hop) => {
    const x = offset[0] * sq;
    const y = offset[1] * sq - hop;
    return `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  };
  const frames = [{ offset: 0, transform: transformAt(points[0], 0) }];
  for (let i = 0; i < steps; i += 1) {
    const from = points[i];
    const to = points[i + 1];
    const mid = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    // Espera en la casilla actual, salta y aterriza en la siguiente.
    frames.push({ offset: (i * cycle + holdMs) / total, transform: transformAt(from, 0) });
    frames.push({ offset: (i * cycle + holdMs + moveMs / 2) / total, transform: transformAt(mid, lift) });
    frames.push({ offset: ((i + 1) * cycle) / total, transform: transformAt(to, 0) });
  }
  const anim = el.animate(frames, { duration: total, easing: 'linear', fill: 'both' });
  // Si alguna casilla del recorrido está ocupada, la pieza que estorba se aparta
  // mientras pasa la que salta y luego vuelve a su sitio (y si al apartarse ella
  // misma se topa con otra pieza, esa también se aparta y vuelve).
  const reserved = new Set(); // casillas ocupadas temporalmente por piezas que se apartan
  const busy = new Set(); // piezas que ya se están apartando en esta jugada
  for (let i = 1; i < steps; i += 1) dodgeBlocker(el, points, i, sq, cycle, holdMs, moveMs, reserved, busy);
  const cleanup = () => {
    el.style.removeProperty('--fx-x');
    el.style.removeProperty('--fx-y');
  };
  anim.addEventListener('finish', cleanup);
  anim.addEventListener('cancel', cleanup);
  return total;
}

// Aparta a un lado (y devuelve a su sitio) la pieza que ocupa una casilla intermedia
// del recorrido de la pieza que salta, para que no la atraviese. Nunca se aparta a
// una casilla del propio recorrido y, si la casilla a la que va (o por la que pasa
// en su L) está ocupada, esa otra pieza también se aparta un momento y vuelve.
function dodgeBlocker(hopper, points, i, sq, cycle, holdMs, moveMs, reserved, busy) {
  const destSq = hopper.closest('.sq');
  if (!destSq) return;
  const dest = destSq.dataset.square;
  const toFile = FILES.indexOf(dest[0]);
  const toRow = 8 - Number(dest[1]);
  const squareAt = (offset) => {
    const col = toFile + offset[0];
    const row = toRow + offset[1];
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    return FILES[col] + (8 - row);
  };
  const pieceAt = (name) => {
    const sqEl = name ? squareEls.get(name) : null;
    return sqEl ? sqEl.querySelector('.piece') : null;
  };

  const here = squareAt(points[i]);
  if (!here) return;
  const occ = pieceAt(here);
  if (!occ || occ === hopper || occ.classList.contains('is-sliding') || busy.has(occ)) return;

  // Casillas por las que pasa la pieza que salta (origen, escalas y destino):
  // ninguna vale como escondite.
  const onPath = new Set(points.filter((_, idx) => idx !== i).map((p) => squareAt(p)).filter(Boolean));

  const delay = Math.max(0, i * cycle - moveMs);
  const duration = holdMs + 2 * moveMs;
  const aside = Math.min(0.45, moveMs / duration);
  const shift = sq * 0.82 * (boardFlipped ? -1 : 1);
  const cssAt = (offX, offY) => `translate(${(offX * shift).toFixed(1)}px, ${(offY * shift).toFixed(1)}px) translateY(-1%)`;

  const DIRS8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const canMove = (el) => Boolean(el) && el !== hopper && !el.classList.contains('is-sliding') && !busy.has(el);

  // Casilla contigua libre (fuera de `blocked`, `reserved` y sin pieza) para apartar
  // temporalmente a una pieza que ocupa `fromOffset`.
  const stepSpot = (fromOffset, blocked) => {
    for (const side of DIRS8) {
      const name = squareAt([fromOffset[0] + side[0], fromOffset[1] + side[1]]);
      if (!name || blocked.has(name) || reserved.has(name) || pieceAt(name)) continue;
      return { side, name };
    }
    return null;
  };

  // Plan de apartamiento para un lado `side` (o null si no hay hueco para todos).
  const baseBlocked = new Set([...onPath, here]);
  const planFor = (side) => {
    const targetOffset = [points[i][0] + side[0], points[i][1] + side[1]];
    const targetName = squareAt(targetOffset);
    if (!targetName || onPath.has(targetName) || reserved.has(targetName)) return null;
    const blocked = new Set([...baseBlocked, targetName]);
    const extra = new Set();
    const plan = { side, targetName, diagonal: side[0] !== 0 && side[1] !== 0, mid: null, midName: null, targetOcc: null, midOcc: null };

    const midOffsets = plan.diagonal ? [[side[0], 0], [0, side[1]]] : [];
    // Las casillas de la L quedan reservadas para la pieza que se aparta.
    for (const m of midOffsets) {
      const mName = squareAt([points[i][0] + m[0], points[i][1] + m[1]]);
      if (mName) blocked.add(mName);
    }

    const targetPiece = pieceAt(targetName);
    if (targetPiece) {
      if (!canMove(targetPiece)) return null;
      const spot = stepSpot(targetOffset, new Set([...blocked, ...extra]));
      if (!spot) return null;
      extra.add(spot.name);
      plan.targetOcc = { el: targetPiece, spot };
    }

    if (plan.diagonal) {
      let chosen = null;
      for (const mid of midOffsets) {
        const midOffset = [points[i][0] + mid[0], points[i][1] + mid[1]];
        const midName = squareAt(midOffset);
        if (!midName || onPath.has(midName) || reserved.has(midName) || midName === targetName || extra.has(midName)) continue;
        const midPiece = pieceAt(midName);
        if (!midPiece) {
          chosen = { mid, midName, midOcc: null, extra: new Set(extra) };
          break;
        }
        if (!canMove(midPiece)) continue;
        const spot = stepSpot(midOffset, new Set([...blocked, midName, ...extra]));
        if (!spot) continue;
        chosen = { mid, midName, midOcc: { el: midPiece, spot }, extra: new Set([...extra, spot.name]) };
        break;
      }
      if (!chosen) return null;
      plan.mid = chosen.mid;
      plan.midName = chosen.midName;
      plan.midOcc = chosen.midOcc;
      extra.clear();
      for (const n of chosen.extra) extra.add(n);
    }
    plan.extra = extra;
    return plan;
  };

  // Se prueban primero los lados (recto) y después las esquinas (en L). Tiene
  // prioridad un hueco libre (sin mover a nadie más); si no, se encadena el
  // apartamiento de la pieza que estorbe.
  const ux = points[i][0] - points[i - 1][0];
  const uy = points[i][1] - points[i - 1][1];
  const perpendicular = [[-uy, ux], [uy, -ux]];
  const diagonals = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  let plan = null;
  let chainPlan = null;
  for (const side of [...perpendicular, ...diagonals]) {
    const candidate = planFor(side);
    if (!candidate) continue;
    if (!candidate.targetOcc && !candidate.midOcc) {
      plan = candidate;
      break;
    }
    if (!chainPlan) chainPlan = candidate;
  }
  plan = plan || chainPlan;

  // Último recurso (rincón lleno de piezas): se aparta igualmente aunque se solape.
  if (!plan) {
    const insideUsable = (side) => {
      const t = squareAt([points[i][0] + side[0], points[i][1] + side[1]]);
      return Boolean(t) && !onPath.has(t);
    };
    const side = perpendicular.find(insideUsable) || diagonals.find(insideUsable) || perpendicular[0];
    const targetName = squareAt([points[i][0] + side[0], points[i][1] + side[1]]);
    const diagonal = side[0] !== 0 && side[1] !== 0;
    let mid = null;
    let midName = null;
    if (diagonal) {
      const mids = [[side[0], 0], [0, side[1]]];
      const midAt = (m) => squareAt([points[i][0] + m[0], points[i][1] + m[1]]);
      mid = mids.find((m) => { const t = midAt(m); return Boolean(t) && !onPath.has(t) && !reserved.has(t); })
        || mids.find((m) => { const t = midAt(m); return Boolean(t) && !onPath.has(t); })
        || mids[0];
      midName = midAt(mid);
    }
    plan = { side, targetName, diagonal, mid, midName, targetOcc: null, midOcc: null };
  }

  // Reservar las casillas que se van a usar y marcar las piezas que se mueven.
  if (plan.targetName) reserved.add(plan.targetName);
  if (plan.midName) reserved.add(plan.midName);
  if (plan.targetOcc) reserved.add(plan.targetOcc.spot.name);
  if (plan.midOcc) reserved.add(plan.midOcc.spot.name);
  busy.add(occ);
  if (plan.targetOcc) busy.add(plan.targetOcc.el);
  if (plan.midOcc) busy.add(plan.midOcc.el);

  // Pieza que se aparta un momento a una casilla contigua y vuelve: se va antes de
  // `awayAt` y regresa a partir de `backAt` (fracciones de la animación). Los
  // desplazamientos son relativos a su propia casilla.
  const animateAway = (pieceEl, side, awayAt, backAt) => {
    const originT = cssAt(0, 0);
    const awayT = cssAt(side[0], side[1]);
    pieceEl.animate([
      { offset: 0, transform: originT, easing: 'ease-in' },
      { offset: awayAt, transform: awayT },
      { offset: backAt, transform: awayT, easing: 'ease-in' },
      { offset: 1, transform: originT },
    ], { duration, delay, fill: 'none' });
  };

  // Se aparta justo cuando la pieza que salta llega, espera a que siga su camino y vuelve.
  const originT = cssAt(0, 0);
  const targetT = cssAt(plan.side[0], plan.side[1]);

  let frames;
  if (plan.diagonal && plan.mid) {
    // En L: primero por un lado y luego por el otro, y vuelve por el mismo camino.
    const midT = cssAt(plan.mid[0], plan.mid[1]);
    frames = [
      { offset: 0, transform: originT, easing: 'ease-in' },
      { offset: aside / 2, transform: midT },
      { offset: aside, transform: targetT },
      { offset: 1 - aside, transform: targetT, easing: 'ease-in' },
      { offset: 1 - aside / 2, transform: midT },
      { offset: 1, transform: originT },
    ];
    // Si la esquina de la L está ocupada, su pieza se aparta mientras pasa.
    if (plan.midOcc) animateAway(plan.midOcc.el, plan.midOcc.spot.side, aside / 2, 1 - aside / 2);
  } else {
    frames = [
      { offset: 0, transform: originT, easing: 'cubic-bezier(0.2, 1.3, 0.4, 1)' },
      { offset: aside, transform: targetT },
      { offset: 1 - aside, transform: targetT, easing: 'cubic-bezier(0.4, 0, 0.6, 1)' },
      { offset: 1, transform: originT },
    ];
  }
  occ.animate(frames, { duration, delay, fill: 'none' });
  // Si la casilla a la que se aparta está ocupada, su pieza también se aparta.
  if (plan.targetOcc) animateAway(plan.targetOcc.el, plan.targetOcc.spot.side, aside, 1 - aside);
}

function renderCaptured() {
  const weight = { q: 5, r: 4, b: 3, n: 2, p: 1 };
  const sorted = (list) => [...list].sort((a, b) => weight[b] - weight[a]);
  const sum = (list) => list.reduce((total, type) => total + PIECE_VALUE[type], 0);

  // Solo se toca el DOM si de verdad ha cambiado algo.
  const playerHtml = sorted(capturedByWhite).map((type) => `<span class="cap b">${pieceArt(type)}</span>`).join('');
  const opponentHtml = sorted(capturedByBlack).map((type) => `<span class="cap w">${pieceArt(type)}</span>`).join('');
  if (capturedByPlayerEl.innerHTML !== playerHtml) capturedByPlayerEl.innerHTML = playerHtml;
  if (capturedByOpponentEl.innerHTML !== opponentHtml) capturedByOpponentEl.innerHTML = opponentHtml;

  const diff = sum(capturedByWhite) - sum(capturedByBlack);
  const playerMat = diff > 0 ? `+${diff}` : '';
  const opponentMat = diff < 0 ? `+${-diff}` : '';
  if (materialPlayerEl.textContent !== playerMat) materialPlayerEl.textContent = playerMat;
  if (materialOpponentEl.textContent !== opponentMat) materialOpponentEl.textContent = opponentMat;
}

function renderStatus() {
  const playerTurn = !gameOver && phase === 'player';
  const opponentTurn = !gameOver && phase === 'thinking';
  dotPlayerEl.classList.toggle('is-active', playerTurn);
  dotOpponentEl.classList.toggle('is-active', opponentTurn);
  barPlayerEl.classList.toggle('is-turn', playerTurn);
  barOpponentEl.classList.toggle('is-turn', opponentTurn);
}

function renderAll() {
  renderBoard();
  renderCaptured();
  renderStatus();
  updateClockDisplay();
}

// Aviso pasajero sobre el tablero (jugada inválida, espera, tiempo agotado…).
// No ocupa sitio: solo aparece unos segundos y se vuelve a ocultar.
function flashHint(message, duration = 1800) {
  if (!hintEl || !hintTextEl) return;
  clearTimeout(hintFlashTimer);
  hintTextEl.textContent = message;
  hintEl.hidden = false;
  hintEl.classList.remove('is-alert');
  // Reinicia la animación de aviso.
  void hintEl.offsetWidth;
  hintEl.classList.add('is-alert');
  hintFlashTimer = setTimeout(() => {
    hintEl.classList.remove('is-alert');
    hintEl.hidden = true;
  }, duration);
}

// ---------------------------------------------------------------- arrastrar y soltar
function showGhost(piece, x, y) {
  ghostEl.innerHTML = pieceArt(piece.type);
  ghostEl.className = `ghost ${piece.color}`;
  ghostEl.hidden = false;
  moveGhost(x, y);
}

function moveGhost(x, y) {
  const lift = activePointerType === 'touch' ? 28 : 0;
  ghostEl.style.transform = `translate3d(${x}px, ${y - lift}px, 0) translate(-50%, -55%) scale(1.06)`;
}

function hideGhost() {
  ghostEl.hidden = true;
  ghostEl.innerHTML = '';
}

function onPointerDown(e) {
  if (e.button !== 0 || e.isPrimary === false) return;
  const sqEl = e.target.closest ? e.target.closest('.sq') : null;
  if (!sqEl || dragging || screen !== 'game') return;
  if (gameMode === 'online' && online && online.ending) return;

  if (gameOver) {
    flashHint('La partida terminó. Pulsa «Jugar otra vez» o vuelve al menú.');
    return;
  }
  if (phase !== 'player') {
    flashHint(gameMode === 'online'
      ? `Espera un momento: ${opponent.name} está moviendo.`
      : `Espera un momento: ${opponent.name} está pensando su jugada.`);
    return;
  }

  const square = sqEl.dataset.square;
  const piece = game.get(square);
  if (!piece) return;
  if (piece.color !== playerColor) {
    flashHint(`Esa pieza es de ${opponent.name}. Mueve una de tus piezas ${playerColor === 'w' ? 'blancas' : 'negras'}.`);
    return;
  }

  const moves = game.moves({ square, verbose: true });
  if (moves.length === 0) {
    flashHint('Esa pieza no tiene jugadas legales ahora mismo.');
    return;
  }

  e.preventDefault();
  prewarmToken += 1; // lo que quede por precalcular ya no hace falta
  selectedSquare = square;
  hoverSquare = null;
  dragging = true;
  activePointerId = e.pointerId;
  activePointerType = e.pointerType || 'mouse';
  legalTargets = new Map();
  const baseFen = game.fen();
  // En multijugador (o si el ajuste «Puntos rojos» está desactivado) no existen
  // los puntos rojos: todos los destinos legales se marcan como seguros (punto
  // blanco / borde blanco), sin calcular riesgos.
  const noRiskDots = gameMode === 'online' || !riskDotsEnabled;
  for (const move of moves) {
    const existing = legalTargets.get(move.to);
    if (!existing) {
      legalTargets.set(move.to, {
        from: move.from,
        to: move.to,
        captured: Boolean(move.captured) || move.isEnPassant(),
        promotion: move.isPromotion(),
        risk: noRiskDots ? 'safe' : moveRisk(baseFen, move),
      });
    } else if (move.isPromotion()) {
      existing.promotion = true;
    }
  }

  // Si quedaban puntos desvaneciéndose de un arrastre anterior, se quitan ya.
  leavingDots = [];
  clearTimeout(leavingDotsTimer);
  leavingDotsTimer = null;

  // Rect del tablero para calcular la casilla bajo el puntero sin hit-testing.
  boardRect = boardEl.getBoundingClientRect();
  document.body.classList.add('is-dragging');
  showGhost(piece, e.clientX, e.clientY);
  renderBoard();
}

function onPointerMove(e) {
  if (!dragging || e.pointerId !== activePointerId) return;
  moveGhost(e.clientX, e.clientY);
  const square = squareAtPoint(e.clientX, e.clientY);
  const next = square && legalTargets.has(square) ? square : null;
  if (next === hoverSquare) return;
  if (hoverSquare) setSquareHover(hoverSquare, false);
  hoverSquare = next;
  if (hoverSquare) setSquareHover(hoverSquare, true);
}

function onPointerUp(e) {
  if (!dragging || e.pointerId !== activePointerId) return;
  const targetSquare = squareAtPoint(e.clientX, e.clientY);
  const dest = targetSquare ? legalTargets.get(targetSquare) : null;
  const origin = selectedSquare;
  if (dest && !dest.promotion) {
    // La jugada se aplica justo después y ya redibuja el tablero con su animación:
    // así solo se dibuja una vez (menos trabajo en equipos lentos).
    endDrag(false);
    commitPlayerMove({ from: dest.from, to: dest.to });
    return;
  }
  endDrag();
  if (!dest) return;
  if (dest.promotion) openPromotion(origin, dest.to);
}

function onPointerCancel(e) {
  if (!dragging || e.pointerId !== activePointerId) return;
  endDrag();
}

// Guarda los puntos de destino que había para que se desvanezcan con animación
// aunque el tablero se vuelva a dibujar justo después (al soltar o cancelar).
function startLeavingDots(origin, targets) {
  if (!origin || !targets || targets.size === 0) return;
  const fromFile = FILES.indexOf(origin[0]);
  const fromRow = 8 - Number(origin[1]);
  const now = Date.now();
  // Las casillas con pieza rival no llevan punto (la pieza se marca con borde).
  leavingDots = [...targets.entries()].filter(([, t]) => !t.captured).map(([square, t]) => {
    const dist = Math.max(Math.abs(FILES.indexOf(square[0]) - fromFile), Math.abs((8 - Number(square[1])) - fromRow));
    return { square, risk: t.risk || 'safe', delay: Math.max(0, dist - 1) * 24, expiresAt: now + 520 };
  });
  clearTimeout(leavingDotsTimer);
  leavingDotsTimer = setTimeout(() => {
    leavingDots = [];
    leavingDotsTimer = null;
    boardEl.querySelectorAll('.fx-dot').forEach((el) => el.remove());
  }, 520);
}

function endDrag(render = true) {
  startLeavingDots(selectedSquare, legalTargets);
  dragging = false;
  activePointerId = null;
  selectedSquare = null;
  hoverSquare = null;
  legalTargets = new Map();
  document.body.classList.remove('is-dragging');
  hideGhost();
  if (render) renderBoard();
}

// ---------------------------------------------------------------- promoción
function openPromotion(from, to) {
  pendingPromotion = { from, to };
  phase = 'promo';
  // Mientras eliges la pieza nueva el reloj queda en pausa (en online el reloj
  // lo lleva el servidor y sigue corriendo).
  if (gameMode !== 'online') pauseTurnClock();
  clearSlowNudge();
  // Las piezas de la ventana de coronación llevan tu color (blancas o negras).
  promoEl.querySelectorAll('.promo-piece').forEach((el) => {
    el.classList.toggle('w', playerColor === 'w');
    el.classList.toggle('b', playerColor === 'b');
  });
  promoEl.hidden = false;
  const first = promoEl.querySelector('.promo-btn');
  if (first) first.focus({ preventScroll: true });
}

function closePromotion() {
  pendingPromotion = null;
  promoEl.hidden = true;
  if (phase === 'promo') {
    phase = 'player';
    if (gameMode !== 'online') resumeTurnClock();
    else updateClockDisplay();
    renderStatus();
  }
}

promoEl.addEventListener('click', (e) => {
  const btn = e.target.closest ? e.target.closest('[data-piece]') : null;
  if (btn) {
    const choice = btn.dataset.piece;
    const pending = pendingPromotion;
    closePromotion();
    if (pending) commitPlayerMove({ from: pending.from, to: pending.to, promotion: choice });
    return;
  }
  if ((e.target.closest && e.target.closest('[data-action="cancel-promo"]')) || e.target === promoEl) {
    closePromotion();
    renderStatus();
  }
});

// ---------------------------------------------------------------- reloj de turno (30 s)
function formatClock(ms) {
  return `${Math.max(0, Math.ceil(ms / 1000))}s`;
}

function clearTurnTimers() {
  clearTimeout(turnTimer);
  clearInterval(turnTicker);
  turnTimer = null;
  turnTicker = null;
}

function stopTurnClock() {
  clearTurnTimers();
  turnDeadline = 0;
  turnPausedRemaining = null;
  turnOwner = null;
  // Al terminar o salir de la partida el contador se oculta.
  turnCounterEl.hidden = true;
  turnCounterEl.classList.remove('is-player', 'is-opponent', 'is-low');
  clockDom.show = false;
  clockDom.player = null;
  clockDom.low = null;
}

// Arranca la cuenta atrás del bando que tiene el turno.
function armTurnClock(ms, owner) {
  clearTurnTimers();
  turnOwner = owner;
  turnPausedRemaining = null;
  turnDeadline = Date.now() + ms;
  turnTimer = setTimeout(onTurnTimeout, ms);
  turnTicker = setInterval(updateClockDisplay, 250);
  updateClockDisplay();
}

// Pausa el reloj (solo mientras eliges la pieza al coronar un peón).
function pauseTurnClock() {
  if (!turnTimer) return;
  turnPausedRemaining = Math.max(0, turnDeadline - Date.now());
  clearTurnTimers();
  updateClockDisplay();
}

function resumeTurnClock() {
  if (turnPausedRemaining == null) return;
  const remaining = turnPausedRemaining;
  turnPausedRemaining = null;
  armTurnClock(Math.max(1, remaining), 'player');
  armSlowNudge();
}

function clockRemaining(owner) {
  if (turnOwner === owner && turnTimer) return Math.max(0, turnDeadline - Date.now());
  if (turnOwner === owner && turnPausedRemaining != null) return Math.max(0, turnPausedRemaining);
  return TURN_TIME_MS;
}

// Último estado escrito en el contador: evita tocar el DOM en cada tic si no cambia.
const clockDom = { show: null, player: null, low: null, label: '', time: '', aria: '' };

function updateClockDisplay() {
  const show = screen === 'game' && !gameOver
    && (phase === 'player' || phase === 'thinking' || phase === 'promo');
  if (clockDom.show !== show) {
    turnCounterEl.hidden = !show;
    clockDom.show = show;
  }
  if (!show) return;

  // Un solo contador en la esquina del tablero: rojo en tu turno y blanco en el del rival.
  const isPlayerTurn = phase !== 'thinking';
  // En online el tiempo restante viene del servidor (y corre en local hasta el
  // siguiente sondeo); contra la IA lo lleva el reloj local de 30 s.
  const ms = gameMode === 'online' && online
    ? Math.max(0, (Number(online.turnRemainingMs) || 0) - (Date.now() - (online.turnSyncAt || Date.now())))
    : clockRemaining(isPlayerTurn ? 'player' : 'opponent');
  const secs = Math.max(0, Math.ceil(ms / 1000));
  const low = ms <= LOW_TIME_MS;
  if (clockDom.player !== isPlayerTurn) {
    turnCounterEl.classList.toggle('is-player', isPlayerTurn);
    turnCounterEl.classList.toggle('is-opponent', !isPlayerTurn);
    clockDom.player = isPlayerTurn;
  }
  if (clockDom.low !== low) {
    turnCounterEl.classList.toggle('is-low', low);
    clockDom.low = low;
  }
  const label = isPlayerTurn ? 'Tu turno' : opponent.name;
  if (clockDom.label !== label) {
    turnCounterLabelEl.textContent = label;
    clockDom.label = label;
  }
  const timeText = formatClock(ms);
  if (clockDom.time !== timeText) {
    turnCounterTimeEl.textContent = timeText;
    clockDom.time = timeText;
  }
  const aria = `${isPlayerTurn ? 'Tu turno' : `Turno de ${opponent.name}`}: ${secs} segundos`;
  if (clockDom.aria !== aria) {
    turnCounterEl.setAttribute('aria-label', aria);
    clockDom.aria = aria;
  }
}

function onTurnTimeout() {
  if (screen !== 'game' || gameOver) return;
  if (phase === 'player') handlePlayerTimeout();
  else if (phase === 'thinking') handleOpponentTimeout();
  updateClockDisplay();
}

// ---------------------------------------------------------------- aviso si tardas en mover
function clearSlowNudge() {
  clearTimeout(slowNudgeTimer);
  slowNudgeTimer = null;
}

function armSlowNudge() {
  clearSlowNudge();
  if (screen !== 'game' || gameOver || phase !== 'player' || gameMode === 'online') return;
  if (idleStep >= MAX_SLOW_NUDGES) return;
  const token = sessionId;
  slowNudgeTimer = setTimeout(() => {
    slowNudgeTimer = null;
    if (screen !== 'game' || gameOver || phase !== 'player' || token !== sessionId) return;
    // Si la pestaña está oculta, arrastras una pieza o el rival acaba de hablar, no interrumpas.
    if (document.hidden || dragging || Date.now() - lastOpponentSpeechAt < SLOW_NUDGE_GAP_MS) {
      return;
    }
    idleStep += 1;
    triggerIdleNudge(idleStep);
  }, SLOW_NUDGE_AT_MS);
}

// ---------------------------------------------------------------- comentarios del rival
// El rival solo comenta: mensajes cortos en el bocadillo de su barra (sin chat).
function showOpponentComment(rawText) {
  const text = String(rawText ?? '').replace(/\s+/g, ' ').trim();
  if (!text || screen !== 'game') return;
  lastOpponentSpeechAt = Date.now();
  recentOpponentLines.push(text);
  if (recentOpponentLines.length > 6) recentOpponentLines.shift();
  if (comment) comment.show(text);
}

function localOpponentLine(event, extra = {}) {
  const c = opponent;
  const mem = loadMemory(c.id);
  return localReply({
    character: c,
    event,
    ctx: {
      previousGames: extra.previousGames ?? mem.games,
      returning: extra.returning,
      outcome: extra.outcome,
      idleStep: extra.idleStep,
      recentLines: [...recentOpponentLines],
    },
  });
}

function commentOnStart(previousMem) {
  showOpponentComment(localOpponentLine('start', {
    previousGames: previousMem.games || 0,
    returning: (previousMem.games || 0) > 0,
  }));
}

function triggerIdleNudge(step) {
  showOpponentComment(localOpponentLine('slow', { idleStep: step }));
}

function announceGameEnd(outcome) {
  showOpponentComment(localOpponentLine('end', { outcome }));
}

// ---------------------------------------------------------------- flujo de la partida
function recordMove(mv) {
  movesSan.push(mv.san);
  if (mv.captured) {
    if (mv.color === 'w') capturedByWhite.push(mv.captured);
    else capturedByBlack.push(mv.captured);
  }
}

// Datos de una jugada recién hecha para que el rival pueda comentarla:
// qué pieza mueve, a dónde, si da jaque, si enroca/corona y qué pieza se come.
function describeMove(mv) {
  return {
    piece: mv.piece,
    pieceName: PIECE_NAME[mv.piece] || 'pieza',
    to: mv.to,
    san: toSpanishSan(mv.san),
    captured: mv.captured || null,
    capturedName: mv.captured ? PIECE_NAME[mv.captured] || 'pieza' : '',
    isCheck: game.inCheck(),
    isCastle: Boolean(mv.isKingsideCastle?.() || mv.isQueensideCastle?.()),
    isPromotion: Boolean(mv.promotion),
    promotedName: mv.promotion ? PIECE_NAME[mv.promotion] || 'dama' : '',
  };
}

const CAPTURE_TALK_RE = /(com|comí|como|comi|captur|me llev|me quedo|tomo|tomé|rob|regal|gracias|descuido|miam|ñam|chas|pieza|alfil|caballo|torre|dama|reina|pe[oó]n)/i;

// ¿Comenta el rival esta jugada? No todas: las capturas siempre (y más si te
// come una pieza), los jaques a veces y las jugadas normales de vez en cuando.
function pickMoveQuip(reply, info) {
  const sinceSpeech = Date.now() - lastOpponentSpeechAt;
  const isCapture = Boolean(info.captured);
  const isCheck = info.isCheck;

  let speak = false;
  if (isCapture) speak = true;
  else if (isCheck) speak = sinceSpeech >= CHECK_QUIP_GAP_MS && Math.random() < CHECK_QUIP_CHANCE;
  else speak = sinceSpeech >= QUIET_QUIP_GAP_MS && Math.random() < QUIET_MOVE_QUIP_CHANCE;
  if (!speak) return '';

  // Si la IA ya comentó la jugada, se aprovecha su comentario; en capturas solo
  // vale si de verdad menciona la captura (el prompt del servidor se lo pide).
  if (reply.source === 'outnode' && reply.say) {
    if (!isCapture || CAPTURE_TALK_RE.test(reply.say)) return reply.say.slice(0, 140);
  }

  const kind = isCapture ? 'capture' : isCheck ? 'check' : 'move';
  return localMoveQuip({
    character: opponent,
    kind,
    move: info,
    ctx: { recentLines: [...recentOpponentLines] },
  });
}

// ---------------------------------------------------------------- turnos y reloj
// Precálculo de riesgos en ratos libres: mientras piensas la jugada se calculan los
// puntos seguros/peligrosos de todas tus piezas, así al pulsar una no hay tirones.
let prewarmToken = 0;

function scheduleRiskPrewarm() {
  // En partidas online (o con los puntos rojos desactivados) no hay riesgos que precalcular.
  if (gameMode === 'online' || !riskDotsEnabled) return;
  const token = ++prewarmToken;
  if (screen !== 'game' || gameOver || phase !== 'player') return;
  const baseFen = game.fen();
  const groups = [];
  const byFrom = new Map();
  for (const move of game.moves({ verbose: true })) {
    if (!byFrom.has(move.from)) {
      const group = [];
      byFrom.set(move.from, group);
      groups.push(group);
    }
    byFrom.get(move.from).push(move);
  }
  let index = 0;
  const alive = () => token === prewarmToken && screen === 'game' && !gameOver
    && phase === 'player' && game.fen() === baseFen;
  const slice = (deadline) => {
    if (!alive()) return;
    if (deadline) {
      while (index < groups.length && deadline.timeRemaining() > 5) {
        for (const move of groups[index]) moveRisk(baseFen, move);
        index += 1;
      }
      if (index < groups.length) requestIdleCallback(slice, { timeout: 800 });
    } else {
      for (const move of groups[index]) moveRisk(baseFen, move);
      index += 1;
      if (index < groups.length) setTimeout(() => slice(null), 40);
    }
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(slice, { timeout: 800 });
  else setTimeout(() => slice(null), 40);
}

// Empieza un turno del jugador: reloj de 30 s y, si tarda, un aviso del rival.
function beginPlayerTurn() {
  if (gameMode === 'online') {
    onlineTurnSetup();
    return;
  }
  phase = 'player';
  clearSlowNudge();
  armTurnClock(TURN_TIME_MS, 'player');
  armSlowNudge();
  renderAll();
  scheduleRiskPrewarm();
}

// Empieza un turno del rival: también con sus 30 s de reloj.
function beginOpponentTurn() {
  if (gameMode === 'online') {
    onlineTurnSetup();
    return;
  }
  phase = 'thinking';
  clearSlowNudge();
  armTurnClock(TURN_TIME_MS, 'opponent');
  renderAll();
  startOpponentTurn();
}

// Jugada automática de emergencia: solo se usa si a quien se le agota el tiempo
// le toca mover en jaque (en ajedrez no se puede pasar turno estando en jaque).
function autoPlayForTimeout() {
  const local = chooseLocalMove(game, { depth: 2, budgetMs: 250, margin: 24 });
  if (local) {
    try {
      return game.move({ from: local.from, to: local.to, promotion: local.promotion });
    } catch {
      // seguimos con una jugada legal cualquiera
    }
  }
  const legal = game.moves({ verbose: true });
  if (legal.length === 0) return null;
  const pick = legal[Math.floor(Math.random() * legal.length)];
  try {
    return game.move({ from: pick.from, to: pick.to, promotion: pick.promotion });
  } catch {
    return null;
  }
}

// Se agotaron los 30 s del jugador: pierde el turno (o, si está en jaque, se
// juega una jugada legal por él) y le toca al rival.
function handlePlayerTimeout() {
  if (phase !== 'player' || gameOver || screen !== 'game') return;
  if (dragging) endDrag();
  clearSlowNudge();
  clearTurnTimers();

  if (game.inCheck()) {
    const mv = autoPlayForTimeout();
    if (!mv) {
      finishGame();
      renderAll();
      return;
    }
    recordMove(mv);
    lastMove = { from: mv.from, to: mv.to };
    prepareMoveFx(mv);
    lastPlayerMoveUci = `${toSpanishSan(mv.san)} (${mv.from}${mv.to}${mv.promotion || ''})`;
    const san = toSpanishSan(mv.san);
    if (game.isGameOver()) {
      finishGame();
      renderAll();
      return;
    }
    beginOpponentTurn();
    flashHint(`Se acabó tu tiempo en jaque: se jugó ${san} por ti.`, 2800);
    return;
  }

  try {
    game.move('--');
  } catch (err) {
    console.warn('[Chess Global] No se pudo saltar el turno del jugador:', err?.message || err);
    beginPlayerTurn();
    return;
  }
  lastPlayerMoveUci = 'pasó turno (sin tiempo)';
  if (game.isGameOver()) {
    finishGame();
    renderAll();
    return;
  }
  beginOpponentTurn();
  flashHint(`Se acabó tu tiempo (30 s): tu turno pasa a ${opponent.name}.`, 2800);
}

// Se agotaron los 30 s del rival: se corta lo que estuviera calculando y pierde
// el turno (o se juega una jugada legal por él si está en jaque).
function handleOpponentTimeout() {
  if (phase !== 'thinking' || gameOver || screen !== 'game') return;
  gameId += 1; // invalida la respuesta pendiente de la IA
  if (opponentAbort) {
    const controller = opponentAbort;
    opponentAbort = null;
    controller.abort();
  }
  // La IA se quedó colgada: en los próximos turnos juega el motor local.
  apiHealth.moveCooldownUntil = Date.now() + apiHealth.moveCooldownMs;
  clearTurnTimers();

  if (game.inCheck()) {
    const mv = autoPlayForTimeout();
    if (!mv) {
      finishGame();
      renderAll();
      return;
    }
    recordMove(mv);
    lastMove = { from: mv.from, to: mv.to };
    prepareMoveFx(mv);
    const san = toSpanishSan(mv.san);
    if (game.isGameOver()) {
      finishGame();
      renderAll();
      return;
    }
    beginPlayerTurn();
    flashHint(`${opponent.name} se quedó sin tiempo en jaque y se jugó ${san}.`, 2800);
    return;
  }

  try {
    game.move('--');
  } catch (err) {
    console.warn('[Chess Global] No se pudo saltar el turno del rival:', err?.message || err);
    beginPlayerTurn();
    return;
  }
  if (game.isGameOver()) {
    finishGame();
    renderAll();
    return;
  }
  beginPlayerTurn();
  flashHint(`${opponent.name} se quedó sin tiempo (30 s): pierde su turno y te toca a ti.`, 2800);
}

function commitPlayerMove(request) {
  if (phase !== 'player') return;
  if (gameMode === 'online') {
    commitOnlinePlayerMove(request);
    return;
  }
  let mv;
  try {
    mv = game.move(request);
  } catch (err) {
    console.warn('[Chess Global] Jugada rechazada:', err?.message || err);
    renderAll();
    return;
  }

  recordMove(mv);
  lastMove = { from: mv.from, to: mv.to };
  prepareMoveFx(mv);
  lastPlayerMoveUci = `${toSpanishSan(mv.san)} (${mv.from}${mv.to}${mv.promotion || ''})`;
  clearSlowNudge();
  clearTurnTimers();

  if (game.isGameOver()) {
    finishGame();
    renderAll();
    return;
  }

  beginOpponentTurn();
}

async function startOpponentTurn() {
  const myId = gameId;
  const token = sessionId;
  const startedAt = performance.now();
  const legal = game.moves({ verbose: true });
  let reply = null;

  if (Date.now() >= apiHealth.moveCooldownUntil) {
    const controller = new AbortController();
    opponentAbort = controller;
    // Si la IA no contesta a tiempo, se cancela la petición y juega el motor local.
    const deadlineTimer = setTimeout(() => controller.abort(), AI_MOVE_DEADLINE_MS);
    try {
      const data = await requestOpponentMove({
        character: opponent.id,
        fen: game.fen(),
        legalMoves: legal.map((m) => m.from + m.to + (m.promotion || '')),
        historySan: movesSan.slice(-16),
        lastPlayerMove: lastPlayerMoveUci,
        inCheck: game.inCheck(),
        memory: toPublicMemory(loadMemory(opponent.id)),
      }, controller.signal);
      if (myId !== gameId || token !== sessionId) return;
      const found = matchLegalMove(legal, data.move);
      if (found) {
        reply = {
          move: { from: found.from, to: found.to, promotion: found.promotion },
          say: typeof data.say === 'string' ? data.say.replace(/\s+/g, ' ').trim() : '',
          source: 'outnode',
        };
      } else {
        console.warn(`[${opponent.name}] El servidor devolvió una jugada desconocida:`, data.move);
      }
    } catch (err) {
      // Si se salió de la partida o se cambió de rival, no se hace nada.
      if (myId !== gameId || token !== sessionId) return;
      // Cualquier fallo (red, error del servidor o demasiada tardanza) pasa al motor local
      // y lo deja elegido un rato para que las siguientes jugadas sean rápidas.
      console.warn(`[${opponent.name}] IA no disponible o demasiado lenta; entra el motor local:`, err?.message || err?.name || err);
      apiHealth.moveCooldownUntil = Date.now() + apiHealth.moveCooldownMs;
    } finally {
      clearTimeout(deadlineTimer);
      if (opponentAbort === controller) opponentAbort = null;
    }
  }

  if (myId !== gameId || token !== sessionId) return;

  if (!reply) {
    // Piensa el motor local en segundo plano; si el worker fallara, se calcula aquí.
    let local = await chooseLocalMoveAsync(game, opponent.engine);
    if (myId !== gameId || token !== sessionId) return;
    if (!local) local = chooseLocalMove(game, opponent.engine);
    if (!local) {
      renderAll();
      return;
    }
    reply = { move: local, say: '', source: 'local' };
  }

  // Una pequeña pausa para que la jugada del rival se sienta natural, y que la
  // pieza del jugador termine de saltar de casilla en casilla antes de responder
  // (las dos esperas van a la vez, no una detrás de otra).
  const minDelay = reply.source === 'local' ? 450 : 200;
  const wait = Math.max(minDelay - (performance.now() - startedAt), hopEndsAt - Date.now());
  if (wait > 0) await delay(wait);
  if (myId !== gameId || token !== sessionId) return;

  let mv = null;
  try {
    mv = game.move({ from: reply.move.from, to: reply.move.to, promotion: reply.move.promotion });
  } catch (err) {
    console.warn(`[${opponent.name}] La jugada elegida no se pudo aplicar:`, err?.message || err);
    const fallback = chooseLocalMove(game, { depth: 2, budgetMs: 300, margin: 12 });
    if (fallback) {
      try {
        mv = game.move({ from: fallback.from, to: fallback.to, promotion: fallback.promotion });
        reply = { move: fallback, say: '', source: 'local' };
      } catch {
        mv = null;
      }
    }
  }

  if (myId !== gameId || token !== sessionId) return;
  if (!mv) {
    renderAll();
    return;
  }

  recordMove(mv);
  lastMove = { from: mv.from, to: mv.to };
  prepareMoveFx(mv);

  if (game.isGameOver()) {
    finishGame();
    renderAll();
    return;
  }

  // Se para el reloj del rival mientras su pieza salta de casilla en casilla;
  // cuando termina la animación empieza el turno del jugador.
  clearTurnTimers();
  renderAll();
  const opponentHopWait = hopEndsAt - Date.now();
  if (opponentHopWait > 0) await delay(opponentHopWait);
  if (myId !== gameId || token !== sessionId) return;

  beginPlayerTurn();

  const quip = pickMoveQuip(reply, describeMove(mv));
  if (quip) showOpponentComment(quip);
}

// ---------------------------------------------------------------- partida online
function opponentFromProfile(profile) {
  const name = profile?.name || 'jugador';
  return {
    id: `online-${profile?.uid || 'rival'}`,
    name,
    role: profile?.title || 'Jugador online',
    accent: '#c98a4b',
    profile: profile || null,
  };
}

// ---------------------------------------------------------------- ropa de piezas en online
// En las partidas online cada bando lleva la decoración de piezas de su dueño:
// las blancas usan la ropa del jugador de blancas y las negras la del de negras,
// así cada jugador ve también las piezas decoradas del rival. El tablero no se
// toca: cada uno sigue viendo el suyo (el de su perfil).
let pieceStyleProbe = null;
const ART_VAR_KEYS = ['fill', 'line', 'sw', 'detail', 'shadow'];

// Elemento oculto con los atributos de ropa: el CSS resuelve ahí los colores y
// estilos finales (--style-*) y main.js los lee con getComputedStyle.
function getPieceStyleProbe() {
  if (pieceStyleProbe && pieceStyleProbe.isConnected) return pieceStyleProbe;
  const probe = document.createElement('span');
  probe.className = 'piece-style-probe';
  probe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(probe);
  pieceStyleProbe = probe;
  return probe;
}

function isDefaultPieceLook(look) {
  const l = look && typeof look === 'object' ? look : {};
  return (l.piezasEstilo || 'clasico') === 'clasico' && (l.piezas || 'clasicas') === 'clasicas';
}

// Valores CSS de una ropa de piezas. Devuelve null para las negras con la ropa
// clásica por defecto: así se quedan con su aspecto oscuro de siempre.
function resolveOnlinePieceStyle(look, side) {
  const clean = cleanLookIds(look);
  if (side === 'b' && isDefaultPieceLook(clean)) return null;
  const probe = getPieceStyleProbe();
  probe.dataset.piezasEstilo = clean.piezasEstilo;
  probe.dataset.piezas = clean.piezas;
  const cs = getComputedStyle(probe);
  const style = {};
  for (const key of ART_VAR_KEYS) {
    style[key] = cs.getPropertyValue(`--style-${key}`).trim();
  }
  return style;
}

function setOnlineArtVars(el, prefix, style) {
  if (!el) return;
  for (const key of ART_VAR_KEYS) {
    const prop = `--${prefix}-art-${key}`;
    if (style && style[key]) el.style.setProperty(prop, style[key]);
    else el.style.removeProperty(prop);
  }
}

// Contenedores que pueden tener piezas dentro (tablero, pieza arrastrada,
// capturas y ventana de coronación).
function onlineLookTargets() {
  return [boardEl, ghostEl, promoEl, capturedByPlayerEl, capturedByOpponentEl];
}

// Aplica la ropa de piezas de los dos bandos (looks.w = blancas, looks.b = negras).
function applyOnlinePieceLooks(looks) {
  const active = getActiveProfile();
  const fallback = active && active.look ? active.look : null;
  const whiteLook = looks?.w || (playerColor === 'w' ? fallback : null);
  const blackLook = looks?.b || (playerColor === 'b' ? fallback : null);
  const whiteStyle = resolveOnlinePieceStyle(whiteLook, 'w');
  const blackStyle = resolveOnlinePieceStyle(blackLook, 'b');
  for (const el of onlineLookTargets()) {
    setOnlineArtVars(el, 'w', whiteStyle);
    setOnlineArtVars(el, 'b', blackStyle);
  }
}

// Vuelve a la ropa normal (partidas contra la IA: tus blancas con tu ropa y las
// negras clásicas, todo según el tema activo).
function clearOnlinePieceLooks() {
  for (const el of onlineLookTargets()) {
    setOnlineArtVars(el, 'w', null);
    setOnlineArtVars(el, 'b', null);
  }
}

function stopOnlineSession() {
  if (online) {
    clearTimeout(online.pollTimer);
    clearTimeout(online.moveTimeout);
    online.pollTimer = null;
    online.moveTimeout = null;
    online.token = (online.token || 0) + 1;
    clearOnlinePieceLooks();
  }
  online = null;
}

// Reconstruye la posición a partir de la lista de jugadas del servidor.
// prevCount = nº de entradas del servidor ya reflejadas en el tablero (para
// animar solo las nuevas); animateLast prepara la animación de la última jugada
// nueva. Las entradas con pass:true (tiempo agotado sin jaque) cambian el turno
// sin mover pieza.
function rebuildOnlinePosition(moves, { prevCount = 0, animateLast = false } = {}) {
  const list = Array.isArray(moves) ? moves : [];
  const pos = new Chess();
  const applied = [];
  let lastNew = null;
  for (let i = 0; i < list.length; i += 1) {
    const m = list[i] || {};
    if (m.pass) {
      try {
        pos.move('--');
      } catch {
        // si no se pudiera pasar, se sigue con la posición
      }
      continue;
    }
    let mv = null;
    try {
      const req = { from: m.from, to: m.to };
      if (m.promotion) req.promotion = m.promotion;
      mv = pos.move(req);
    } catch {
      mv = null;
    }
    if (!mv) continue;
    applied.push(mv);
    if (i >= prevCount) lastNew = mv;
  }
  game = pos;
  movesSan = applied.map((mv) => mv.san);
  capturedByWhite = [];
  capturedByBlack = [];
  for (const mv of applied) {
    if (!mv.captured) continue;
    if (mv.color === 'w') capturedByWhite.push(mv.captured);
    else capturedByBlack.push(mv.captured);
  }
  const lastEntry = list[list.length - 1] || null;
  const last = applied[applied.length - 1] || null;
  // Si la última entrada es un pase por tiempo, no se resalta ninguna casilla.
  lastMove = lastEntry && lastEntry.pass ? null : (last ? { from: last.from, to: last.to } : null);
  moveFx = null;
  if (animateLast && lastNew) prepareMoveFx(lastNew);
  return { applied: applied.length, lastNew };
}

// Sincroniza el perfil del rival (nombre, avatar, ropa…) si cambió mientras jugáis.
function syncOnlineOpponent(profile) {
  if (!online || !profile) return;
  const look = profile.look || {};
  const sig = JSON.stringify([
    profile.uid, profile.name, profile.title, profile.icon,
    look.piezasEstilo, look.piezas, look.tableroEstilo, look.tablero,
  ]);
  if (online.opponentSig === sig) return;
  const prevName = opponent?.name || '';
  online.opponentSig = sig;
  opponent = opponentFromProfile(profile);
  barOpponentEl.style.setProperty('--char', opponent.accent);
  if (oppBarAvatarEl) oppBarAvatarEl.innerHTML = avatarHtml(profile, 'is-bar');
  if (oppBarNameEl) oppBarNameEl.textContent = opponent.name;
  if (oppBarTagEl) oppBarTagEl.textContent = playerColor === 'w' ? 'Negras' : 'Blancas';
  capturedByOpponentEl.setAttribute('aria-label', `Piezas capturadas por ${opponent.name}`);
  if (comment) comment.setCharacter(opponent);
  if (prevName && prevName !== opponent.name && screen === 'game' && !gameOver) {
    flashHint(`Tu rival ahora se llama ${opponent.name}.`, 2300);
  }
}

// Aviso pasajero cuando el servidor acaba de aplicar un tiempo agotado.
function announceOnlineTimeout(entry) {
  if (!entry || !entry.timeout) return;
  if (entry.pass) {
    if (entry.by === playerColor) flashHint(`Se acabó tu tiempo (30 s): tu turno pasa a ${opponent.name}.`, 2800);
    else flashHint(`${opponent.name} se quedó sin tiempo (30 s): pierde su turno y te toca a ti.`, 2800);
  } else {
    const san = toSpanishSan(entry.san || '');
    if (entry.by === playerColor) flashHint(`Se acabó tu tiempo en jaque: se jugó ${san} por ti.`, 2800);
    else flashHint(`${opponent.name} se quedó sin tiempo en jaque y se jugó ${san}.`, 2800);
  }
}

// Prepara la interfaz para el turno que toque según el color del jugador local.
function onlineTurnSetup() {
  if (!online || gameOver) return;
  clearSlowNudge();
  // El reloj de turno online es solo visual: el servidor decide si se agota.
  clearTimeout(turnTimer);
  turnTimer = null;
  turnDeadline = 0;
  turnPausedRemaining = null;
  turnOwner = null;
  if (game.turn() === playerColor) {
    phase = 'player';
    renderAll();
    scheduleRiskPrewarm();
    scheduleOnlinePoll(1800);
  } else {
    phase = 'thinking';
    renderAll();
    scheduleOnlinePoll(800);
  }
  if (!turnTicker) turnTicker = setInterval(updateClockDisplay, 250);
  updateClockDisplay();
}

function scheduleOnlinePoll(delay) {
  if (gameMode !== 'online' || !online || gameOver) return;
  const token = online.token;
  if (online.pollTimer) clearTimeout(online.pollTimer);
  const wait = delay ?? (online.sending ? 700 : phase === 'player' ? 1800 : 800);
  online.pollTimer = setTimeout(async () => {
    if (!online || online.token !== token) return;
    online.pollTimer = null;
    if (screen !== 'game' || gameMode !== 'online' || gameOver) return;
    await onlinePollOnce(token);
    if (online && online.token === token && !gameOver && screen === 'game' && gameMode === 'online' && !online.pollTimer) {
      scheduleOnlinePoll();
    }
  }, wait);
}

async function onlinePollOnce(token) {
  if (!online || online.token !== token || screen !== 'game' || gameMode !== 'online' || gameOver) return;
  if (online.ending) return; // se está terminando la partida desde la sala
  if (online.sending) return; // esperando la respuesta de nuestra jugada
  const id = online.gameId;
  const res = await fetchGameState(id);
  if (!online || online.token !== token || screen !== 'game' || gameMode !== 'online' || gameOver) return;
  if (res?.ok && res.game) {
    online.failCount = 0;
    const state = res.game;
    const serverCount = Array.isArray(state.moves) ? state.moves.length : 0;
    if (online.needsResync || serverCount < online.appliedMoves) {
      // El tablero local no coincide con el servidor: se reemplaza por el del servidor.
      online.needsResync = false;
      syncOnlineState(state, { replace: true });
      return;
    }
    const hasNewMoves = serverCount > online.appliedMoves;
    const hasNewStatus = (state.status || 'active') !== (online.status || 'active')
      || (Number(state.seq) || 0) !== (Number(online.seq) || 0);
    if (hasNewMoves || hasNewStatus) {
      syncOnlineState(state);
    } else {
      // Mismo tablero: se refrescan el reloj del turno y el perfil del rival.
      if (typeof state.turnRemainingMs === 'number') {
        online.turnRemainingMs = Math.max(0, state.turnRemainingMs);
        online.turnSyncAt = Date.now();
      }
      syncOnlineOpponent(state.opponent);
      updateClockDisplay();
    }
  } else if (res && (res.error === 'not_found' || res.error === 'forbidden')) {
    gameOver = true;
    phase = 'over';
    stopTurnClock();
    clearTimeout(online.pollTimer);
    online.pollTimer = null;
    flashHint('La partida online ya no está disponible.', 3200);
  } else {
    online.failCount = (online.failCount || 0) + 1;
    // Tras varios fallos seguidos (red móvil inestable) se fuerza una
    // reconstrucción completa desde el servidor en cuanto vuelva la conexión.
    if (online.failCount >= 3) online.needsResync = true;
  }
}

// Aplica un estado del servidor al tablero local. replace=true reconstruye todo
// desde cero (resincronización); si no, solo anima las jugadas nuevas.
function syncOnlineState(state, { replace = false } = {}) {
  if (!online || !state) return;
  // Ropa de piezas de los dos jugadores (se refresca en cada estado del servidor,
  // así se ve aunque el rival cambie su ropa entre partidas o durante la partida).
  if (state.looks && typeof state.looks === 'object') {
    online.looks = { w: state.looks.w || null, b: state.looks.b || null };
    applyOnlinePieceLooks(online.looks);
  }
  // Reloj de turno que manda el servidor (tiempo restante del turno actual).
  if (typeof state.turnRemainingMs === 'number') {
    online.turnRemainingMs = Math.max(0, state.turnRemainingMs);
    online.turnSyncAt = Date.now();
  }
  syncOnlineOpponent(state.opponent);
  const list = Array.isArray(state.moves) ? state.moves : [];
  const serverSeq = Number(state.seq) || 0;
  const status = state.status || 'active';
  // Si el servidor confirma exactamente lo que ya hay en pantalla (por ejemplo,
  // el acuse de nuestra propia jugada), no se redibuja para no cortar animaciones.
  const samePosition = !replace
    && status === 'active'
    && serverSeq === (Number(online.seq) || 0)
    && list.length === online.appliedMoves;
  if (samePosition && online.appliedMoves > 0) {
    online.status = status;
    online.winnerUid = state.winnerUid || null;
    online.result = state.result || null;
    online.sending = false;
    online.needsResync = false;
    if (!gameOver && game.isGameOver()) {
      finishOnlineGame(state);
      return;
    }
    onlineTurnSetup();
    return;
  }

  const prevCount = replace ? 0 : (Number(online.appliedMoves) || 0);
  const prevSeq = Number(online.seq) || 0;
  const animateLast = !replace && prevCount > 0 && list.length > prevCount;
  rebuildOnlinePosition(list, { prevCount, animateLast });
  online.appliedMoves = list.length;
  online.seq = serverSeq;
  online.status = status;
  online.winnerUid = state.winnerUid || null;
  online.result = state.result || null;
  online.sending = false;
  online.needsResync = false;
  if (!promoEl.hidden) {
    pendingPromotion = null;
    promoEl.hidden = true;
  }

  // Partida cancelada porque el rival (o yo) la abandonó o se desconectó.
  if (online.status === 'aborted' || String(online.result || '').startsWith('abandoned')) {
    handleAbandonedOnlineGame(state);
    return;
  }
  if (online.status !== 'active' || game.isGameOver()) {
    finishOnlineGame(state);
    return;
  }
  // Aviso si entre las jugadas nuevas hubo un tiempo agotado (pase o jugada en jaque).
  if (!replace && list.length > prevCount) {
    const timed = [...list.slice(prevCount)].reverse().find((m) => m && m.timeout);
    if (timed) announceOnlineTimeout(timed);
  }
  onlineTurnSetup();
  if (prevSeq === serverSeq && !animateLast && !replace) renderAll();
}

function commitOnlinePlayerMove(request) {
  if (!online || phase !== 'player' || gameOver || online.sending || online.ending) return;
  let mv;
  try {
    mv = game.move(request);
  } catch (err) {
    console.warn('[Chess Global] Jugada online rechazada:', err?.message || err);
    renderAll();
    return;
  }
  recordMove(mv);
  lastMove = { from: mv.from, to: mv.to };
  prepareMoveFx(mv);
  clearSlowNudge();
  clearTurnTimers();
  const token = online.token;
  const myGameId = online.gameId;
  // Se aplica al momento en el tablero (optimista) y se envía al servidor.
  online.sending = true;
  online.appliedMoves = (Number(online.appliedMoves) || 0) + 1;
  online.seq = (Number(online.seq) || 0) + 1;
  onlineTurnSetup(); // pasa a «pensando» (turno del rival) y programa el sondeo
  // Red móvil colgada: si la respuesta no llega a tiempo, se deja de esperar y
  // se vuelve a pedir el estado real al servidor (el sondeo no queda bloqueado).
  clearTimeout(online.moveTimeout);
  online.moveTimeout = setTimeout(() => {
    online.moveTimeout = null;
    if (!online || online.token !== token || online.gameId !== myGameId || gameOver) return;
    if (!online.sending) return;
    online.sending = false;
    online.needsResync = true;
    onlinePollOnce(token).then(() => {
      if (online && online.token === token && !gameOver && screen === 'game' && gameMode === 'online' && !online.pollTimer) {
        scheduleOnlinePoll();
      }
    });
  }, 8000);

  (async () => {
    const res = await sendGameMove(myGameId, { from: request.from, to: request.to, promotion: request.promotion });
    if (!online || online.token !== token || online.gameId !== myGameId || gameOver) return;
    clearTimeout(online.moveTimeout);
    online.moveTimeout = null;
    online.sending = false;
    if (res?.ok && res.game) {
      syncOnlineState(res.game);
      if (online && !online.pollTimer) scheduleOnlinePoll();
      return;
    }
    if (
      res
      && (res.error === 'illegal_move'
        || res.error === 'not_your_turn'
        || res.error === 'game_over'
        || res.error === 'turn_timeout'
        || res.error === 'conflict')
    ) {
      // El servidor no aceptó la jugada (o se agotó el tiempo / otra petición se
      // adelantó): se recupera su estado y se reemplaza el tablero local.
      online.needsResync = true;
      online.appliedMoves = 0; // fuerza la reconstrucción completa
      if (res.error !== 'turn_timeout' && res.error !== 'conflict') {
        flashHint('La partida se ha actualizado con el estado del servidor.', 2400);
      }
      await onlinePollOnce(token);
      if (online && online.token === token && !gameOver && screen === 'game' && !online.pollTimer) scheduleOnlinePoll();
      return;
    }
    // Sin conexión o error pasajero: el sondeo volverá a pedir el estado al servidor.
    online.needsResync = true;
    if (res?.error === 'db_not_ready') flashHint('El multijugador no está disponible ahora mismo.', 2800);
    else flashHint('No se pudo enviar la jugada. Reintentando…', 2400);
    scheduleOnlinePoll(1300);
  })();
}

function finishOnlineGame(state = null) {
  if (!online || online.recorded) return;
  online.recorded = true;
  clearTimeout(online.pollTimer);
  online.pollTimer = null;
  // La partida ya terminó: se sale de la cola para que no se reanude al recargar.
  cancelMatch().catch(() => {});
  clearSlowNudge();
  stopTurnClock();
  if (dragging) endDrag();
  gameOver = true;
  phase = 'over';
  syncRoomEndButton();

  const name = opponent.name || 'tu rival';
  const winnerUid = state?.winnerUid || online.winnerUid || null;
  const serverResult = state?.result || online.result || '';
  let tone = 'draw';
  if (winnerUid) {
    tone = currentUser && winnerUid === currentUser.uid ? 'win' : 'lose';
  } else if (game.isCheckmate()) {
    const winnerColor = game.turn() === 'w' ? 'b' : 'w';
    tone = winnerColor === playerColor ? 'win' : 'lose';
  }
  const mate = game.isCheckmate() || serverResult === 'checkmate';
  let title;
  let subtitle;
  if (tone === 'win') {
    title = mate ? `¡Jaque mate! Le ganaste a ${name}` : `¡Ganaste contra ${name}!`;
    subtitle = mate
      ? `Le diste jaque mate a ${name}. Buen cálculo y mejor paciencia.`
      : `${name} no pudo seguir la partida. ¡Buen trabajo!`;
  } else if (tone === 'lose') {
    title = mate ? `Jaque mate de ${name}` : `Perdiste contra ${name}`;
    subtitle = mate
      ? `${name} protegió su rey y atacó sin piedad. La próxima es tuya.`
      : `${name} ganó esta partida online. La próxima es tuya.`;
  } else if (serverResult === 'stalemate' || game.isStalemate()) {
    title = 'Tablas por ahogado';
    subtitle = 'Tu rey no está en jaque, pero no le quedan jugadas legales.';
  } else if (serverResult === 'repetition' || game.isThreefoldRepetition()) {
    title = 'Tablas por repetición';
    subtitle = 'La misma posición apareció tres veces. Nadie quiso arriesgar.';
  } else if (serverResult === 'insufficient' || game.isInsufficientMaterial()) {
    title = 'Tablas por material insuficiente';
    subtitle = 'Ya no queda material suficiente para dar jaque mate.';
  } else {
    title = 'Tablas';
    subtitle = 'La partida terminó en tablas.';
  }
  result = { title, subtitle, tone, online: true };

  const memoryOutcome = tone === 'win' ? 'playerWin' : tone === 'lose' ? 'opponentWin' : 'draw';
  recordProfileGame(memoryOutcome);
  queueProfileSync();
  if (comment) comment.hide();

  clearTimeout(resultTimer);
  clearTimeout(endSpeechTimer);
  resultTimer = setTimeout(function waitForHop() {
    if (!gameOver || screen !== 'game') return;
    const remaining = hopEndsAt - Date.now();
    if (remaining > 0) {
      resultTimer = setTimeout(waitForHop, remaining + 180);
      return;
    }
    showResultOverlay();
  }, 900);
}

// La partida online se canceló: el rival recargó/cerró la app (abandono) o dejó
// de dar señales (desconexión). Al que se queda se le muestra una ventana flotante
// con «Volver al inicio»; si era una sala, además se ve quién salió o quién quedó
// como «Desconectado». No cuenta como victoria ni derrota.
function handleAbandonedOnlineGame(state = null) {
  if (!online || online.abandoned) return;
  online.abandoned = true;
  clearTimeout(online.pollTimer);
  online.pollTimer = null;
  online.token = (online.token || 0) + 1; // invalida jugadas/sondeos en curso
  if (dragging) endDrag();
  promoEl.hidden = true;
  clearSlowNudge();
  stopTurnClock();
  clearTimeout(resultTimer);
  clearTimeout(endSpeechTimer);
  if (hintEl) hintEl.hidden = true;
  if (comment) comment.hide();
  gameOver = true;
  phase = 'over';
  syncRoomEndButton();
  // La partida ya no existe: fuera de la cola.
  cancelMatch().catch(() => {});

  const winnerUid = state?.winnerUid || online.winnerUid || null;
  const meUid = currentUser?.uid || '';
  // Si el que se quedó soy yo, aviso flotante; si fui yo quien se fue, al inicio.
  if (!winnerUid || winnerUid !== meUid) {
    if (screen === 'game') showMenu('home');
    return;
  }
  const disconnect = (state?.result || online.result) === 'abandoned_disconnect';
  result = {
    abandoned: true,
    reason: disconnect ? 'disconnect' : 'leave',
    fromRoom: Boolean(online.fromRoom),
  };
  showAbandonedOverlay();
}

const ABANDON_ICON = '<svg viewBox="0 0 24 24" width="46" height="46" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h.01"/><path d="M8.5 16.43a5 5 0 0 1 7 0"/><path d="M5 12.86a10 10 0 0 1 5.17-2.69"/><path d="M19 12.86a10 10 0 0 0-2.01-1.52"/><path d="M2 8.82a15 15 0 0 1 4.18-2.64"/><path d="M22 8.82a15 15 0 0 0-11.29-3.76"/><path d="m2 2 20 20"/></svg>';

// Ficha de jugador dentro de la ventana de partida cancelada (para salas).
function abandonPlayerCard(profile, isMe, offline = false) {
  const local = isMe ? getActiveProfile() : null;
  const view = local
    ? { ...profile, name: local.name, title: local.title, icon: local.icon, look: local.look }
    : profile;
  const name = isMe ? 'Tú' : `@${view.name}`;
  const sub = isMe ? (view.title || 'Tú') : (view.title || 'Jugador');
  const cls = ['room-player', isMe ? 'is-me' : '', offline ? 'is-offline' : ''].filter(Boolean).join(' ');
  const chip = offline ? 'Desconectado' : 'En la sala';
  return `
    <div class="${cls}">
      ${avatarHtml(view, 'is-lg')}
      <span class="room-player-name">${escHtml(name)}</span>
      <span class="room-player-sub">${escHtml(sub)}</span>
      <span class="room-player-ready">${chip}</span>
    </div>`;
}

function showAbandonedOverlay() {
  if (!result || !result.abandoned) return;
  const name = opponent?.name || 'tu rival';
  const reason = result.reason;
  const fromRoom = result.fromRoom;
  const mine = getActiveProfile();
  const oppProfile = opponent?.profile
    ? { ...opponent.profile, name: opponent.profile.name || name, icon: opponent.profile.icon || 'peon' }
    : { name, title: '', icon: 'peon', look: null };
  let roomHtml = '';
  if (fromRoom) {
    const oppCard = reason === 'disconnect' ? abandonPlayerCard(oppProfile, false, true) : '';
    roomHtml = `
      <div class="abandon-room">
        <p class="abandon-room-title">Sala de 2 jugadores</p>
        <div class="room-players${reason === 'disconnect' ? '' : ' is-single'}">
          ${abandonPlayerCard(mine, true)}
          ${reason === 'disconnect' ? `<span class="room-vs" aria-hidden="true">VS</span>${oppCard}` : ''}
        </div>
        <p class="abandon-room-note">${reason === 'disconnect'
          ? `@${escHtml(name)} se ha desconectado de la app.`
          : `@${escHtml(name)} salió de la sala.`}</p>
      </div>`;
  }
  const disconnectNote = reason === 'disconnect' && !fromRoom
    ? '<br><span class="abandon-extra">Se ha desconectado de la app.</span>'
    : '';
  resultEl.className = 'overlay result tone-lose abandon-overlay';
  resultEl.innerHTML = `
    <div class="overlay-card abandon-card" role="dialog" aria-modal="true" aria-labelledby="resultTitle">
      <div class="result-glyph" aria-hidden="true">${ABANDON_ICON}</div>
      <h3 id="resultTitle">Se canceló la partida</h3>
      <p>Se canceló la partida por el usuario @${escHtml(name)}.${disconnectNote}</p>
      ${roomHtml}
      <button type="button" class="btn btn-primary" data-action="abandon-home">Volver al inicio</button>
    </div>`;
  resultEl.hidden = false;
  const homeBtn = resultEl.querySelector('[data-action="abandon-home"]');
  if (homeBtn) homeBtn.focus({ preventScroll: true });
}

// El botón «Terminar Partida» solo se ve en partidas de sala (no en Online Mode).
function syncRoomEndButton() {
  if (!roomEndBtn) return;
  const visible = Boolean(
    screen === 'game'
    && gameMode === 'online'
    && online
    && online.fromRoom
    && online.status === 'active'
    && !online.abandoned
    && !online.ending
    && !gameOver,
  );
  roomEndBtn.hidden = !visible;
  if (visible) roomEndBtn.disabled = false;
  // En partida de sala el tablero se ajusta un poco para dejar sitio al botón
  // sin que aparezca scrollbar.
  document.body.classList.toggle('is-room-game', visible);
}

// Empieza una partida online con el estado que da el servidor:
// { gameId, color, moves, fen, seq, turn, status, winnerUid, result, lastMove, opponent, looks }.
function startOnlineGame(gs, { fromRoom = false } = {}) {
  if (!gs || !gs.gameId || !currentUser) return;
  // Si veníamos de la búsqueda, se para el sondeo pero sin salir de la cola:
  // la fila de la cola guarda la partida para poder reanudarla si se recarga.
  stopSearchLoop(false);
  stopOnlineSession();

  sessionId += 1;
  gameId += 1;
  if (opponentAbort) {
    opponentAbort.abort();
    opponentAbort = null;
  }
  clearTimeout(resultTimer);
  clearTimeout(hintFlashTimer);
  clearTimeout(endSpeechTimer);
  clearSlowNudge();
  stopTurnClock();

  gameMode = 'online';
  playerColor = gs.color === 'b' ? 'b' : 'w';
  boardFlipped = playerColor === 'b';
  opponent = opponentFromProfile(gs.opponent);

  screen = 'game';
  bgChess.setActive(false);
  menuViewEl.hidden = true;
  gameViewEl.hidden = false;

  phase = 'thinking';
  gameOver = false;
  result = null;

  dragging = false;
  activePointerId = null;
  selectedSquare = null;
  hoverSquare = null;
  legalTargets = new Map();
  pendingPromotion = null;
  document.body.classList.remove('is-dragging');
  hideGhost();
  promoEl.hidden = true;

  lastMove = null;
  lastPlayerMoveUci = '';
  movesSan = [];
  capturedByWhite = [];
  capturedByBlack = [];
  idleStep = 0;
  lastOpponentSpeechAt = 0;
  recentOpponentLines = [];
  leavingDots = [];
  clearTimeout(leavingDotsTimer);
  leavingDotsTimer = null;
  hopEndsAt = 0;
  moveFx = null;

  // Aspecto de los jugadores: el rival es otro jugador real (su avatar con su ropa)
  // y «Tú» usa tu foto de perfil de siempre.
  barOpponentEl.style.setProperty('--char', opponent.accent);
  oppBarAvatarEl.innerHTML = gs.opponent ? avatarHtml(gs.opponent, 'is-bar') : avatarMarkup(getCharacter('lucas'));
  renderPlayerBarAvatar();
  oppBarNameEl.textContent = opponent.name;
  if (oppBarTagEl) oppBarTagEl.textContent = playerColor === 'w' ? 'Negras' : 'Blancas';
  if (playerBarTagEl) playerBarTagEl.textContent = playerColor === 'w' ? 'Blancas' : 'Negras';
  capturedByOpponentEl.setAttribute('aria-label', `Piezas capturadas por ${opponent.name}`);
  if (comment) {
    comment.setCharacter(opponent);
    comment.hide();
  }

  promoEl.hidden = true;
  resultEl.hidden = true;
  resultEl.innerHTML = '';
  if (hintEl) {
    hintEl.classList.remove('is-alert');
    hintEl.hidden = true;
  }
  barPlayerEl.classList.remove('is-turn');
  barOpponentEl.classList.remove('is-turn');

  online = {
    gameId: gs.gameId,
    color: playerColor,
    seq: 0,
    appliedMoves: 0,
    token: ++onlineToken,
    pollTimer: null,
    sending: false,
    needsResync: false,
    failCount: 0,
    recorded: false,
    status: 'active',
    winnerUid: null,
    result: null,
    fromRoom: Boolean(fromRoom),
    abandoned: false,
    opponentSig: '',
    turnRemainingMs: Number(gs.turnRemainingMs) || 30000,
    turnSyncAt: Date.now(),
    looks: gs.looks && typeof gs.looks === 'object' ? { w: gs.looks.w || null, b: gs.looks.b || null } : null,
  };
  syncRoomEndButton();
  if (online.looks) applyOnlinePieceLooks(online.looks);

  updateSquareSize();
  syncOnlineState(gs, { replace: true });
  if (screen === 'game' && gameMode === 'online' && !gameOver) {
    flashHint(
      playerColor === 'w' ? 'Partida online: juegas con las blancas.' : 'Partida online: juegas con las negras.',
      2300,
    );
  }
}

function finishGame() {
  gameOver = true;
  phase = 'over';
  clearSlowNudge();
  stopTurnClock();
  const name = opponent.name;

  let title;
  let subtitle;
  let tone;

  if (game.isCheckmate()) {
    const playerWon = game.turn() !== playerColor;
    if (playerWon) {
      title = `¡Jaque mate! Le ganaste a ${name}`;
      subtitle = `Le diste jaque mate a ${name}. Buen cálculo y mejor paciencia.`;
      tone = 'win';
    } else {
      title = `Jaque mate de ${name}`;
      subtitle = `${name} protegió su rey y atacó sin piedad. La próxima es tuya.`;
      tone = 'lose';
    }
  } else if (game.isStalemate()) {
    title = 'Tablas por ahogado';
    subtitle = 'Tu rey no está en jaque, pero no le quedan jugadas legales.';
    tone = 'draw';
  } else if (game.isThreefoldRepetition()) {
    title = 'Tablas por repetición';
    subtitle = 'La misma posición apareció tres veces. Nadie quiso arriesgar.';
    tone = 'draw';
  } else if (game.isInsufficientMaterial()) {
    title = 'Tablas por material insuficiente';
    subtitle = 'Ya no queda material suficiente para dar jaque mate.';
    tone = 'draw';
  } else {
    title = 'Tablas';
    subtitle = 'La partida terminó en tablas.';
    tone = 'draw';
  }

  result = { title, subtitle, tone };

  const memoryOutcome = tone === 'win' ? 'playerWin' : tone === 'lose' ? 'opponentWin' : 'draw';
  finishGameMemory(opponent.id, memoryOutcome);
  // Estadísticas del perfil (partidas, ganadas, perdidas, tablas y seguidores).
  recordProfileGame(memoryOutcome);
  queueProfileSync();
  const commentOutcome = tone === 'win' ? 'oppLose' : tone === 'lose' ? 'oppWin' : 'draw';

  clearTimeout(resultTimer);
  clearTimeout(endSpeechTimer);
  const token = sessionId;
  resultTimer = setTimeout(function waitForHop() {
    if (!gameOver) return;
    // Si la pieza final todavía está saltando de casilla en casilla, espera a que acabe.
    const remaining = hopEndsAt - Date.now();
    if (remaining > 0) {
      resultTimer = setTimeout(waitForHop, remaining + 180);
      return;
    }
    showResultOverlay();
  }, 950);
  endSpeechTimer = setTimeout(() => {
    if (token === sessionId && gameOver) announceGameEnd(commentOutcome);
  }, 1200);
}

function showResultOverlay() {
  if (!result) return;
  const glyph = result.tone === 'win'
    ? `<span class="result-piece">${pieceArt('q')}</span>`
    : result.tone === 'lose'
      ? `<span class="result-piece">${pieceArt('k')}</span>`
      : '½';
  const isOnlineResult = Boolean(result.online);
  const againAction = isOnlineResult ? 'online-again' : 'again';
  const againLabel = isOnlineResult ? 'Buscar otra partida' : 'Jugar otra vez';
  resultEl.className = `overlay result tone-${result.tone}`;
  resultEl.innerHTML = `
    <div class="overlay-card" role="dialog" aria-modal="true" aria-labelledby="resultTitle">
      <div class="result-glyph" aria-hidden="true">${glyph}</div>
      <h3 id="resultTitle">${escHtml(result.title)}</h3>
      <p>${escHtml(result.subtitle)}</p>
      <button type="button" class="btn btn-primary" data-action="${againAction}">${againLabel}</button>
      <button type="button" class="btn btn-soft" data-action="menu">Volver al menú</button>
    </div>`;
  resultEl.hidden = false;
  const again = resultEl.querySelector(`[data-action="${againAction}"]`);
  if (again) again.focus({ preventScroll: true });
}

// Foto de perfil del jugador en la barra de partida: exactamente la misma que la
// del botón de perfil del menú (pieza + ropa del perfil + casilla oscura del tablero).
function renderPlayerBarAvatar() {
  if (!playerBarAvatarEl) return;
  const profile = getActiveProfile();
  const look = profile.look || DEFAULT_LOOK;
  const style = {
    piezasEstilo: look.piezasEstilo || DEFAULT_LOOK.piezasEstilo,
    piezas: look.piezas || DEFAULT_LOOK.piezas,
    tableroEstilo: look.tableroEstilo || DEFAULT_LOOK.tableroEstilo,
    tablero: look.tablero || DEFAULT_LOOK.tablero,
  };
  playerBarAvatarEl.innerHTML = `<span class="perfil-avatar is-bar"
    data-piezas-estilo="${style.piezasEstilo}"
    data-piezas="${style.piezas}"
    data-tablero-estilo="${style.tableroEstilo}"
    data-tablero="${style.tablero}"><span class="piece w" aria-hidden="true">${pieceArt(pieceTypeFromIcon(profile.icon))}</span></span>`;
}

function showMenu(view = 'home') {
  sessionId += 1;
  gameId += 1;
  if (opponentAbort) {
    opponentAbort.abort();
    opponentAbort = null;
  }
  stopSearchLoop(true);
  stopOnlineSession();
  gameMode = 'ai';
  playerColor = 'w';
  boardFlipped = false;
  clearTimeout(resultTimer);
  clearTimeout(hintFlashTimer);
  if (hintEl) hintEl.hidden = true;
  clearTimeout(endSpeechTimer);
  clearSlowNudge();
  stopTurnClock();

  if (dragging) endDrag();
  leavingDots = [];
  clearTimeout(leavingDotsTimer);
  leavingDotsTimer = null;
  hopEndsAt = 0;
  selectedSquare = null;
  hoverSquare = null;
  legalTargets = new Map();

  screen = 'menu';
  phase = 'menu';
  gameOver = false;
  pendingPromotion = null;
  syncRoomEndButton();

  promoEl.hidden = true;
  resultEl.hidden = true;
  resultEl.innerHTML = '';
  document.body.classList.remove('is-dragging');
  hideGhost();

  if (comment) comment.hide();
  gameViewEl.hidden = true;
  menuViewEl.hidden = false;
  menu.show(view);
}

function startGame(characterId) {
  const next = getCharacter(characterId);
  saveSelectedCharacterId(next.id);
  // Si había una sala abierta, se sale de ella antes de empezar otra partida.
  if (rooms && rooms.isActive && rooms.isActive()) rooms.leaveActiveRoom();

  sessionId += 1;
  gameId += 1;
  if (opponentAbort) {
    opponentAbort.abort();
    opponentAbort = null;
  }
  stopOnlineSession();
  gameMode = 'ai';
  playerColor = 'w';
  boardFlipped = false;
  clearTimeout(resultTimer);
  clearTimeout(hintFlashTimer);
  clearTimeout(endSpeechTimer);
  clearSlowNudge();
  stopTurnClock();
  syncRoomEndButton();

  opponent = next;
  screen = 'game';
  bgChess.setActive(false);
  menuViewEl.hidden = true;
  gameViewEl.hidden = false;

  game = new Chess();
  phase = 'player';
  gameOver = false;
  result = null;

  dragging = false;
  activePointerId = null;
  selectedSquare = null;
  hoverSquare = null;
  legalTargets = new Map();
  pendingPromotion = null;
  document.body.classList.remove('is-dragging');
  hideGhost();

  lastMove = null;
  lastPlayerMoveUci = '';
  movesSan = [];
  capturedByWhite = [];
  capturedByBlack = [];
  idleStep = 0;
  lastOpponentSpeechAt = 0;
  recentOpponentLines = [];
  leavingDots = [];
  clearTimeout(leavingDotsTimer);
  leavingDotsTimer = null;
  hopEndsAt = 0;

  // Aspecto de los jugadores en la interfaz: el rival usa su avatar de siempre y
  // «Tú» usa la misma foto de perfil que sale fuera del menú (tu pieza con tu ropa
  // sobre la casilla oscura de tu tablero).
  barOpponentEl.style.setProperty('--char', opponent.accent);
  oppBarAvatarEl.innerHTML = avatarMarkup(opponent);
  renderPlayerBarAvatar();
  oppBarNameEl.textContent = opponent.name;
  if (oppBarTagEl) oppBarTagEl.textContent = 'Negras';
  if (playerBarTagEl) playerBarTagEl.textContent = 'Blancas';
  capturedByOpponentEl.setAttribute('aria-label', `Piezas capturadas por ${opponent.name}`);
  if (comment) comment.setCharacter(opponent);

  promoEl.hidden = true;
  resultEl.hidden = true;
  resultEl.innerHTML = '';
  if (hintEl) {
    hintEl.classList.remove('is-alert');
    hintEl.hidden = true;
  }
  barPlayerEl.classList.remove('is-turn');
  barOpponentEl.classList.remove('is-turn');

  // Memoria de la partida (para saludar como «otra vez por aquí» y llevar el registro)
  const previous = beginGameMemory(opponent.id);

  updateSquareSize();
  beginPlayerTurn();

  commentOnStart(previous);
}

// ---------------------------------------------------------------- eventos
boardEl.addEventListener('pointerdown', onPointerDown);
boardEl.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('pointermove', onPointerMove);
window.addEventListener('pointerup', onPointerUp);
window.addEventListener('pointercancel', onPointerCancel);
window.addEventListener('blur', () => {
  if (dragging) endDrag();
});

resultEl.addEventListener('click', (e) => {
  const btn = e.target.closest ? e.target.closest('[data-action]') : null;
  if (!btn) return;
  if (btn.dataset.action === 'again') startGame(opponent.id);
  else if (btn.dataset.action === 'online-again') {
    // Revancha online: se vuelve a buscar otra partida.
    showMenu('home');
    startOnlineSearch();
  } else if (btn.dataset.action === 'abandon-home') {
    showMenu('home');
  } else if (btn.dataset.action === 'menu') showMenu('home');
});

// «Terminar Partida» (solo partidas de sala): cancela la partida, cierra la sala,
// avisa al rival y vuelve a Inicio. El rival ve el aviso de partida cancelada.
if (roomEndBtn) {
  roomEndBtn.addEventListener('click', async () => {
    if (!online || !online.fromRoom || gameOver || online.abandoned || online.ending) return;
    if (screen !== 'game' || gameMode !== 'online') return;
    const current = online;
    const gameId = current.gameId;
    current.ending = true;
    roomEndBtn.disabled = true;
    clearTimeout(current.pollTimer);
    current.pollTimer = null;
    const res = await leaveGame(gameId).catch(() => null);
    if (!online || online !== current) {
      roomEndBtn.disabled = false;
      syncRoomEndButton();
      return;
    }
    if (!res?.ok) {
      current.ending = false;
      roomEndBtn.disabled = false;
      flashHint('No se pudo terminar la partida. Inténtalo de nuevo.', 2600);
      if (!current.pollTimer && screen === 'game' && !gameOver) scheduleOnlinePoll(700);
      return;
    }
    current.abandoned = true;
    current.status = 'aborted';
    roomEndBtn.disabled = false;
    showMenu('home');
    if (notifications) notifications.refresh().catch(() => {});
    if (rooms) rooms.refreshPendingNow();
  });
}

if ('ResizeObserver' in window) {
  new ResizeObserver(updateSquareSize).observe(boardEl);
} else {
  window.addEventListener('resize', updateSquareSize);
}
// Si la página se desplaza a mitad de arrastre, el rect del tablero se recalcula.
window.addEventListener('scroll', () => { boardRect = null; }, { passive: true });
// Al cerrar o recargar la pestaña: si hay una partida online en curso, se avisa
// al servidor para cancelarla y que el rival reciba el aviso; además se libera el worker.
window.addEventListener('pagehide', () => {
  if (screen === 'game' && gameMode === 'online' && online && !gameOver && !online.abandoned && online.status === 'active') {
    sendGameLeaveBeacon(online.gameId);
  }
  try {
    engineWorker?.terminate();
  } catch {
    // nada
  }
  engineWorker = null;
});

// Sincronización continua al volver a la pestaña o recuperar el foco: sondea al
// momento la partida online, la sala/invitaciones pendientes y los seguidores.
let lastFocusSyncAt = 0;
function syncOnFocus() {
  if (document.visibilityState === 'hidden' || !currentUser) return;
  if (gameMode === 'online' && online && screen === 'game' && !gameOver) {
    scheduleOnlinePoll(40);
  }
  if (rooms) rooms.refreshNow();
  if (notifications) notifications.refresh();
  if (social && Date.now() - lastFocusSyncAt > 8000) {
    lastFocusSyncAt = Date.now();
    social.refreshCounts();
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') syncOnFocus();
});
window.addEventListener('focus', syncOnFocus);
// Móvil: al volver desde otra app (bfcache) o al recuperar la red, se sincroniza
// al momento sin esperar al siguiente sondeo.
window.addEventListener('pageshow', (e) => {
  if (e.persisted) syncOnFocus();
});
window.addEventListener('online', syncOnFocus);

// ---------------------------------------------------------------- búsqueda de partida online
// Para el sondeo de la búsqueda sin tocar la cola (leaveQueue=false) o saliendo de ella.
function stopSearchLoop(leaveQueue = true) {
  const wasActive = searchActive;
  searchActive = false;
  searchToken += 1;
  clearTimeout(searchTimer);
  searchTimer = null;
  clearInterval(searchTicker);
  searchTicker = null;
  searchPhase = 'idle';
  searchNetFails = 0;
  if (leaveQueue && wasActive && isOnlineSignedIn()) cancelMatch().catch(() => {});
}

function finishSearchError(res) {
  stopSearchLoop(false);
  if (isOnlineSignedIn()) cancelMatch().catch(() => {});
  if (menu) {
    menu.setOnlineSearch({
      status: 'error',
      message: onlineErrorMessage(res, 'No se pudo buscar partida. Inténtalo de nuevo.'),
    });
  }
}

function scheduleSearchPoll(token) {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    searchTimer = null;
    if (!searchActive || token !== searchToken) return;
    const next = await pollMatch();
    if (!searchActive || token !== searchToken) return;
    if (!next || !next.ok) {
      // Fallo pasajero de red: seguir intentándolo unas cuantas veces.
      if (next && (next.error === 'network' || next.error === 'server_error')) {
        searchNetFails += 1;
        if (searchNetFails < 8) {
          scheduleSearchPoll(token);
          return;
        }
      }
      finishSearchError(next);
      return;
    }
    searchNetFails = 0;
    handleMatchResult(next, token);
  }, 1400);
}

function handleMatchResult(res, token) {
  if (!searchActive || token !== searchToken) return;
  if (res?.ok && res.status === 'matched' && res.game) {
    searchPhase = 'matched';
    if (menu) menu.setOnlineSearch({ status: 'matched' });
    // startOnlineGame para el sondeo sin salir de la cola (así se puede reanudar).
    startOnlineGame(res.game);
    return;
  }
  if (res?.ok && res.status === 'searching') {
    searchPhase = 'searching';
    if (menu) menu.setOnlineSearch({ status: 'searching', elapsedMs: Date.now() - searchStartedAt });
    scheduleSearchPoll(token);
    return;
  }
  if (res?.ok && res.status === 'idle') {
    // La fila de la cola se perdió (caducó por inactividad): volver a entrar.
    startMatch().then((again) => {
      if (!searchActive || token !== searchToken) return;
      handleMatchResult(again, token);
    });
    return;
  }
  finishSearchError(res);
}

async function startOnlineSearch() {
  if (!currentUser || !isOnlineSignedIn()) return;
  // Si ya hay una partida online en curso, no se busca otra.
  if (screen === 'game' && gameMode === 'online' && !gameOver) return;
  // Mientras estás en una sala no se busca partida (primero hay que salir de la sala).
  if (rooms && rooms.isActive && rooms.isActive()) return;
  if (screen !== 'menu') showMenu('online');
  stopSearchLoop(false);
  if (isOnlineSignedIn()) cancelMatch().catch(() => {});
  const token = ++searchToken;
  searchActive = true;
  searchPhase = 'connecting';
  searchStartedAt = Date.now();
  searchNetFails = 0;
  if (menu) {
    menu.show('online');
    menu.setOnlineSearch({ status: 'connecting', elapsedMs: 0 });
  }
  clearInterval(searchTicker);
  searchTicker = setInterval(() => {
    if (!searchActive || token !== searchToken || searchPhase !== 'searching') return;
    if (menu) menu.setOnlineSearch({ status: 'searching', elapsedMs: Date.now() - searchStartedAt });
  }, 1000);
  const res = await startMatch();
  if (!searchActive || token !== searchToken) return;
  handleMatchResult(res, token);
}

function cancelOnlineSearch() {
  stopSearchLoop(false);
  if (isOnlineSignedIn()) cancelMatch().catch(() => {});
  if (menu) menu.show('home');
}

// Al recargar la página o volver a abrir la app, cualquier partida online que
// hubiera quedado abierta se cancela (abandono): el rival recibe el aviso flotante.
async function abandonLeftoverOnlineGame(uid) {
  if (!currentUser || currentUser.uid !== uid || screen !== 'menu' || searchActive) return;
  const active = await fetchActiveGame();
  if (!currentUser || currentUser.uid !== uid || screen !== 'menu' || searchActive) return;
  if (active?.ok && active.game?.gameId) {
    await leaveGame(active.game.gameId);
    cancelMatch().catch(() => {});
  }
}

// ---------------------------------------------------------------- router de perfiles (#/u/usuario)
function readProfileHash() {
  const m = /^#\/u\/(.+)$/.exec(window.location.hash || '');
  if (!m) return '';
  try {
    return decodeURIComponent(m[1]).trim().toLowerCase().slice(0, 16);
  } catch {
    return '';
  }
}

function pushProfileHash(name) {
  const hash = `#/u/${encodeURIComponent(String(name || '').slice(0, 16))}`;
  try {
    window.history.pushState({ chessProfile: name }, '', `${location.pathname}${location.search}${hash}`);
  } catch {
    // sin historial
  }
}

async function openProfileRoute({ uid = '', username = '', from = 'home', push = true } = {}) {
  if (!currentUser || !social) return;
  const name = String(username || '').trim().toLowerCase().slice(0, 16);
  if (!name && !uid) return;
  if (push && name) pushProfileHash(name);
  const token = ++profileRouteToken;
  const pending = social.loadPublicProfile({ uid, username: name, from });
  // La vista de perfil público se abre ya con «Cargando perfil…».
  if (menu && menu.getCurrentView() !== 'perfilPublico') menu.show('perfilPublico');
  const result = await pending;
  if (token !== profileRouteToken || !currentUser) return;
  if (result.status === 'stale') return;
  if (result.status === 'self') {
    menu.show('perfiles');
    return;
  }
  if (menu.getCurrentView() !== 'perfilPublico') menu.show('perfilPublico');
  else social.renderCurrentProfile();
}

function closeProfileRoute() {
  profileRouteToken += 1;
  const target = social && social.backTarget && social.backTarget() === 'buscar' ? 'buscar' : 'home';
  if (menu) menu.show(target);
}

function handleRouteChange() {
  if (!currentUser || !menu) return;
  const name = readProfileHash();
  const view = menu.getCurrentView();
  if (name) {
    openProfileRoute({ username: name, from: view === 'buscar' ? 'buscar' : 'home', push: false });
    return;
  }
  profileRouteToken += 1;
  if (view === 'perfilPublico') {
    const target = social && social.backTarget && social.backTarget() === 'buscar' ? 'buscar' : 'home';
    menu.show(target);
  }
}

// Seguidores reales que llegan del servidor: se actualiza el perfil activo.
function handleFollowersFromServer(count) {
  const changed = setActiveFollowers(count);
  if (!changed || !menu) return;
  menu.refreshProfileUI();
  if (menu.getCurrentView() === 'perfiles') menu.show('perfiles');
}

// Ajustes MultiJugador: se aplican al momento y se guardan en la cuenta.
async function handleSettingChange(key, value) {
  const patch = { [key]: value };
  applyOnlineSettings(patch);
  if (rooms) rooms.refresh();
  if (!currentUser) return;
  const res = await saveOnlineSettings(patch);
  if (res?.ok && res.settings) {
    applyOnlineSettings(res.settings);
    if (rooms) rooms.refresh();
    if (menu) {
      menu.refreshHome();
      if (menu.getCurrentView() === 'config') menu.refreshConfig();
    }
  }
}

// ---------------------------------------------------------------- arranque
comment = createCommentBubble({
  bubbleEl: $('opponentComment'),
  textEl: $('commentText'),
});
notifications = createNotifications({
  onChange: () => {
    if (menu && menu.refreshNotifications) menu.refreshNotifications();
  },
  // Si llega una invitación nueva, se actualiza al momento la lista pendiente
  // para que los botones Aceptar/Rechazar estén listos en Notificaciones.
  onNewNotification: () => {
    if (rooms && rooms.refreshPendingNow) rooms.refreshPendingNow();
  },
  isViewOpen: () => Boolean(menu && menu.getCurrentView && menu.getCurrentView() === 'notificaciones'),
});
social = createSocial({
  goHome: () => menu && menu.show('home'),
  goSearch: () => menu && menu.show('buscar'),
  goOwnProfile: () => menu && menu.show('perfiles'),
  onOpenProfile: (args) => openProfileRoute(args),
  onBackFromProfile: () => closeProfileRoute(),
  onInviteFriend: (uid, name) => rooms && rooms.inviteFriend(uid, name),
  getRoomsEnabled: () => getOnlineSettings().roomsEnabled,
  onFollowersChange: (count) => handleFollowersFromServer(count),
});
rooms = createRooms({
  onGameStart: (gameState) => startOnlineGame(gameState, { fromRoom: true }),
  onOpenSearch: () => menu && menu.show('buscar'),
  // La sala se ve en Inicio: al crearla/entrar se va a Inicio y, cuando cambia
  // (se cierra, aparece o desaparece), se refresca el botón Jugar.
  onGoHome: () => menu && menu.show('home'),
  onRoomChange: () => {
    if (menu) menu.refreshHome();
    if (notifications) notifications.refresh();
  },
  onPendingChange: () => {
    if (menu && menu.refreshNotifications) menu.refreshNotifications();
    if (notifications) notifications.refresh();
  },
});
menu = createMenu({
  onStart: (characterId) => startGame(characterId),
  onStartOnline: () => startOnlineSearch(),
  onCancelOnlineSearch: () => cancelOnlineSearch(),
  // La partida de fondo solo se ve en el menú de inicio; en las demás vistas
  // (Ropa, Tutorial, Perfil, Rival, Personajes, Configuración, Buscar, Online…)
  // se oculta y se pausa. También limpia el hash del router al salir del perfil.
  onViewChange: (view) => {
    if (view !== 'perfilPublico') profileRouteToken += 1;
    // Si la URL trae un perfil (#/u/usuario) y aún no hay sesión, se respeta para
    // abrirlo en cuanto termine el inicio de sesión.
    if (currentUser && view !== 'perfilPublico' && window.location.hash.startsWith('#/u/')) {
      try {
        window.history.replaceState(null, '', `${location.pathname}${location.search}`);
      } catch {
        // sin historial
      }
    }
    bgChess.setActive(Boolean(currentUser) && view === 'home');
  },
  isBackgroundEnabled: () => bgChess.isEnabled(),
  onToggleBackground: (value) => bgChess.setEnabled(value),
  isRiskDotsEnabled: () => riskDotsEnabled,
  onToggleRiskDots: (value) => {
    riskDotsEnabled = Boolean(value);
    saveRiskDotsEnabled(riskDotsEnabled);
    // Cancela cualquier precálculo de riesgos que estuviera en marcha.
    prewarmToken += 1;
  },
  getAccount: () => (currentUser ? {
    email: currentUser.email,
    name: currentUser.name,
    cloudSynced: Boolean(cloudSync?.cloud?.profileSynced),
  } : null),
  onProfileChange: () => queueProfileSync(),
  onCheckUsername: (name) => checkCloudUsername(name),
  onLogout: async () => {
    await signOutGoogle();
  },
  onSettingChange: (key, value) => handleSettingChange(key, value),
  onOpenRooms: () => rooms && rooms.openInviteMenu(),
  getRoomUi: () => (rooms && rooms.getHomeUi ? rooms.getHomeUi() : null),
  onRoomReady: () => rooms && rooms.markReady && rooms.markReady(),
  social,
  notifications,
  getPendingInvites: () => (rooms && rooms.getPendingInvites ? rooms.getPendingInvites() : []),
  onAcceptInvite: (roomId) => (
    rooms && rooms.acceptInviteById
      ? rooms.acceptInviteById(roomId)
      : Promise.resolve({ ok: false, message: 'No se pudo aceptar la invitación.' })
  ),
  onDeclineInvite: (roomId) => (
    rooms && rooms.declineInviteById
      ? rooms.declineInviteById(roomId)
      : Promise.resolve({ ok: false, message: 'No se pudo rechazar la invitación.' })
  ),
  onRefreshPendingInvites: () => rooms && rooms.refreshPendingNow && rooms.refreshPendingNow(),
});
renderPlayerBarAvatar();
showMenu('home');
window.addEventListener('popstate', handleRouteChange);

// ---------------------------------------------------------------- inicio de sesión
function authRouteFromPath(pathname = window.location.pathname) {
  const p = String(pathname || '').replace(/\/+$/, '').toLowerCase();
  if (p === '/signup') return 'signup';
  if (p === '/signin') return 'signin';
  return '';
}

function cleanAuthUrl() {
  if (!authRouteFromPath()) return;
  try {
    window.history.replaceState(null, '', `/${window.location.search}${window.location.hash}`);
  } catch {
    // sin historial
  }
}

function clearAuthPasswords() {
  if (loginPassword) loginPassword.value = '';
  if (loginPasswordConfirm) loginPasswordConfirm.value = '';
}

function setAuthFeedback({ error = '', status = '' } = {}) {
  if (loginErrorEl) {
    loginErrorEl.textContent = error || '';
    loginErrorEl.hidden = !error;
  }
  if (loginStatusEl) {
    loginStatusEl.textContent = status || '';
    loginStatusEl.hidden = !status;
  }
}

function renderAuthSubmitLabel() {
  if (!loginSubmitLabel) return;
  if (authBusy) loginSubmitLabel.textContent = authMode === 'signup' ? 'Creando cuenta…' : 'Entrando…';
  else loginSubmitLabel.textContent = authMode === 'signup' ? 'Crear cuenta' : 'Iniciar sesión';
}

function setAuthBusy(busy) {
  authBusy = Boolean(busy);
  if (loginSubmitBtn) loginSubmitBtn.disabled = authBusy;
  if (loginForm) loginForm.setAttribute('aria-busy', String(authBusy));
  for (const el of [loginEmail, loginPassword, loginPasswordConfirm, loginForgotBtn, loginGoogleBtn]) {
    if (el) el.disabled = authBusy;
  }
  for (const tab of [loginTabSignin, loginTabSignup]) {
    if (!tab) continue;
    tab.setAttribute('aria-disabled', String(authBusy));
    tab.classList.toggle('is-disabled', authBusy);
  }
  renderAuthSubmitLabel();
}

function renderAuthMode(mode) {
  authMode = mode === 'signup' ? 'signup' : 'signin';
  const signup = authMode === 'signup';
  if (loginTabSignin) {
    loginTabSignin.classList.toggle('is-active', !signup);
    loginTabSignin.setAttribute('aria-selected', String(!signup));
  }
  if (loginTabSignup) {
    loginTabSignup.classList.toggle('is-active', signup);
    loginTabSignup.setAttribute('aria-selected', String(signup));
  }
  if (loginSubEl) {
    loginSubEl.textContent = signup ? 'Crea tu cuenta con correo y contraseña.' : 'Entra con tu correo o con Google.';
  }
  if (loginConfirmField) loginConfirmField.hidden = !signup;
  if (loginPasswordConfirm) loginPasswordConfirm.required = signup;
  if (loginPassword) loginPassword.setAttribute('autocomplete', signup ? 'new-password' : 'current-password');
  if (loginForgotRow) loginForgotRow.hidden = signup;
  if (loginForm) loginForm.dataset.mode = authMode;
  if (loginNoteEl) {
    loginNoteEl.textContent = signup
      ? 'Después podrás personalizar tu perfil, tu ropa y tu nombre de usuario.'
      : 'Puedes entrar con Google o con tu correo y contraseña.';
  }
  renderAuthSubmitLabel();
}

function goAuthRoute(mode, { push = true, clear = true } = {}) {
  if (authBusy) return;
  const route = mode === 'signup' ? 'signup' : 'signin';
  const target = `/${route}${window.location.search}${window.location.hash}`;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (current !== target) {
    try {
      window.history[push ? 'pushState' : 'replaceState'](null, '', target);
    } catch {
      // sin historial
    }
  }
  renderAuthMode(route);
  setAuthFeedback({});
  if (clear) clearAuthPasswords();
}

function showLoginGate() {
  document.body.classList.add('auth-locked');
  loginGateEl.hidden = false;
  loginGoogleBtn.disabled = false;
  loginGoogleLabel.textContent = 'Continuar con Google';
  // Si no hay ruta de acceso, se usa /signin (sin perder ?query ni #perfil).
  if (!authRouteFromPath()) {
    try {
      window.history.replaceState(null, '', `/signin${window.location.search}${window.location.hash}`);
    } catch {
      // sin historial
    }
  }
  renderAuthMode(authRouteFromPath() || 'signin');
  setAuthFeedback({});
  if (!authBusy && window.innerWidth > 700) {
    const focusTarget = loginEmail && !loginEmail.value ? loginEmail : loginGoogleBtn;
    try {
      focusTarget.focus({ preventScroll: true });
    } catch {
      // sin foco
    }
  }
}

function hideLoginGate() {
  loginGateEl.hidden = true;
  document.body.classList.remove('auth-locked');
}

// Guarda en la nube el perfil activo (nombre, título, descripción, pieza, ropa y stats).
// Se llama al editar el perfil, cambiar la ropa o terminar una partida.
function queueProfileSync() {
  if (!currentUser) return;
  clearTimeout(profileSyncTimer);
  profileSyncTimer = setTimeout(async () => {
    if (!currentUser) return;
    const uid = currentUser.uid;
    const data = await syncCloudProfile(exportActiveProfile());
    if (!currentUser || currentUser.uid !== uid || !data?.ok) return;
    cloudSync = {
      ...(cloudSync || {}),
      cloud: { ...(cloudSync?.cloud || {}), profileSynced: true },
    };
    if (menu) menu.refreshConfig();
  }, 650);
}

function handleAuthUser(user) {
  if (user && user.uid) {
    currentUser = {
      uid: user.uid,
      email: user.email || '',
      name: user.displayName || '',
      avatar: user.photoURL || '',
    };
    // Cliente del multijugador: usa el usuario de Firebase para firmar peticiones.
    setOnlineUser(user);

    // Cada cuenta de Google tiene su propio perfil. Si el perfil local era de
    // otra cuenta (o no se sabe de quién es), se empieza de cero con esta cuenta
    // para no heredar el nombre, la ropa ni las estadísticas de la anterior.
    const ownerUid = getProfileOwnerUid();
    const sameAccount = ownerUid === user.uid;
    if (!sameAccount) {
      clearTimeout(profileSyncTimer);
      profileSyncTimer = 0;
      resetActiveProfileForAccount(user.displayName || '');
      renderPlayerBarAvatar();
      if (menu) menu.refreshProfileUI();
      if (social) social.reset();
    }
    setProfileOwnerUid(user.uid);

    cleanAuthUrl();
    hideLoginGate();
    if (menu) {
      menu.refreshConfig();
      menu.refreshHome();
      bgChess.setActive((document.body.dataset.menuView || 'home') === 'home');
    }
    if (syncedUid !== user.uid) {
      syncedUid = user.uid;
      cloudSync = null;
      const uid = user.uid;
      if (rooms) rooms.start();
      if (notifications) notifications.start();
      // Envía el perfil local: si la cuenta es nueva se crea en Supabase; si ya
      // existe, se recupera el perfil guardado y se aplica en este dispositivo.
      syncCloudAccount(user, exportActiveProfile()).then((data) => {
        if (!currentUser || currentUser.uid !== uid) return;
        cloudSync = data;
        // Ajustes MultiJugador guardados en la cuenta.
        if (data?.settings) applyOnlineSettings(data.settings);
        if (data?.profile) {
          applyCloudProfile(data.profile);
          renderPlayerBarAvatar();
        }
        if (menu) {
          menu.refreshProfileUI();
          menu.refreshConfig();
        }
        if (rooms) rooms.refresh();
        if (notifications) notifications.refresh();
        if (social) social.refreshCounts();
        // Si quedó una partida online a medias (recarga, cierre de pestaña…), se
        // cancela; y si la URL trae un perfil público (#/u/usuario), se abre.
        abandonLeftoverOnlineGame(uid);
        const hashName = readProfileHash();
        if (hashName) openProfileRoute({ username: hashName, from: 'home', push: false });
      });
    }
  } else {
    currentUser = null;
    cloudSync = null;
    syncedUid = null;
    clearTimeout(profileSyncTimer);
    profileSyncTimer = 0;
    stopSearchLoop(false);
    stopOnlineSession();
    setOnlineUser(null);
    gameMode = 'ai';
    playerColor = 'w';
    boardFlipped = false;
    if (social) social.reset();
    if (rooms) rooms.stop();
    if (notifications) notifications.stop();
    profileRouteToken += 1;
    if (window.location.hash.startsWith('#/u/')) {
      try {
        window.history.replaceState(null, '', `${location.pathname}${location.search}`);
      } catch {
        // sin historial
      }
    }
    bgChess.setActive(false);
    if (menu && document.body.dataset.menuView && document.body.dataset.menuView !== 'home') {
      menu.show('home');
    }
    if (menu) {
      menu.refreshConfig();
      menu.refreshHome();
    }
    showLoginGate();
  }
}

loginGoogleBtn.addEventListener('click', async () => {
  if (loginGoogleBtn.disabled || authBusy) return;
  setAuthFeedback({});
  setAuthBusy(true);
  loginGoogleLabel.textContent = 'Conectando con Google…';
  try {
    const user = await signInWithGoogle();
    handleAuthUser(user);
  } catch (err) {
    setAuthFeedback({ error: err?.message || 'No se pudo iniciar sesión con Google. Inténtalo de nuevo.' });
    if (window.innerWidth > 700) {
      try {
        loginGoogleBtn.focus({ preventScroll: true });
      } catch {
        // sin foco
      }
    }
  } finally {
    setAuthBusy(false);
    loginGoogleLabel.textContent = 'Continuar con Google';
  }
});

loginTabSignin?.addEventListener('click', (event) => {
  event.preventDefault();
  goAuthRoute('signin');
});
loginTabSignup?.addEventListener('click', (event) => {
  event.preventDefault();
  goAuthRoute('signup');
});

loginForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (authBusy) return;
  setAuthFeedback({});
  const email = String(loginEmail?.value || '').trim().toLowerCase();
  const password = String(loginPassword?.value || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setAuthFeedback({ error: 'Escribe un correo electrónico válido.' });
    try {
      loginEmail?.focus();
    } catch {
      // sin foco
    }
    return;
  }
  if (password.length < 6) {
    setAuthFeedback({ error: 'La contraseña debe tener al menos 6 caracteres.' });
    try {
      loginPassword?.focus();
    } catch {
      // sin foco
    }
    return;
  }
  if (password.length > 128) {
    setAuthFeedback({ error: 'La contraseña es demasiado larga.' });
    try {
      loginPassword?.focus();
    } catch {
      // sin foco
    }
    return;
  }
  if (authMode === 'signup' && password !== String(loginPasswordConfirm?.value || '')) {
    setAuthFeedback({ error: 'Las contraseñas no coinciden.' });
    try {
      loginPasswordConfirm?.focus();
    } catch {
      // sin foco
    }
    return;
  }
  setAuthBusy(true);
  try {
    const user = authMode === 'signup'
      ? await signUpWithEmail(email, password)
      : await signInWithEmail(email, password);
    clearAuthPasswords();
    handleAuthUser(user);
  } catch (err) {
    setAuthFeedback({ error: err?.message || 'No se pudo completar el inicio de sesión. Inténtalo de nuevo.' });
    const focusEl = err?.code === 'auth/wrong-password' || err?.code === 'auth/invalid-credential'
      ? loginPassword
      : loginEmail;
    try {
      focusEl?.focus();
    } catch {
      // sin foco
    }
  } finally {
    setAuthBusy(false);
  }
});

loginForgotBtn?.addEventListener('click', async () => {
  if (authBusy) return;
  setAuthFeedback({});
  const email = String(loginEmail?.value || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setAuthFeedback({ error: 'Escribe primero tu correo electrónico arriba y vuelve a pulsar.' });
    try {
      loginEmail?.focus();
    } catch {
      // sin foco
    }
    return;
  }
  loginForgotBtn.disabled = true;
  const previousLabel = loginForgotBtn.textContent;
  loginForgotBtn.textContent = 'Enviando…';
  try {
    await sendPasswordReset(email);
    setAuthFeedback({
      status: `Te hemos enviado un correo a ${email} para restablecer la contraseña. Revisa también la carpeta de spam.`,
    });
  } catch (err) {
    setAuthFeedback({ error: err?.message || 'No se pudo enviar el correo de recuperación. Inténtalo de nuevo.' });
  } finally {
    loginForgotBtn.disabled = false;
    loginForgotBtn.textContent = previousLabel || '¿Olvidaste tu contraseña?';
  }
});

window.addEventListener('popstate', () => {
  if (currentUser) {
    if (authRouteFromPath()) cleanAuthUrl();
    return;
  }
  if (!authRouteFromPath()) {
    try {
      window.history.replaceState(null, '', `/signin${window.location.search}${window.location.hash}`);
    } catch {
      // sin historial
    }
  }
  renderAuthMode(authRouteFromPath() || 'signin');
  setAuthFeedback({});
  clearAuthPasswords();
});

// Estado inicial del formulario de acceso antes de que Firebase resuelva la sesión.
renderAuthMode(authRouteFromPath() || 'signin');

// Al cargar: si ya había sesión se entra directo; si no, se muestra el login.
watchAuth(handleAuthUser);
