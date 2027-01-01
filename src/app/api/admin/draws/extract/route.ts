import { NextResponse } from 'next/server';
import { logAuditEvent } from '@/lib/audit';
import { getAdminSessionFromRequest } from '@/lib/auth';
import { broadcastDrawEvent, getSupabaseAdmin } from '@/lib/supabase-admin';
import { drawIdSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

const MANUAL_EXTRACT_DURATION_MS = 7200;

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

  const parsed = drawIdSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'ID de sorteo inválido.' }, { status: 400 });
  }

  const { data: current } = await admin
    .from('draws')
    .select('id, status, version, animation_start_ms, winner_num')
    .eq('id', parsed.data.drawId)
    .is('deleted_at', null)
    .maybeSingle();

  if (!current || current.status !== 'running') {
    return NextResponse.json(
      { error: 'El sorteo no está en ejecución.' },
      { status: 409 }
    );
  }

  if (current.animation_start_ms !== null) {
    return NextResponse.json({ ok: true, alreadyExtracting: true, draw: current });
  }

  const nowMs = Date.now();
  const { data: updated, error } = await admin
    .from('draws')
    .update({
      animation_start_ms: nowMs,
      animation_duration_ms: MANUAL_EXTRACT_DURATION_MS,
      version: (current.version ?? 1) + 1,
    })
    .eq('id', current.id)
    .eq('status', 'running')
    .is('animation_start_ms', null)
    .is('deleted_at', null)
    .select('*')
    .maybeSingle();

  if (error || !updated) {
    return NextResponse.json(
      { error: 'No se pudo iniciar la extracción de la bola.' },
      { status: 409 }
    );
  }

  await logAuditEvent({
    eventType: 'draw_extracting',
    actorName: session.actorName,
    drawId: updated.id,
    details: { animationStartMs: nowMs, durationMs: MANUAL_EXTRACT_DURATION_MS },
  });

  await broadcastDrawEvent({
    type: 'draw_extracting',
    drawId: updated.id,
    status: 'running',
    version: updated.version,
    animationStartMs: nowMs,
    animationDurationMs: MANUAL_EXTRACT_DURATION_MS,
    winnerNum: updated.winner_num,
    ts: nowMs,
  });

  return NextResponse.json(
    { draw: updated, serverTimeMs: nowMs },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
