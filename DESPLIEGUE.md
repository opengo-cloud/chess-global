# Publicar Chess Global con las claves protegidas

La web usa tres APIs propias en el mismo dominio (`/api/chess`, `/api/cloud`, `/api/online`).
El navegador **nunca** habla directamente con OutNode ni con Supabase: solo llama a `/api/...`
en tu dominio, y el servidor Node es quien usa las claves.

## Importante

- **No publiques solo la carpeta `dist/` en un hosting estático** (GitHub Pages, Netlify estático, etc.):
  sin el servidor Node las APIs `/api/...` no funcionan.
- Usa un hosting que ejecute **Node 20+** (Render, Railway, Fly.io, VPS, Docker, etc.).
- Las claves y la URL de Supabase van en las **variables de entorno del hosting**, nunca en el
  repositorio ni dentro de `dist/`. `.env` está ignorado por Git y por Docker.
- El bundle del navegador solo contiene la configuración pública de Firebase Auth
  (necesaria para el botón de Google). No contiene `OUTNODE_API_KEY`, `SUPABASE_SECRET_KEY`
  ni la URL de Supabase.

## Variables de entorno del servidor

Configúralas en el panel de tu hosting:

```
OUTNODE_API_KEY=...
OUTNODE_BASE_URL=https://iqctqgqdpbbxfrrasztf.supabase.co/functions/v1/outnode-api/v1
OUTNODE_MODEL=outnode/nexus-default
SUPABASE_URL=https://tu-proyecto.supabase.co
SUPABASE_SECRET_KEY=...
FIREBASE_API_KEY=...
```

Opcionales: `PORT` (por defecto `4173`), `HOST` (por defecto `0.0.0.0`), `TRUST_PROXY=1`
si estás detrás de Nginx/Cloudflare/Render/Railway, `PRESENCE_TIMEOUT_MS`, `TURN_TIME_MS`.

## Opción Netlify (con función serverless)

El repositorio incluye `netlify/functions/api.mjs` y `netlify.toml`: las APIs
`/api/chess`, `/api/cloud` y `/api/online` se ejecutan como función serverless en
tu propio dominio de Netlify y las claves siguen estando solo en el servidor.

En Netlify (Add new project → Import from GitHub):

- Branch: `main`
- Base directory: *(vacío)*
- Build command: `npm run build`
- Publish directory: `dist`
- Functions directory: `netlify/functions`

Después, en **Site configuration → Environment variables**, añade:
`OUTNODE_API_KEY`, `OUTNODE_BASE_URL`, `OUTNODE_MODEL`, `SUPABASE_URL`,
`SUPABASE_SECRET_KEY`, `FIREBASE_API_KEY`. Luego haz **Trigger deploy** (o
Clear cache and deploy site) para que la función y las cabeceras se apliquen.

> Si añades las variables después del primer deploy, vuelve a desplegar. No pongas
> las claves en el repositorio ni en el formulario de build.
>
> `netlify.toml` ya excluye del escáner de secretos los valores públicos
> `OUTNODE_BASE_URL`, `OUTNODE_MODEL` y `FIREBASE_API_KEY` (no son secretos reales);
> `OUTNODE_API_KEY` y `SUPABASE_SECRET_KEY` siguen protegidas y escaneadas.

## Opción A: comando Node

```bash
npm ci
npm run build
npm start
```

- Comando de build: `npm run build`
- Comando de inicio: `npm start` (ejecuta `server/prod.js`, sirve `dist/` y las APIs)
- El hosting debe exponer el puerto `PORT` (4173 por defecto).

## Opción B: Docker

```bash
docker build -t chess-global .
docker run -p 4173:4173 --env-file .env chess-global
```

En producción pasa las variables con `-e` o desde el panel del hosting, no subas `.env`
a ningún registro público.

## Después de publicar

1. Entra por **HTTPS** (el hosting suele darlo gratis). Las cabeceras de seguridad y HSTS
   se activan solas si llega `X-Forwarded-Proto: https` (o TLS directo).
2. En **Firebase Authentication → Dominios autorizados** añade el dominio publicado para
   que funcione el botón de Google.
3. En **Firebase Authentication → Sign-in method** activa **Correo electrónico/contraseña
   (Email/Password)** para que funcionen `/signin`, `/signup` y la recuperación de contraseña.
3. En Supabase ya debes tener ejecutado `supabase/schema.sql` (incluye `chess_notifications`).
4. Comprueba `https://tu-dominio/api/cloud/health` → debe responder `ok:true` sin mostrar claves.
5. No compartas `.env` ni lo subas a Git; si alguna clave se filtra, rótala.
