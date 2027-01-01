import { NextResponse } from 'next/server';
import { logAuditEvent } from '@/lib/audit';
import { getAdminSessionFromRequest } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { getYearInTimezone } from '@/lib/time';
import type { DrawRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return '';
  const raw = Array.isArray(value) ? value.join('|') : String(value);
  if (/[",\n\r;]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export async function GET(request: Request) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Supabase no está configurado.' }, { status: 503 });
  }

  const { searchParams } = new URL(request.url);
  const yearParam = searchParams.get('year') ?? String(getYearInTimezone());
  const format = searchParams.get('format') === 'csv' ? 'csv' : 'json';
  const isAll = yearParam === 'all';
  const parsedYear = !isAll && /^\d{4}$/.test(yearParam) ? Number(yearParam) : getYearInTimezone();

  let drawsQuery = admin
    .from('draws')
    .select('*')
    .order('created_at', { ascending: false });
  let auditQuery = admin
    .from('admin_audit_logs')
    .select('*')
    .order('created_at', { ascending: false });

  if (!isAll) {
    drawsQuery = drawsQuery.eq('draw_year', parsedYear);
    auditQuery = auditQuery.eq('event_year', parsedYear);
  }

  const [drawsRes, auditRes] = await Promise.all([drawsQuery, auditQuery]);
  if (drawsRes.error) {
    return NextResponse.json({ error: 'Error al exportar los sorteos.' }, { status: 500 });
  }

  const draws = (drawsRes.data ?? []) as DrawRow[];
  const auditLogs = auditRes.data ?? [];
  const label = isAll ? 'todos' : String(parsedYear);

  await logAuditEvent({
    eventType: 'export_downloaded',
    actorName: session.actorName,
    details: { year: label, format, drawCount: draws.length },
  });

  if (format === 'json') {
    const payload = {
      exportedAt: new Date().toISOString(),
      year: label,
      exportedBy: session.actorName,
      draws,
      auditLogs,
    };
    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="sorteos-tseyor-${label}.json"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  const headers = [
    'id',
    'draw_year',
    'title',
    'status',
    'min_num',
    'max_num',
    'pool_size',
    'excluded_numbers',
    'no_repeat_enabled',
    'no_repeat_window',
    'spin_mode',
    'baffles_enabled',
    'winner_num',
    'started_by',
    'started_at',
    'completed_at',
    'stopped_by',
    'stopped_at',
    'closed_by',
    'closed_at',
    'close_reason',
    'deleted_at',
    'deleted_by',
    'delete_reason',
    'created_at',
  ];

  const rows = draws.map((d) =>
    headers.map((key) => csvEscape((d as unknown as Record<string, unknown>)[key])).join(',')
  );

  // Prefix UTF-8 BOM for Excel compatibility
  const csvContent = `\uFEFF${headers.join(',')}\n${rows.join('\n')}`;

  return new NextResponse(csvContent, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="sorteos-tseyor-${label}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
