// Salas de 2 jugadores e invitaciones.
// - Al crear/entrar en una sala, la sala se ve en Inicio dentro de la barra
//   flotante (compañero a la izquierda, girado, y tú a la derecha) con 0/2, 1/2,
//   mensajes y «Todo listo» en el botón grande de Jugar.
// - El botón de Salas (dos personas) abre el menú flotante de la sala: ver de
//   cerca a tu compañero, salir de la sala, etc.
// - Las invitaciones recibidas llegan al buzón/notificaciones (insignia en el
//   perfil); ya no abren una ventana flotante en medio de la pantalla. Desde
//   Notificaciones se pueden aceptar o rechazar.
// - Si alguien deja de dar señales en una sala abierta, su ficha muestra la
//   etiqueta «Desconectado».
import {
  acceptRoom,
  cancelRoom,
  declineRoom,
  fetchMyRoom,
  fetchPendingRooms,
  fetchRoomState,
  fetchSocial,
  getOnlineSettings,
  inviteToRoom,
  isOnlineSignedIn,
  markRoomReady,
  onlineErrorMessage,
} from './online.js';
import { avatarHtml, escHtml } from './profile-ui.js';
import { getActiveProfile } from './profiles.js';

const $ = (id) => document.getElementById(id);
const PENDING_EVERY_MS = 3000;
const ROOM_POLL_MS = 800;
const ENDED_STATUSES = ['declined', 'cancelled', 'expired', 'finished'];

