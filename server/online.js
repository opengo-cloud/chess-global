// Servidor de multijugador (Vite middleware): perfiles públicos, seguidores y
// amistad, emparejamiento online, partidas sincronizadas, salas e invitaciones.
// La secret key de Supabase se usa solo aquí; el cliente manda su idToken de
// Firebase y el servidor lo verifica en cada petición.
import { Chess } from 'chess.js';
import { verifyFirebaseToken, supabaseRest, isMissingTableError } from './cloud.js';
import { createRateLimiter, sendRateLimited } from './security.js';

const MAX_BODY_BYTES = 64 * 1024;
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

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

const enc = (value) => encodeURIComponent(String(value ?? ''));
const nowIso = () => new Date().toISOString();

// Serializa las operaciones críticas (matchmaking, jugadas, salas) para evitar
// carreras entre dos peticiones que lleguen a la vez.
let lockChain = Promise.resolve();
function withLock(fn) {
  const run = lockChain.then(fn, fn);
  lockChain = run.catch(() => {});
  return run;
}

// Aviso de esquema pendiente (se muestra una sola vez en consola).
let missingSchemaWarned = false;

function publicProfile(row) {
  if (!row) return null;
  return {
    uid: row.firebase_uid,
    name: row.name || 'jugador',
    title: row.title || '',
    desc: row.description || '',
    icon: row.icon || 'peon',
    look: row.look || null,
    allowInvites: row.allow_invites !== false,
    stats: {
      followers: Number(row.followers) || 0,
      played: Number(row.played) || 0,
      wins: Number(row.wins) || 0,
      losses: Number(row.losses) || 0,
      draws: Number(row.draws) || 0,
    },
  };
}

function rowToSettings(row) {
  return {
    multiplayerMode: row?.multiplayer_mode === true,
    allowInvites: row?.allow_invites !== false,
    roomsEnabled: row?.rooms_enabled !== false,
  };
}

// Ropa de las piezas (estilo + color) de un perfil. En las partidas online se
// envía la de los dos jugadores para que cada uno vea las piezas del rival con
// la decoración de su perfil (el tablero sigue siendo el de cada uno).
function pieceLookOf(row) {
  const look = row && row.look && typeof row.look === 'object' ? row.look : {};
  return {
    piezasEstilo: typeof look.piezasEstilo === 'string' ? look.piezasEstilo : 'clasico',
    piezas: typeof look.piezas === 'string' ? look.piezas : 'clasicas',
  };
}

