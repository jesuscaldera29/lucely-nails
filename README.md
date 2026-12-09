# Lucely Nails — Uñas siempre bellas

Aplicación web progresiva (PWA) y lista para Android (TWA) para la gestión integral de **Lucely Nails**: reservas de citas en tiempo real, catálogo de servicios, programa de fidelización **Club Lucely**, notificaciones Cloud Push y panel administrativo.

## Stack Tecnológico
- **Frontend**: HTML5, CSS3, JavaScript moderno (ES Modules), Tailwind CSS, Vite, Lucide Icons, PWA (`manifest.webmanifest` + `sw.js`).
- **Backend**: Cloudflare Workers (Hono) + Cron Triggers (recordatorios diarios automáticos).
- **Base de Datos**: Cloudflare D1 (SQLite).
- **Almacenamiento**: Cloudflare R2 (imágenes de servicios y galería).
- **Seguridad**: Cloudflare Turnstile + JWT HMAC-SHA256 (Web Crypto API).
- **Notificaciones**: Web Push VAPID nativo (sin servicios de pago).

## Estructura del Proyecto
- `frontend/` — Aplicación cliente + Panel de Administración (`#/admin`).
- `worker/` — API REST en Cloudflare Workers, esquema D1 (`schema.sql`, `seed.sql`), R2 y Web Push.
- `.github/workflows/deploy.yml` — Despliegue automático a Cloudflare Workers y Cloudflare Pages.

## Desarrollo Local
1. Instala dependencias:
   ```bash
   npm --prefix frontend install
   npm --prefix worker install
   ```
2. Configura las variables locales del Worker copiando `worker/.dev.vars.example` a `worker/.dev.vars`.
3. Inicializa la base de datos D1 local:
   ```bash
   npm run db:init:local
   ```
4. Inicia el Worker y el Frontend en terminales separadas:
   ```bash
   npm run dev:worker
   npm run dev:frontend
   ```
   - Sitio público: `http://localhost:5173`
   - Panel Admin: `http://localhost:5173/#/admin`

## Despliegue a Producción (Cloudflare Free Tier)
1. Crea la base de datos D1 y el bucket R2:
   ```bash
   npx wrangler d1 create lucely-nails-db
   npx wrangler r2 bucket create lucely-nails-media
   ```
   Copia el `database_id` generado en `worker/wrangler.toml`.
2. Inicializa D1 en remoto:
   ```bash
   npm run db:init:remote
   ```
3. Genera las llaves VAPID para notificaciones Push:
   ```bash
   node worker/scripts/generate-vapid.mjs
   ```
4. Configura los secretos del Worker (nunca en el frontend):
   ```bash
   cd worker
   npx wrangler secret put JWT_SECRET
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put TURNSTILE_SECRET_KEY
   npx wrangler secret put TURNSTILE_SITE_KEY
   npx wrangler secret put VAPID_PUBLIC_KEY
   npx wrangler secret put VAPID_PRIVATE_KEY
   ```
5. Despliega el Worker y el Frontend en Cloudflare Pages:
   ```bash
   npm run deploy:worker
   VITE_API_URL=https://lucely-nails-api.<tu-subdominio>.workers.dev npm run deploy:pages
   ```

## Aplicación Android (PWA + TWA / APK)
La aplicación es instalable directamente en Android desde Chrome ("Instalar aplicación"). Para generar un `.apk` / `.aab` para Google Play Store usando **Bubblewrap (Trusted Web Activity)**:
1. Actualiza `frontend/public/.well-known/assetlinks.json` con el SHA-256 de tu firma Android.
2. Ejecuta:
   ```bash
   npx @bubblewrap/cli init --manifest https://tu-dominio.pages.dev/manifest.webmanifest
   npx @bubblewrap/cli build
   ```