export function createRooms({ onGameStart, onOpenSearch, onGoHome, onRoomChange, onPendingChange } = {}) {
  const layerEl = $('roomsLayer');
  const backdropEl = $('roomsBackdrop');
  const popoverEl = $('salasPopover');
  const popoverClose = $('salasPopoverClose');
  const friendsEl = $('salasFriends');
  const friendsNoteEl = $('salasFriendsNote');
  const findBtn = $('salasFindBtn');
  const salasBtn = $('menuSalasBtn');

  const panelEl = $('roomPanel');
  const panelCloseBtn = $('roomCloseBtn');
  const kickerEl = $('roomKicker');
  const titleEl = $('roomPanelTitle');
  const closeupEl = $('roomCloseup');
  const playersEl = $('roomPlayers');
  const readyBoxEl = $('roomReadyBox');
  const readyCountEl = $('roomReadyCount');
  const readyMsgEl = $('roomReadyMsg');
  const noteEl = $('roomNote');
  const readyBtn = $('roomReadyBtn');
  const cancelBtn = $('roomCancelBtn');

  // Sala en Inicio (barra flotante con los dos perfiles dentro)
  const homeRoomEl = $('homeRoom');
  const homeRoomBarEl = $('homeRoomBar');
  const homeCountEl = $('homeRoomCount');
  const homeMsgEl = $('homeRoomMsg');
  const homeLeaveBtn = $('homeRoomLeaveBtn');
  const homePartnerEl = $('homeRoomPartner');
  const homePartnerAvatarEl = $('homeRoomPartnerAvatar');
  const homePartnerNameEl = $('homeRoomPartnerName');
  const homePartnerUserEl = $('homeRoomPartnerUser');
  const homePartnerChipEl = $('homeRoomPartnerChip');
  const homeMeAvatarEl = $('homeRoomMeAvatar');
  const homeMeNameEl = $('homeRoomMeName');
  const homeMeUserEl = $('homeRoomMeUser');
  const homeMeChipEl = $('homeRoomMeChip');
  // En móvil los perfiles van dentro de la barra flotante (compañero izquierda,
  // tú derecha). En escritorio siguen a los lados.
  const homeMobilePlayersEl = $('homeRoomMobilePlayers');
  const homeMobilePartnerEl = $('homeRoomMobilePartner');
  const homeMobilePartnerAvatarEl = $('homeRoomMobilePartnerAvatar');
  const homeMobilePartnerNameEl = $('homeRoomMobilePartnerName');
  const homeMobilePartnerUserEl = $('homeRoomMobilePartnerUser');
  const homeMobilePartnerChipEl = $('homeRoomMobilePartnerChip');
  const homeMobileMeAvatarEl = $('homeRoomMobileMeAvatar');
  const homeMobileMeNameEl = $('homeRoomMobileMeName');
  const homeMobileMeUserEl = $('homeRoomMobileMeUser');
  const homeMobileMeChipEl = $('homeRoomMobileMeChip');

  // ---------------------------------------------------------------- estado
  let sessionToken = 0; // cambia al iniciar/cerrar sesión
  let pendingTimer = null;

  let popoverOpen = false;
  let friendsLoading = false;
  let friendsError = '';
  let friends = [];

  let room = null; // { id, state, timer, pollToken, ended, error, loading, targetName, readyBusy, fails }
  let panelOpen = false; // menú flotante de la sala (se abre con el botón de Salas)
  let pendingInvites = []; // invitaciones recibidas pendientes de aceptar/rechazar (para el buzón)
  let pendingSig = '';
  const pendingBusy = new Set();
  let layerOpen = false;

  function settings() {
    return getOnlineSettings();
  }

  function isGameVisible() {
    const gv = $('gameView');
    return Boolean(gv && !gv.hidden);
  }

  // ¿Hay una sala activa (invitación enviada o sala abierta) ocupando el Inicio?
  function isActive() {
    if (!room || room.ended) return false;
    if (room.loading) return true;
    return Boolean(room.state && ['invited', 'open', 'playing'].includes(room.state.status));
  }

  function notifyRoomChange() {
    if (salasBtn) {
      salasBtn.classList.toggle('is-in-room', Boolean(room && (isActive() || (room.state && ['invited', 'open'].includes(room.state.status)) || room.loading)));
      salasBtn.setAttribute('aria-label', room ? 'Salas: ver mi sala' : 'Salas: invitar a un amigo');
    }
    if (typeof onRoomChange === 'function') onRoomChange(isActive());
  }

  // ---------------------------------------------------------------- capa flotante
  function syncLayer() {
    const popoverVisible = popoverOpen && settings().roomsEnabled && !room;
    const panelVisible = Boolean(room && panelOpen);
    const open = popoverVisible || panelVisible;
    layerOpen = open;
    if (layerEl) layerEl.hidden = !open;
    if (popoverEl) popoverEl.hidden = !popoverVisible;
    if (panelEl) panelEl.hidden = !panelVisible;
    document.body.classList.toggle('has-floating', open);
    document.body.classList.toggle('is-room-dialog', panelVisible);
  }

  // ---------------------------------------------------------------- avisos de amigos
  function setFriendsNote(text, tone = '') {
    if (!friendsNoteEl) return;
    friendsNoteEl.textContent = text || '';
    friendsNoteEl.classList.toggle('is-error', tone === 'error');
  }

  function renderFriends() {
    if (!friendsEl) return;
    if (friendsLoading) {
      friendsEl.innerHTML = '<p class="salas-empty">Cargando amigos…</p>';
      return;
    }
    if (friendsError) {
      friendsEl.innerHTML = `<p class="salas-empty is-error">${escHtml(friendsError)}</p>`;
      return;
    }
    if (!friends.length) {
      friendsEl.innerHTML = `
        <div class="salas-empty">
          <p>Aún no tienes amigos.</p>
          <p class="salas-empty-sub">Busca jugadores y síguelos. Cuando ellos también te sigan, tendréis <strong>Amistad</strong> y podrán invitarse a salas.</p>
        </div>`;
      if (findBtn) findBtn.textContent = 'Buscar personas';
      return;
    }
    if (findBtn) findBtn.textContent = 'Buscar más personas';
    friendsEl.innerHTML = friends.map((f) => {
      const title = f.title || f.name;
      const blocked = f.allowInvites === false;
      return `
        <div class="salas-friend">
          ${avatarHtml(f, 'is-sm')}
          <div class="salas-friend-main">
            <span class="salas-friend-title">${escHtml(title)}</span>
            <span class="salas-friend-user">@${escHtml(f.name)} · <span class="relation-chip is-friend">Amistad</span></span>
          </div>
          <button type="button" class="btn btn-primary btn-sm salas-invite-btn" data-action="invite" data-uid="${escHtml(f.uid)}"${blocked ? ' disabled' : ''}>${blocked ? 'No acepta' : 'Invitar'}</button>
        </div>`;
    }).join('');
  }

  async function loadFriends() {
    friendsLoading = true;
    friendsError = '';
    setFriendsNote('');
    renderFriends();
    const res = await fetchSocial();
    friendsLoading = false;
    if (!res?.ok) {
      friendsError = onlineErrorMessage(res, 'No se pudo cargar tu lista de amigos.');
      renderFriends();
      return;
    }
    friends = Array.isArray(res.friends) ? res.friends : [];
    renderFriends();
    const s = settings();
    if (!s.allowInvites) {
      setFriendsNote('Tienes las invitaciones desactivadas en Configuración: puedes invitar, pero otros no podrán invitarte.');
    }
  }

  function openInviteMenu() {
    if (!isOnlineSignedIn()) return;
    // Con una sala activa, el botón de Salas abre/cierra el menú flotante de la sala.
    if (room) {
      panelOpen = !panelOpen;
      renderRoom();
      syncLayer();
      return;
    }
    if (!settings().roomsEnabled) return;
    popoverOpen = true;
    friends = [];
    syncLayer();
    loadFriends();
  }

  function closePopover() {
    popoverOpen = false;
    syncLayer();
  }

  function closeRoomPanel() {
    if (!panelOpen) return;
    panelOpen = false;
    syncLayer();
  }

  // ---------------------------------------------------------------- invitaciones pendientes (buzón)
  // Las invitaciones ya no abren una ventana flotante: se guardan aquí para que
  // el menú de Notificaciones muestre los botones Aceptar / Rechazar.
  function setPendingInvites(list) {
    const next = (Array.isArray(list) ? list : []).filter((r) => r && r.roomId);
    const sig = JSON.stringify(next.map((r) => [
      r.roomId,
      r.status,
      r.host?.uid,
      r.host?.name,
      r.host?.title,
      r.host?.icon,
      r.host?.look,
    ]));
    pendingInvites = next;
    if (sig === pendingSig) return;
    pendingSig = sig;
    if (typeof onPendingChange === 'function') onPendingChange();
  }

  function getPendingInvites() {
    return pendingInvites.slice();
  }

  async function acceptInviteById(roomId) {
    if (!roomId || pendingBusy.has(roomId)) {
      return { ok: false, error: 'busy', message: 'Ya se está procesando esa invitación.' };
    }
    pendingBusy.add(roomId);
    try {
      const res = await acceptRoom(roomId);
      if (!res?.ok || !res.room) {
        refreshPendingNow();
        return {
          ok: false,
          error: res?.error || 'not_found',
          message: onlineErrorMessage(res, 'La invitación ya no está disponible.'),
        };
      }
      setPendingInvites([]);
      startRoom(res.room);
      return { ok: true, room: res.room };
    } finally {
      pendingBusy.delete(roomId);
    }
  }

  async function declineInviteById(roomId) {
    if (!roomId || pendingBusy.has(roomId)) {
      return { ok: false, error: 'busy', message: 'Ya se está procesando esa invitación.' };
    }
    pendingBusy.add(roomId);
    try {
      const res = await declineRoom(roomId);
      if (!res?.ok) {
        refreshPendingNow();
        return {
          ok: false,
          error: res?.error || 'not_found',
          message: onlineErrorMessage(res, 'La invitación ya no está disponible.'),
        };
      }
      setPendingInvites(pendingInvites.filter((r) => r.roomId !== roomId));
      schedulePending(800);
      return { ok: true };
    } finally {
      pendingBusy.delete(roomId);
    }
  }

  // ---------------------------------------------------------------- sala
  function stopRoomPolling() {
    if (room?.timer) clearTimeout(room.timer);
    if (room) {
      room.timer = null;
      room.pollToken = (room.pollToken || 0) + 1;
    }
  }

  function chipsFor(state) {
    const isHost = state.myRole === 'host';
    const otherOff = state.status === 'open'
      ? (isHost ? Boolean(state.guestDisconnected) : Boolean(state.hostDisconnected))
      : false;
    if (state.status === 'invited') {
      return {
        otherOff: false,
        me: { text: 'Sin listo', cls: '' },
        other: { text: 'Invitado', cls: 'is-invited' },
      };
    }
    return {
      otherOff,
      me: state.myReady ? { text: 'Listo ✓', cls: 'is-ready' } : { text: 'Sin listo', cls: '' },
      other: otherOff
        ? { text: 'Desconectado', cls: 'is-offline' }
        : state.otherReady ? { text: 'Listo ✓', cls: 'is-ready' } : { text: 'Sin listo', cls: '' },
    };
  }

  // ---------------------------------------------------------------- botón Jugar → Todo listo
  // Estado de la sala para el botón grande de Inicio: dentro de una sala, Jugar
  // se convierte en «Todo listo» (contador 0/2, 1/2 y mensaje incluidos).
  function getHomeUi() {
    if (!room) return null;
    if (room.loading) {
      return {
        active: true,
        kicker: 'Sala de 2 jugadores',
        title: 'Todo listo',
        sub: `Creando sala…`,
        disabled: true,
        ready: false,
      };
    }
    if (!room.state) return { active: false, barVisible: true };
    const st = room.state;
    const status = st.status;
    const ended = room.ended || ENDED_STATUSES.includes(status);
    if (ended || !['invited', 'open'].includes(status)) return { active: false, barVisible: true };
    const isHost = st.myRole === 'host';
    const other = isHost ? st.guest : st.host;
    const otherName = other?.name || 'tu amigo';
    const chips = chipsFor(st);
    if (status === 'invited') {
      return {
        active: true,
        kicker: 'Sala de 2 jugadores',
        title: 'Todo listo',
        sub: `0/2 · Esperando a que @${otherName} acepte la invitación…`,
        disabled: true,
        ready: false,
      };
    }
    const info = roomStatusText(st);
    const msg = chips.otherOff ? `@${otherName} se ha desconectado.` : (room.error || info.msg);
    const busy = Boolean(room.readyBusy);
    return {
      active: true,
      kicker: 'Sala de 2 jugadores',
      title: busy ? 'Marcando…' : st.myReady ? 'Todo listo ✓' : 'Todo listo',
      sub: `${info.count}/2 · ${msg}`,
      disabled: Boolean(st.myReady) || busy || Boolean(room.error) || chips.otherOff,
      ready: Boolean(st.myReady),
      error: chips.otherOff || Boolean(room.error),
    };
  }

  // ---------------------------------------------------------------- sala en Inicio
  function renderHomeRoom() {
    if (!homeRoomEl || !homeRoomBarEl) return;
    const hideMobilePlayers = () => {
      if (homeMobilePlayersEl) homeMobilePlayersEl.hidden = true;
    };
    if (!room) {
      homeRoomEl.hidden = true;
      homeRoomBarEl.hidden = true;
      hideMobilePlayers();
      return;
    }
    const showBar = (msg, opts = {}) => {
      homeRoomBarEl.hidden = false;
      homeMsgEl.textContent = msg || '';
      homeMsgEl.classList.toggle('is-error', Boolean(opts.error));
      homeCountEl.hidden = opts.count == null;
      if (opts.count != null) homeCountEl.textContent = opts.count;
      homeLeaveBtn.hidden = !opts.leave;
      if (opts.leave) {
        homeLeaveBtn.textContent = opts.leaveText || 'Salir';
        homeLeaveBtn.disabled = false;
      }
    };

    if (room.loading) {
      homeRoomEl.hidden = true;
      hideMobilePlayers();
      showBar(`Enviando invitación a @${room.targetName || 'tu amigo'}…`, {});
      return;
    }
    if (!room.state) {
      homeRoomEl.hidden = true;
      hideMobilePlayers();
      showBar(room.error || 'No se pudo invitar a ese jugador.', { error: true, leave: true, leaveText: 'Cerrar' });
      return;
    }

    const st = room.state;
    const isHost = st.myRole === 'host';
    const other = isHost ? st.guest : st.host;
    const otherName = other?.name || 'tu amigo';
    const status = st.status;
    const ended = room.ended || ENDED_STATUSES.includes(status);

    if (status === 'playing') {
      homeRoomEl.hidden = true;
      hideMobilePlayers();
      showBar('Empezando la partida…', {});
      return;
    }
    if (ended || !['invited', 'open'].includes(status)) {
      homeRoomEl.hidden = true;
      hideMobilePlayers();
      let note = 'La sala se cerró.';
      let error = false;
      if (status === 'declined') {
        note = `@${otherName} rechazó la invitación.`;
        error = true;
      } else if (status === 'expired') {
        note = 'La invitación caducó.';
        error = true;
      } else if (status === 'cancelled') {
        const byDisconnect = Boolean(st.game && st.game.result === 'abandoned_disconnect');
        note = `@${otherName} ${byDisconnect ? 'se desconectó de la app' : 'salió de la sala'}.`;
        error = true;
      } else if (status === 'finished') {
        note = 'La partida de esta sala ya terminó.';
      } else if (room.error) {
        note = room.error;
        error = true;
      }
      showBar(note, { error, leave: true, leaveText: 'Cerrar' });
      return;
    }

    // Sala activa: a la izquierda el compañero (girado) y a la derecha tú.
    homeRoomEl.hidden = false;
    const chips = chipsFor(st);
    const local = getActiveProfile();
    const meView = { name: local.name, title: local.title, icon: local.icon, look: local.look };
    const otherView = other || { name: otherName, title: '', icon: 'peon', look: null };

    homeMeAvatarEl.innerHTML = avatarHtml(meView, 'is-home');
    homeMeNameEl.textContent = meView.title || `@${meView.name}`;
    homeMeUserEl.textContent = `@${meView.name}`;
    homeMeChipEl.textContent = chips.me.text;
    homeMeChipEl.className = `home-room-chip ${chips.me.cls}`.trim();

    homePartnerAvatarEl.innerHTML = avatarHtml(otherView, 'is-home', 'is-flipped');
    homePartnerNameEl.textContent = otherView.title || `@${otherView.name}`;
    homePartnerUserEl.textContent = `@${otherView.name}`;
    homePartnerChipEl.textContent = chips.other.text;
    homePartnerChipEl.className = `home-room-chip ${chips.other.cls}`.trim();
    if (homePartnerEl) homePartnerEl.classList.toggle('is-offline', chips.otherOff);

    // Móvil: dentro de la barra flotante, compañero a la izquierda (girado) y tú
    // a la derecha. Cada jugador ve lo mismo desde su lado, así el rival lo ve al revés.
    if (homeMobilePlayersEl) {
      homeMobileMeAvatarEl.innerHTML = avatarHtml(meView, 'is-home-m');
      homeMobileMeNameEl.textContent = meView.title || `@${meView.name}`;
      homeMobileMeUserEl.textContent = `@${meView.name}`;
      homeMobileMeChipEl.textContent = chips.me.text;
      homeMobileMeChipEl.className = `home-room-chip ${chips.me.cls}`.trim();

      homeMobilePartnerAvatarEl.innerHTML = avatarHtml(otherView, 'is-home-m', 'is-flipped');
      homeMobilePartnerNameEl.textContent = otherView.title || `@${otherView.name}`;
      homeMobilePartnerUserEl.textContent = `@${otherView.name}`;
      homeMobilePartnerChipEl.textContent = chips.other.text;
      homeMobilePartnerChipEl.className = `home-room-chip ${chips.other.cls}`.trim();
      if (homeMobilePartnerEl) homeMobilePartnerEl.classList.toggle('is-offline', chips.otherOff);
      homeMobilePlayersEl.hidden = false;
    }

    if (status === 'invited') {
      showBar(`Esperando a que @${otherName} acepte la invitación…`, {
        count: '0/2',
        leave: true,
        leaveText: 'Cancelar invitación',
      });
      return;
    }

    // Sala abierta: la barra flotante muestra 0/2, 1/2 con su mensaje y «Salir»;
    // el botón grande de Jugar (en el menú) es el de «Todo listo».
    const info = roomStatusText(st);
    showBar(chips.otherOff ? `@${otherName} se ha desconectado.` : (room.error || info.msg), {
      count: `${info.count}/2`,
      error: chips.otherOff || Boolean(room.error),
      leave: true,
      leaveText: 'Salir',
    });
  }

  // ---------------------------------------------------------------- menú flotante de la sala
  function renderPanel() {
    if (!room) return;
    if (room.loading) {
      kickerEl.textContent = 'Sala de 2 jugadores';
      titleEl.textContent = 'Creando sala…';
      if (closeupEl) {
        closeupEl.hidden = true;
        closeupEl.innerHTML = '';
      }
      if (playersEl) playersEl.hidden = true;
      readyBoxEl.hidden = true;
      noteEl.classList.remove('is-error');
      noteEl.textContent = `Enviando invitación a @${room.targetName || 'tu amigo'}…`;
      readyBtn.hidden = true;
      cancelBtn.hidden = true;
      return;
    }
    if (!room.state) {
      kickerEl.textContent = 'Sala de 2 jugadores';
      titleEl.textContent = 'No se pudo crear la sala';
      if (closeupEl) {
        closeupEl.hidden = true;
        closeupEl.innerHTML = '';
      }
      if (playersEl) playersEl.hidden = true;
      readyBoxEl.hidden = true;
      noteEl.classList.add('is-error');
      noteEl.textContent = room.error || 'No se pudo invitar a ese jugador.';
      readyBtn.hidden = true;
      cancelBtn.hidden = false;
      cancelBtn.disabled = false;
      cancelBtn.textContent = 'Cerrar';
      return;
    }

    const st = room.state;
    const isHost = st.myRole === 'host';
    const other = isHost ? st.guest : st.host;
    const otherName = other?.name || 'tu amigo';
    const status = st.status;
    const isOpen = status === 'open';
    const ended = room.ended || ENDED_STATUSES.includes(status);
    const chips = chipsFor(st);
    const otherOff = chips.otherOff;

    kickerEl.textContent = 'Sala de 2 jugadores';
    titleEl.textContent = ended
      ? 'Sala cerrada'
      : status === 'invited' ? `Esperando a @${otherName}` : `Sala con @${otherName}`;

    // De cerca: la foto de perfil de tu compañero (girada), su nombre y descripción.
    if (closeupEl) {
      if (other) {
        let chip;
        if (status === 'open') chip = chips.other;
        else if (status === 'invited') chip = { text: 'Invitado', cls: 'is-invited' };
        else if (status === 'declined') chip = { text: 'Rechazó', cls: 'is-offline' };
        else if (status === 'cancelled') chip = { text: 'Salió', cls: 'is-offline' };
        else if (status === 'expired') chip = { text: 'Caducó', cls: 'is-offline' };
        else if (status === 'finished') chip = { text: 'Partida terminada', cls: 'is-offline' };
        else chip = { text: 'Sala cerrada', cls: 'is-offline' };
        closeupEl.hidden = false;
        closeupEl.innerHTML = `
          <div class="room-closeup-avatar">${avatarHtml(other, 'is-xl', 'is-flipped')}</div>
          <p class="room-closeup-name">${escHtml(other.title || `@${otherName}`)}</p>
          <p class="room-closeup-user">@${escHtml(otherName)}</p>
          <span class="room-closeup-chip ${chip.cls}">${chip.text}</span>
          <p class="room-closeup-desc">${escHtml(other.desc || 'Sin descripción todavía.')}</p>`;
      } else {
        closeupEl.hidden = true;
        closeupEl.innerHTML = '';
      }
    }
    if (playersEl) {
      playersEl.hidden = true;
      playersEl.innerHTML = '';
    }

    noteEl.classList.remove('is-error');
    readyBtn.hidden = true;
    cancelBtn.hidden = false;
    cancelBtn.disabled = false;
    readyBoxEl.hidden = true;

    if (room.error && !ended) {
      noteEl.classList.add('is-error');
      noteEl.textContent = room.error;
    }

    if (status === 'invited') {
      noteEl.textContent = `Invitación enviada. Esperando a que @${otherName} acepte…`;
      readyBoxEl.hidden = false;
      readyCountEl.textContent = '0/2';
      readyMsgEl.textContent = 'La sala se abrirá cuando acepte la invitación.';
      cancelBtn.textContent = 'Cancelar invitación';
      return;
    }
    if (isOpen) {
      const info = roomStatusText(st);
      readyBoxEl.hidden = false;
      readyCountEl.textContent = `${info.count}/2`;
      readyMsgEl.textContent = otherOff ? `@${otherName} se ha desconectado.` : info.msg;
      readyBoxEl.classList.toggle('is-waiting-self', !st.myReady && st.otherReady && !otherOff);
      readyBtn.hidden = false;
      readyBtn.disabled = Boolean(st.myReady) || room.readyBusy || Boolean(room.error) || otherOff;
      readyBtn.textContent = st.myReady ? 'Todo listo ✓' : (room.readyBusy ? 'Marcando…' : 'Todo listo');
      readyBtn.classList.toggle('is-done', Boolean(st.myReady));
      cancelBtn.textContent = 'Salir de la sala';
      if (otherOff) {
        noteEl.classList.add('is-error');
        noteEl.textContent = `@${otherName} se ha desconectado.`;
      } else if (!room.error) {
        noteEl.textContent = `Jugarás con las ${isHost ? 'blancas' : 'negras'}.`;
      }
      return;
    }
    // Estados terminados.
    if (status === 'declined') {
      noteEl.textContent = `@${otherName} rechazó la invitación.`;
    } else if (status === 'expired') {
      noteEl.textContent = 'La invitación caducó.';
    } else if (status === 'cancelled') {
      const game = st.game;
      const byDisconnect = Boolean(game && game.result === 'abandoned_disconnect');
      noteEl.textContent = `@${otherName} ${byDisconnect ? 'se desconectó de la app' : 'salió de la sala'}.`;
    } else if (status === 'finished') {
      noteEl.textContent = 'La partida de esta sala ya terminó.';
    } else if (status === 'playing') {
      noteEl.textContent = 'Empezando la partida…';
      cancelBtn.hidden = true;
    } else if (room.error) {
      noteEl.textContent = room.error;
    }
    if (!cancelBtn.hidden) cancelBtn.textContent = 'Cerrar';
  }

  function roomStatusText(state) {
    // Devuelve { count, msg } para el marcador 1/2 de la sala.
    const count = Number(state.readyCount) || 0;
    let msg = '';
    if (state.myReady && state.otherReady) msg = '¡Todos listos! Empezando la partida…';
    else if (state.myReady && !state.otherReady) msg = 'Esperando al otro usuario';
    else if (!state.myReady && state.otherReady) msg = 'Esperando a que estés listo';
    else msg = 'Pulsa «Todo listo» cuando estés preparado.';
    return { count, msg };
  }

  function renderRoom() {
    renderHomeRoom();
    renderPanel();
  }

  function scheduleRoomPoll(delay = ROOM_POLL_MS) {
    if (!room || !room.id || room.ended || room.loading) return;
    const token = room.pollToken + 1;
    room.pollToken = token;
    if (room.timer) clearTimeout(room.timer);
    room.timer = setTimeout(() => {
      if (room) room.timer = null;
      runRoomPoll(token);
    }, delay);
  }

  async function runRoomPoll(token) {
    if (!room || room.pollToken !== token || room.ended) return;
    const res = await fetchRoomState(room.id);
    if (!room || room.pollToken !== token || room.ended) return;
    if (res?.ok && res.room) {
      room.fails = 0;
      handleRoomState(res.room);
      if (room && !room.ended && room.state) scheduleRoomPoll();
      return;
    }
    if (res && (res.error === 'not_found' || res.error === 'forbidden')) {
      room.ended = true;
      room.error = 'La sala ya no existe.';
      renderRoom();
      syncLayer();
      notifyRoomChange();
      return;
    }
    room.fails = (room.fails || 0) + 1;
    if (room.fails >= 3) {
      room.error = 'Sin conexión con la sala. Reintentando…';
      renderRoom();
      notifyRoomChange();
    }
    scheduleRoomPoll(ROOM_POLL_MS + 600);
  }

  // Firma de lo que se muestra de la sala: si un sondeo no cambia nada, no se
  // redibuja (evita parpadeos y trabajo innecesario).
  function roomUiSignature(state, ended, error) {
    if (!state) return '';
    const profileSig = (p) => (p ? [p.uid, p.name, p.title, p.icon, p.look && [p.look.piezasEstilo, p.look.piezas, p.look.tableroEstilo, p.look.tablero]] : null);
    return JSON.stringify([
      state.status, state.readyCount, state.myReady, state.otherReady,
      state.hostDisconnected, state.guestDisconnected,
      profileSig(state.host), profileSig(state.guest),
      state.game && [state.game.status, state.game.result],
      ended, error,
    ]);
  }

  function handleRoomState(state) {
    if (!room) return;
    room.state = state;
    room.error = '';
    if (state.status === 'playing' && state.game) {
      handoffToGame(state.game);
      return;
    }
    if (ENDED_STATUSES.includes(state.status)) room.ended = true;
    const sig = roomUiSignature(state, room.ended, room.error);
    if (sig === room.sig) return; // nada ha cambiado
    room.sig = sig;
    renderRoom();
    syncLayer();
    notifyRoomChange();
  }

  // Sincronización inmediata al volver a la pestaña (o al recibir el foco).
  function refreshNow() {
    if (!isOnlineSignedIn()) return;
    if (room && room.id && !room.ended && !room.loading) {
      const token = room.pollToken + 1;
      room.pollToken = token;
      if (room.timer) {
        clearTimeout(room.timer);
        room.timer = null;
      }
      runRoomPoll(token);
      return;
    }
    if (!room && !popoverOpen && !isGameVisible() && (document.body.dataset.menuView || 'home') !== 'online') {
      schedulePending(30);
    }
  }

  function handoffToGame(game) {
    if (!room) return;
    stopRoomPolling();
    room = null;
    panelOpen = false;
    popoverOpen = false;
    setPendingInvites([]);
    renderHomeRoom();
    syncLayer();
    notifyRoomChange();
    if (typeof onGameStart === 'function') onGameStart(game);
  }

  function startRoom(roomState, { goHome = true } = {}) {
    if (!roomState) return;
    stopRoomPolling();
    popoverOpen = false;
    panelOpen = false;
    friendsLoading = false;
    if (pendingInvites.length) setPendingInvites([]);
    room = {
      id: roomState.roomId,
      state: roomState,
      timer: null,
      pollToken: 0,
      ended: false,
      error: '',
      loading: false,
      targetName: '',
      readyBusy: false,
      fails: 0,
      sig: '',
    };
    if (ENDED_STATUSES.includes(roomState.status)) room.ended = true;
    room.sig = roomUiSignature(roomState, room.ended, '');
    renderRoom();
    syncLayer();
    notifyRoomChange();
    // La sala se ve en Inicio.
    if (goHome && typeof onGoHome === 'function') onGoHome();
    if (!room.ended) scheduleRoomPoll();
  }

  // Al entrar (o volver a abrir la app) se recupera la sala que siguiera viva:
  // aunque se recargue o se cierre la app, la sala se mantiene hasta que alguien
  // salga de ella o pase 2 días sin que uno de los dos se conecte.
  async function restoreActiveRoom() {
    if (!isOnlineSignedIn() || room) return;
    const token = sessionToken;
    const res = await fetchMyRoom();
    if (token !== sessionToken || !isOnlineSignedIn() || !res?.ok || !res.room || room) return;
    startRoom(res.room, { goHome: false });
  }

  function showRoomSending(targetName) {
    stopRoomPolling();
    popoverOpen = false;
    panelOpen = false;
    room = {
      id: '',
      state: null,
      timer: null,
      pollToken: 0,
      ended: false,
      error: '',
      loading: true,
      targetName,
      readyBusy: false,
      fails: 0,
      sig: '',
    };
    renderRoom();
    syncLayer();
    notifyRoomChange();
    if (typeof onGoHome === 'function') onGoHome();
  }

  async function markReady() {
    if (!room || !room.id || !room.state || room.readyBusy) return;
    if (room.state.status !== 'open' || room.state.myReady) return;
    if (chipsFor(room.state).otherOff) return;
    room.readyBusy = true;
    renderRoom();
    notifyRoomChange();
    const id = room.id;
    const res = await markRoomReady(id);
    if (!room || room.id !== id) return;
    room.readyBusy = false;
    if (!res?.ok || !res.room) {
      room.error = onlineErrorMessage(res, 'No se pudo marcar «Todo listo». Inténtalo de nuevo.');
      room.sig = '';
      renderRoom();
      notifyRoomChange();
      return;
    }
    room.sig = '';
    handleRoomState(res.room);
  }

  async function leaveRoom(skipApi = false) {
    if (!room) return;
    const current = room;
    const status = current.state?.status;
    const needsApi = !skipApi && current.id && !ENDED_STATUSES.includes(status) && !current.ended && !current.error;
    stopRoomPolling();
    room = null;
    panelOpen = false;
    renderHomeRoom();
    syncLayer();
    notifyRoomChange();
    schedulePending(900);
    if (needsApi) cancelRoom(current.id).catch(() => null);
  }

  function leaveCurrentRoom() {
    if (!room) return;
    const status = room.state?.status;
    const skip = room.ended || !room.state || ENDED_STATUSES.includes(status);
    leaveRoom(skip);
  }

  // ---------------------------------------------------------------- invitar
  async function inviteFriend(targetUid, targetName = '') {
    if (!isOnlineSignedIn() || !targetUid) return;
    if (room) return;
    popoverOpen = false;
    const target = friends.find((f) => f.uid === targetUid) || (targetName ? { name: targetName } : null);
    showRoomSending(target?.name || '');
    const res = await inviteToRoom(targetUid);
    if (!room || !room.loading) return; // se cerró mientras se enviaba
    if (!res?.ok || !res.room) {
      room.loading = false;
      room.error = onlineErrorMessage(res, 'No se pudo invitar a ese jugador.');
      renderRoom();
      syncLayer();
      notifyRoomChange();
      return;
    }
    startRoom(res.room);
  }

  // ---------------------------------------------------------------- sondeo de invitaciones
  function canPollPending() {
    const s = settings();
    const menuView = document.body.dataset.menuView || 'home';
    return Boolean(s.allowInvites && !room && !popoverOpen && !isGameVisible() && menuView !== 'online');
  }

  async function pollPendingOnce() {
    if (!isOnlineSignedIn() || !canPollPending()) {
      if (pendingInvites.length) setPendingInvites([]);
      return null;
    }
    const res = await fetchPendingRooms();
    if (!isOnlineSignedIn()) return res;
    if (res?.ok && Array.isArray(res.rooms)) {
      if (canPollPending()) setPendingInvites(res.rooms);
    } else if (res?.error === 'not_found') {
      setPendingInvites([]);
    }
    return res;
  }

  function schedulePending(delay = PENDING_EVERY_MS) {
    if (pendingTimer) clearTimeout(pendingTimer);
    pendingTimer = null;
    if (!isOnlineSignedIn()) return;
    const token = sessionToken;
    pendingTimer = setTimeout(async () => {
      pendingTimer = null;
      if (token !== sessionToken || !isOnlineSignedIn()) return;
      const res = await pollPendingOnce();
      if (token !== sessionToken) return;
      const next = res?.error === 'db_not_ready' ? 15000 : PENDING_EVERY_MS;
      schedulePending(next);
    }, delay);
  }

  // Fuerza una comprobación inmediata (al abrir Notificaciones, recuperar foco…).
  async function refreshPendingNow() {
    if (!isOnlineSignedIn()) return;
    await pollPendingOnce();
  }

  function stopPending() {
    if (pendingTimer) clearTimeout(pendingTimer);
    pendingTimer = null;
  }

  // ---------------------------------------------------------------- eventos
  popoverClose?.addEventListener('click', closePopover);
  findBtn?.addEventListener('click', () => {
    popoverOpen = false;
    syncLayer();
    if (typeof onOpenSearch === 'function') onOpenSearch();
  });
  friendsEl?.addEventListener('click', (event) => {
    const btn = event.target.closest ? event.target.closest('[data-action="invite"]') : null;
    if (!btn || btn.disabled) return;
    inviteFriend(btn.dataset.uid);
  });
  backdropEl?.addEventListener('click', () => {
    if (popoverOpen && !room) closePopover();
    else if (room && panelOpen) closeRoomPanel();
  });

  // X del menú flotante de la sala: solo la cierra (la sala sigue en Inicio).
  panelCloseBtn?.addEventListener('click', closeRoomPanel);
  cancelBtn?.addEventListener('click', leaveCurrentRoom);
  readyBtn?.addEventListener('click', markReady);
  homeLeaveBtn?.addEventListener('click', leaveCurrentRoom);

  // Escape cierra la capa flotante de arriba (el menú ignora Escape si hay capa).
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !layerOpen) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (popoverOpen && !room) {
      closePopover();
      return;
    }
    if (room && panelOpen) closeRoomPanel();
  });

  // ---------------------------------------------------------------- ciclo de sesión
  function start() {
    sessionToken += 1;
    schedulePending(1500);
    // Recupera la sala que hubiera quedado viva (recarga, app cerrada, etc.).
    restoreActiveRoom();
  }

  function stop() {
    sessionToken += 1;
    stopPending();
    // Al cerrar sesión la sala no se destruye: se queda guardada para cuando se
    // vuelva a entrar (solo se sale de ella con «Salir de la sala»).
    if (room) {
      stopRoomPolling();
      room = null;
    }
    panelOpen = false;
    popoverOpen = false;
    setPendingInvites([]);
    friends = [];
    friendsLoading = false;
    friendsError = '';
    renderHomeRoom();
    syncLayer();
    notifyRoomChange();
  }

  // Ajustes MultiJugador cambiados: cierra lo que ya no toque.
  function refresh() {
    const s = settings();
    if (!s.roomsEnabled) popoverOpen = false;
    if (!s.allowInvites && pendingInvites.length) setPendingInvites([]);
    syncLayer();
  }

  return {
    openInviteMenu,
    inviteFriend,
    start,
    stop,
    refresh,
    closeAll: () => stop(),
    isActive,
    leaveActiveRoom: leaveCurrentRoom,
    closeRoomPanel,
    markReady,
    getHomeUi,
    refreshNow,
    refreshPendingNow,
    getPendingInvites,
    acceptInviteById,
    declineInviteById,
  };
}