export function createOnlineHandler(config = {}) {
  const rest = (path, opts) => supabaseRest(config, path, opts);

  // Límites de peticiones por usuario (en memoria): protegen los endpoints de
  // abusos, fuerza bruta o bucles descontrolados sin molestar al uso normal.
  const generalLimiter = createRateLimiter({ windowMs: 60_000, max: 600 });
  const routeLimits = {
    '/game/state': 240,
    '/game/move': 180,
    '/game/active': 60,
    '/game/leave': 60,
    '/rooms/state': 180,
    '/rooms/pending': 120,
    '/rooms/mine': 120,
    '/rooms/invite': 20,
    '/rooms/accept': 30,
    '/rooms/decline': 30,
    '/rooms/ready': 120,
    '/rooms/leave': 60,
    '/rooms/cancel': 60,
    '/match/start': 30,
    '/match/status': 120,
    '/match/cancel': 60,
    '/notifications/list': 120,
    '/notifications/read': 120,
    '/notifications/clear': 20,
    '/profiles/search': 60,
    '/profiles/view': 120,
    '/friends': 60,
    '/social': 60,
    '/follow': 60,
    '/settings': 60,
  };
  const routeLimiters = new Map(
    Object.entries(routeLimits).map(([path, max]) => [path, createRateLimiter({ windowMs: 60_000, max })]),
  );

  // Presencia compartida: además de la caché en memoria, se guarda last_seen_at
  // en Supabase. En serverless (Netlify) cada petición puede caer en una instancia
  // distinta; sin esto una instancia cree desconectado al rival aunque esté jugando.
  const PRESENCE_TIMEOUT_MS = Math.max(200, Number(config.presenceTimeoutMs) || 90000);
  const PRESENCE_WRITE_MS = Math.min(10000, Math.max(500, Math.floor(PRESENCE_TIMEOUT_MS / 5)));
  const PRESENCE_CACHE_MS = Math.min(5000, Math.max(300, Math.floor(PRESENCE_TIMEOUT_MS / 6)));
  const userSeen = new Map();
  const presenceCache = new Map();

  async function isUserDisconnected(otherUid, now = Date.now()) {
    if (!otherUid) return false;
    const localSeen = userSeen.get(otherUid) || 0;
    if (localSeen && now - localSeen <= PRESENCE_TIMEOUT_MS) return false;
    const cached = presenceCache.get(otherUid);
    if (cached && now - cached.fetchedAt <= PRESENCE_CACHE_MS) {
      return cached.lastSeenAt ? now - cached.lastSeenAt > PRESENCE_TIMEOUT_MS : false;
    }
    try {
      const rows = await rest(
        `chess_profiles?firebase_uid=eq.${enc(otherUid)}&select=last_seen_at,updated_at,created_at&limit=1`,
      );
      const row = Array.isArray(rows) && rows[0] ? rows[0] : null;
      if (!row) return false; // perfil aún no disponible: no cortar por las dudas
      const lastSeen = Date.parse(row.last_seen_at || row.updated_at || row.created_at || '') || 0;
      presenceCache.set(otherUid, { fetchedAt: now, lastSeenAt: lastSeen });
      if (lastSeen && lastSeen > localSeen) userSeen.set(otherUid, lastSeen);
      if (!lastSeen) return false; // sin dato de presencia: se da margen
      return now - lastSeen > PRESENCE_TIMEOUT_MS;
    } catch {
      // Si Supabase falla un momento, no se cancela ninguna partida por falso positivo.
      return false;
    }
  }

  // Persistencia de salas: una sala se mantiene aunque los jugadores recarguen o
  // cierren la app; solo desaparece si alguien sale de ella o si uno de los dos
  // lleva más de 2 días sin conectarse.
  const ROOM_INACTIVITY_MS = Math.max(300, Number(config.roomInactivityMs) || 2 * 24 * 60 * 60 * 1000);
  const ROOM_CLEANUP_EVERY_MS = config.roomInactivityMs ? 0 : 30000;
  const profileSeenAt = new Map();
  let lastRoomCleanupAt = 0;

  // Guarda en Supabase (como mucho cada PRESENCE_WRITE_MS) la última señal de vida.
  async function touchPresence(uid) {
    const now = Date.now();
    if (now - (profileSeenAt.get(uid) || 0) < PRESENCE_WRITE_MS) return;
    profileSeenAt.set(uid, now);
    userSeen.set(uid, now);
    presenceCache.set(uid, { fetchedAt: now, lastSeenAt: now });
    try {
      await rest(`chess_profiles?firebase_uid=eq.${enc(uid)}`, {
        method: 'PATCH',
        body: { last_seen_at: new Date(now).toISOString() },
        prefer: 'return=minimal',
      });
    } catch {
      // Sin conexión con Supabase: se reintenta en la próxima petición.
    }
  }

  // Reloj de turno en partidas online: 30 s por jugada (igual que contra la IA).
  // Si se agota sin jaque, el jugador pierde el turno (pasa); si está en jaque se
  // juega una jugada legal por él. El inicio del turno se deduce de
  // chess_games.updated_at en Supabase (compartido entre todas las instancias
  // serverless): así ninguna instancia puede aplicar un plazo viejo de otro turno.
  const TURN_MS = Math.max(250, Number(config.turnTimeMs) || 30000);

  function turnRemainingMs(gameRow, now = Date.now()) {
    if (!gameRow || (gameRow.status || 'active') !== 'active') return 0;
    const started = Date.parse(gameRow.updated_at || gameRow.created_at || '') || 0;
    if (!started) return TURN_MS; // sin fecha fiable: no agotar por las dudas
    return Math.max(0, started + TURN_MS - now);
  }

  async function getProfile(uid) {
    if (!uid) return null;
    const rows = await rest(`chess_profiles?firebase_uid=eq.${enc(uid)}&select=*&limit=1`);
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  }

  async function getProfilesByUids(uids) {
    const unique = [...new Set(uids.filter(Boolean))];
    const map = new Map();
    if (!unique.length) return map;
    const filter = unique.map((u) => enc(u)).join(',');
    const rows = await rest(`chess_profiles?firebase_uid=in.(${filter})&select=*`);
    for (const row of rows || []) map.set(row.firebase_uid, row);
    return map;
  }

  async function getSocialSets(uid) {
    const [followingRows, followerRows] = await Promise.all([
      rest(`chess_follows?follower_uid=eq.${enc(uid)}&select=following_uid`),
      rest(`chess_follows?following_uid=eq.${enc(uid)}&select=follower_uid`),
    ]);
    const following = new Set((followingRows || []).map((r) => r.following_uid));
    const followers = new Set((followerRows || []).map((r) => r.follower_uid));
    return { following, followers };
  }

  // ------------------------------------------------------------ buzón / notificaciones
  let missingNotificationsWarned = false;

  async function addNotification(recipientUid, { type, title, body = '', data = {} }) {
    if (!recipientUid) return null;
    try {
      await rest('chess_notifications', {
        method: 'POST',
        body: {
          recipient_uid: recipientUid,
          type,
          title: String(title || 'Notificación').slice(0, 80),
          body: String(body || '').slice(0, 240),
          data: data && typeof data === 'object' ? data : {},
        },
        prefer: 'return=minimal',
      });
      missingNotificationsWarned = false;
      return true;
    } catch (err) {
      if (isMissingTableError(err) && !missingNotificationsWarned) {
        missingNotificationsWarned = true;
        console.warn('[online] Falta la tabla de notificaciones: ejecuta supabase/notifications.sql o supabase/schema.sql.');
      }
      return null;
    }
  }

  function nameFromProfiles(profiles, uid, fallback = 'jugador') {
    const row = profiles && typeof profiles.get === 'function' ? profiles.get(uid) : null;
    return (row && row.name) || fallback;
  }

  // Notifica al que sale y al que se queda cuando se cierra una sala/invitación
  // antes de empezar la partida.
  async function notifyRoomExit(room, actorUid, { wasStatus = '', reason = 'leave' } = {}) {
    if (!room || !actorUid) return;
    const otherUid = room.host_uid === actorUid ? room.guest_uid : room.host_uid;
    const profiles = await getProfilesByUids([room.host_uid, room.guest_uid]);
    const actorName = nameFromProfiles(profiles, actorUid);
    const otherName = nameFromProfiles(profiles, otherUid);
    const data = { roomId: room.id, fromUid: actorUid, fromName: actorName, otherUid, otherName, reason };
    if (wasStatus === 'invited' && actorUid === room.host_uid) {
      await Promise.all([
        addNotification(actorUid, {
          type: 'room_leave',
          title: 'Invitación cancelada',
          body: `Has cancelado la invitación a @${otherName}.`,
          data,
        }),
        addNotification(otherUid, {
          type: 'room_leave',
          title: 'Invitación cancelada',
          body: `@${actorName} canceló la invitación.`,
          data,
        }),
      ]);
      return;
    }
    await Promise.all([
      addNotification(actorUid, {
        type: 'room_leave',
        title: 'Has salido de la sala',
        body: `Has salido de la sala con @${otherName}.`,
        data,
      }),
      addNotification(otherUid, {
        type: 'room_leave',
        title: 'Sala cerrada',
        body: `@${actorName} salió de la sala.`,
        data,
      }),
    ]);
  }

  // Notifica a los dos jugadores cuando una partida de sala se cancela porque
  // uno pulsa «Terminar Partida», recarga/cierra la app o se desconecta.
  async function notifyRoomGameAborted(room, gameRow, { reason = 'leave', winnerUid = null } = {}) {
    if (!room || !gameRow || !winnerUid) return;
    const stayerUid = winnerUid;
    const leaverUid = gameRow.white_uid === stayerUid ? gameRow.black_uid : gameRow.white_uid;
    if (!leaverUid || leaverUid === stayerUid) return;
    const profiles = await getProfilesByUids([leaverUid, stayerUid]);
    const leaverName = nameFromProfiles(profiles, leaverUid);
    const stayerName = nameFromProfiles(profiles, stayerUid);
    const data = {
      roomId: room.id,
      gameId: gameRow.id,
      fromUid: leaverUid,
      fromName: leaverName,
      otherUid: stayerUid,
      otherName: stayerName,
      reason,
    };
    const disconnect = reason === 'disconnect';
    await Promise.all([
      addNotification(leaverUid, {
        type: 'room_game_leave',
        title: 'Has salido de la sala',
        body: disconnect
          ? `Se canceló la partida por desconexión y has salido de la sala con @${stayerName}.`
          : `Has terminado la partida y has salido de la sala con @${stayerName}.`,
        data,
      }),
      addNotification(stayerUid, {
        type: 'room_game_leave',
        title: 'Sala cerrada',
        body: disconnect
          ? `@${leaverName} se desconectó y la partida se canceló.`
          : `@${leaverName} terminó la partida y salió de la sala.`,
        data,
      }),
    ]);
  }

  function relationFor(sets, uid) {
    const isFollowing = sets.following.has(uid);
    const followsYou = sets.followers.has(uid);
    return { isFollowing, followsYou, isFriend: isFollowing && followsYou };
  }

  async function refreshFollowerCount(targetUid) {
    const rows = await rest(`chess_follows?following_uid=eq.${enc(targetUid)}&select=follower_uid`);
    const count = Array.isArray(rows) ? rows.length : 0;
    await rest(`chess_profiles?firebase_uid=eq.${enc(targetUid)}`, {
      method: 'PATCH',
      body: { followers: count },
      prefer: 'return=minimal',
    });
    return count;
  }

  // ------------------------------------------------------------ partidas
  async function getGame(gameId) {
    if (!gameId) return null;
    const rows = await rest(`chess_games?id=eq.${enc(gameId)}&select=*&limit=1`);
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  }

  function clientGameState(gameRow, uid, color, whiteRow, blackRow) {
    const opponentRow = color === 'w' ? blackRow : whiteRow;
    return {
      gameId: gameRow.id,
      color,
      moves: Array.isArray(gameRow.moves) ? gameRow.moves : [],
      fen: gameRow.fen,
      seq: Number(gameRow.seq) || 0,
      turn: gameRow.turn || 'w',
      status: gameRow.status || 'active',
      winnerUid: gameRow.winner_uid || null,
      result: gameRow.result || null,
      lastMove: gameRow.last_move || null,
      opponent: publicProfile(opponentRow),
      // Ropa de las piezas de cada bando: w = blancas, b = negras.
      looks: { w: pieceLookOf(whiteRow), b: pieceLookOf(blackRow) },
      // Reloj de turno: tiempo total por jugada y lo que queda del turno actual.
      turnTimeMs: TURN_MS,
      turnRemainingMs: (gameRow.status || 'active') === 'active' ? turnRemainingMs(gameRow) : 0,
    };
  }

  async function gameStateFor(gameRow, uid) {
    if (!gameRow) return null;
    const color = gameRow.white_uid === uid ? 'w' : 'b';
    const profiles = await getProfilesByUids([gameRow.white_uid, gameRow.black_uid]);
    const whiteRow = profiles.get(gameRow.white_uid) || null;
    const blackRow = profiles.get(gameRow.black_uid) || null;
    return clientGameState(gameRow, uid, color, whiteRow, blackRow);
  }

  async function createGame(whiteUid, blackUid) {
    const rows = await rest('chess_games', {
      method: 'POST',
      body: { white_uid: whiteUid, black_uid: blackUid, fen: START_FEN, turn: 'w', moves: [], seq: 0, status: 'active' },
      prefer: 'return=representation',
    });
    const row = rows[0];
    return row;
  }

  // Campos de fin de partida (si la posición ya es jaque mate, tablas, etc.).
  function moveEndPatch(pos, gameRow, color) {
    const patch = {};
    if (pos.isGameOver()) {
      patch.status = 'finished';
      let winner = null;
      let result = 'draw';
      if (pos.isCheckmate()) {
        winner = color === 'w' ? gameRow.white_uid : gameRow.black_uid;
        result = 'checkmate';
      } else if (pos.isStalemate()) result = 'stalemate';
      else if (pos.isThreefoldRepetition()) result = 'repetition';
      else if (pos.isInsufficientMaterial()) result = 'insufficient';
      patch.winner_uid = winner;
      patch.result = result;
    }
    return patch;
  }

  // Se agotó el tiempo del turno: si está en jaque se juega una jugada legal por
  // el jugador; si no, pierde el turno (se pasa). Devuelve la fila actualizada.
  async function applyTurnTimeout(gameRow) {
    const color = gameRow.turn === 'b' ? 'b' : 'w';
    const pos = new Chess(gameRow.fen || START_FEN);
    const moves = Array.isArray(gameRow.moves) ? [...gameRow.moves] : [];
    const patch = {};
    if (pos.inCheck()) {
      const legal = pos.moves({ verbose: true });
      if (legal.length) {
        const value = { q: 9, r: 5, b: 3, n: 3, p: 1, k: 0 };
        const score = (m) => (m.captured ? value[m.captured] || 0 : 0) * 10 + (m.promotion === 'q' ? 5 : 0);
        const pick = [...legal].sort((a, b) => score(b) - score(a))[0];
        const req = { from: pick.from, to: pick.to };
        if (pick.promotion) req.promotion = pick.promotion;
        const mv = pos.move(req);
        moves.push({
          from: mv.from,
          to: mv.to,
          promotion: mv.promotion || null,
          san: mv.san,
          timeout: true,
          by: color,
        });
        patch.fen = pos.fen();
        patch.turn = pos.turn();
        patch.moves = moves;
        patch.seq = (Number(gameRow.seq) || 0) + 1;
        patch.last_move = { from: mv.from, to: mv.to };
        Object.assign(patch, moveEndPatch(pos, gameRow, color));
      }
    }
    if (!patch.fen) {
      // Sin jaque: pierde el turno (jugada nula «--»).
      try {
        pos.move('--');
      } catch {
        // si no se pudiera pasar, se deja la posición como está
      }
      moves.push({ pass: true, timeout: true, by: color, san: '--' });
      patch.fen = pos.fen();
      patch.turn = pos.turn();
      patch.moves = moves;
      patch.seq = (Number(gameRow.seq) || 0) + 1;
      patch.last_move = null;
      Object.assign(patch, moveEndPatch(pos, gameRow, color));
    }
    // Actualización condicional por seq/turno/estado: si otra instancia ya jugó o
    // aplicó el tiempo agotado, no se duplica el pase ni la jugada automática.
    const rows = await rest(
      `chess_games?id=eq.${enc(gameRow.id)}&seq=eq.${Number(gameRow.seq) || 0}&status=eq.active&turn=eq.${color}`,
      {
        method: 'PATCH',
        body: patch,
        prefer: 'return=representation',
      },
    );
    const updated = Array.isArray(rows) && rows[0] ? rows[0] : null;
    if (updated) return updated;
    return (await getGame(gameRow.id)) || { ...gameRow, ...patch };
  }

  // ------------------------------------------------------------ emparejamiento
  async function queueRow(uid) {
    const rows = await rest(`chess_queue?firebase_uid=eq.${enc(uid)}&select=*&limit=1`);
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  }

  async function matchedPayload(uid) {
    const my = await queueRow(uid);
    if (!my || !my.game_id) return null;
    const gameRow = await getGame(my.game_id);
    if (!gameRow) return null;
    const game = await gameStateFor(gameRow, uid);
    return game ? { ok: true, status: 'matched', game } : null;
  }

  async function tryMatchLocked(uid) {
    let my = await queueRow(uid);
    if (!my) return { ok: true, status: 'idle' };
    if (my.game_id) {
      const matched = await matchedPayload(uid);
      if (matched) return matched;
      // La partida enlazada ya no existe: se limpia la fila y vuelve a la cola.
      await rest(`chess_queue?firebase_uid=eq.${enc(uid)}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {});
      const resetAt = nowIso();
      await rest('chess_queue?on_conflict=firebase_uid', {
        method: 'POST',
        body: { firebase_uid: uid, created_at: resetAt, last_seen_at: resetAt, game_id: null, color: null },
        prefer: 'resolution=merge-duplicates,return=minimal',
      });
      my = await queueRow(uid);
      if (!my) return { ok: true, status: 'idle' };
    }
    const now = Date.now();
    const freshIso = new Date(now - 20000).toISOString();
    const staleIso = new Date(now - 45000).toISOString();
    // Limpiar cola caducada (sin tocar partidas ya emparejadas).
    try {
      await rest(`chess_queue?last_seen_at=lt.${enc(staleIso)}&game_id=is.null`, {
        method: 'DELETE',
        prefer: 'return=minimal',
      });
    } catch {
      // sin importancia
    }
    const others = await rest(
      `chess_queue?firebase_uid=neq.${enc(uid)}&game_id=is.null&last_seen_at=gt.${enc(freshIso)}&order=created_at.asc&limit=5&select=*`,
    );
    const candidate = Array.isArray(others) ? others[0] : null;
    if (!candidate) return { ok: true, status: 'searching' };

    const gameRow = await createGame(candidate.firebase_uid, uid);
    const nowText = nowIso();
    await Promise.all([
      rest(`chess_queue?firebase_uid=eq.${enc(candidate.firebase_uid)}`, {
        method: 'PATCH',
        body: { game_id: gameRow.id, color: 'w', last_seen_at: nowText },
        prefer: 'return=minimal',
      }),
      rest(`chess_queue?firebase_uid=eq.${enc(uid)}`, {
        method: 'PATCH',
        body: { game_id: gameRow.id, color: 'b', last_seen_at: nowText },
        prefer: 'return=minimal',
      }),
    ]);
    const matched = await matchedPayload(uid);
    return matched || { ok: true, status: 'searching' };
  }

  // ------------------------------------------------------------ salas
  async function getRoom(roomId) {
    if (!roomId) return null;
    const rows = await rest(`chess_rooms?id=eq.${enc(roomId)}&select=*&limit=1`);
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  }

  async function roomState(room, uid) {
    if (!room) return null;
    const profiles = await getProfilesByUids([room.host_uid, room.guest_uid]);
    const host = publicProfile(profiles.get(room.host_uid));
    const guest = publicProfile(profiles.get(room.guest_uid));
    const isHost = room.host_uid === uid;
    const myReady = isHost ? Boolean(room.host_ready) : Boolean(room.guest_ready);
    const otherReady = isHost ? Boolean(room.guest_ready) : Boolean(room.host_ready);
    // En una sala abierta (los dos ya aceptaron), si alguien deja de dar señales
    // se marca como «Desconectado» en su ficha.
    const now = Date.now();
    const [hostDisconnected, guestDisconnected] = room.status === 'open'
      ? await Promise.all([
        isUserDisconnected(room.host_uid, now),
        isUserDisconnected(room.guest_uid, now),
      ])
      : [false, false];
    let game = null;
    if (room.game_id) {
      const gameRow = await getGame(room.game_id);
      if (gameRow) game = await gameStateFor(gameRow, uid);
    }
    return {
      roomId: room.id,
      status: room.status,
      host,
      guest,
      myRole: isHost ? 'host' : 'guest',
      myReady,
      otherReady,
      readyCount: (room.host_ready ? 1 : 0) + (room.guest_ready ? 1 : 0),
      hostDisconnected,
      guestDisconnected,
      gameId: room.game_id || null,
      game,
    };
  }

  function memberActive(uid, now, profiles) {
    if (!uid) return false;
    const seen = userSeen.get(uid) || 0;
    if (now - seen <= PRESENCE_TIMEOUT_MS) return true; // conectado ahora mismo
    const p = profiles.get(uid);
    if (!p) return false;
    const last = Date.parse(p.last_seen_at || p.updated_at || p.created_at || '') || 0;
    return now - last <= ROOM_INACTIVITY_MS;
  }

  // Limpieza de salas: borra las salas activas en las que alguno de los dos lleva
  // más de 2 días sin conectarse, y las salas terminadas de hace más de 2 días.
  async function cleanupRooms() {
    const now = Date.now();
    if (now - lastRoomCleanupAt < ROOM_CLEANUP_EVERY_MS) return;
    lastRoomCleanupAt = now;
    try {
      const active = await rest('chess_rooms?status=in.(invited,open)&select=*');
      const list = Array.isArray(active) ? active : [];
      if (list.length) {
        const uids = [];
        for (const r of list) uids.push(r.host_uid, r.guest_uid);
        const profiles = await getProfilesByUids(uids);
        for (const r of list) {
          if (!memberActive(r.host_uid, now, profiles) || !memberActive(r.guest_uid, now, profiles)) {
            await rest(`chess_rooms?id=eq.${enc(r.id)}`, {
              method: 'DELETE',
              prefer: 'return=minimal',
            }).catch(() => {});
          }
        }
      }
      const cutoff = new Date(now - ROOM_INACTIVITY_MS).toISOString();
      await rest(`chess_rooms?status=in.(declined,cancelled,expired,finished,playing)&updated_at=lt.${enc(cutoff)}`, {
        method: 'DELETE',
        prefer: 'return=minimal',
      }).catch(() => {});
    } catch {
      // Tablas aún no creadas o error pasajero: se reintenta en la próxima llamada.
    }
  }

  // Cancela una partida en curso porque un jugador la abandonó (recargó, cerró
  // la app…) o se desconectó. El que se queda es el «ganador» técnico para poder
  // deducir en el cliente quién se fue; no cuenta como victoria ni derrota.
  async function abortGame(gameRow, { winnerUid = null, reason = 'leave' } = {}) {
    const patch = {
      status: 'aborted',
      result: reason === 'disconnect' ? 'abandoned_disconnect' : 'abandoned',
      winner_uid: winnerUid,
    };
    await rest(`chess_games?id=eq.${enc(gameRow.id)}`, {
      method: 'PATCH',
      body: patch,
      prefer: 'return=minimal',
    });
    // Fuera de la cola de emparejamiento.
    await rest(`chess_queue?game_id=eq.${enc(gameRow.id)}`, {
      method: 'DELETE',
      prefer: 'return=minimal',
    }).catch(() => {});
    // Si la partida era de una sala, la sala se cierra: el que se fue queda fuera.
    try {
      const rooms = await rest(`chess_rooms?game_id=eq.${enc(gameRow.id)}&status=eq.playing&select=*`);
      for (const room of rooms || []) {
        await rest(`chess_rooms?id=eq.${enc(room.id)}`, {
          method: 'PATCH',
          body: { status: 'cancelled' },
          prefer: 'return=minimal',
        });
        await notifyRoomGameAborted(room, gameRow, { reason, winnerUid }).catch(() => {});
      }
    } catch {
      // Sin sala asociada (partida de emparejamiento).
    }
    return { ...gameRow, ...patch, updated_at: nowIso() };
  }

  async function handle(req, res, pathname, body, fbUser) {
    const uid = fbUser.localId;
    const email = String(fbUser.email || `google_${uid}@chessglobal.local`).trim().toLowerCase();
    // Límite general por usuario y límite específico según la operación.
    const generalLimited = generalLimiter.check(uid);
    if (!generalLimited.ok) return sendRateLimited(res, generalLimited.retryAfterMs);
    const routeLimiter = routeLimiters.get(pathname);
    if (routeLimiter) {
      const routeLimited = routeLimiter.check(uid);
      if (!routeLimited.ok) return sendRateLimited(res, routeLimited.retryAfterMs);
    }
    // Cualquier petición autenticada cuenta como señal de presencia (también
    // compartida en Supabase para que la vean las demás instancias).
    userSeen.set(uid, Date.now());
    await touchPresence(uid);

    // ---------------- ajustes MultiJugador
    if (pathname === '/settings') {
      const src = body?.settings && typeof body.settings === 'object' ? body.settings : {};
      const patch = {};
      if (typeof src.multiplayerMode === 'boolean') patch.multiplayer_mode = src.multiplayerMode;
      if (typeof src.allowInvites === 'boolean') patch.allow_invites = src.allowInvites;
      if (typeof src.roomsEnabled === 'boolean') patch.rooms_enabled = src.roomsEnabled;
      if (!Object.keys(patch).length) {
        const row = await getProfile(uid);
        return sendJson(res, 200, { ok: true, settings: rowToSettings(row) });
      }
      let rows = await rest(`chess_profiles?firebase_uid=eq.${enc(uid)}`, {
        method: 'PATCH',
        body: patch,
        prefer: 'return=representation',
      });
      let row = Array.isArray(rows) && rows[0] ? rows[0] : null;
      if (!row) {
        // Si aún no existía la fila del perfil, se crea con valores seguros.
        const name = (String(fbUser.displayName || 'jugador').trim().split(/\s+/)[0] || 'jugador').slice(0, 16).toLowerCase();
        rows = await rest('chess_profiles?on_conflict=firebase_uid', {
          method: 'POST',
          body: { firebase_uid: uid, email, name, ...patch },
          prefer: 'resolution=merge-duplicates,return=representation',
        });
        row = Array.isArray(rows) && rows[0] ? rows[0] : null;
      }
      return sendJson(res, 200, { ok: true, settings: rowToSettings(row) });
    }

    // ---------------- perfiles públicos / buscar / seguir / amigos
    if (pathname === '/profiles/search') {
      const q = String(body?.q || '').replace(/[%*_\\]/g, '').trim().slice(0, 16).toLowerCase();
      const fields = 'firebase_uid,name,title,description,icon,look,followers,played,wins,losses,draws,allow_invites,multiplayer_mode,rooms_enabled';
      // Sin texto de búsqueda se muestran algunos jugadores (los más recientes)
      // para poder descubrir perfiles; con texto, se busca por nombre de usuario.
      const rows = q
        ? await rest(
            `chess_profiles?name=ilike.*${enc(q)}*&select=${fields}&order=followers.desc,updated_at.desc&limit=24`,
          )
        : await rest(
            `chess_profiles?firebase_uid=neq.${enc(uid)}&select=${fields}&order=updated_at.desc&limit=12`,
          );
      const sets = await getSocialSets(uid);
      const profiles = (rows || [])
        .filter((row) => row.firebase_uid !== uid)
        .map((row) => ({ ...publicProfile(row), ...relationFor(sets, row.firebase_uid) }));
      return sendJson(res, 200, { ok: true, profiles, discover: !q });
    }

    if (pathname === '/profiles/view') {
      const username = String(body?.username || '').trim().toLowerCase().slice(0, 16);
      const targetUid = typeof body?.uid === 'string' ? body.uid : '';
      let row = null;
      if (targetUid) {
        row = await getProfile(targetUid);
      } else if (username) {
        const rows = await rest(`chess_profiles?name=eq.${enc(username)}&select=*&order=updated_at.desc&limit=1`);
        row = Array.isArray(rows) && rows[0] ? rows[0] : null;
      }
      if (!row) return sendJson(res, 404, { ok: false, error: 'not_found', message: 'No existe ese perfil.' });
      const sets = await getSocialSets(uid);
      return sendJson(res, 200, {
        ok: true,
        profile: { ...publicProfile(row), ...relationFor(sets, row.firebase_uid), isSelf: row.firebase_uid === uid },
      });
    }

    if (pathname === '/follow') {
      const targetUid = typeof body?.targetUid === 'string' ? body.targetUid : '';
      const follow = body?.follow !== false;
      if (!targetUid || targetUid === uid) {
        return sendJson(res, 400, { ok: false, error: 'bad_target', message: 'Perfil no válido.' });
      }
      const target = await getProfile(targetUid);
      if (!target) return sendJson(res, 404, { ok: false, error: 'not_found', message: 'No existe ese perfil.' });
      if (follow) {
        await rest('chess_follows?on_conflict=follower_uid,following_uid', {
          method: 'POST',
          body: { follower_uid: uid, following_uid: targetUid },
          prefer: 'resolution=ignore-duplicates,return=minimal',
        });
      } else {
        await rest(`chess_follows?follower_uid=eq.${enc(uid)}&following_uid=eq.${enc(targetUid)}`, {
          method: 'DELETE',
          prefer: 'return=minimal',
        });
      }
      const followers = await refreshFollowerCount(targetUid);
      const sets = await getSocialSets(uid);
      return sendJson(res, 200, {
        ok: true,
        followers,
        ...relationFor(sets, targetUid),
      });
    }

    if (pathname === '/friends' || pathname === '/social') {
      const sets = await getSocialSets(uid);
      const mutualUids = [...sets.following].filter((u) => sets.followers.has(u));
      const profiles = await getProfilesByUids(mutualUids);
      const friends = mutualUids
        .map((u) => profiles.get(u))
        .filter(Boolean)
        .map((row) => ({ ...publicProfile(row), isFollowing: true, followsYou: true, isFriend: true }));
      return sendJson(res, 200, {
        ok: true,
        social: {
          followers: sets.followers.size,
          following: sets.following.size,
          friends: friends.length,
        },
        friends,
      });
    }

    // ---------------- emparejamiento online
    if (pathname === '/match/start') {
      return withLock(async () => {
        const existing = await queueRow(uid);
        // Si ya estaba emparejado en una partida en curso, se devuelve esa partida
        // (recargar la página no pierde la partida ni reinicia la cola).
        if (existing?.game_id) {
          const matched = await matchedPayload(uid);
          if (matched?.game?.status === 'active') return sendJson(res, 200, matched);
          await rest(`chess_queue?firebase_uid=eq.${enc(uid)}`, {
            method: 'DELETE',
            prefer: 'return=minimal',
          }).catch(() => {});
        }
        const now = nowIso();
        await rest('chess_queue?on_conflict=firebase_uid', {
          method: 'POST',
          body: { firebase_uid: uid, created_at: now, last_seen_at: now, game_id: null, color: null },
          prefer: 'resolution=merge-duplicates,return=minimal',
        });
        const result = await tryMatchLocked(uid);
        return sendJson(res, 200, result);
      });
    }

    if (pathname === '/match/status') {
      return withLock(async () => {
        const my = await queueRow(uid);
        if (!my) return sendJson(res, 200, { ok: true, status: 'idle' });
        if (my.game_id) {
          const matched = await matchedPayload(uid);
          if (matched) return sendJson(res, 200, matched);
          // La fila apunta a una partida que ya no existe: se limpia.
          await rest(`chess_queue?firebase_uid=eq.${enc(uid)}`, {
            method: 'DELETE',
            prefer: 'return=minimal',
          }).catch(() => {});
          return sendJson(res, 200, { ok: true, status: 'idle' });
        }
        const now = nowIso();
        await rest(`chess_queue?firebase_uid=eq.${enc(uid)}`, {
          method: 'PATCH',
          body: { last_seen_at: now },
          prefer: 'return=minimal',
        });
        const result = await tryMatchLocked(uid);
        return sendJson(res, 200, result);
      });
    }

    if (pathname === '/match/cancel') {
      await rest(`chess_queue?firebase_uid=eq.${enc(uid)}`, { method: 'DELETE', prefer: 'return=minimal' });
      return sendJson(res, 200, { ok: true });
    }

    // ---------------- partida online
    // Partida activa del jugador. Al recargar/volver a abrir la app se usa para
    // cancelar la partida que hubiera quedado a medias (no se reanuda).
    if (pathname === '/game/active') {
      const [asWhite, asBlack] = await Promise.all([
        rest(`chess_games?white_uid=eq.${enc(uid)}&status=eq.active&order=updated_at.desc&limit=1&select=*`),
        rest(`chess_games?black_uid=eq.${enc(uid)}&status=eq.active&order=updated_at.desc&limit=1&select=*`),
      ]);
      const candidates = [...(asWhite || []), ...(asBlack || [])].sort((a, b) =>
        String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
      const gameRow = candidates[0] || null;
      return sendJson(res, 200, { ok: true, game: gameRow ? await gameStateFor(gameRow, uid) : null });
    }

    // El jugador abandona la partida (recarga la página, cierra la pestaña…).
    // La partida se cancela y el rival recibe el aviso flotante.
    if (pathname === '/game/leave') {
      return withLock(async () => {
        const gameRow = await getGame(body?.gameId);
        if (!gameRow) return sendJson(res, 200, { ok: true });
        const color = gameRow.white_uid === uid ? 'w' : gameRow.black_uid === uid ? 'b' : null;
        if (!color) return sendJson(res, 403, { ok: false, error: 'forbidden' });
        if (gameRow.status === 'active') {
          const winnerUid = color === 'w' ? gameRow.black_uid : gameRow.white_uid;
          await abortGame(gameRow, { winnerUid, reason: 'leave' });
        }
        return sendJson(res, 200, { ok: true });
      });
    }

    if (pathname === '/game/state') {
      return withLock(async () => {
        let gameRow = await getGame(body?.gameId);
        if (!gameRow) return sendJson(res, 404, { ok: false, error: 'not_found' });
        if (gameRow.white_uid !== uid && gameRow.black_uid !== uid) {
          return sendJson(res, 403, { ok: false, error: 'forbidden' });
        }
        // Si la partida sigue activa pero el rival lleva demasiado tiempo sin dar
        // señales (cerró la app, se quedó sin conexión…), se cancela por desconexión.
        if (gameRow.status === 'active') {
          const otherUid = gameRow.white_uid === uid ? gameRow.black_uid : gameRow.white_uid;
          if (await isUserDisconnected(otherUid)) {
            gameRow = await abortGame(gameRow, { winnerUid: uid, reason: 'disconnect' });
          } else if (turnRemainingMs(gameRow) <= 0) {
            // Se agotó el tiempo del turno: pasa el turno o se juega una jugada
            // legal si quien tenía el turno estaba en jaque.
            gameRow = await applyTurnTimeout(gameRow);
          }
        }
        const game = await gameStateFor(gameRow, uid);
        return sendJson(res, 200, { ok: true, game });
      });
    }

    if (pathname === '/game/move') {
      return withLock(async () => {
        const gameRow = await getGame(body?.gameId);
        if (!gameRow) return sendJson(res, 404, { ok: false, error: 'not_found' });
        const color = gameRow.white_uid === uid ? 'w' : gameRow.black_uid === uid ? 'b' : null;
        if (!color) return sendJson(res, 403, { ok: false, error: 'forbidden' });
        if (gameRow.status !== 'active') return sendJson(res, 409, { ok: false, error: 'game_over' });
        if ((gameRow.turn || 'w') !== color) return sendJson(res, 409, { ok: false, error: 'not_your_turn' });
        // Si el tiempo del turno ya se agotó, la jugada no vale: se aplica el
        // tiempo agotado (pasar o jugada automática en jaque) y se avisa.
        if (turnRemainingMs(gameRow) <= 0) {
          const updated = await applyTurnTimeout(gameRow);
          return sendJson(res, 409, {
            ok: false,
            error: 'turn_timeout',
            game: await gameStateFor(updated, uid),
          });
        }

        const from = typeof body?.from === 'string' ? body.from : '';
        const to = typeof body?.to === 'string' ? body.to : '';
        const promotion = ['q', 'r', 'b', 'n'].includes(body?.promotion) ? body.promotion : undefined;
        const pos = new Chess(gameRow.fen || START_FEN);
        let mv = null;
        try {
          const opts = { from, to };
          if (promotion) opts.promotion = promotion;
          mv = pos.move(opts);
        } catch {
          return sendJson(res, 409, { ok: false, error: 'illegal_move', message: 'Jugada no válida.' });
        }
        const moves = [...(Array.isArray(gameRow.moves) ? gameRow.moves : []), {
          from: mv.from,
          to: mv.to,
          promotion: mv.promotion || null,
          san: mv.san,
        }];
        const patch = {
          fen: pos.fen(),
          turn: pos.turn(),
          moves,
          seq: (Number(gameRow.seq) || 0) + 1,
          last_move: { from: mv.from, to: mv.to },
        };
        Object.assign(patch, moveEndPatch(pos, gameRow, mv.color));
        // Actualización condicional: evita pisar una jugada/tiempo agotado que otra
        // instancia serverless haya aplicado a la vez.
        const rows = await rest(
          `chess_games?id=eq.${enc(gameRow.id)}&seq=eq.${Number(gameRow.seq) || 0}&status=eq.active`,
          {
            method: 'PATCH',
            body: patch,
            prefer: 'return=representation',
          },
        );
        const updated = Array.isArray(rows) && rows[0] ? rows[0] : null;
        if (!updated) {
          const latest = await getGame(gameRow.id);
          return sendJson(res, 409, {
            ok: false,
            error: 'conflict',
            game: latest ? await gameStateFor(latest, uid) : null,
          });
        }
        const state = await gameStateFor(updated, uid);
        return sendJson(res, 200, { ok: true, game: state });
      });
    }

    // ---------------- salas / invitaciones
    if (pathname === '/rooms/invite') {
      return withLock(async () => {
        await cleanupRooms();
        const targetUid = typeof body?.targetUid === 'string' ? body.targetUid : '';
        if (!targetUid || targetUid === uid) {
          return sendJson(res, 400, { ok: false, error: 'bad_target', message: 'Elige a otro jugador.' });
        }
        const target = await getProfile(targetUid);
        if (!target) return sendJson(res, 404, { ok: false, error: 'not_found', message: 'No existe ese perfil.' });
        // Solo se puede invitar a quien tienes Amistad: os seguís mutuamente.
        const sets = await getSocialSets(uid);
        if (!sets.following.has(targetUid) || !sets.followers.has(targetUid)) {
          return sendJson(res, 403, {
            ok: false,
            error: 'not_friends',
            message: 'Solo puedes invitar a personas con las que tengas Amistad (que os sigáis los dos).',
          });
        }
        if (target.allow_invites === false) {
          return sendJson(res, 403, { ok: false, error: 'invites_disabled', message: 'Este usuario no acepta invitaciones.' });
        }
        // Si el invitado ya está en otra sala activa, no se le puede invitar.
        const [targetHosting, targetGuest] = await Promise.all([
          rest(`chess_rooms?host_uid=eq.${enc(targetUid)}&status=in.(invited,open)&limit=1&select=id`),
          rest(`chess_rooms?guest_uid=eq.${enc(targetUid)}&status=eq.open&limit=1&select=id`),
        ]);
        if ((targetHosting && targetHosting.length) || (targetGuest && targetGuest.length)) {
          return sendJson(res, 409, { ok: false, error: 'busy', message: 'Ese jugador ya está en otra sala.' });
        }
        // Al crear la sala se sale de la cola de emparejamiento.
        await rest(`chess_queue?firebase_uid=eq.${enc(uid)}`, {
          method: 'DELETE',
          prefer: 'return=minimal',
        }).catch(() => {});
        // Cancelar invitaciones/salas anteriores sin partida en curso de este host.
        await rest(`chess_rooms?host_uid=eq.${enc(uid)}&status=in.(invited,open,declined)`, {
          method: 'PATCH',
          body: { status: 'cancelled' },
          prefer: 'return=minimal',
        }).catch(() => {});
        const rows = await rest('chess_rooms', {
          method: 'POST',
          body: { host_uid: uid, guest_uid: targetUid, status: 'invited' },
          prefer: 'return=representation',
        });
        const room = Array.isArray(rows) && rows[0] ? rows[0] : null;
        if (!room) return sendJson(res, 500, { ok: false, error: 'room_failed' });
        // Aviso en el buzón del invitado: aparece la insignia en su perfil.
        const profiles = await getProfilesByUids([uid, targetUid]);
        const hostName = nameFromProfiles(profiles, uid, String(fbUser.displayName || 'jugador').toLowerCase());
        await addNotification(targetUid, {
          type: 'room_invite',
          title: 'Te han invitado a una sala',
          body: `@${hostName} te ha invitado a una sala.`,
          data: { roomId: room.id, fromUid: uid, fromName: hostName },
        });
        return sendJson(res, 200, { ok: true, room: await roomState(room, uid) });
      });
    }

    if (pathname === '/rooms/pending') {
      return withLock(async () => {
        await cleanupRooms();
        const me = await getProfile(uid);
        if (me && me.allow_invites === false) return sendJson(res, 200, { ok: true, rooms: [] });
        const rows = await rest(
          `chess_rooms?guest_uid=eq.${enc(uid)}&status=eq.invited&order=created_at.desc&limit=3&select=*`,
        );
        const rooms = [];
        for (const room of rows || []) rooms.push(await roomState(room, uid));
        return sendJson(res, 200, { ok: true, rooms: rooms.filter(Boolean) });
      });
    }

    // Mi sala activa: la sala que siga viva aunque recargues o vuelvas a abrir la
    // app. Para el anfitrión: invitación enviada o sala abierta; para el invitado:
    // la sala que ya aceptó (las invitaciones sin aceptar llegan por /rooms/pending).
    if (pathname === '/rooms/mine') {
      return withLock(async () => {
        await cleanupRooms();
        const [asHost, asGuest] = await Promise.all([
          rest(`chess_rooms?host_uid=eq.${enc(uid)}&status=in.(invited,open)&order=updated_at.desc&limit=1&select=*`),
          rest(`chess_rooms?guest_uid=eq.${enc(uid)}&status=eq.open&order=updated_at.desc&limit=1&select=*`),
        ]);
        const list = [...(asHost || []), ...(asGuest || [])].sort((a, b) =>
          String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
        const row = list[0] || null;
        return sendJson(res, 200, { ok: true, room: row ? await roomState(row, uid) : null });
      });
    }

    if (pathname === '/rooms/accept' || pathname === '/rooms/decline') {
      return withLock(async () => {
        await cleanupRooms();
        const room = await getRoom(body?.roomId);
        if (!room || room.guest_uid !== uid || room.status !== 'invited') {
          return sendJson(res, 404, { ok: false, error: 'not_found', message: 'La invitación ya no está disponible.' });
        }
        const status = pathname === '/rooms/accept' ? 'open' : 'declined';
        const rows = await rest(`chess_rooms?id=eq.${enc(room.id)}`, {
          method: 'PATCH',
          body: { status },
          prefer: 'return=representation',
        });
        const updated = Array.isArray(rows) && rows[0] ? rows[0] : room;
        if (status === 'open') {
          // Al entrar en una sala se sale de la cola de emparejamiento.
          await rest(`chess_queue?firebase_uid=eq.${enc(uid)}`, {
            method: 'DELETE',
            prefer: 'return=minimal',
          }).catch(() => {});
        }
        // Aviso al anfitrión de que su invitación se aceptó o se rechazó.
        const profiles = await getProfilesByUids([room.host_uid, room.guest_uid]);
        const guestName = nameFromProfiles(profiles, uid);
        const hostName = nameFromProfiles(profiles, room.host_uid);
        const notifData = { roomId: room.id, fromUid: uid, fromName: guestName, otherUid: room.host_uid, otherName: hostName };
        await addNotification(room.host_uid, status === 'open' ? {
          type: 'room_accept',
          title: 'Invitación aceptada',
          body: `@${guestName} aceptó tu invitación.`,
          data: notifData,
        } : {
          type: 'room_decline',
          title: 'Invitación rechazada',
          body: `@${guestName} rechazó tu invitación.`,
          data: notifData,
        });
        return sendJson(res, 200, {
          ok: true,
          room: status === 'open' ? await roomState(updated, uid) : null,
        });
      });
    }

    if (pathname === '/rooms/state') {
      await cleanupRooms();
      const room = await getRoom(body?.roomId);
      if (!room) return sendJson(res, 404, { ok: false, error: 'not_found' });
      if (room.host_uid !== uid && room.guest_uid !== uid) {
        return sendJson(res, 403, { ok: false, error: 'forbidden' });
      }
      return sendJson(res, 200, { ok: true, room: await roomState(room, uid) });
    }

    if (pathname === '/rooms/ready') {
      return withLock(async () => {
        const room = await getRoom(body?.roomId);
        if (!room) return sendJson(res, 404, { ok: false, error: 'not_found' });
        if (room.host_uid !== uid && room.guest_uid !== uid) {
          return sendJson(res, 403, { ok: false, error: 'forbidden' });
        }
        if (room.status === 'playing' && room.game_id) {
          return sendJson(res, 200, { ok: true, room: await roomState(room, uid) });
        }
        if (room.status !== 'open') {
          return sendJson(res, 409, { ok: false, error: 'not_open', message: 'La sala todavía no está abierta.' });
        }
        const isHost = room.host_uid === uid;
        const patch = isHost ? { host_ready: true } : { guest_ready: true };
        let rows = await rest(`chess_rooms?id=eq.${enc(room.id)}`, {
          method: 'PATCH',
          body: patch,
          prefer: 'return=representation',
        });
        let updated = Array.isArray(rows) && rows[0] ? rows[0] : { ...room, ...patch };

        if (updated.host_ready && updated.guest_ready && !updated.game_id) {
          // Host = blancas, invitado = negras.
          const gameRow = await createGame(updated.host_uid, updated.guest_uid);
          rows = await rest(`chess_rooms?id=eq.${enc(updated.id)}`, {
            method: 'PATCH',
            body: { status: 'playing', game_id: gameRow.id },
            prefer: 'return=representation',
          });
          updated = Array.isArray(rows) && rows[0] ? rows[0] : { ...updated, status: 'playing', game_id: gameRow.id };
          // Los dos jugadores salen de la cola de emparejamiento al empezar la partida.
          await Promise.all([
            rest(`chess_queue?firebase_uid=eq.${enc(updated.host_uid)}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {}),
            rest(`chess_queue?firebase_uid=eq.${enc(updated.guest_uid)}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {}),
          ]);
        }
        return sendJson(res, 200, { ok: true, room: await roomState(updated, uid) });
      });
    }

    // El jugador abandona la sala antes de empezar (recarga, cierra la pestaña…).
    if (pathname === '/rooms/leave') {
      return withLock(async () => {
        const room = await getRoom(body?.roomId);
        if (!room) return sendJson(res, 200, { ok: true });
        if (room.host_uid !== uid && room.guest_uid !== uid) {
          return sendJson(res, 403, { ok: false, error: 'forbidden' });
        }
        if (room.status === 'invited' || room.status === 'open') {
          await rest(`chess_rooms?id=eq.${enc(room.id)}`, {
            method: 'PATCH',
            body: { status: 'cancelled' },
            prefer: 'return=minimal',
          });
          await notifyRoomExit(room, uid, { wasStatus: room.status }).catch(() => {});
        }
        return sendJson(res, 200, { ok: true });
      });
    }

    if (pathname === '/rooms/cancel') {
      return withLock(async () => {
        const room = await getRoom(body?.roomId);
        if (!room) return sendJson(res, 200, { ok: true });
        if (room.host_uid !== uid && room.guest_uid !== uid) {
          return sendJson(res, 403, { ok: false, error: 'forbidden' });
        }
        if (room.status === 'invited' || room.status === 'open') {
          await rest(`chess_rooms?id=eq.${enc(room.id)}`, {
            method: 'PATCH',
            body: { status: 'cancelled' },
            prefer: 'return=minimal',
          });
          await notifyRoomExit(room, uid, { wasStatus: room.status }).catch(() => {});
        }
        return sendJson(res, 200, { ok: true });
      });
    }

    // ---------------- notificaciones / buzón
    if (pathname === '/notifications/list') {
      await cleanupRooms();
      const [rows, unreadRows] = await Promise.all([
        rest(`chess_notifications?recipient_uid=eq.${enc(uid)}&order=created_at.desc&limit=40&select=*`),
        rest(`chess_notifications?recipient_uid=eq.${enc(uid)}&read_at=is.null&order=created_at.desc&limit=100&select=id`),
      ]);
      const notifications = (Array.isArray(rows) ? rows : []).map((row) => ({
        id: row.id,
        type: row.type || 'room_leave',
        title: row.title || 'Notificación',
        body: row.body || '',
        data: row.data && typeof row.data === 'object' ? row.data : {},
        read: Boolean(row.read_at),
        createdAt: row.created_at || null,
      }));
      return sendJson(res, 200, {
        ok: true,
        notifications,
        unread: Array.isArray(unreadRows) ? unreadRows.length : 0,
      });
    }

    if (pathname === '/notifications/read') {
      const readAt = nowIso();
      const id = typeof body?.id === 'string' ? body.id : '';
      const filter = id
        ? `chess_notifications?id=eq.${enc(id)}&recipient_uid=eq.${enc(uid)}`
        : `chess_notifications?recipient_uid=eq.${enc(uid)}&read_at=is.null`;
      await rest(filter, {
        method: 'PATCH',
        body: { read_at: readAt },
        prefer: 'return=minimal',
      });
      const unreadRows = await rest(`chess_notifications?recipient_uid=eq.${enc(uid)}&read_at=is.null&limit=100&select=id`);
      return sendJson(res, 200, { ok: true, unread: Array.isArray(unreadRows) ? unreadRows.length : 0 });
    }

    // Borra todo el buzón del jugador. Si tuviera invitaciones pendientes, se
    // rechazan para que el anfitrión no se quede esperando y reciba su aviso.
    if (pathname === '/notifications/clear') {
      return withLock(async () => {
        try {
          const pending = await rest(`chess_rooms?guest_uid=eq.${enc(uid)}&status=eq.invited&select=*`);
          for (const room of pending || []) {
            await rest(`chess_rooms?id=eq.${enc(room.id)}`, {
              method: 'PATCH',
              body: { status: 'declined' },
              prefer: 'return=minimal',
            });
            const profiles = await getProfilesByUids([room.host_uid, room.guest_uid]);
            const guestName = nameFromProfiles(profiles, room.guest_uid);
            const hostName = nameFromProfiles(profiles, room.host_uid);
            await addNotification(room.host_uid, {
              type: 'room_decline',
              title: 'Invitación rechazada',
              body: `@${guestName} rechazó tu invitación.`,
              data: {
                roomId: room.id,
                fromUid: room.guest_uid,
                fromName: guestName,
                otherUid: room.host_uid,
                otherName: hostName,
              },
            });
          }
        } catch {
          // Si las salas no están disponibles, igualmente se intenta vaciar el buzón.
        }
        await rest(`chess_notifications?recipient_uid=eq.${enc(uid)}`, {
          method: 'DELETE',
          prefer: 'return=minimal',
        });
        return sendJson(res, 200, { ok: true, notifications: [], unread: 0 });
      });
    }

    return sendJson(res, 404, { ok: false, error: 'not_found' });
  }

  return async function onlineHandler(req, res) {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname.replace(/\/+$/, '') || '/';
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendJson(res, err?.code === 'payload_too_large' ? 413 : 400, { ok: false, error: 'bad_request' });
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return sendJson(res, 400, { ok: false, error: 'bad_request' });
    }
    const idToken = typeof body.idToken === 'string' ? body.idToken.trim() : '';
    if (!idToken) return sendJson(res, 400, { ok: false, error: 'missing_token' });
    if (idToken.length > 4096) return sendJson(res, 401, { ok: false, error: 'invalid_token' });
    let fbUser = null;
    try {
      const verify = typeof config.verifyToken === 'function' ? config.verifyToken : verifyFirebaseToken;
      fbUser = await verify(idToken, config.firebaseApiKey);
    } catch (err) {
      console.warn('[online] No se pudo verificar el token de Firebase:', err?.message || 'error');
    }
    if (!fbUser || typeof fbUser.localId !== 'string' || fbUser.localId.length < 1 || fbUser.localId.length > 128) {
      return sendJson(res, 401, { ok: false, error: 'invalid_token' });
    }
    try {
      const result = await handle(req, res, pathname, body, fbUser);
      missingSchemaWarned = false;
      return result;
    } catch (err) {
      if (isMissingTableError(err)) {
        // Solo se avisa una vez en la consola hasta que el esquema esté listo.
        if (!missingSchemaWarned) {
          missingSchemaWarned = true;
          console.warn('[online] Faltan tablas del multijugador: ejecuta supabase/schema.sql.');
        }
        return sendJson(res, 503, {
          ok: false,
          error: 'db_not_ready',
          message: 'El multijugador aún no está activado en la base de datos.',
        });
      }
      console.warn(`[online] Error en ${pathname}:`, err?.message || 'error');
      return sendJson(res, 500, { ok: false, error: 'server_error' });
    }
  };
}
