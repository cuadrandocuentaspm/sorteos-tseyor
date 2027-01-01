import { getAppTimezone } from './env.ts';

export function isValidIanaTimezone(tz: string | null | undefined): tz is string {
  if (!tz || typeof tz !== 'string' || tz.length > 64) return false;
  if (!/^[A-Za-z0-9_+\-/]+$/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function getClientTimezone(): string {
  if (typeof window !== 'undefined') {
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (isValidIanaTimezone(detected)) {
        return detected;
      }
    } catch {
      // fall through
    }
  }
  return getAppTimezone();
}

export function resolveEffectiveTimezone(tz?: string | null): string {
  if (isValidIanaTimezone(tz)) return tz;
  return getClientTimezone();
}

export function getYearInTimezone(date: Date = new Date(), tz?: string | null): number {
  const timeZone = isValidIanaTimezone(tz) ? tz : getAppTimezone();
  try {
    const formatted = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
    }).format(date);
    const parsed = Number.parseInt(formatted, 10);
    return Number.isFinite(parsed) ? parsed : date.getUTCFullYear();
  } catch {
    return date.getUTCFullYear();
  }
}

export function formatDateTimeEs(iso: string | null | undefined, tz?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const timeZone = resolveEffectiveTimezone(tz);
  try {
    return new Intl.DateTimeFormat('es-ES', {
      timeZone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function formatDateTimeWithTzEs(iso: string | null | undefined, tz?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const timeZone = resolveEffectiveTimezone(tz);
  try {
    return new Intl.DateTimeFormat('es-ES', {
      timeZone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function formatShortDateEs(iso: string | null | undefined, tz?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const timeZone = resolveEffectiveTimezone(tz);
  try {
    return new Intl.DateTimeFormat('es-ES', {
      timeZone,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}
