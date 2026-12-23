// Buzón / notificaciones: comprueba el servidor cada 15 s (sin redibujar si no
// hay cambios y sin gastar red con la pestaña oculta), mantiene la insignia
// 1..9 / 9+ y permite actualizar o borrar a mano desde el menú.
import {
  clearNotifications,
  fetchNotifications,
  isOnlineSignedIn,
  markNotificationsRead,
} from './online.js';

const POLL_MS = 15000;
const SLOW_POLL_MS = 60000;
const TOAST_MS = 3600;

export function unreadBadgeText(unread) {
  const n = Number(unread) || 0;
  if (n <= 0) return '';
  return n > 9 ? '9+' : String(n);
}

export function createNotifications({ onChange, onNewNotification, isViewOpen } = {}) {
  let items = [];
  let unread = 0;
  let loading = false;
  let loaded = false;
  let error = '';
  let dbMissing = false;
  let timer = null;
  let toastTimer = null;
  let token = 0;
  let inFlight = null;
  let lastSig = '';

  function state() {
    return { items: items.slice(), unread, loading, loaded, error, dbMissing };
  }

  function signature() {
    return JSON.stringify({
      unread,
      loaded,
      error,
      dbMissing,
      items: items.map((item) => [item.id, item.read ? 1 : 0]),
    });
  }

  function emit() {
    lastSig = signature();
    if (typeof onChange !== 'function') return;
    try {
      onChange(state());
    } catch {
      // nada
    }
  }

  function emitIfChanged() {
    if (signature() === lastSig) return;
    emit();
  }

  function viewIsOpen() {
    try {
      return Boolean(isViewOpen && isViewOpen());
    } catch {
      return false;
    }
  }

  function hideToast() {
    clearTimeout(toastTimer);
    toastTimer = null;
    const el = document.getElementById('notifToast');
    if (!el) return;
    el.classList.remove('is-show');
    el.hidden = true;
  }

  function showNotificationToast(count = 1) {
    const el = document.getElementById('notifToast');
    const textEl = document.getElementById('notifToastText');
    if (!el) return;
    if (textEl) {
      textEl.textContent = count > 1
        ? `Te han llegado ${count} notificaciones`
        : 'Te ha llegado una notificación';
    }
    el.hidden = false;
    el.classList.remove('is-show');
    // Reinicia la animación de entrada.
    void el.offsetWidth;
    el.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('is-show');
      toastTimer = setTimeout(() => {
        el.hidden = true;
      }, 220);
    }, TOAST_MS);
  }

  async function markAllRead() {
    if (!isOnlineSignedIn()) return state();
    const t = token;
    const hadUnread = unread > 0;
    if (hadUnread) {
      unread = 0;
      for (const item of items) item.read = true;
      emit();
    }
    const res = await markNotificationsRead(true);
    if (t !== token || !isOnlineSignedIn()) return state();
    if (res?.ok) {
      dbMissing = false;
      const serverUnread = Number(res.unread);
      if (Number.isFinite(serverUnread) && serverUnread !== unread) {
        unread = serverUnread;
        emit();
      }
    }
    return state();
  }

  async function refresh() {
    if (!isOnlineSignedIn()) return state();
    if (inFlight) return inFlight;
    const t = token;
    inFlight = (async () => {
      const res = await fetchNotifications();
      if (t !== token || !isOnlineSignedIn()) return state();
      if (res?.ok) {
        const prevIds = new Set(items.map((item) => item.id));
        const wasLoaded = loaded;
        const list = Array.isArray(res.notifications) ? res.notifications : [];
        const fresh = list.filter((item) => !prevIds.has(item.id) && !item.read);
        items = list.map((item) => ({ ...item, read: Boolean(item.read) }));
        unread = Math.max(0, Number(res.unread) || 0);
        error = '';
        dbMissing = false;
        loading = false;
        loaded = true;
        if (wasLoaded && fresh.length) {
          const freshIds = new Set(fresh.map((item) => item.id));
          if (viewIsOpen()) {
            // Con el buzón abierto se ve al momento y se marca como leído.
            for (const item of items) {
              if (freshIds.has(item.id)) item.read = true;
            }
            unread = 0;
            emitIfChanged();
            markNotificationsRead(true)
              .then((r) => {
                if (t !== token || !r?.ok) return;
                const serverUnread = Number(r.unread);
                if (Number.isFinite(serverUnread) && serverUnread !== unread) {
                  unread = serverUnread;
                  emitIfChanged();
                }
              })
              .catch(() => {});
          } else {
            showNotificationToast(fresh.length);
          }
          if (typeof onNewNotification === 'function') {
            try {
              onNewNotification(fresh);
            } catch {
              // nada
            }
          }
        } else if (!wasLoaded && viewIsOpen() && unread > 0) {
          emitIfChanged();
          markAllRead().catch(() => {});
          return state();
        }
        emitIfChanged();
      } else if (res?.error === 'db_not_ready') {
        dbMissing = true;
        items = [];
        unread = 0;
        error = '';
        loading = false;
        loaded = true;
        emitIfChanged();
      } else {
        dbMissing = false;
        loading = false;
        error = res?.message || 'No se pudieron cargar las notificaciones.';
        emitIfChanged();
      }
      return state();
    })();
    try {
      return await inFlight;
    } finally {
      inFlight = null;
    }
  }

  async function clearAll() {
    if (!isOnlineSignedIn()) {
      return { ok: false, error: 'no_auth', message: 'Inicia sesión para borrar las notificaciones.' };
    }
    const t = token;
    const res = await clearNotifications();
    if (t !== token || !isOnlineSignedIn()) return res || { ok: false, error: 'no_auth' };
    if (!res?.ok) {
      return {
        ok: false,
        error: res?.error || 'server_error',
        message: res?.message || 'No se pudieron borrar las notificaciones.',
      };
    }
    hideToast();
    items = [];
    unread = 0;
    error = '';
    dbMissing = false;
    loading = false;
    loaded = true;
    emit();
    return res;
  }

  function schedule(delay = POLL_MS) {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!isOnlineSignedIn()) return;
    const t = token;
    timer = setTimeout(async () => {
      timer = null;
      if (t !== token || !isOnlineSignedIn()) return;
      // Con la pestaña oculta no se gasta red: al recuperar el foco se actualiza.
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        if (t === token && isOnlineSignedIn()) schedule(dbMissing ? SLOW_POLL_MS : POLL_MS);
        return;
      }
      await refresh();
      if (t === token && isOnlineSignedIn()) schedule(dbMissing ? SLOW_POLL_MS : POLL_MS);
    }, delay);
  }

  function start() {
    token += 1;
    clearTimeout(timer);
    timer = null;
    clearTimeout(toastTimer);
    toastTimer = null;
    items = [];
    unread = 0;
    loading = true;
    loaded = false;
    error = '';
    dbMissing = false;
    inFlight = null;
    lastSig = '';
    const t = token;
    emit();
    if (!isOnlineSignedIn()) {
      loading = false;
      return;
    }
    refresh().finally(() => {
      if (t === token && isOnlineSignedIn()) schedule(dbMissing ? SLOW_POLL_MS : POLL_MS);
    });
  }

  function stop() {
    token += 1;
    clearTimeout(timer);
    timer = null;
    hideToast();
    items = [];
    unread = 0;
    loading = false;
    loaded = false;
    error = '';
    dbMissing = false;
    inFlight = null;
    lastSig = '';
    emit();
  }

  return {
    start,
    stop,
    refresh,
    markAllRead,
    clearAll,
    getState: state,
    getUnread: () => unread,
    getBadgeText: () => unreadBadgeText(unread),
  };
}
