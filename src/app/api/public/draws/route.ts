import { NextResponse } from 'next/server';
import { runAutoCloseCheck } from '@/lib/auto-close';
import { extractUniqueYears } from '@/lib/draws-service';
import { isSupabaseAdminConfigured } from '@/lib/env';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { getYearInTimezone } from '@/lib/time';
import { sanitizePublicDraw, type DrawRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const currentYear = getYearInTimezone();
  const { searchParams } = new URL(request.url);
  const yearParam = searchParams.get('year');
  const parsedYear = yearParam && /^\d{4}$/.test(yearParam) ? Number(yearParam) : currentYear;

  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json(
      {
        configured: false,
        activeDraw: null,
        draws: [],
        availableYears: [currentYear],
        selectedYear: parsedYear,
        serverTimeMs: Date.now(),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const admin = getSupabaseAdmin()!;
  await runAutoCloseCheck();

  const [activeRes, yearsRes, historyRes] = await Promise.all([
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
      .select('draw_year')
      .in('status', ['completed', 'closed'])
      .is('deleted_at', null)
      .not('winner_num', 'is', null),
    admin
      .from('draws')
      .select('*')
      .in('status', ['completed', 'closed'])
      .is('deleted_at', null)
      .not('winner_num', 'is', null)
      .eq('draw_year', parsedYear)
      .order('created_at', { ascending: false })
      .limit(120),
  ]);

  if (historyRes.error) {
    return NextResponse.json(
      { error: 'No se pudo cargar el historial de sorteos.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const availableYears = extractUniqueYears(
    (yearsRes.data ?? []).map((r: { draw_year: number }) => r.draw_year),
    currentYear
  );

  const activeDraw = activeRes.data ? sanitizePublicDraw(activeRes.data as DrawRow) : null;
  const draws = ((historyRes.data ?? []) as DrawRow[]).map(sanitizePublicDraw);

  return NextResponse.json(
    {
      configured: true,
      activeDraw,
      draws,
      availableYears,
      selectedYear: parsedYear,
      serverTimeMs: Date.now(),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
