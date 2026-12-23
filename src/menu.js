// Menú principal: Jugar / Tutorial, Tu Rival + Ropa + Buscar + Salas abajo, perfil
// arriba a la derecha, Configuración (con MultiJugador), buscador de jugadores,
// perfil público y la pantalla «Buscando partida…» del modo online.
import { CHARACTERS, getCharacter, avatarMarkup } from './characters.js';
import { loadMemory, loadSelectedCharacterId, saveSelectedCharacterId } from './memory.js';
import { createTutorial } from './tutorial.js';
import { createWardrobe } from './wardrobe.js';
import { getActiveProfile, updateProfile } from './profiles.js';
import {
  buildProfileBoardHtml,
  describeLook,
  escHtml,
  paintAvatar,
} from './profile-ui.js';
import { getOnlineSettings } from './online.js';

const $ = (id) => document.getElementById(id);

function pipsHtml(level) {
  let html = '<span class="pips" aria-hidden="true">';
  for (let i = 1; i <= 5; i += 1) html += `<i class="${i <= level ? 'is-on' : ''}"></i>`;
  html += '</span>';
  return html;
}

function recordText(c, mem) {
  if (!mem.games) return `Aún no has jugado contra ${c.name}.`;
  const parts = [`${mem.games} ${mem.games === 1 ? 'partida' : 'partidas'}`];
  const record = [];
  if (mem.wins) record.push(`${mem.wins} tuya${mem.wins === 1 ? '' : 's'}`);
  if (mem.losses) record.push(`${mem.losses} de ${c.name}`);
  if (mem.draws) record.push(`${mem.draws} en tablas`);
  return `Contra ${c.name}: ${parts[0]}${record.length ? ` · ${record.join(', ')}` : ''}`;
}

const PENCIL_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';

