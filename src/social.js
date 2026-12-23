// Buscador de jugadores por usuario (lupa), perfiles públicos (router) y sistema
// Seguir / Amistad: si dos personas se siguen mutuamente tienen «Amistad», que es
// lo que permite invitarse a una sala.
import {
  fetchSocial,
  onlineErrorMessage,
  searchProfiles,
  setFollow,
  viewProfile,
} from './online.js';
import {
  applyLookToElement,
  buildProfileBoardHtml,
  describeLook,
  escHtml,
  paintAvatar,
  statsHtml,
} from './profile-ui.js';

const $ = (id) => document.getElementById(id);

function relationChip(p) {
  if (!p) return '';
  if (p.isFriend) return '<span class="relation-chip is-friend">Amistad</span>';
  if (p.isFollowing) return '<span class="relation-chip is-following">Siguiendo</span>';
  if (p.followsYou) return '<span class="relation-chip is-follows-you">Te sigue</span>';
  return '';
}

function followLabel(p) {
  if (p.isFriend) return 'Amistad';
  if (p.isFollowing) return 'Siguiendo';
  return 'Seguir';
}

function followClass(p) {
  const cls = ['btn', 'perfil-action', 'social-follow'];
  if (p.isFriend) cls.push('is-friend');
  else if (p.isFollowing) cls.push('btn-soft', 'is-following');
  else cls.push('btn-primary');
  return cls.join(' ');
}

function followTitle(p) {
  if (p.isFriend) return 'Tenéis Amistad (os seguís los dos). Pulsa para dejar de seguir.';
  if (p.isFollowing) return 'Lo sigues. Si te sigue de vuelta tendréis Amistad.';
  return `Seguir a @${p.name}`;
}

