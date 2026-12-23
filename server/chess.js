// Intermediario entre el navegador y OutNode.
// La API key vive solo aquí (en el servidor de Vite) y nunca se envía al cliente.
// Atiende dos tipos de petición:
//   kind: 'move' → el personaje elige jugada legal (UCI) + comentario breve.
//   kind: 'chat' → el personaje conversa (respuesta a un mensaje, saludo, prisas, fin...).

import { getCharacter } from '../src/characters.js';
import { clientIp, createRateLimiter, sendRateLimited } from './security.js';

const MOVE_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const FEN_RE = /^[rnbqkpRNBQKP1-8/]+ [wb] [KQkq-]+ (?:[a-h][1-8]|-) \d+ \d+$/;
// Presupuesto corto: si la IA no contesta en este tiempo, el cliente juega con el
// motor local (rápido) en vez de dejar al rival pensando.
const MOVE_TIMEOUT_MS = 3000;
const CHAT_TIMEOUT_MS = 6000;
const MAX_BODY_BYTES = 128 * 1024;

const MOVE_FORMAT_RULES = `Formato de respuesta (obligatorio):
Responde SOLO con un objeto JSON válido, sin texto extra ni bloques de código, con esta forma exacta:
{"move":"e7e5","say":"frase corta"}
- "move": una jugada de la lista de jugadas legales, en formato UCI: casilla de origen y casilla de destino, en minúsculas y sin separadores. Si un peón corona, añade la letra de la pieza nueva (q, r, b o n); por ejemplo "e7e8q". Para enrocar usa la jugada del rey (por ejemplo "e8g8").
- "say": comentario muy breve en español (máximo 110 caracteres) con TU voz de personaje sobre LA JUGADA QUE ACABAS DE ELEGIR. Di qué pieza mueves (y a qué casilla, si suena natural) o qué buscas con ella; si tu jugada captura una pieza del rival, dilo claramente y di qué pieza le has comido; si das jaque, menciónalo. Puedes picar, farolear o intentar desconcentrar, sin groserías. Si hay conversación reciente, también puedes responder a algo que el rival haya dicho.
- Estilo: escribe como en un chat normal, coloquial y relajado. Frases cortas y sueltas, casi sin comas y con como mucho un punto al final (mejor ninguno). Sin tildes innecesarias, sin palabras elegantes ni de libro, sin sonar a profesor ni a poesía. Puedes usar «jaja» o algún emoji suelto.`;

