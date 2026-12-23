// Inicio de sesión con Google o correo/contraseña (Firebase Auth) y sincronización
// de la cuenta con el servidor (Supabase). La configuración de Firebase es pública
// (web app); la secret key de Supabase vive solo en el servidor.
import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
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

function emailErrorMessage(err, fallback) {
  const code = err?.code || '';
  switch (code) {
    case 'auth/invalid-email':
    case 'auth/missing-email':
      return 'El correo electrónico no es válido.';
    case 'auth/missing-password':
      return 'Escribe tu contraseña.';
    case 'auth/weak-password':
      return 'La contraseña debe tener al menos 6 caracteres.';
    case 'auth/email-already-in-use':
      return 'Ya existe una cuenta con ese correo. Prueba a iniciar sesión.';
    case 'auth/user-not-found':
      return 'No existe ninguna cuenta con ese correo.';
    case 'auth/wrong-password':
      return 'La contraseña no es correcta.';
    case 'auth/invalid-credential':
      return 'Correo o contraseña incorrectos.';
    case 'auth/user-disabled':
      return 'Esta cuenta está desactivada.';
    case 'auth/too-many-requests':
      return 'Demasiados intentos. Espera un momento e inténtalo de nuevo.';
    case 'auth/network-request-failed':
      return 'No hay conexión con el servicio de inicio de sesión. Revisa tu internet.';
    case 'auth/operation-not-allowed':
      return 'El acceso con correo y contraseña no está activado en Firebase. Actívalo en Authentication → Sign-in method → Email/Password.';
    case 'auth/unauthorized-domain':
      return 'Este dominio no está autorizado en Firebase para iniciar sesión.';
    case 'auth/account-exists-with-different-credential':
      return 'Ya existe una cuenta con ese correo usando otro método de acceso.';
    default:
      return fallback;
  }
}

function cleanEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

export async function signInWithEmail(email, password) {
  if (!auth) throw new Error('No se pudo iniciar el servicio de acceso. Recarga la página.');
  try {
    const result = await signInWithEmailAndPassword(auth, cleanEmail(email), String(password || ''));
    return result.user;
  } catch (err) {
    const error = new Error(emailErrorMessage(err, 'No se pudo iniciar sesión. Inténtalo de nuevo.'));
    error.code = err?.code || '';
    throw error;
  }
}

export async function signUpWithEmail(email, password) {
  if (!auth) throw new Error('No se pudo iniciar el servicio de acceso. Recarga la página.');
  const clean = cleanEmail(email);
  try {
    const result = await createUserWithEmailAndPassword(auth, clean, String(password || ''));
    const user = result.user;
    // Nombre de usuario inicial a partir del correo; luego se puede cambiar en Perfil.
    const prefix = clean.split('@')[0].replace(/[^a-z0-9_]/gi, '').slice(0, 16).toLowerCase() || 'jugador';
    try {
      await updateProfile(user, { displayName: prefix });
    } catch {
      // Si falla, se usará el nombre por defecto del perfil.
    }
    return auth.currentUser || user;
  } catch (err) {
    const error = new Error(emailErrorMessage(err, 'No se pudo crear la cuenta. Inténtalo de nuevo.'));
    error.code = err?.code || '';
    throw error;
  }
}

export async function sendPasswordReset(email) {
  if (!auth) throw new Error('No se pudo iniciar el servicio de acceso. Recarga la página.');
  try {
    await sendPasswordResetEmail(auth, cleanEmail(email));
  } catch (err) {
    const error = new Error(emailErrorMessage(err, 'No se pudo enviar el correo de recuperación. Inténtalo de nuevo.'));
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