export function createMenu({
  onStart,
  onStartOnline,
  onCancelOnlineSearch,
  onViewChange,
  isBackgroundEnabled,
  onToggleBackground,
  isRiskDotsEnabled,
  onToggleRiskDots,
  getAccount,
  onProfileChange,
  onCheckUsername,
  onLogout,
  onSettingChange,
  onOpenRooms,
  getRoomUi,
  onRoomReady,
  social,
  notifications,
  getPendingInvites,
  onAcceptInvite,
  onDeclineInvite,
  onRefreshPendingInvites,
}) {
  const menuViewEl = $('menuView');
  const brandEl = $('menuBrand');
  const homeEl = $('menuHome');
  const rivalEl = $('menuRival');
  const charactersEl = $('menuCharacters');
  const tutorialEl = $('menuTutorial');
  const tutorialBtn = $('menuTutorialBtn');
  const tutorialCloseBtn = $('tutorialCloseBtn');
  const ropaEl = $('menuRopa');
  const ropaBtn = $('menuRopaBtn');
  const ropaCloseBtn = $('ropaCloseBtn');
  const buscarBtn = $('menuBuscarBtn');
  const salasBtn = $('menuSalasBtn');
  const perfilesEl = $('menuPerfiles');
  const perfilBtn = $('menuPerfilBtn');
  const perfilAvatarEl = $('menuPerfilAvatar');
  const perfilBadge = $('menuPerfilBadge');
  const perfilMenu = $('perfilMenu');
  const perfilMenuPerfil = $('perfilMenuPerfil');
  const perfilMenuNotif = $('perfilMenuNotif');
  const perfilMenuBadge = $('perfilMenuBadge');
  const notificacionesEl = $('menuNotificaciones');
  const notificacionesCloseBtn = $('notificacionesCloseBtn');
  const notifList = $('notifList');
  const notifNote = $('notifNote');
  const notifRefreshBtn = $('notifRefreshBtn');
  const notifClearBtn = $('notifClearBtn');
  const perfilesCloseBtn = $('perfilesCloseBtn');
  const perfilHeroEl = $('perfilHero');
  const perfilBoardEl = $('perfilBoardPreview');
  const perfilBoardLookEl = $('perfilBoardLook');
  const configBtn = $('menuConfigBtn');
  const configEl = $('menuConfig');
  const configCloseBtn = $('configCloseBtn');
  const configBgToggle = $('configBgToggle');
  const configRiskDotsToggle = $('configRiskDotsToggle');
  const configMultiplayerToggle = $('configMultiplayerToggle');
  const configInvitesToggle = $('configInvitesToggle');
  const configRoomsToggle = $('configRoomsToggle');
  const configAccountText = $('configAccountText');
  const configLogoutBtn = $('configLogoutBtn');
  const configNote = $('configNote');
  const onlineEl = $('menuOnline');
  const onlineCancelBtn = $('onlineCancelBtn');
  const onlineCancelBtn2 = $('onlineCancelBtn2');
  const onlineRetryBtn = $('onlineRetryBtn');
  const onlineTitleEl = $('onlineTitle');
  const onlineSubEl = $('onlineSub');
  const onlineStatusEl = $('onlineStatus');
  const onlineStatusTextEl = $('onlineStatusText');
  const onlineTimerEl = $('onlineTimer');
  const onlineMeAvatarEl = $('onlineMeAvatar');
  const buscarEl = $('menuBuscar');
  const buscarCloseBtn = $('buscarCloseBtn');
  const perfilPublicoEl = $('menuPerfilPublico');
  const rivalCard = $('rivalCard');
  const rivalAvatar = $('rivalAvatar');
  const rivalName = $('rivalName');
  const rivalBadge = $('rivalBadge');
  const rivalRole = $('rivalRole');
  const rivalDesc = $('rivalDesc');
  const rivalMeta = $('rivalMeta');
  const rivalFootText = $('rivalFootText');
  const rivalStartBtn = $('rivalStartBtn');
  const rivalChangeBtn = $('rivalChangeBtn');
  const startBtn = $('menuStartBtn');
  const startKicker = $('menuStartKicker');
  const startTitle = $('menuStartTitle');
  const startSub = $('menuStartSub');
  const rivalBtn = $('menuRivalBtn');
  const rivalLogo = $('menuRivalLogo');
  const backBtn = $('menuBackBtn');
  const rivalBackBtn = $('rivalBackBtn');
  const grid = $('charsGrid');
  const footText = $('charsSelected');
  const charsStartBtn = $('charsStartBtn');

  let selectedId = loadSelectedCharacterId();
  let currentView = 'home';
  let perfilEditing = null; // 'name' | 'title' | null: qué lápiz del perfil está editando
  let perfilInlineError = '';
  let perfilDraftName = ''; // usuario escrito cuando hay que mostrar un error en línea
  let profileSaving = false;
  let onlineSearchElapsed = 0;
  let notifActionBusy = false;
  let notifRefreshing = false;
  let notifClearing = false;
  let notifFeedback = { text: '', tone: '' };

  const tutorial = createTutorial({
    piecesEl: $('tutorialPieces'),
    boardEl: $('tutorialBoard'),
    infoEl: $('tutorialInfo'),
  });

  const wardrobe = createWardrobe({
    pieceStylesEl: $('ropaPiezasEstilo'),
    piecesEl: $('ropaPiezas'),
    boardStylesEl: $('ropaTablerosEstilo'),
    boardsEl: $('ropaTableros'),
    previewEl: $('ropaPreview'),
    // Al cambiar la ropa, la foto del perfil (que lleva tu pieza con esa ropa) se refresca
    // y se guarda en la nube si hay sesión iniciada.
    onChange: () => {
      renderProfileBadge();
      if (typeof onProfileChange === 'function') onProfileChange();
    },
  });

  // ---------------------------------------------------------------- perfil
  function renderProfileBadge() {
    const active = getActiveProfile();
    paintAvatar(perfilAvatarEl, active);
    const unread = notifications && notifications.getUnread ? notifications.getUnread() : 0;
    const badgeText = unread > 9 ? '9+' : unread > 0 ? String(unread) : '';
    if (perfilBadge) {
      perfilBadge.hidden = !badgeText;
      perfilBadge.textContent = badgeText || '0';
    }
    if (perfilMenuBadge) {
      perfilMenuBadge.hidden = !badgeText;
      perfilMenuBadge.textContent = badgeText || '0';
    }
    perfilBtn.setAttribute(
      'aria-label',
      badgeText ? `Perfil y notificaciones (${active.name}) · ${unread} sin leer` : `Perfil y notificaciones (${active.name})`,
    );
    perfilBtn.title = badgeText ? `Perfil y notificaciones · ${unread} sin leer` : 'Perfil y notificaciones';
    if (onlineMeAvatarEl) paintAvatar(onlineMeAvatarEl, active);
  }

  function closePerfilMenu() {
    if (!perfilMenu || perfilMenu.hidden) return;
    perfilMenu.hidden = true;
    perfilBtn.setAttribute('aria-expanded', 'false');
  }

  function togglePerfilMenu() {
    if (!perfilMenu) {
      show('perfiles');
      return;
    }
    const open = perfilMenu.hidden;
    perfilMenu.hidden = !open;
    perfilBtn.setAttribute('aria-expanded', String(open));
    if (open) renderProfileBadge();
  }

  // El botón de arriba a la derecha despliega un menú con Perfil y Notificaciones.
  perfilBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    togglePerfilMenu();
  });
  perfilMenuPerfil?.addEventListener('click', () => {
    closePerfilMenu();
    show('perfiles');
  });
  perfilMenuNotif?.addEventListener('click', () => {
    closePerfilMenu();
    show('notificaciones');
  });
  document.addEventListener('click', (event) => {
    if (!perfilMenu || perfilMenu.hidden) return;
    const target = event.target;
    if (target && target.closest && (target.closest('#perfilMenu') || target.closest('#menuPerfilBtn'))) return;
    closePerfilMenu();
  });

  // El tablero de ejemplo usa el tamaño real de casilla para que las piezas y las
  // tramas se escalen igual que en la partida.
  function updatePerfilBoardSize() {
    if (!perfilBoardEl) return;
    const size = perfilBoardEl.clientWidth / 8;
    if (size > 0) perfilBoardEl.style.setProperty('--sq', `${size}px`);
  }

  if (perfilBoardEl) {
    perfilBoardEl.innerHTML = buildProfileBoardHtml();
    if ('ResizeObserver' in window) {
      new ResizeObserver(updatePerfilBoardSize).observe(perfilBoardEl);
    } else {
      window.addEventListener('resize', updatePerfilBoardSize);
    }
  }

  // Vista «Perfil»: la ficha del perfil activo, centrada y con sus estadísticas.
  // Cada uno de los dos datos (usuario y nombre de perfil) tiene su propio lápiz
  // que abre un campo de edición en línea justo en esa línea.
  function renderProfile() {
    const profile = getActiveProfile();
    const s = profile.stats;
    const editing = profile.owner ? perfilEditing : null;
    if (perfilBoardLookEl) perfilBoardLookEl.textContent = describeLook(profile.look);
    updatePerfilBoardSize();
    const inlineActions = `
          <button type="button" class="perfil-inline-btn" data-cancelar-perfil aria-label="Cancelar" title="Cancelar">✕</button>
          <button type="submit" class="perfil-inline-btn is-save" aria-label="Guardar" title="Guardar">✓</button>`;
    const nameError = perfilInlineError
      ? `<p class="perfil-inline-error" role="alert">${escHtml(perfilInlineError)}</p>`
      : '';
    const nameBlock = editing === 'name' ? `
      <form class="perfil-inline-form" id="perfilForm" data-campo="name" novalidate>
        <input type="text" id="perfilNombreInput" class="perfil-inline-input is-username" maxlength="16" autocomplete="off" spellcheck="false" placeholder="tu nombre" value="${escHtml(perfilDraftName || profile.name)}" aria-label="Usuario" />${inlineActions}
      </form>${nameError}` : `
      <div class="perfil-hero-line">
        <p class="perfil-hero-username">${escHtml(profile.name)}</p>
        ${profile.owner ? `<button type="button" class="perfil-inline-edit" data-editar-campo="name" aria-label="Cambiar usuario" title="Cambiar usuario">${PENCIL_SVG}</button>` : ''}
      </div>`;
    const titleBlock = editing === 'title' ? `
      <form class="perfil-inline-form" id="perfilForm" data-campo="title" novalidate>
        <input type="text" id="perfilTituloInput" class="perfil-inline-input is-title" maxlength="24" autocomplete="off" spellcheck="false" placeholder="Sin nombre" value="${escHtml(profile.title || '')}" aria-label="Nombre de perfil" />${inlineActions}
      </form>` : `
      <div class="perfil-hero-line">
        ${profile.title ? `<h3 class="perfil-hero-title">${escHtml(profile.title)}</h3>` : `<p class="perfil-hero-title is-empty">Sin nombre de perfil</p>`}
        ${profile.owner ? `<button type="button" class="perfil-inline-edit" data-editar-campo="title" aria-label="Cambiar nombre de perfil" title="Cambiar nombre de perfil">${PENCIL_SVG}</button>` : ''}
      </div>`;
    perfilHeroEl.innerHTML = `
      <span class="perfil-avatar is-xl" id="perfilHeroAvatar" aria-hidden="true"></span>
      <div class="perfil-hero-main">
        <div class="perfil-hero-head">
          ${titleBlock}
          <span class="perfil-hero-sep" aria-hidden="true">|</span>
          ${nameBlock}
        </div>
        <div class="perfil-stats" role="list" aria-label="Estadísticas del perfil">
          <div class="perfil-stat is-followers" role="listitem">
            <span class="perfil-stat-value">${s.followers}</span>
            <span class="perfil-stat-label">Seguidores</span>
          </div>
          <div class="perfil-stat" role="listitem" title="Partidas jugadas">
            <span class="perfil-stat-value">${s.played}</span>
            <span class="perfil-stat-label">Partidas</span>
          </div>
          <div class="perfil-stat is-wins" role="listitem">
            <span class="perfil-stat-value">${s.wins}</span>
            <span class="perfil-stat-label">Ganadas</span>
          </div>
          <div class="perfil-stat is-losses" role="listitem">
            <span class="perfil-stat-value">${s.losses}</span>
            <span class="perfil-stat-label">Perdidas</span>
          </div>
          <div class="perfil-stat" role="listitem">
            <span class="perfil-stat-value">${s.draws}</span>
            <span class="perfil-stat-label">Tablas</span>
          </div>
        </div>
        <div class="perfil-hero-actions">
          <button type="button" class="btn btn-primary perfil-action" data-perfil-jugar>Jugar</button>
          <button type="button" class="btn btn-soft perfil-action" data-perfil-ropa>Ropa</button>
        </div>
        <p class="perfil-hero-desc">${escHtml(profile.desc || 'Sin descripción todavía.')}</p>
      </div>`;
    paintAvatar(perfilHeroEl.querySelector('#perfilHeroAvatar'), profile);
    renderProfileBadge();
  }

  // Ancho del campo en línea según lo que se escribe (respaldo si el navegador no
  // soporta field-sizing: content).
  function sizeInlineInput(input) {
    if (!input) return;
    if (typeof CSS !== 'undefined' && CSS.supports && CSS.supports('field-sizing', 'content')) return;
    const max = input.maxLength > 0 ? input.maxLength : 24;
    const min = input.classList.contains('is-username') ? 8 : 9;
    const len = Math.max(min, input.value.length + 1);
    input.style.width = `${Math.min(max + 1, len)}ch`;
  }

  // El usuario se escribe siempre en minúsculas: se convierte al momento.
  perfilHeroEl.addEventListener('input', (event) => {
    const input = event.target;
    if (!input) return;
    if (input.id === 'perfilNombreInput') {
      const lower = input.value.toLowerCase();
      if (lower !== input.value) {
        const pos = typeof input.selectionStart === 'number' ? input.selectionStart : lower.length;
        input.value = lower;
        try {
          input.setSelectionRange(pos, pos);
        } catch {
          // sin selección
        }
      }
    }
    if (input.classList && input.classList.contains('perfil-inline-input')) {
      sizeInlineInput(input);
      if (perfilInlineError) {
        perfilInlineError = '';
        perfilDraftName = '';
        const errEl = perfilHeroEl.querySelector('.perfil-inline-error');
        if (errEl) errEl.remove();
      }
    }
  });

  // Cada lápiz abre la edición en línea de su dato; Cancelar o Escape la cierran.
  perfilHeroEl.addEventListener('click', (event) => {
    const t = event.target;
    if (t.closest && t.closest('[data-perfil-jugar]')) {
      if (getOnlineSettings().multiplayerMode && typeof onStartOnline === 'function') onStartOnline();
      else if (typeof onStart === 'function') onStart(selectedId);
      return;
    }
    if (t.closest && t.closest('[data-perfil-ropa]')) {
      show('ropa');
      return;
    }
    const editBtn = t.closest ? t.closest('[data-editar-campo]') : null;
    if (editBtn) {
      perfilEditing = editBtn.dataset.editarCampo;
      perfilInlineError = '';
      perfilDraftName = '';
      renderProfile();
      const input = $(perfilEditing === 'name' ? 'perfilNombreInput' : 'perfilTituloInput');
      if (input) {
        sizeInlineInput(input);
        input.focus({ preventScroll: true });
        input.select();
      }
      return;
    }
    const cancelBtn = t.closest ? t.closest('[data-cancelar-perfil]') : null;
    if (cancelBtn) {
      perfilEditing = null;
      perfilInlineError = '';
      perfilDraftName = '';
      renderProfile();
    }
  });

  // Enter en el campo en línea guarda al momento (como el botón ✓).
  perfilHeroEl.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    const input = event.target;
    if (!input || !input.classList || !input.classList.contains('perfil-inline-input')) return;
    const form = input.closest('form');
    if (!form) return;
    event.preventDefault();
    if (typeof form.requestSubmit === 'function') form.requestSubmit();
    else form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });

  perfilHeroEl.addEventListener('submit', async (event) => {
    if (event.target.id !== 'perfilForm') return;
    event.preventDefault();
    if (profileSaving) return;
    const profile = getActiveProfile();
    if (!profile.owner) return;
    if (event.target.dataset.campo === 'name') {
      const nameInput = $('perfilNombreInput');
      const wanted = (nameInput.value.trim() || profile.name).toLowerCase().slice(0, 16);
      // Si cambia el usuario y hay sesión, se comprueba que esté libre en la nube.
      if (wanted !== profile.name && typeof onCheckUsername === 'function') {
        profileSaving = true;
        const saveBtn = event.target.querySelector('.perfil-inline-btn.is-save');
        if (saveBtn) saveBtn.disabled = true;
        let check = null;
        try {
          check = await onCheckUsername(wanted);
        } catch {
          check = null;
        }
        profileSaving = false;
        if (saveBtn) saveBtn.disabled = false;
        if (check && check.ok === true && check.available === false) {
          perfilInlineError = `El usuario «${wanted}» ya está en uso. Prueba con otro.`;
          perfilDraftName = wanted;
          renderProfile();
          const again = $('perfilNombreInput');
          if (again) {
            again.focus({ preventScroll: true });
            again.select();
          }
          return;
        }
      }
      updateProfile(profile.id, { name: wanted });
    } else {
      const titleInput = $('perfilTituloInput');
      updateProfile(profile.id, { title: titleInput.value });
    }
    perfilInlineError = '';
    perfilDraftName = '';
    if (typeof onProfileChange === 'function') onProfileChange();
    perfilEditing = null;
    renderProfile();
    renderHome();
  });

  perfilesCloseBtn.addEventListener('click', () => show('home'));

  // ---------------------------------------------------------------- configuración
  function setSwitch(el, on) {
    if (!el) return;
    el.classList.toggle('is-on', on);
    el.setAttribute('aria-checked', String(on));
  }

  function renderConfig() {
    const on = typeof isBackgroundEnabled === 'function' ? Boolean(isBackgroundEnabled()) : true;
    setSwitch(configBgToggle, on);
    const riskOn = typeof isRiskDotsEnabled === 'function' ? Boolean(isRiskDotsEnabled()) : true;
    setSwitch(configRiskDotsToggle, riskOn);
    const s = getOnlineSettings();
    setSwitch(configMultiplayerToggle, s.multiplayerMode);
    setSwitch(configInvitesToggle, s.allowInvites);
    setSwitch(configRoomsToggle, s.roomsEnabled);
    const acc = typeof getAccount === 'function' ? getAccount() : null;
    if (acc) {
      const label = acc.email || acc.name || 'Cuenta de Google';
      configAccountText.textContent = acc.cloudSynced ? `${label} · Sincronizada en la nube` : label;
      configLogoutBtn.hidden = false;
    } else {
      configAccountText.textContent = 'Sin sesión iniciada';
      configLogoutBtn.hidden = true;
    }
    if (configNote) {
      configNote.textContent = s.multiplayerMode
        ? 'Modo multijugador activado: el botón Jugar ahora es «Online mode».'
        : 'Los ajustes MultiJugador se guardan en tu cuenta.';
    }
  }

  function bindSettingToggle(el, key, after) {
    if (!el) return;
    el.addEventListener('click', () => {
      const next = !el.classList.contains('is-on');
      setSwitch(el, next);
      if (typeof onSettingChange === 'function') onSettingChange(key, next);
      if (typeof after === 'function') after(next);
      renderConfig();
      renderHome();
    });
  }

  configBtn.addEventListener('click', () => show('config'));
  configCloseBtn.addEventListener('click', () => show('home'));
  configBgToggle.addEventListener('click', () => {
    const next = !configBgToggle.classList.contains('is-on');
    setSwitch(configBgToggle, next);
    if (typeof onToggleBackground === 'function') onToggleBackground(next);
  });
  configRiskDotsToggle?.addEventListener('click', () => {
    const next = !configRiskDotsToggle.classList.contains('is-on');
    setSwitch(configRiskDotsToggle, next);
    if (typeof onToggleRiskDots === 'function') onToggleRiskDots(next);
  });
  bindSettingToggle(configMultiplayerToggle, 'multiplayerMode');
  bindSettingToggle(configInvitesToggle, 'allowInvites');
  bindSettingToggle(configRoomsToggle, 'roomsEnabled');
  configLogoutBtn.addEventListener('click', async () => {
    if (configLogoutBtn.disabled) return;
    configLogoutBtn.disabled = true;
    if (typeof onLogout === 'function') await onLogout();
    configLogoutBtn.disabled = false;
  });

  // ---------------------------------------------------------------- online: buscando partida
  // status: 'connecting' | 'searching' | 'matched' | 'error'
  function setOnlineSearch(state = {}) {
    const status = state.status || 'connecting';
    const elapsed = Math.max(0, Math.floor((Number(state.elapsedMs) || 0) / 1000));
    onlineSearchElapsed = elapsed;
    if (onlineEl) onlineEl.dataset.state = status;
    if (onlineTitleEl) {
      onlineTitleEl.textContent = status === 'error'
        ? 'No se pudo buscar partida'
        : status === 'matched' ? '¡Partida encontrada!' : 'Buscando partida…';
    }
    if (onlineSubEl) {
      onlineSubEl.textContent = status === 'error'
        ? (state.message || 'No se pudo conectar con el servidor de partidas.')
        : status === 'matched'
          ? 'Preparando el tablero…'
          : 'Esperando a que otro jugador también esté buscando…';
    }
    if (onlineStatusTextEl) {
      onlineStatusTextEl.textContent = status === 'error'
        ? 'Revisa tu conexión e inténtalo de nuevo.'
        : status === 'matched'
          ? 'Emparejando jugadores…'
          : status === 'searching'
            ? 'Buscando otro jugador…'
            : 'Conectando con el servidor…';
    }
    if (onlineStatusEl) onlineStatusEl.hidden = status === 'error';
    if (onlineTimerEl) {
      onlineTimerEl.hidden = status !== 'searching' || elapsed === 0;
      onlineTimerEl.textContent = `${elapsed} s`;
    }
    if (onlineRetryBtn) onlineRetryBtn.hidden = status !== 'error';
    if (onlineCancelBtn2) {
      onlineCancelBtn2.hidden = status === 'matched';
      onlineCancelBtn2.textContent = status === 'error' ? 'Volver al menú' : 'Cancelar búsqueda';
      onlineCancelBtn2.disabled = false;
    }
    if (onlineCancelBtn) onlineCancelBtn.disabled = false;
    renderProfileBadge();
  }

  // ---------------------------------------------------------------- personajes / rival
  function select(id) {
    selectedId = getCharacter(id).id;
    saveSelectedCharacterId(selectedId);
    renderHome();
    renderRival();
    renderGrid();
    renderFoot();
  }

  // Tarjeta del rival (se ve en la vista «Tu Rival») y textos del menú de inicio.
  function renderHome() {
    const c = getCharacter(selectedId);
    const mem = loadMemory(c.id);
    const settings = getOnlineSettings();
    const onlineMode = Boolean(settings.multiplayerMode);
    rivalCard.style.setProperty('--char', c.accent);
    rivalAvatar.innerHTML = avatarMarkup(c);
    rivalName.textContent = c.name;
    rivalRole.textContent = c.role;
    rivalDesc.textContent = c.description;
    if (c.badge) {
      rivalBadge.textContent = c.badge;
      rivalBadge.hidden = false;
    } else {
      rivalBadge.hidden = true;
    }
    rivalMeta.innerHTML = `
      <span class="meta-item"><span class="meta-label">Inteligencia</span>${pipsHtml(c.intelligence)}</span>
      <span class="meta-pill">${c.style}</span>
      <span class="meta-record">${recordText(c, mem)}</span>`;
    // Botón principal:
    // - En una sala, «Jugar» se convierte en «Todo listo» (con 0/2, 1/2 y mensaje).
    // - Si no, «Jugar» contra el rival o «Online mode» si MultiJugador está activo.
    const roomUi = typeof getRoomUi === 'function' ? getRoomUi() : null;
    const roomActive = Boolean(roomUi && roomUi.active);
    const roomBar = Boolean(roomUi && (roomUi.active || roomUi.barVisible));
    menuViewEl.classList.toggle('is-in-room', roomBar);
    startBtn.classList.toggle('is-room', roomActive);
    startBtn.classList.toggle('is-ready', Boolean(roomActive && roomUi.ready));
    startBtn.classList.toggle('is-room-error', Boolean(roomActive && roomUi.error));
    if (roomActive) {
      if (startKicker) startKicker.textContent = roomUi.kicker || 'Sala de 2 jugadores';
      if (startTitle) startTitle.textContent = roomUi.title || 'Todo listo';
      startSub.textContent = roomUi.sub || '';
      startBtn.disabled = Boolean(roomUi.disabled);
      startBtn.classList.remove('is-online');
      startBtn.style.setProperty('--char', '#f0bb77');
    } else {
      if (startKicker) startKicker.textContent = onlineMode ? 'Multijugador' : 'Empezar partida';
      if (startTitle) startTitle.textContent = onlineMode ? 'Online mode' : 'Jugar';
      startSub.textContent = onlineMode
        ? 'Busca una partida y juega contra otra persona'
        : `Contra ${c.name} · ${c.role}`;
      startBtn.disabled = false;
      startBtn.classList.toggle('is-online', onlineMode);
      startBtn.style.setProperty('--char', onlineMode ? '#8fbf72' : c.accent);
    }
    // Botón compacto de Tu Rival: solo el logo (avatar) del rival elegido.
    rivalLogo.innerHTML = avatarMarkup(c);
    rivalBtn.setAttribute('aria-label', `Tu Rival: ${c.name} · ${c.role}`);
    rivalBtn.title = `Tu Rival · ${c.name}`;
    if (salasBtn) {
      salasBtn.hidden = !settings.roomsEnabled && !roomBar;
      salasBtn.title = roomBar ? 'Salas · ver mi sala' : 'Salas';
    }
    renderProfileBadge();
  }

  function renderRival() {
    const c = getCharacter(selectedId);
    rivalFootText.innerHTML = `Rival elegido: <strong>${c.name}</strong> · ${c.role}`;
    rivalStartBtn.style.setProperty('--char', c.accent);
  }

  function renderGrid() {
    grid.innerHTML = '';
    for (const c of CHARACTERS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'char-card';
      card.setAttribute('role', 'radio');
      const active = c.id === selectedId;
      card.setAttribute('aria-checked', String(active));
      card.classList.toggle('is-selected', active);
      card.dataset.char = c.id;
      card.style.setProperty('--char', c.accent);

      const top = document.createElement('span');
      top.className = 'char-card-top';
      top.innerHTML = `${avatarMarkup(c)}`;

      const idBox = document.createElement('span');
      idBox.className = 'char-card-id';
      const nameEl = document.createElement('span');
      nameEl.className = 'char-name';
      nameEl.textContent = c.name;
      const roleEl = document.createElement('span');
      roleEl.className = 'char-role';
      roleEl.textContent = c.role;
      idBox.append(nameEl, roleEl);

      const check = document.createElement('span');
      check.className = 'char-check';
      check.setAttribute('aria-hidden', 'true');
      check.textContent = '✓';
      top.append(idBox, check);

      const tagline = document.createElement('span');
      tagline.className = 'char-tagline';
      tagline.textContent = c.tagline;

      const desc = document.createElement('span');
      desc.className = 'char-desc';
      desc.textContent = c.description;

      const meta = document.createElement('span');
      meta.className = 'char-meta';
      meta.innerHTML = `<span class="meta-item"><span class="meta-label">Inteligencia</span>${pipsHtml(c.intelligence)}</span><span class="meta-pill">${c.style}</span>`;
      if (c.badge) {
        const badge = document.createElement('span');
        badge.className = 'char-badge';
        badge.textContent = c.badge;
        meta.appendChild(badge);
      }

      card.append(top, tagline, desc, meta);
      card.addEventListener('click', () => select(c.id));
      card.addEventListener('dblclick', () => {
        select(c.id);
        if (typeof onStart === 'function') onStart(selectedId);
      });
      grid.appendChild(card);
    }
  }

  function renderFoot() {
    const c = getCharacter(selectedId);
    footText.innerHTML = `Rival elegido: <strong>${c.name}</strong> · ${c.role}`;
    charsStartBtn.style.setProperty('--char', c.accent);
  }

  // ---------------------------------------------------------------- notificaciones / buzón
  function setNotifFeedback(text = '', tone = '') {
    notifFeedback = { text, tone };
    if (!notifNote) return;
    notifNote.textContent = text || '';
    notifNote.classList.toggle('is-error', tone === 'error');
    notifNote.classList.toggle('is-ok', tone === 'ok');
  }

  function notificationTimeText(iso) {
    if (!iso) return '';
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return '';
    const diff = Math.max(0, Date.now() - t);
    const min = Math.floor(diff / 60000);
    if (min < 1) return 'ahora';
    if (min < 60) return `hace ${min} min`;
    const hours = Math.floor(min / 60);
    if (hours < 24) return `hace ${hours} h`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `hace ${days} d`;
    try {
      return new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
    } catch {
      return '';
    }
  }

  function notificationGlyph(type) {
    switch (type) {
      case 'room_invite': return '✉';
      case 'room_accept': return '✓';
      case 'room_decline': return '✕';
      case 'room_game_leave': return '⚑';
      default: return '↩';
    }
  }

  function renderNotifications() {
    if (!notifList) return;
    if (notifNote) {
      notifNote.textContent = notifFeedback.text || '';
      notifNote.classList.toggle('is-error', notifFeedback.tone === 'error');
      notifNote.classList.toggle('is-ok', notifFeedback.tone === 'ok');
    }
    const state = notifications && notifications.getState
      ? notifications.getState()
      : { items: [], unread: 0, loading: false, loaded: true, error: '', dbMissing: false };
    if (notifRefreshBtn) {
      notifRefreshBtn.disabled = notifRefreshing;
      notifRefreshBtn.classList.toggle('is-loading', notifRefreshing);
    }
    if (notifClearBtn) {
      notifClearBtn.disabled = notifClearing || state.dbMissing || !state.items.length;
    }
    if (state.dbMissing) {
      notifList.innerHTML = '<p class="notif-empty">El buzón aún no está activado.<br><span>Ejecuta el SQL de notificaciones en Supabase para empezar a recibir avisos.</span></p>';
      return;
    }
    if (state.error && !state.items.length) {
      notifList.innerHTML = `<p class="notif-empty is-error">${escHtml(state.error)}</p>`;
      return;
    }
    if (!state.items.length) {
      notifList.innerHTML = state.loading && !state.loaded
        ? '<p class="notif-empty">Cargando notificaciones…</p>'
        : '<p class="notif-empty">No tienes notificaciones todavía.<br><span>Cuando te inviten a una sala o pase algo con tus salas, aparecerá aquí.</span></p>';
      return;
    }
    const pending = typeof getPendingInvites === 'function' ? getPendingInvites() : [];
    const pendingMap = new Map((Array.isArray(pending) ? pending : []).map((r) => [r.roomId, r]));
    notifList.innerHTML = state.items.map((n) => {
      const roomId = n.data && typeof n.data.roomId === 'string' ? n.data.roomId : '';
      const canAnswer = n.type === 'room_invite' && roomId && pendingMap.has(roomId);
      const time = notificationTimeText(n.createdAt);
      const busyAttr = notifActionBusy ? ' disabled' : '';
      const typeClass = String(n.type || 'room_leave').replace(/[^a-z_]/gi, '');
      return `
        <article class="notif-item is-${typeClass}${n.read ? '' : ' is-unread'}" data-notif-id="${escHtml(n.id || '')}">
          <span class="notif-icon" aria-hidden="true">${notificationGlyph(n.type)}</span>
          <div class="notif-main">
            <div class="notif-head">
              <h3 class="notif-title">${escHtml(n.title || 'Notificación')}</h3>
              ${time ? `<span class="notif-time">${escHtml(time)}</span>` : ''}
            </div>
            <p class="notif-body">${escHtml(n.body || '')}</p>
            ${canAnswer ? `<div class="notif-actions">
              <button type="button" class="btn btn-primary btn-sm" data-notif-action="accept" data-room-id="${escHtml(roomId)}"${busyAttr}>Aceptar</button>
              <button type="button" class="btn btn-soft btn-sm" data-notif-action="decline" data-room-id="${escHtml(roomId)}"${busyAttr}>Rechazar</button>
            </div>` : ''}
          </div>
        </article>`;
    }).join('');
  }

  function refreshNotifications() {
    renderProfileBadge();
    if (currentView === 'notificaciones') renderNotifications();
  }

  if (notifList) {
    notifList.addEventListener('click', async (event) => {
      const btn = event.target.closest ? event.target.closest('[data-notif-action]') : null;
      if (!btn || btn.disabled || notifActionBusy) return;
      const roomId = btn.dataset.roomId || '';
      const action = btn.dataset.notifAction;
      if (!roomId) return;
      notifActionBusy = true;
      setNotifFeedback(action === 'accept' ? 'Aceptando invitación…' : 'Rechazando invitación…');
      renderNotifications();
      let res = null;
      try {
        if (action === 'accept' && typeof onAcceptInvite === 'function') res = await onAcceptInvite(roomId);
        else if (action === 'decline' && typeof onDeclineInvite === 'function') res = await onDeclineInvite(roomId);
        else res = { ok: false, message: 'No se pudo completar la acción.' };
      } catch {
        res = { ok: false, message: 'No se pudo completar la acción. Inténtalo de nuevo.' };
      }
      notifActionBusy = false;
      if (currentView !== 'notificaciones') return;
      if (res && res.ok === false) {
        setNotifFeedback(res.message || 'La invitación ya no está disponible.', 'error');
      } else if (action === 'decline') {
        setNotifFeedback('Invitación rechazada.', 'ok');
      } else {
        setNotifFeedback('');
      }
      if (notifications && notifications.refresh) notifications.refresh().catch(() => {});
      if (typeof onRefreshPendingInvites === 'function') onRefreshPendingInvites();
      renderNotifications();
    });
  }
  notifRefreshBtn?.addEventListener('click', async () => {
    if (notifRefreshing) return;
    notifRefreshing = true;
    setNotifFeedback('');
    renderNotifications();
    try {
      if (notifications && notifications.refresh) await notifications.refresh();
    } catch {
      // se mantiene la lista actual
    } finally {
      notifRefreshing = false;
      if (currentView === 'notificaciones') renderNotifications();
    }
  });

  notifClearBtn?.addEventListener('click', async () => {
    if (notifClearing) return;
    notifClearing = true;
    setNotifFeedback('');
    renderNotifications();
    let res = null;
    try {
      res = notifications && notifications.clearAll
        ? await notifications.clearAll()
        : { ok: false, message: 'No se pudieron borrar las notificaciones.' };
    } catch {
      res = { ok: false, message: 'No se pudieron borrar las notificaciones.' };
    }
    notifClearing = false;
    if (currentView !== 'notificaciones') return;
    if (res && res.ok === false) {
      setNotifFeedback(res.message || 'No se pudieron borrar las notificaciones.', 'error');
    } else {
      setNotifFeedback('Notificaciones borradas.', 'ok');
    }
    if (typeof onRefreshPendingInvites === 'function') onRefreshPendingInvites();
    renderNotifications();
  });

  notificacionesCloseBtn?.addEventListener('click', () => show('home'));

  // ---------------------------------------------------------------- vistas
  function show(view = 'home') {
    currentView = view;
    closePerfilMenu();
    document.body.dataset.menuView = view;
    if (typeof onViewChange === 'function') onViewChange(view);
    perfilEditing = null;
    perfilInlineError = '';
    perfilDraftName = '';
    menuViewEl.classList.toggle(
      'is-perfil',
      view === 'perfiles' || view === 'buscar' || view === 'perfilPublico' || view === 'notificaciones',
    );
    brandEl.hidden = view !== 'home';
    homeEl.hidden = view !== 'home';
    rivalEl.hidden = view !== 'rival';
    charactersEl.hidden = view !== 'characters';
    tutorialEl.hidden = view !== 'tutorial';
    ropaEl.hidden = view !== 'ropa';
    perfilesEl.hidden = view !== 'perfiles';
    configEl.hidden = view !== 'config';
    if (notificacionesEl) notificacionesEl.hidden = view !== 'notificaciones';
    if (onlineEl) onlineEl.hidden = view !== 'online';
    if (buscarEl) buscarEl.hidden = view !== 'buscar';
    if (perfilPublicoEl) perfilPublicoEl.hidden = view !== 'perfilPublico';
    if (view === 'home') {
      renderHome();
    } else if (view === 'rival') {
      renderHome();
      renderRival();
    } else if (view === 'tutorial') {
      tutorial.show();
    } else if (view === 'ropa') {
      wardrobe.show();
    } else if (view === 'perfiles') {
      renderProfile();
    } else if (view === 'config') {
      renderConfig();
    } else if (view === 'notificaciones') {
      setNotifFeedback('');
      renderNotifications();
      if (typeof onRefreshPendingInvites === 'function') onRefreshPendingInvites();
      if (notifications) {
        if (notifications.markAllRead) notifications.markAllRead().catch(() => {});
        if (notifications.refresh) notifications.refresh().catch(() => {});
      }
      renderProfileBadge();
    } else if (view === 'online') {
      setOnlineSearch({ status: 'connecting' });
    } else if (view === 'buscar') {
      if (social?.openSearchView) social.openSearchView();
    } else if (view === 'perfilPublico') {
      if (social?.renderCurrentProfile) social.renderCurrentProfile();
    } else {
      renderGrid();
      renderFoot();
    }
  }

  const startSelected = () => {
    if (typeof onStart === 'function') onStart(selectedId);
  };
  startBtn.addEventListener('click', () => {
    if (startBtn.disabled) return;
    const roomUi = typeof getRoomUi === 'function' ? getRoomUi() : null;
    if (roomUi && roomUi.active) {
      if (typeof onRoomReady === 'function') onRoomReady();
      return;
    }
    if (getOnlineSettings().multiplayerMode && typeof onStartOnline === 'function') onStartOnline();
    else startSelected();
  });
  rivalStartBtn.addEventListener('click', startSelected);
  charsStartBtn.addEventListener('click', startSelected);
  rivalBtn.addEventListener('click', () => show('rival'));
  rivalBackBtn.addEventListener('click', () => show('home'));
  rivalChangeBtn.addEventListener('click', () => show('characters'));
  backBtn.addEventListener('click', () => show('home'));
  tutorialBtn.addEventListener('click', () => show('tutorial'));
  tutorialCloseBtn.addEventListener('click', () => show('home'));
  ropaBtn.addEventListener('click', () => show('ropa'));
  ropaCloseBtn.addEventListener('click', () => show('home'));
  buscarBtn.addEventListener('click', () => show('buscar'));
  if (buscarCloseBtn) buscarCloseBtn.addEventListener('click', () => show('home'));
  salasBtn.addEventListener('click', () => {
    if (typeof onOpenRooms === 'function') onOpenRooms();
  });
  // Pantalla «Buscando partida»: X y Cancelar avisan a main.js para salir de la cola.
  const cancelSearch = () => {
    if (typeof onCancelOnlineSearch === 'function') onCancelOnlineSearch();
  };
  onlineCancelBtn.addEventListener('click', cancelSearch);
  onlineCancelBtn2.addEventListener('click', () => {
    const status = onlineEl?.dataset.state;
    if (status === 'error') {
      if (typeof onCancelOnlineSearch === 'function') onCancelOnlineSearch(true);
      return;
    }
    cancelSearch();
  });
  onlineRetryBtn.addEventListener('click', () => {
    if (typeof onStartOnline === 'function') onStartOnline();
  });

  // Escape: cierra la capa flotante de salas (lo gestiona rooms.js), cancela la
  // búsqueda online, sale del perfil público o vuelve al inicio.
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (document.body.classList.contains('auth-locked')) return;
    if (perfilMenu && !perfilMenu.hidden) {
      event.preventDefault();
      closePerfilMenu();
      return;
    }
    if (document.body.classList.contains('has-floating')) return;
    if (currentView === 'perfiles' && perfilEditing) {
      perfilEditing = null;
      perfilInlineError = '';
      perfilDraftName = '';
      renderProfile();
      return;
    }
    if (currentView === 'online') {
      cancelSearch();
      return;
    }
    if (currentView === 'perfilPublico') {
      const target = social?.backTarget?.() === 'buscar' ? 'buscar' : 'home';
      show(target);
      return;
    }
    if (currentView !== 'home') show('home');
  });

  return {
    show,
    getCurrentView: () => currentView,
    getSelectedId: () => selectedId,
    refreshConfig: renderConfig,
    refreshHome: renderHome,
    refreshProfileUI: () => {
      renderProfileBadge();
      renderHome();
    },
    setOnlineSearch,
    refreshProfileBadge: renderProfileBadge,
    refreshNotifications,
  };
}