export function createSocial({
  goHome,
  goSearch,
  goOwnProfile,
  onOpenProfile,
  onBackFromProfile,
  onInviteFriend,
  getRoomsEnabled,
  onFollowersChange,
} = {}) {
  const searchViewEl = $('menuBuscar');
  const searchForm = $('buscarForm');
  const searchInput = $('buscarInput');
  const searchStatusEl = $('buscarStatus');
  const searchResultsEl = $('buscarResults');
  const searchCloseBtn = $('buscarCloseBtn');

  const publicViewEl = $('menuPerfilPublico');
  const publicCloseBtn = $('perfilPublicoCloseBtn');
  const publicTituloEl = $('perfilPublicoTitulo');
  const publicSubEl = $('perfilPublicoSub');
  const publicHeroEl = $('perfilPublicoHero');
  const publicBoardCard = $('perfilPublicoBoardCard');
  const publicBoardTitleEl = $('perfilPublicoBoardTitle');
  const publicBoardSubEl = $('perfilPublicoBoardSub');
  const publicBoardEl = $('perfilPublicoBoardPreview');

  let searchSeq = 0;
  let searchTimer = null;
  let searchQuery = '';
  let searchResults = [];
  let searchLoaded = false;
  let searchNote = ''; // mensaje tras seguir / dejar de seguir
  const busyUids = new Set();

  let loadSeq = 0;
  let loading = false;
  let current = null; // perfil público que se está viendo
  let currentError = '';
  let currentNote = '';
  let backTarget = 'home'; // 'home' | 'buscar'

  function setSearchStatus(text, tone = '') {
    if (!searchStatusEl) return;
    searchStatusEl.textContent = text || '';
    searchStatusEl.classList.toggle('is-error', tone === 'error');
    searchStatusEl.classList.toggle('is-ok', tone === 'ok');
  }

  // ---------------------------------------------------------------- buscador
  function renderSearchResults() {
    if (!searchResultsEl) return;
    if (!searchResults.length) {
      searchResultsEl.innerHTML = '';
      return;
    }
    searchResultsEl.innerHTML = searchResults.map((p) => {
      const title = p.title || p.name;
      const desc = p.desc || 'Sin descripción todavía.';
      const busy = busyUids.has(p.uid) ? ' disabled' : '';
      const followers = Number(p.stats?.followers) || 0;
      const played = Number(p.stats?.played) || 0;
      const wins = Number(p.stats?.wins) || 0;
      return `
        <article class="user-card${p.isFriend ? ' is-friend' : ''}" data-uid="${escHtml(p.uid)}" tabindex="0" role="button" aria-label="Ver perfil de ${escHtml(p.name)}">
          ${avatarPlaceholderHtml(p, 'is-md')}
          <div class="user-card-main">
            <div class="user-card-head">
              <span class="user-card-title">${escHtml(title)}</span>
              <span class="user-card-username">@${escHtml(p.name)}</span>
              ${relationChip(p)}
            </div>
            <p class="user-card-desc">${escHtml(desc)}</p>
            <p class="user-card-stats">${followers} ${followers === 1 ? 'seguidor' : 'seguidores'} · ${played} ${played === 1 ? 'partida' : 'partidas'} · ${wins} ${wins === 1 ? 'ganada' : 'ganadas'}</p>
          </div>
          <div class="user-card-actions">
            <button type="button" class="${followClass(p)} social-btn" data-action="follow" data-uid="${escHtml(p.uid)}" title="${escHtml(followTitle(p))}"${busy}>${followLabel(p)}</button>
            <button type="button" class="btn btn-soft perfil-action social-btn" data-action="view" data-uid="${escHtml(p.uid)}">Ver perfil</button>
          </div>
        </article>`;
    }).join('');
    // Pinta los avatares (pieza + ropa de cada perfil).
    searchResultsEl.querySelectorAll('.user-card').forEach((card) => {
      const p = searchResults.find((x) => x.uid === card.dataset.uid);
      const avatar = card.querySelector('.perfil-avatar');
      if (p && avatar) paintAvatar(avatar, p);
    });
  }

  // Avatar vacío con los atributos ya puestos (se rellena con paintAvatar).
  function avatarPlaceholderHtml(profile, sizeClass) {
    const style = profile.look || {};
    const pe = escHtml(style.piezasEstilo || 'clasico');
    const pc = escHtml(style.piezas || 'clasicas');
    const te = escHtml(style.tableroEstilo || 'liso');
    const tb = escHtml(style.tablero || 'clasico');
    return `<span class="perfil-avatar ${sizeClass}" data-piezas-estilo="${pe}" data-piezas="${pc}" data-tablero-estilo="${te}" data-tablero="${tb}" aria-hidden="true"></span>`;
  }

  async function runSearch(showLoading = true) {
    const q = String(searchInput?.value || '').trim().slice(0, 16);
    searchQuery = q;
    const seq = ++searchSeq;
    if (showLoading) setSearchStatus(q ? `Buscando «${q}»…` : 'Cargando jugadores…');
    const res = await searchProfiles(q);
    if (seq !== searchSeq) return;
    searchLoaded = true;
    if (!res?.ok) {
      searchResults = [];
      searchNote = '';
      setSearchStatus(onlineErrorMessage(res, 'No se pudo buscar jugadores. Inténtalo de nuevo.'), 'error');
      renderSearchResults();
      return;
    }
    searchResults = Array.isArray(res.profiles) ? res.profiles : [];
    searchNote = '';
    if (!searchResults.length) {
      setSearchStatus(
        q ? `No se encontró ningún jugador con «${q}».` : 'Todavía no hay otros jugadores registrados.',
      );
    } else if (q) {
      setSearchStatus(`${searchResults.length} ${searchResults.length === 1 ? 'resultado' : 'resultados'} para «${q}»`);
    } else {
      setSearchStatus('Jugadores recientes');
    }
    renderSearchResults();
  }

  function openSearchView() {
    if (!searchViewEl) return;
    if (searchInput) searchInput.value = searchQuery;
    runSearch(!searchLoaded && searchQuery === '');
    // Refresca el contador de seguidores propios al entrar al buscador.
    refreshCounts();
    setTimeout(() => {
      try {
        searchInput?.focus({ preventScroll: true });
      } catch {
        // sin foco
      }
    }, 40);
  }

  if (searchForm) {
    searchForm.addEventListener('submit', (event) => {
      event.preventDefault();
      clearTimeout(searchTimer);
      searchTimer = null;
      runSearch();
    });
  }
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        searchTimer = null;
        runSearch(true);
      }, 340);
    });
  }
  if (searchCloseBtn) searchCloseBtn.addEventListener('click', () => goHome && goHome());
  if (searchResultsEl) {
    searchResultsEl.addEventListener('click', (event) => {
      const actionBtn = event.target.closest ? event.target.closest('[data-action]') : null;
      if (actionBtn && actionBtn.dataset.action === 'follow') {
        const p = searchResults.find((x) => x.uid === actionBtn.dataset.uid);
        if (p) toggleFollow(p, actionBtn);
        return;
      }
      const card = event.target.closest ? event.target.closest('.user-card') : null;
      if (!card) return;
      const p = searchResults.find((x) => x.uid === card.dataset.uid);
      if (p && typeof onOpenProfile === 'function') onOpenProfile({ uid: p.uid, username: p.name, from: 'buscar' });
    });
    searchResultsEl.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (event.target.closest && event.target.closest('[data-action]')) return;
      const card = event.target.closest ? event.target.closest('.user-card') : null;
      if (!card) return;
      event.preventDefault();
      const p = searchResults.find((x) => x.uid === card.dataset.uid);
      if (p && typeof onOpenProfile === 'function') onOpenProfile({ uid: p.uid, username: p.name, from: 'buscar' });
    });
  }

  // ---------------------------------------------------------------- perfil público
  function updatePublicBoardSize() {
    if (!publicBoardEl) return;
    const size = publicBoardEl.clientWidth / 8;
    if (size > 0) publicBoardEl.style.setProperty('--sq', `${size}px`);
  }
  if (publicBoardEl) {
    if ('ResizeObserver' in window) new ResizeObserver(updatePublicBoardSize).observe(publicBoardEl);
    else window.addEventListener('resize', updatePublicBoardSize);
  }

  function publicHeroHtml(p) {
    const roomsOn = typeof getRoomsEnabled === 'function' ? Boolean(getRoomsEnabled()) : true;
    const followBusy = busyUids.has(p.uid) ? ' disabled' : '';
    let inviteBtn = '';
    if (p.isFriend && roomsOn) {
      const canInvite = p.allowInvites !== false;
      inviteBtn = `<button type="button" class="btn btn-soft perfil-action" data-action="invite"${canInvite ? '' : ' disabled'} title="${canInvite ? 'Invitar a una sala de 2 jugadores' : 'Este jugador ha desactivado las invitaciones'}">${canInvite ? 'Invitar a sala' : 'No acepta invitaciones'}</button>`;
    }
    const note = currentNote ? `<p class="profile-action-note" role="status">${escHtml(currentNote)}</p>` : '';
    return `
      <span class="perfil-avatar is-xl" id="perfilPublicoAvatar" aria-hidden="true"></span>
      <div class="perfil-hero-main">
        <div class="perfil-hero-head">
          <h3 class="perfil-hero-title">${escHtml(p.title || p.name)}</h3>
          <span class="perfil-hero-sep" aria-hidden="true">|</span>
          <p class="perfil-hero-username">${escHtml(p.name)}</p>
          ${relationChip(p)}
        </div>
        ${statsHtml(p.stats)}
        <div class="perfil-hero-actions">
          <button type="button" class="${followClass(p)}" data-action="follow" title="${escHtml(followTitle(p))}"${followBusy}>${followLabel(p)}</button>
          ${inviteBtn}
          <button type="button" class="btn btn-soft perfil-action" data-action="back">Volver</button>
        </div>
        ${note}
        <p class="perfil-hero-desc">${escHtml(p.desc || 'Sin descripción todavía.')}</p>
      </div>`;
  }

  function renderCurrentProfile() {
    if (!publicHeroEl) return;
    if (loading) {
      publicTituloEl.textContent = 'Perfil';
      publicSubEl.textContent = 'Cargando perfil…';
      publicHeroEl.innerHTML = '<p class="profile-empty-note">Cargando perfil…</p>';
      publicBoardCard.hidden = true;
      return;
    }
    if (!current) {
      publicTituloEl.textContent = 'Perfil';
      publicSubEl.textContent = 'No se pudo abrir el perfil.';
      publicHeroEl.innerHTML = `
        <div class="profile-error-box">
          <p class="profile-empty-note">${escHtml(currentError || 'No se pudo cargar el perfil.')}</p>
          <button type="button" class="btn btn-primary perfil-action" data-action="back">Volver</button>
        </div>`;
      publicBoardCard.hidden = true;
      return;
    }
    const p = current;
    publicTituloEl.textContent = 'Perfil';
    publicSubEl.textContent = `Perfil público de @${p.name}.`;
    publicHeroEl.innerHTML = publicHeroHtml(p);
    paintAvatar(publicHeroEl.querySelector('#perfilPublicoAvatar'), p);
    publicBoardCard.hidden = false;
    publicBoardTitleEl.textContent = `Así se ve el tablero de @${p.name}`;
    publicBoardSubEl.textContent = describeLook(p.look);
    applyLookToElement(publicBoardEl, p.look);
    publicBoardEl.innerHTML = buildProfileBoardHtml();
    publicBoardEl.setAttribute('aria-label', `Tablero y piezas de ${p.name}`);
    updatePublicBoardSize();
  }

  async function loadPublicProfile({ uid = '', username = '', from = 'home' } = {}) {
    const seq = ++loadSeq;
    loading = true;
    current = null;
    currentError = '';
    currentNote = '';
    backTarget = from === 'buscar' ? 'buscar' : 'home';
    const res = await viewProfile({ uid, username });
    if (seq !== loadSeq) return { status: 'stale' };
    loading = false;
    if (res?.ok && res.profile) {
      if (res.profile.isSelf) {
        current = null;
        return { status: 'self' };
      }
      current = res.profile;
      return { status: 'ok', profile: current };
    }
    currentError = res?.error === 'not_found'
      ? 'No existe ese perfil. Revisa que el nombre de usuario esté bien escrito.'
      : onlineErrorMessage(res, 'No se pudo cargar el perfil. Inténtalo de nuevo.');
    return { status: 'error', message: currentError };
  }

  async function toggleFollow(profile, btn) {
    const uid = profile.uid;
    if (!uid || busyUids.has(uid)) return;
    busyUids.add(uid);
    if (btn) {
      btn.disabled = true;
      btn.textContent = '…';
    }
    const res = await setFollow(uid, !profile.isFollowing);
    busyUids.delete(uid);
    if (!res?.ok) {
      const msg = onlineErrorMessage(res, 'No se pudo actualizar la relación. Inténtalo de nuevo.');
      if (current && current.uid === uid) {
        currentNote = msg;
        renderCurrentProfile();
      } else {
        setSearchStatus(msg, 'error');
        renderSearchResults();
      }
      return;
    }
    const wasFriend = Boolean(profile.isFriend);
    const wasFollowing = Boolean(profile.isFollowing);
    const updated = {
      isFollowing: Boolean(res.isFollowing),
      followsYou: Boolean(res.followsYou),
      isFriend: Boolean(res.isFriend),
      followers: Number(res.followers) || 0,
    };
    for (const item of searchResults) {
      if (item.uid === uid) {
        Object.assign(item, updated);
        item.stats = { ...(item.stats || {}), followers: updated.followers };
      }
    }
    if (current && current.uid === uid) {
      Object.assign(current, updated);
      current.stats = { ...(current.stats || {}), followers: updated.followers };
    }
    let note = '';
    if (updated.isFriend && !wasFriend) {
      note = `¡Ahora tienes Amistad con @${profile.name}! Ya podéis invitaros a salas.`;
    } else if (!updated.isFollowing && wasFollowing) {
      note = wasFriend
        ? `Has dejado de seguir a @${profile.name}. Ya no tenéis Amistad.`
        : `Has dejado de seguir a @${profile.name}.`;
    } else if (!updated.isFollowing && updated.followsYou) {
      note = `@${profile.name} te sigue. Si también lo sigues, tendréis Amistad.`;
    }
    if (current && current.uid === uid) {
      currentNote = note;
      renderCurrentProfile();
    } else {
      searchNote = note;
      if (note) setSearchStatus(note, 'ok');
      renderSearchResults();
    }
  }

  if (publicHeroEl) {
    publicHeroEl.addEventListener('click', (event) => {
      const btn = event.target.closest ? event.target.closest('[data-action]') : null;
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'follow' && current) {
        toggleFollow(current, btn);
      } else if (action === 'invite' && current) {
        if (typeof onInviteFriend === 'function') onInviteFriend(current.uid, current.name);
      } else if (action === 'back') {
        if (typeof onBackFromProfile === 'function') onBackFromProfile();
      }
    });
  }
  if (publicCloseBtn) {
    publicCloseBtn.addEventListener('click', () => {
      if (typeof onBackFromProfile === 'function') onBackFromProfile();
    });
  }

  // ---------------------------------------------------------------- contadores propios
  async function refreshCounts() {
    const res = await fetchSocial();
    if (res?.ok && res.social && typeof onFollowersChange === 'function') {
      onFollowersChange(Number(res.social.followers) || 0);
    }
    return res;
  }

  function reset() {
    searchSeq += 1;
    loadSeq += 1;
    searchResults = [];
    searchLoaded = false;
    searchQuery = '';
    searchNote = '';
    loading = false;
    current = null;
    currentError = '';
    currentNote = '';
    if (searchInput) searchInput.value = '';
    if (searchResultsEl) searchResultsEl.innerHTML = '';
    if (searchStatusEl) setSearchStatus('');
    if (publicHeroEl) publicHeroEl.innerHTML = '';
  }

  return {
    openSearchView,
    loadPublicProfile,
    renderCurrentProfile,
    backTarget: () => backTarget,
    refreshCounts,
    reset,
    currentUid: () => current?.uid || '',
    isViewing: () => Boolean(current),
  };
}
