import { getAppTimezone } from './env';

export function getYearInTimezone(date: Date = new Date(), tz?: string): number {
  const timeZone = tz || getAppTimezone();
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

export function formatDateTimeEs(iso: string | null | undefined, tz?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const timeZone = tz || getAppTimezone();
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

export function formatShortDateEs(iso: string | null | undefined, tz?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const timeZone = tz || getAppTimezone();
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
