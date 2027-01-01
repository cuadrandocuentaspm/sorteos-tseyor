# Sorteos en Directo — TSEYOR

Aplicación web *mobile-first* (instalable como PWA) con bombo 3D transparente sin jaula exterior, manivela lateral derecha sincronizada, soporte para hasta **12 moderadores simultáneos**, auditoría completa y estadísticas compartibles (PNG + χ²).

## Características principales

- **Vista pública (`/`)**: solo lectura, selector de sorteos activos/recientes/anuales, bombo 3D sincronizado en directo, bandeja visual de números excluidos, animación en zigzag y recoloque final hacia la cara numerada. Sin enlaces al panel de moderación ni datos internos.
- **Panel privado (`/{ADMIN_ROUTE_SLUG}`)**: `/admin` y `/_private-panel` devuelven **404**. La ruta real se reescribe en `src/proxy.ts` con `X-Robots-Tag: noindex, nofollow`, `X-Frame-Options: DENY`, clave verificada en servidor (`timingSafeEqual`) y cookie `HttpOnly` firmada con HMAC.
- **Multi-moderador (hasta 12 simultáneos)**: presencia en directo vía Supabase Realtime Presence, bloqueo atómico en base de datos (`uq_draws_single_running`), parada con confirmación + nombre obligatorio y borrado lógico con snapshot en `admin_audit_logs`.
- **RNG en servidor**: `randomInt` de `node:crypto` sobre la lista de números elegibles.
- **Estadísticas (`/estadisticas`)**: separación entre sorteos sin exclusión y con exclusión, vista por número y por bloques, aviso cuando `E < 5`, prueba χ² con *p-value* aproximado y exportación/compartido en PNG.

## Configuración rápida

### 1. Base de datos (Supabase)
Ejecuta el archivo [002_sessions_and_audit.sql](supabase/migrations/002_sessions_and_audit.sql) en el **SQL Editor** de tu proyecto Supabase.

### 2. Variables de entorno (`.env.local` y Vercel)
Copia `.env.example` a `.env.local` y completa:

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
NEXT_PUBLIC_SITE_URL=https://tu-app.vercel.app

SUPABASE_SERVICE_ROLE_KEY=
ADMIN_PASSWORD=
ADMIN_SESSION_SECRET=
ADMIN_ROUTE_SLUG=panel-privado-tseyor
APP_TIMEZONE=Europe/Madrid
AUTO_CLOSE_MINUTES=10
CRON_SECRET=
EMBED_ALLOWED_ORIGINS=*
```

> `ADMIN_SESSION_SECRET` debe tener al menos **16 caracteres** aleatorios.

### 3. Comandos locales

```bash
npm.cmd install
npm.cmd run dev
npm.cmd run build
node --test src/lib/__tests__/*.test.ts
```

## Incrustación opcional (iframe)

Tanto la vista pública como las estadísticas admiten el parámetro `?embed=1` para mostrarse compactas dentro de un iframe en otra web o app:

```html
<!-- Bombo en directo -->
<iframe
  src="https://tu-app.vercel.app/?embed=1"
  style="width:100%;height:680px;border:0;border-radius:16px;"
  allow="web-share"
  loading="lazy"
  title="Sorteos en Directo TSEYOR"
></iframe>

<!-- Estadísticas y auditoría χ² -->
<iframe
  src="https://tu-app.vercel.app/estadisticas?embed=1"
  style="width:100%;height:640px;border:0;border-radius:16px;"
  allow="web-share"
  loading="lazy"
  title="Estadísticas de Sorteos TSEYOR"
></iframe>
```

Para restringir qué dominios pueden incrustar la app en iframe, define `EMBED_ALLOWED_ORIGINS` (por ejemplo: `https://tu-web.org 'self'`). El panel privado de moderación mantiene siempre `X-Frame-Options: DENY`.

## Licencia

MIT — ver [LICENSE](LICENSE).
