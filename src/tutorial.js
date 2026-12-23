// Tutorial: por cada pieza se muestra una posición de ejemplo con sus movimientos
// legales marcados igual que en la partida (punto blanco = seguro, rojo = peligro)
// y las capturas con el borde brillante. También explica qué significan las marcas.
import { Chess } from 'chess.js';
import { moveRisk } from './safety.js';
import { pieceArt } from './pieces.js';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

const DEMOS = [
  {
    id: 'p',
    name: 'Peón',
    from: 'd4',
    fen: '7k/8/4pp2/2n1p3/3P4/8/8/7K w - - 0 1',
    how: 'Avanza 1 casilla hacia delante (2 de golpe desde su casilla inicial). Captura en diagonal, 1 casilla hacia delante. Nunca retrocede.',
    tip: 'Es la única pieza que se mueve y captura de forma distinta. Si llega al final del tablero, corona.',
  },
  {
    id: 'n',
    name: 'Caballo',
    from: 'd4',
    fen: '7k/1p6/p1p5/8/p2N2p1/8/8/7K w - - 0 1',
    how: 'Se mueve en L: 2 casillas en una dirección y luego 1 en perpendicular. Siempre cambia de color de casilla.',
    tip: 'Es la única pieza que salta por encima de las demás. Rinde más en el centro, desde donde llega a 8 casillas.',
  },
  {
    id: 'b',
    name: 'Alfil',
    from: 'd4',
    fen: '7k/8/5p2/2p1p3/1p1B1p2/8/8/7K w - - 0 1',
    how: 'Se mueve en diagonal, tantas casillas como quieras, pero no puede saltar piezas.',
    tip: 'Cada alfil va siempre por casillas de un solo color: entre los dos cubren todo el tablero.',
  },
  {
    id: 'r',
    name: 'Torre',
    from: 'd4',
    fen: '7k/8/2p2n2/p7/1p1R4/8/8/7K w - - 0 1',
    how: 'Se mueve en línea recta: horizontal o vertical, tantas casillas como quieras, sin saltar piezas.',
    tip: 'Vale mucho. Con el rey puede hacer el enroque si ninguno de los dos se ha movido antes.',
  },
  {
    id: 'q',
    name: 'Dama',
    from: 'd4',
    fen: '7k/8/2p2n2/8/1p1Q4/8/8/7K w - - 0 1',
    how: 'La pieza más poderosa: combina torre y alfil. Se mueve en línea recta o en diagonal, sin saltar piezas.',
    tip: 'Ataca en todas las direcciones. Cuida no exponerla: vale 9 puntos y el rival la buscará.',
  },
  {
    id: 'k',
    name: 'Rey',
    from: 'e4',
    fen: '7k/8/3pp3/8/4Kp2/8/8/8 w - - 0 1',
    how: 'Se mueve 1 casilla en cualquier dirección. No puede ir a una casilla atacada por el rival.',
    tip: 'Si está en jaque hay que sacarlo: moverlo, tapar el jaque o capturar la pieza que ataca.',
  },
];

export function createTutorial({ piecesEl, boardEl, infoEl } = {}) {
  if (!piecesEl || !boardEl || !infoEl) {
    return { show() {} };
  }

  let selectedId = DEMOS[0].id;

  // Botones para elegir la pieza (se crean una sola vez).
  piecesEl.innerHTML = DEMOS.map((demo) => `
    <button type="button" class="tut-piece-btn" role="tab" data-piece="${demo.id}" aria-selected="false">
      <span class="tut-piece-glyph" aria-hidden="true">${pieceArt(demo.id)}</span>
      <span class="tut-piece-name">${demo.name}</span>
    </button>`).join('');

  const buttons = [...piecesEl.querySelectorAll('.tut-piece-btn')];
  piecesEl.addEventListener('click', (event) => {
    const btn = event.target.closest ? event.target.closest('[data-piece]') : null;
    if (btn) select(btn.dataset.piece);
  });

  function updateBoardSize() {
    const size = boardEl.clientWidth / 8;
    if (size > 0) boardEl.style.setProperty('--sq', `${size}px`);
  }

  function renderBoard(demo) {
    const game = new Chess(demo.fen);
    const moves = game.moves({ square: demo.from, verbose: true });
    const byTo = new Map();
    for (const move of moves) if (!byTo.has(move.to)) byTo.set(move.to, move);

    const fromFile = FILES.indexOf(demo.from[0]);
    const fromRow = 8 - Number(demo.from[1]);
    const grid = game.board();
    let html = '';

    for (let row = 0; row < 8; row += 1) {
      for (let col = 0; col < 8; col += 1) {
        const square = FILES[col] + (8 - row);
        const cell = grid[row][col];
        const cls = ['sq', (row + col) % 2 === 0 ? 'light' : 'dark'];
        let markers = '';
        let markStyle = '';

        if (square === demo.from) cls.push('is-origin');

        const move = byTo.get(square);
        if (move) {
          const risk = moveRisk(demo.fen, move);
          cls.push('is-target', move.captured ? 'is-capture' : 'is-empty', `is-${risk}`);
          const dist = Math.max(Math.abs(col - fromFile), Math.abs(row - fromRow));
          const delay = Math.max(0, dist - 1) * 24;
          if (move.captured) markStyle = ` style="--mark-delay:${delay}ms"`;
          else markers = `<span class="target-dot" style="--dot-delay:${delay}ms"></span>`;
        }

        const piece = cell
          ? `<span class="piece ${cell.color}"${markStyle}>${pieceArt(cell.type)}</span>`
          : '';
        html += `<div class="${cls.join(' ')}" data-square="${square}">${markers}${piece}</div>`;
      }
    }

    boardEl.innerHTML = html;
    boardEl.setAttribute(
      'aria-label',
      `${demo.name} blanco en la casilla ${demo.from}. Movimientos legales marcados: punto blanco = seguro, punto rojo = en peligro.`,
    );
    updateBoardSize();
  }

  function renderInfo(demo) {
    infoEl.innerHTML = `
      <p class="tutorial-kicker">Cómo se mueve</p>
      <h3 class="tutorial-piece-name">
        <span class="tutorial-piece-glyph" aria-hidden="true">${pieceArt(demo.id)}</span>
        ${demo.name}
      </h3>
      <p class="tutorial-desc">${demo.how}</p>
      <p class="tutorial-tip">${demo.tip}</p>`;
  }

  function renderButtons() {
    for (const btn of buttons) {
      const active = btn.dataset.piece === selectedId;
      btn.classList.toggle('is-selected', active);
      btn.setAttribute('aria-selected', String(active));
    }
  }

  function select(id) {
    const demo = DEMOS.find((item) => item.id === id);
    if (!demo) return;
    selectedId = demo.id;
    renderButtons();
    renderBoard(demo);
    renderInfo(demo);
  }

  // El tamaño de casilla se recalcula cuando el tablero cambia de tamaño (o se muestra).
  if ('ResizeObserver' in window) {
    new ResizeObserver(updateBoardSize).observe(boardEl);
  } else {
    window.addEventListener('resize', updateBoardSize);
  }

  // Primera pintura: el tablero aún está oculto (clientWidth 0); el ResizeObserver
  // lo ajusta al mostrarse.
  select(selectedId);

  return {
    show() {
      select(selectedId);
      updateBoardSize();
    },
  };
}
