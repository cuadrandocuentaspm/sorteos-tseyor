import { NextResponse } from 'next/server';
import { logAuditEvent } from '@/lib/audit';
import { getAdminSessionFromRequest } from '@/lib/auth';
import { computeExcludedNumbers } from '@/lib/draws-service';
import { buildEligiblePool } from '@/lib/rng';
import { broadcastDrawEvent, getSupabaseAdmin } from '@/lib/supabase-admin';
import { getAppTimezone } from '@/lib/env';
import { getYearInTimezone, isValidIanaTimezone } from '@/lib/time';
import { drawParamsSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Supabase no está configurado.' }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
  }

  const parsed = drawParamsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Parámetros inválidos.' },
      { status: 400 }
    );
  }

  const {
    title,
    minNum,
    maxNum,
    noRepeatEnabled,
    noRepeatWindow,
    spinMode,
    bafflesEnabled,
    clientTimezone,
  } = parsed.data;
  const effectiveTimezone = isValidIanaTimezone(clientTimezone)
    ? clientTimezone
    : getAppTimezone();

  const excludedNumbers = await computeExcludedNumbers(
    admin,
    minNum,
    maxNum,
    noRepeatEnabled,
    noRepeatWindow
  );

  let eligible: number[];
  try {
    eligible = buildEligiblePool(minNum, maxNum, excludedNumbers);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Rango inválido.' },
      { status: 400 }
    );
  }

  if (eligible.length === 0) {
    return NextResponse.json(
      { error: 'No quedan números elegibles tras aplicar las exclusiones.' },
      { status: 400 }
    );
  }

  const { data: created, error } = await admin
    .from('draws')
    .insert({
      title: title || null,
      draw_year: getYearInTimezone(new Date(), effectiveTimezone),
      min_num: minNum,
      max_num: maxNum,
      pool_size: eligible.length,
      excluded_numbers: excludedNumbers,
      no_repeat_enabled: noRepeatEnabled,
      no_repeat_window: noRepeatWindow,
      spin_mode: spinMode,
      baffles_enabled: bafflesEnabled,
      status: 'draft',
      version: 1,
    })
    .select('*')
    .single();

  if (error || !created) {
    return NextResponse.json(
      { error: error?.message ?? 'No se pudo crear el sorteo.' },
      { status: 500 }
    );
  }

  await logAuditEvent({
    eventType: 'draw_created',
    actorName: session.actorName,
    drawId: created.id,
    details: {
      title: created.title,
      minNum,
      maxNum,
      poolSize: eligible.length,
      excludedNumbers,
      noRepeatEnabled,
      noRepeatWindow,
      spinMode,
      bafflesEnabled,
      clientTimezone: effectiveTimezone,
    },
  });

  await broadcastDrawEvent(
    {
      type: 'draw_created',
      drawId: created.id,
      status: 'draft',
      version: created.version,
      ts: Date.now(),
    },
    false
  );

  return NextResponse.json({ draw: created }, { status: 201 });
}
