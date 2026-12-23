# Chess Global

Ajedrez web con estilo dibujado (madera oscura, contornos de tinta y sombras duras), pensado para equipos modestos.

## Funciones

- Partidas contra 5 rivales con IA (Lucas, Ian, Lucy, Sofia y Julio) con comentarios y reloj de 30 s por turno.
- Tutorial interactivo, tienda de «Ropa» (estilos/colores de piezas y tableros), perfil público y búsqueda de jugadores.
- Inicio de sesión con Google o con correo/contraseña (Firebase Auth), con rutas `/signin` y `/signup`, recuperación de contraseña y registro de cuenta.
- Multijugador: Online Mode (emparejamiento), salas de 2 jugadores con «Todo listo», partidas sincronizadas con reloj de turno, avisos de desconexión/cancelación y botón «Terminar Partida» en salas.
- Seguidores reales y amistad (seguir mutuo), invitaciones con aceptar/rechazar.
- Buzón de notificaciones con insignia `1..9` / `9+`, actualizar y borrar, y aviso «Te ha llegado una notificación».
- Ajustes: partida de fondo, puntos rojos de peligro (también contra la IA), MultiJugador, invitaciones y salas.

## Desarrollo local

Requisitos: Node.js 20+.

```bash
npm install
cp .env.example .env   # rellena tus claves
npm run dev
```

Abre `http://127.0.0.1:5173/`.

Variables de entorno (solo servidor, nunca en el cliente):

```
OUTNODE_API_KEY=...
OUTNODE_BASE_URL=...
OUTNODE_MODEL=...
SUPABASE_URL=...
SUPABASE_SECRET_KEY=...
FIREBASE_API_KEY=...
```

En Supabase hay que ejecutar `supabase/schema.sql` (incluye perfiles, seguidores, salas, partidas y notificaciones). Si ya tenías el esquema antiguo, ejecuta también `supabase/notifications.sql` o el `schema.sql` completo (es idempotente).

## Producción

No publiques solo `dist/` en un hosting estático: las APIs `/api/*` necesitan el servidor Node incluido.

```bash
npm ci
npm run build
npm start
```

- `npm start` ejecuta `server/prod.js` y sirve `dist/` + APIs en el mismo dominio y puerto (`PORT`, por defecto `4173`).
- Configura las variables de entorno en el panel del hosting. No subas `.env` al repositorio.
- Las claves de OutNode y Supabase viven solo en el servidor; el navegador únicamente llama a `/api/...` de tu dominio.
- Incluye cabeceras de seguridad (CSP, HSTS tras HTTPS, `X-Frame-Options`, etc.), validación de origen/JSON y límites de peticiones.
- Hay `Dockerfile` listo para usar. Más detalles en [`DESPLIEGUE.md`](DESPLIEGUE.md).
- También se puede publicar en **Netlify** con `netlify.toml` + `netlify/functions/api.mjs` (build `npm run build`, publish `dist`, functions `netlify/functions`), configurando las variables de entorno en Netlify.
- Añade tu dominio publicado en Firebase Authentication → Dominios autorizados.

## Seguridad

- No subas `.env` ni claves al repositorio (está en `.gitignore` y `.dockerignore`).
- Si una clave se filtra, rótala en OutNode/Supabase.
- Revisa `DESPLIEGUE.md` para la puesta en producción con HTTPS y proxy inverso.
