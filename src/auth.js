// Inicio de sesión con Google (Firebase Auth) y sincronización de la cuenta con
// el servidor (Supabase). La configuración de Firebase es pública (web app); la
// secret key de Supabase vive solo en el servidor.
import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';

const firebaseConfig = {
  apiKey: 'AIzaSyAOVNABZWssgj4WGkPV0F_0Htbu1iGqoB0',
  authDomain: 'outnode-ai---login.firebaseapp.com',
  projectId: 'outnode-ai---login',
  storageBucket: 'outnode-ai---login.firebasestorage.app',
  messagingSenderId: '496835861726',
  appId: '1:496835861726:web:bafc5bf84ceaf0aad3b64f',
  measurementId: 'G-X39Z3GDPT6',
};

let auth = null;
try {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
} catch (err) {
  console.warn('[auth] No se pudo iniciar Firebase:', err?.message || 'error');
  auth = null;
}

const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

function googleErrorMessage(err) {
  const code = err?.code || '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Se cerró la ventana de Google antes de completar el inicio de sesión.';
  }
  if (code === 'auth/popup-blocked') {
    return 'El navegador bloqueó la ventana de Google. Permite las ventanas emergentes e inténtalo otra vez.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Este dominio no está autorizado en Firebase para iniciar sesión con Google.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'El inicio de sesión con Google no está activado en Firebase.';
  }
  if (code === 'auth/network-request-failed') {
    return 'No hay conexión con el servicio de inicio de sesión. Revisa tu internet.';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'Ya existe una cuenta con ese correo usando otro método de acceso.';
  }
  return 'No se pudo iniciar sesión con Google. Inténtalo de nuevo.';
}

export function watchAuth(callback) {
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(
    auth,
    (user) => callback(user || null),
    (err) => {
      console.warn('[auth] Error de sesión:', err?.message || 'error');
      callback(null);
    },
  );
}

export async function signInWithGoogle() {
  if (!auth) throw new Error('No se pudo iniciar el servicio de acceso. Recarga la página.');
  try {
    const result = await signInWithPopup(auth, provider);
    return result.user;
  } catch (err) {
    const error = new Error(googleErrorMessage(err));
    error.code = err?.code || '';
    throw error;
  }
}

export async function signOutGoogle() {
  if (!auth) return;
  try {
    await signOut(auth);
  } catch (err) {
    console.warn('[auth] No se pudo cerrar sesión:', err?.message || 'error');
  }
}

// Manda el idToken y el perfil local al servidor: verifica la cuenta, la guarda en
// Supabase y recupera (o crea) el perfil del jugador.
export async function syncCloudAccount(user, profile) {
  if (!user) return null;
  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/cloud/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken, profile: profile || null }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) return null;
    return data;
  } catch {
    return null;
  }
}

// Guarda en Supabase el perfil actualizado (nombre, título, descripción, pieza, ropa, stats).
export async function syncCloudProfile(profile) {
  const user = auth?.currentUser || null;
  if (!user) return null;
  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/cloud/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken, profile }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) return data && typeof data === 'object' ? { ok: false, ...data } : null;
    return data;
  } catch {
    return null;
  }
}

// Comprueba si un nombre de usuario está libre antes de guardarlo. Si no hay
// conexión o la tabla aún no existe, deja guardar (devuelve available: true).
export async function checkCloudUsername(name) {
  const user = auth?.currentUser || null;
  if (!user) return { ok: true, available: true, unchecked: true };
  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/cloud/check-name', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken, name }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) return { ok: false, available: true, unchecked: true };
    return data;
  } catch {
    return { ok: false, available: true, unchecked: true };
  }
}