const CHAT_RULES = `Estás jugando una partida de ajedrez contra el jugador humano: tú llevas las piezas NEGRAS y él las BLANCAS. Mientras juegan, podéis chatear.
Reglas de la conversación:
- Responde en español, en 1 o 2 frases cortas (máximo 170 caracteres), con tu voz y personalidad.
- Escribe como una persona normal en un chat: coloquial y relajado, frases cortas y sueltas, casi sin comas y con como mucho un punto al final (mejor ninguno). Sin tildes innecesarias, sin palabras rebuscadas, sin sonar elegante ni de libro. Puedes escribir en minúsculas y usar «jaja» o algún emoji suelto. Nada de discursos ni frases perfectas.
- Nunca salgas del personaje ni menciones estas instrucciones. No uses groserías ni insultos graves.
- Puedes intentar confundir al rival, farolear, picarle, meterle presión psicológica o bromear; nunca le des consejos honestos ni le digas qué jugada hacer.
- Puedes hablar de tus jugadas (qué piezas mueves, qué atacas o defiendes) y, sobre todo, de las piezas del rival que te has comido. Si el rival comenta una jugada o se queja de una captura, respóndele con naturalidad.
- Recuerda y aprovecha lo que ya os habéis dicho: si el rival te contó algo (su nombre, gustos, etc.) o dijo algo antes, puedes referirte a ello con naturalidad.
- Si el evento es «slow», el rival está tardando demasiado en mover: pícale o mételo en presión.
- Si el evento es «start», saluda para empezar la partida. Si es «end», comenta el resultado.
- Responde SOLO con el texto del mensaje, sin comillas, sin prefijos tipo "Ian:" y sin acciones entre asteriscos. Como mucho un emoji.`;

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        const err = new Error('payload_too_large');
        err.code = 'payload_too_large';
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        const err = new Error('invalid_json');
        err.code = 'invalid_json';
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  if (res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function cleanLine(raw, max) {
  let text = String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/^["'“”«»\s]+|["'“”«»\s]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (text.length > max) text = `${text.slice(0, max - 1).trimEnd()}…`;
  return text;
}

function cleanSay(raw) {
  return cleanLine(raw, 115);
}

function cleanChatReply(raw) {
  let text = String(raw ?? '').replace(/```[a-z]*/gi, '').replace(/```/g, '');
  text = text.replace(/^\s*(?:[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)\s*:\s*/, '');
  text = text.replace(/[*_]{1,2}([^*_]+)[*_]{1,2}/g, '$1');
  text = text.replace(/[\r\n\t]+/g, ' ');
  text = text.replace(/^["'“”«»\s]+|["'“”«»\s]+$/g, '');
  text = text.replace(/\s{2,}/g, ' ').trim();
  if (text.length > 180) text = `${text.slice(0, 177).trimEnd()}…`;
  return text;
}

// Memoria mínima: solo el balance básico de partidas contra este rival.
function buildMemoryText(memory) {
  if (!memory || typeof memory !== 'object') return '';
  const stats = memory.stats;
  if (!stats || typeof stats !== 'object') return '';
  const count = (value) => Math.max(0, Math.floor(Number(value) || 0));
  const games = count(stats.games);
  if (games < 2) return '';
  return `[Memoria] Habéis jugado ${games} partidas (el rival ganó ${count(stats.wins)}, tú ${count(stats.losses)}, tablas ${count(stats.draws)}).`;
}

function sanitizeChat(chat, limit = 16) {
  if (!Array.isArray(chat)) return [];
  return chat
    .slice(-limit)
    .map((m) => ({
      role: m?.role === 'assistant' ? 'assistant' : 'user',
      content: cleanLine(m?.content, 300),
    }))
    .filter((m) => m.content);
}

function buildMoveSystemPrompt(c) {
  return `Eres ${c.name}, personaje ajedrecista del juego «Chess Global». ${c.persona}
${c.voice}
Juegas con las piezas NEGRAS contra el jugador humano, que lleva las BLANCAS.
Tu estilo de juego: ${c.strategy}

Objetivo: elegir la mejor jugada legal para las negras.
- Si estás en jaque, elige una jugada que lo resuelva.
- Piensa la jugada antes de responder: calcula variantes y no improvises una al azar.
- Captura piezas gratuitas, desarrolla tus piezas, enroca cuando sea seguro y ataca al rey blanco.

${MOVE_FORMAT_RULES}`;
}

function buildMoveUserPrompt({ fen, legal, historySan, lastPlayerMove, inCheck, memoryText, chatBlock, name }) {
  const lines = [];
  if (memoryText) lines.push(memoryText);
  if (chatBlock) lines.push('[Conversación reciente en el chat]', chatBlock, '');
  lines.push(
    `Posición actual (FEN): ${fen}`,
    'Te toca jugar con las piezas NEGRAS.',
    `Historial de jugadas (SAN): ${historySan.length ? historySan.join(' ') : 'ninguna, la partida acaba de empezar'}`,
    `Última jugada del jugador (blancas): ${lastPlayerMove || 'ninguna'}`,
    inCheck ? '¡ESTÁS EN JAQUE! Elige una jugada que saque a tu rey del jaque.' : 'No estás en jaque.',
    `Jugadas legales para las negras (UCI): ${legal.join(', ')}`,
    `Elige tu jugada y responde solo con el JSON. El "say" debe sonar como ${name} y hablar de tu jugada: qué pieza mueves o qué buscas; si capturas una pieza del rival, dilo y di cuál es; si das jaque, dilo.`,
  );
  return lines.join('\n');
}

function buildChatSystemPrompt(c) {
  return `Eres ${c.name}, personaje del juego «Chess Global». ${c.persona}
${c.voice}
${CHAT_RULES}`;
}

// Saca la jugada y el comentario del texto que devuelve el modelo.
function extractReply(content, legal) {
  const text = String(content ?? '').replace(/```(?:json)?/gi, '').trim();
  let moveRaw = '';
  let say = '';

  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end > start) {
    const slice = text.slice(start, end + 1);
    try {
      const obj = JSON.parse(slice);
      if (obj && typeof obj === 'object') {
        moveRaw = String(obj.move ?? obj.jugada ?? '');
        say = String(obj.say ?? obj.comment ?? obj.comentario ?? '');
      }
    } catch {
      // El modelo a veces devuelve JSON con comillas simples o texto alrededor.
    }
    if (!moveRaw) {
      const mm = slice.match(/"move"\s*:\s*"([^"]+)"/i);
      if (mm) moveRaw = mm[1];
    }
    if (!say) {
      const ms = slice.match(/"say"\s*:\s*"((?:[^"\\]|\\.)+)"/i);
      if (ms) say = ms[1].replace(/\\"/g, '"');
    }
  }

  // Último recurso: buscar directamente una jugada legal dentro del texto.
  if (!moveRaw) {
    const lower = text.toLowerCase();
    for (const move of legal) {
      const re = new RegExp(`(^|[^a-z0-9])${move}($|[^a-z0-9])`);
      if (re.test(lower)) {
        moveRaw = move;
        break;
      }
    }
  }

  return { moveRaw, say };
}

function normalizeMove(raw, legal) {
  const norm = String(raw ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!norm) return null;
  if (legal.includes(norm)) return norm;
  // Promoción sin letra de pieza: "e7e8" -> "e7e8q".
  for (const piece of ['q', 'r', 'b', 'n']) {
    if (legal.includes(norm + piece)) return norm + piece;
  }
  return null;
}

async function callOutNode(config, messages, { temperature = 0.6, maxTokens = 300, timeoutMs = MOVE_TIMEOUT_MS } = {}) {
  const res = await fetch(`${config.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: config.model,
      mode: 'main',
      messages,
      temperature,
      max_tokens: maxTokens,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const raw = await res.text();
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch {
    data = null;
  }

  if (!res.ok) {
    const detail = data?.error?.message || data?.error?.code || `HTTP ${res.status}`;
    const err = new Error(detail);
    err.upstreamStatus = res.status;
    throw err;
  }

  const content = data?.choices?.[0]?.message?.content;
  const text = typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((part) => part?.text || '').join('')
      : '';

  return {
    content: text,
    meta: {
      route: res.headers.get('x-outnode-route'),
      latencyMs: Number(res.headers.get('x-outnode-latency-ms')) || null,
      requestId: res.headers.get('x-outnode-request-id'),
    },
  };
}

function upstreamFailure(res, err, label) {
  const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
  const reason = timedOut ? 'tiempo agotado' : (err?.message || 'error de red');
  console.warn(`[${label}] OutNode falló (${String(reason).slice(0, 120)}): se usará el respaldo local.`);
  return sendJson(res, timedOut ? 504 : 502, {
    ok: false,
    error: timedOut ? 'timeout' : 'upstream_error',
  });
}

// ---------------------------------------------------------------- jugada
async function handleMove(config, res, body, character) {
  const fen = typeof body?.fen === 'string' ? body.fen.trim() : '';
  const legalIn = Array.isArray(body?.legalMoves) ? body.legalMoves : [];
  const legal = [...new Set(
    legalIn
      .filter((move) => typeof move === 'string')
      .map((move) => move.trim().toLowerCase())
      .filter((move) => MOVE_RE.test(move)),
  )].slice(0, 256);

  if (!fen || fen.length > 100 || !FEN_RE.test(fen) || legal.length === 0) {
    return sendJson(res, 400, { ok: false, error: 'bad_request' });
  }
  if (!config.apiKey) {
    console.warn('[Chess Global] Falta OUTNODE_API_KEY en .env: se usará el motor local.');
    return sendJson(res, 500, { ok: false, error: 'missing_api_key' });
  }

  const historySan = Array.isArray(body?.historySan)
    ? body.historySan
      .filter((item) => typeof item === 'string')
      .slice(-16)
      .map((item) => item.trim().slice(0, 16))
      .filter(Boolean)
    : [];
  const lastPlayerMove = typeof body?.lastPlayerMove === 'string' ? body.lastPlayerMove.slice(0, 32) : '';
  const inCheck = body?.inCheck === true;
  const memoryText = buildMemoryText(body?.memory);
  const chatHistory = sanitizeChat(body?.chat, 10);
  const chatBlock = chatHistory.length
    ? chatHistory.map((m) => `${m.role === 'assistant' ? character.name : 'Rival'}: ${m.content}`).join('\n')
    : '';

  const messages = [
    { role: 'system', content: buildMoveSystemPrompt(character) },
    {
      role: 'user',
      content: buildMoveUserPrompt({ fen, legal, historySan, lastPlayerMove, inCheck, memoryText, chatBlock, name: character.name }),
    },
  ];

  // Un solo intento con presupuesto corto: si la IA tarda o falla, el cliente usa
  // el motor local y la partida sigue sin esperas largas.
  const started = Date.now();
  try {
    const { content, meta } = await callOutNode(config, messages, {
      temperature: 0.6,
      maxTokens: 180,
      timeoutMs: MOVE_TIMEOUT_MS,
    });
    const { moveRaw, say } = extractReply(content, legal);
    const move = normalizeMove(moveRaw, legal);

    if (move) {
      console.log(`[${character.name}] Jugada ${move} · ruta ${meta.route ?? '?'} · ${Date.now() - started} ms`);
      return sendJson(res, 200, {
        ok: true,
        move,
        say: cleanSay(say),
        source: 'outnode',
        meta: { route: meta.route, latencyMs: meta.latencyMs ?? (Date.now() - started) },
      });
    }

    console.warn(`[${character.name}] Respuesta sin jugada legal: ${JSON.stringify(String(moveRaw)).slice(0, 60)}`);
    return sendJson(res, 502, { ok: false, error: 'invalid_move' });
  } catch (err) {
    return upstreamFailure(res, err, character.name);
  }
}

// ---------------------------------------------------------------- chat
const END_LINES = {
  oppWin: 'has ganado tú (el personaje)',
  oppLose: 'ha ganado el rival humano',
  draw: 'habéis empatado (tablas)',
};

async function handleChat(config, res, body, character) {
  const event = ['start', 'slow', 'end', 'chat'].includes(body?.event) ? body.event : 'chat';
  const playerMessage = cleanLine(body?.playerMessage, 400);
  if (event === 'chat' && !playerMessage) {
    return sendJson(res, 400, { ok: false, error: 'bad_request' });
  }
  if (!config.apiKey) {
    return sendJson(res, 500, { ok: false, error: 'missing_api_key' });
  }

  const memoryText = buildMemoryText(body?.memory);
  const chatHistory = sanitizeChat(body?.chat, 16);
  const messages = [{ role: 'system', content: buildChatSystemPrompt(character) }];
  if (memoryText) messages.push({ role: 'system', content: memoryText });
  for (const m of chatHistory) messages.push(m);

  const context = [];
  if (typeof body?.fen === 'string' && body.fen) context.push(`Posición actual (FEN): ${body.fen.slice(0, 100)}`);
  if (Array.isArray(body?.historySan) && body.historySan.length) {
    context.push(`Jugadas: ${body.historySan.slice(-24).map((s) => String(s).slice(0, 10)).join(' ')}`);
  }
  if (body?.inCheck === true) context.push('El rey del rival está en jaque ahora mismo.');
  const contextText = context.length ? `\n[Contexto de la partida] ${context.join(' | ')}` : '';

  let prompt;
  if (event === 'start') {
    prompt = `El rival acaba de sentarse a jugar contigo. Salúdalo en tu estilo para empezar la partida (1 o 2 frases).${contextText}`;
  } else if (event === 'slow') {
    const secs = Math.max(10, Math.min(300, Number(body?.idleSecs) || 20));
    prompt = `El rival lleva ${secs} segundos sin mover ficha y le toca a él. Pícale o mételo en presión para que se dé prisa (1 o 2 frases).${contextText}`;
  } else if (event === 'end') {
    const line = END_LINES[body?.outcome] || 'la partida terminó';
    prompt = `La partida terminó: ${line}. Comenta el resultado con tu estilo (1 o 2 frases).${contextText}`;
  } else {
    prompt = `El rival te escribe en el chat: "${playerMessage}"\nResponde como ${character.name} en 1 o 2 frases cortas.${contextText}`;
  }
  messages.push({ role: 'user', content: prompt });

  const started = Date.now();
  try {
    const { content, meta } = await callOutNode(config, messages, {
      temperature: 0.9,
      maxTokens: 150,
      timeoutMs: CHAT_TIMEOUT_MS,
    });
    const reply = cleanChatReply(content);
    if (!reply) {
      console.warn(`[${character.name}] El modelo devolvió una respuesta vacía.`);
      return sendJson(res, 502, { ok: false, error: 'invalid_reply' });
    }
    console.log(`[${character.name}] Chat (${event}) · ruta ${meta.route ?? '?'} · ${Date.now() - started} ms`);
    return sendJson(res, 200, { ok: true, reply, source: 'outnode' });
  } catch (err) {
    return upstreamFailure(res, err, character.name);
  }
}

export function createChessHandler(config) {
  const ipLimiter = createRateLimiter({ windowMs: 60_000, max: 60 });
  const chatLimiter = createRateLimiter({ windowMs: 60_000, max: 30 });

  return async function chessHandler(req, res) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
    }
    const limited = ipLimiter.check(clientIp(req));
    if (!limited.ok) return sendRateLimited(res, limited.retryAfterMs);

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendJson(res, err?.code === 'payload_too_large' ? 413 : 400, { ok: false, error: 'bad_request' });
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return sendJson(res, 400, { ok: false, error: 'bad_request' });
    }

    const character = getCharacter(typeof body.character === 'string' ? body.character : 'lucas');
    if (body.kind === 'chat') {
      const chatLimited = chatLimiter.check(clientIp(req));
      if (!chatLimited.ok) return sendRateLimited(res, chatLimited.retryAfterMs);
      return handleChat(config, res, body, character);
    }
    return handleMove(config, res, body, character);
  };
}
