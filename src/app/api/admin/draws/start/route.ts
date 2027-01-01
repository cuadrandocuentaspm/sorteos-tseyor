import { NextResponse } from 'next/server';
import { logAuditEvent } from '@/lib/audit';
import { getAdminSessionFromRequest } from '@/lib/auth';
import { runAutoCloseCheck } from '@/lib/auto-close';
import { computeExcludedNumbers } from '@/lib/draws-service';
import { recordMetric } from '@/lib/metrics';
import { pickEligibleWinner } from '@/lib/rng';
import { broadcastDrawEvent, getSupabaseAdmin } from '@/lib/supabase-admin';
import { getAppTimezone } from '@/lib/env';
import { getYearInTimezone, isValidIanaTimezone } from '@/lib/time';
import { startDrawSchema } from '@/lib/validation';
import type { DrawRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

const AUTO_ANIMATION_DURATION_MS = 13400;
const MANUAL_ANIMATION_DURATION_MS = 7200;

export async function POST(request: Request) {
  const startedClock = performance.now();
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

  const parsed = startDrawSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Parámetros inválidos.' },
      { status: 400 }
    );
  }

  await runAutoCloseCheck();

  // Check if another draw is already running
  const { data: existingRunning } = await admin
    .from('draws')
    .select('*')
    .eq('status', 'running')
    .is('deleted_at', null)
    .limit(1)
    .maybeSingle();

  if (existingRunning) {
    recordMetric('sorteo.draw_started', 1, { outcome: 'conflict' });
    return NextResponse.json(
      {
        error: `Sorteo en uso (iniciado por ${existingRunning.started_by || 'otro moderador'}).`,
        runningDraw: existingRunning,
      },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const input = parsed.data;
  const actorName = input.actorName;
  const effectiveTimezone = isValidIanaTimezone(input.clientTimezone)
    ? input.clientTimezone
    : getAppTimezone();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  let targetDraw: DrawRow | null = null;
  let drawErrorCode: string | undefined;
  let drawErrorMessage: string | undefined;

  if ('drawId' in input) {
    const { data: draft, error: fetchErr } = await admin
      .from('draws')
      .select('*')
      .eq('id', input.drawId)
      .is('deleted_at', null)
      .maybeSingle();

    if (fetchErr || !draft) {
      return NextResponse.json({ error: 'Sorteo no encontrado.' }, { status: 404 });
    }
    if (draft.status !== 'draft') {
      return NextResponse.json(
        { error: 'Solo se pueden iniciar sorteos en estado borrador.' },
        { status: 409 }
      );
    }

    const excludedNumbers = await computeExcludedNumbers(
      admin,
      draft.min_num,
      draft.max_num,
      draft.no_repeat_enabled,
      draft.no_repeat_window
    );

    let winnerResult;
    try {
      winnerResult = pickEligibleWinner(draft.min_num, draft.max_num, excludedNumbers);
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'No hay números elegibles.' },
        { status: 400 }
      );
    }

    const isAuto = draft.spin_mode === 'auto';
    const { data: updated, error: updateErr } = await admin
      .from('draws')
      .update({
        status: 'running',
        pool_size: winnerResult.poolSize,
        excluded_numbers: excludedNumbers,
        winner_num: winnerResult.winner,
        rng_method: 'node:crypto.randomInt',
        animation_start_ms: isAuto ? nowMs : null,
        animation_duration_ms: isAuto ? AUTO_ANIMATION_DURATION_MS : MANUAL_ANIMATION_DURATION_MS,
        started_by: actorName,
        started_at: nowIso,
        version: (draft.version ?? 1) + 1,
      })
      .eq('id', draft.id)
      .eq('status', 'draft')
      .is('deleted_at', null)
      .select('*')
      .maybeSingle();

    if (updateErr) {
      drawErrorCode = updateErr.code;
      drawErrorMessage = updateErr.message;
    } else if (!updated) {
      drawErrorCode = '23505';
      drawErrorMessage = 'No se pudo iniciar el sorteo de forma atómica.';
    } else {
      targetDraw = updated as DrawRow;
    }
  } else {
    const excludedNumbers = await computeExcludedNumbers(
      admin,
      input.minNum,
      input.maxNum,
      input.noRepeatEnabled,
      input.noRepeatWindow
    );

    let winnerResult;
    try {
      winnerResult = pickEligibleWinner(input.minNum, input.maxNum, excludedNumbers);
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'No hay números elegibles.' },
        { status: 400 }
      );
    }

    const isAuto = input.spinMode === 'auto';
    const { data: inserted, error: insertErr } = await admin
      .from('draws')
      .insert({
        title: input.title || null,
        draw_year: getYearInTimezone(new Date(nowMs), effectiveTimezone),
        min_num: input.minNum,
        max_num: input.maxNum,
        pool_size: winnerResult.poolSize,
        excluded_numbers: excludedNumbers,
        no_repeat_enabled: input.noRepeatEnabled,
        no_repeat_window: input.noRepeatWindow,
        spin_mode: input.spinMode,
        baffles_enabled: input.bafflesEnabled,
        winner_num: winnerResult.winner,
        rng_method: 'node:crypto.randomInt',
        status: 'running',
        animation_start_ms: isAuto ? nowMs : null,
        animation_duration_ms: isAuto ? AUTO_ANIMATION_DURATION_MS : MANUAL_ANIMATION_DURATION_MS,
        started_by: actorName,
        started_at: nowIso,
        version: 1,
      })
      .select('*')
      .single();

    if (insertErr) {
      drawErrorCode = insertErr.code;
      drawErrorMessage = insertErr.message;
    } else {
      targetDraw = inserted as DrawRow;
    }
  }

  // Handle race condition protected by unique partial index uq_draws_single_running
  if (drawErrorCode === '23505') {
    const { data: concurrentRunning } = await admin
      .from('draws')
      .select('*')
      .eq('status', 'running')
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle();

    recordMetric('sorteo.draw_started', 1, { outcome: 'conflict' });
    return NextResponse.json(
      {
        error: `Sorteo en uso (iniciado por ${concurrentRunning?.started_by || 'otro moderador'}).`,
        runningDraw: concurrentRunning ?? null,
      },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (!targetDraw) {
    recordMetric('sorteo.draw_started', 1, { outcome: 'error' });
    return NextResponse.json(
      { error: drawErrorMessage ?? 'No se pudo iniciar el sorteo.' },
      { status: 500 }
    );
  }

  // Acquire/update moderator lease (id = 1)
  const leaseExpires = new Date(nowMs + 2 * 60 * 1000).toISOString();
  await admin
    .from('moderator_leases')
    .upsert({
      id: 1,
      holder_name: actorName,
      holder_session_id: session.sessionId,
      draw_id: targetDraw.id,
      expires_at: leaseExpires,
      updated_at: nowIso,
    });

  await logAuditEvent({
    eventType: 'draw_started',
    actorName,
    drawId: targetDraw.id,
    details: {
      title: targetDraw.title,
      minNum: targetDraw.min_num,
      maxNum: targetDraw.max_num,
      poolSize: targetDraw.pool_size,
      excludedNumbers: targetDraw.excluded_numbers,
      noRepeatEnabled: targetDraw.no_repeat_enabled,
      noRepeatWindow: targetDraw.no_repeat_window,
      spinMode: targetDraw.spin_mode,
      bafflesEnabled: targetDraw.baffles_enabled,
      rngMethod: 'node:crypto.randomInt',
      clientTimezone: effectiveTimezone,
    },
  });

  recordMetric('sorteo.draw_started', 1, {
    spin_mode: targetDraw.spin_mode,
    outcome: 'success',
  });
  recordMetric('sorteo.api_duration_ms', performance.now() - startedClock, { route: 'start' });

  await broadcastDrawEvent({
    type: 'draw_started',
    drawId: targetDraw.id,
    status: 'running',
    version: targetDraw.version,
    animationStartMs: targetDraw.animation_start_ms ? Number(targetDraw.animation_start_ms) : null,
    animationDurationMs: targetDraw.animation_duration_ms,
    spinMode: targetDraw.spin_mode,
    bafflesEnabled: targetDraw.baffles_enabled,
    winnerNum: null,
    ts: nowMs,
  });

  return NextResponse.json(
    { draw: targetDraw, serverTimeMs: nowMs },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
