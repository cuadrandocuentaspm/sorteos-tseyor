import { NextResponse } from 'next/server';
import { getAdminSessionFromRequest } from '@/lib/auth';
import { runAutoCloseCheck } from '@/lib/auto-close';
import { extractUniqueYears } from '@/lib/draws-service';
import { getAutoCloseMinutes, isSupabaseAdminConfigured } from '@/lib/env';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { getYearInTimezone } from '@/lib/time';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }

  const currentYear = getYearInTimezone();
  const { searchParams } = new URL(request.url);
  const yearParam = searchParams.get('year');
  const parsedYear = yearParam && /^\d{4}$/.test(yearParam) ? Number(yearParam) : currentYear;

  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json(
      {
        configured: false,
        runningDraw: null,
        draws: [],
        auditLogs: [],
        lease: null,
        availableYears: [currentYear],
        selectedYear: parsedYear,
        autoCloseMinutes: getAutoCloseMinutes(),
        serverTimeMs: Date.now(),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const admin = getSupabaseAdmin()!;
  await runAutoCloseCheck();

  const [runningRes, drawsRes, yearsRes, auditRes, leaseRes] = await Promise.all([
    admin
      .from('draws')
      .select('*')
      .eq('status', 'running')
      .is('deleted_at', null)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from('draws')
      .select('*')
      .eq('draw_year', parsedYear)
      .order('created_at', { ascending: false })
      .limit(200),
    admin.from('draws').select('draw_year'),
    admin
      .from('admin_audit_logs')
      .select('*')
      .eq('event_year', parsedYear)
      .order('created_at', { ascending: false })
      .limit(200),
    admin.from('moderator_leases').select('*').eq('id', 1).maybeSingle(),
  ]);

  const availableYears = extractUniqueYears(
    (yearsRes.data ?? []).map((r: { draw_year: number }) => r.draw_year),
    currentYear
  );

  return NextResponse.json(
    {
      configured: true,
      runningDraw: runningRes.data ?? null,
      draws: drawsRes.data ?? [],
      auditLogs: auditRes.data ?? [],
      lease: leaseRes.data ?? null,
      availableYears,
      selectedYear: parsedYear,
      autoCloseMinutes: getAutoCloseMinutes(),
      serverTimeMs: Date.now(),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
