import { NextResponse } from 'next/server';
import { extractUniqueYears } from '@/lib/draws-service';
import { isSupabaseAdminConfigured } from '@/lib/env';
import { buildStatisticsReport, type StatDrawInput } from '@/lib/stats';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { getYearInTimezone } from '@/lib/time';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const currentYear = getYearInTimezone();
  const { searchParams } = new URL(request.url);
  const yearParam = searchParams.get('year') ?? String(currentYear);
  const isAllYears = yearParam === 'all';
  const parsedYear = !isAllYears && /^\d{4}$/.test(yearParam) ? Number(yearParam) : currentYear;

  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json(
      {
        configured: false,
        selectedYear: isAllYears ? 'all' : String(parsedYear),
        availableYears: [currentYear],
        report: buildStatisticsReport([]),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const admin = getSupabaseAdmin()!;

  const yearsRes = await admin
    .from('draws')
    .select('draw_year')
    .in('status', ['completed', 'closed'])
    .is('deleted_at', null)
    .not('winner_num', 'is', null);

  let query = admin
    .from('draws')
    .select('id, draw_year, min_num, max_num, winner_num, excluded_numbers, created_at')
    .in('status', ['completed', 'closed'])
    .is('deleted_at', null)
    .not('winner_num', 'is', null)
    .order('created_at', { ascending: false });

  if (!isAllYears) {
    query = query.eq('draw_year', parsedYear);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json(
      { error: 'No se pudieron calcular las estadísticas.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const availableYears = extractUniqueYears(
    (yearsRes.data ?? []).map((r: { draw_year: number }) => r.draw_year),
    currentYear
  );

  const report = buildStatisticsReport((data ?? []) as StatDrawInput[]);

  return NextResponse.json(
    {
      configured: true,
      selectedYear: isAllYears ? 'all' : String(parsedYear),
      availableYears,
      report,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
