// Bocadillo de comentarios del rival (sustituye al antiguo chat).
// - Aparece con un "pop" de escala.
// - Se queda unos 10 s y desaparece con la animación inversa.
// - Si el rival comenta otra vez mientras se ve un comentario, el actual se va
//   y entra el nuevo con el mismo pop.

const DEFAULT_HOLD_MS = 10000;
const LEAVE_MS = 190; // debe ir acorde a la transición de salida del CSS
const MAX_CHARS = 120;

export function clipComment(text, max = MAX_CHARS) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

export function createCommentBubble({ bubbleEl, textEl, holdMs = DEFAULT_HOLD_MS } = {}) {
  if (!bubbleEl || !textEl) {
    return { setCharacter() {}, show() {}, hide() {}, isVisible: () => false };
  }

  let phase = 'hidden'; // 'hidden' | 'visible' | 'leaving'
  let hideTimer = null;
  let leaveTimer = null;
  let pendingText = null;

  function clearTimers() {
    clearTimeout(hideTimer);
    clearTimeout(leaveTimer);
    hideTimer = null;
    leaveTimer = null;
  }

  // Muestra un texto con el pop de entrada y programa su desaparición.
  function reveal(text) {
    clearTimers();
    textEl.textContent = text;
    bubbleEl.hidden = false;
    // Reinicia el estado visual para que la transición de entrada se reproduzca siempre.
    bubbleEl.classList.remove('is-visible');
    void bubbleEl.offsetWidth;
    bubbleEl.classList.add('is-visible');
    phase = 'visible';
    hideTimer = setTimeout(startLeaving, holdMs);
  }

  function finishLeaving() {
    leaveTimer = null;
    if (pendingText != null) {
      // Había otro comentario esperando: entra con su propio pop.
      const next = pendingText;
      pendingText = null;
      reveal(next);
      return;
    }
    bubbleEl.hidden = true;
    phase = 'hidden';
  }

  // Saca el comentario actual con la animación de salida.
  function startLeaving() {
    if (phase !== 'visible') return;
    clearTimeout(hideTimer);
    hideTimer = null;
    phase = 'leaving';
    bubbleEl.classList.remove('is-visible');
    leaveTimer = setTimeout(finishLeaving, LEAVE_MS);
  }

  function show(rawText) {
    const text = clipComment(rawText);
    if (!text) return;
    if (phase === 'hidden') {
      reveal(text);
      return;
    }
    pendingText = text;
    if (phase === 'visible') startLeaving();
    // Si ya está saliendo, el texto pendiente sustituirá al actual en cuanto termine.
  }

  function hide() {
    clearTimers();
    pendingText = null;
    phase = 'hidden';
    bubbleEl.classList.remove('is-visible');
    bubbleEl.hidden = true;
  }

  function setCharacter(character) {
    if (character?.accent) bubbleEl.style.setProperty('--char', character.accent);
    bubbleEl.dataset.character = character?.id || '';
  }

  return { setCharacter, show, hide, isVisible: () => phase !== 'hidden' };
}
