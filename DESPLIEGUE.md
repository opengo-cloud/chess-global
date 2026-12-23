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
3. En Supabase ya debes tener ejecutado `supabase/schema.sql` (incluye `chess_notifications`).
4. Comprueba `https://tu-dominio/api/cloud/health` → debe responder `ok:true` sin mostrar claves.
5. No compartas `.env` ni lo subas a Git; si alguna clave se filtra, rótala.
