export function getAppTimezone(): string {
  const tz = process.env.APP_TIMEZONE?.trim();
  return tz && tz.length > 0 ? tz : 'Europe/Madrid';
}

export function getAutoCloseMinutes(): number {
  const raw = Number(process.env.AUTO_CLOSE_MINUTES ?? '10');
  if (!Number.isFinite(raw) || raw < 1) return 10;
  return Math.min(Math.floor(raw), 1440);
}

export function getAdminRouteSlug(): string {
  const raw = process.env.ADMIN_ROUTE_SLUG?.trim() ?? '';
  return raw.replace(/^\/+|\/+$/g, '');
}

export function getSiteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (raw && raw.startsWith('http')) {
    return raw.replace(/\/+$/, '');
  }
  const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (vercelUrl) {
    return `https://${vercelUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  }
  return 'http://localhost:3000';
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  );
}

export function isSupabaseAdminConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

export function isAdminAuthConfigured(): boolean {
  return Boolean(
    process.env.ADMIN_PASSWORD?.trim() &&
      process.env.ADMIN_SESSION_SECRET?.trim() &&
      process.env.ADMIN_SESSION_SECRET.trim().length >= 16
  );
}

export function getEmbedAllowedOrigins(): string {
  const raw = process.env.EMBED_ALLOWED_ORIGINS?.trim();
  return raw && raw.length > 0 ? raw : '*';
}
