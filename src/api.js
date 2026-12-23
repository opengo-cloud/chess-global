// Cliente del intermediario local (/api/chess). Nunca ve la API key de OutNode.
// Si el servidor o la IA fallan, quien llama usa el respaldo local (engine.js / banter.js).

async function post(body, signal) {
  let res;
  try {
    res = await fetch('/api/chess', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new Error('No se pudo contactar con el servidor local.');
  }

  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok !== true) {
    const error = new Error(data?.detail || data?.error || `Error HTTP ${res.status}`);
    error.code = data?.error;
    throw error;
  }
  return data;
}

// Pide una jugada al personaje. Respuesta: { ok, move: 'e7e5', say: '...' }
export function requestOpponentMove(payload, signal) {
  return post({ kind: 'move', ...payload }, signal);
}
