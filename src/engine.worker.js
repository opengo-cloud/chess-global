// Motor local en segundo plano (Web Worker): el rival piensa su jugada sin
// bloquear la interfaz, así los arrastres y las animaciones no se congelan.
import { chooseLocalMove } from './engine.js';

self.onmessage = (event) => {
  const { id, fen, config } = event.data || {};
  let move = null;
  try {
    move = chooseLocalMove(fen, config);
  } catch {
    move = null;
  }
  self.postMessage({ id, move });
};
