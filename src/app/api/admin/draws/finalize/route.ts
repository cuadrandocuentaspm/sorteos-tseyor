import { NextResponse } from 'next/server';
import { logAuditEvent } from '@/lib/audit';
import { getAdminSessionFromRequest } from '@/lib/auth';
import { recordMetric } from '@/lib/metrics';
import { broadcastDrawEvent, getSupabaseAdmin } from '@/lib/supabase-admin';
import { drawIdSchema } from '@/lib/validation';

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

  const parsed = drawIdSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'ID de sorteo inválido.' }, { status: 400 });
  }

  const { data: current } = await admin
    .from('draws')
    .select('id, status, version, animation_start_ms, animation_duration_ms, winner_num')
    .eq('id', parsed.data.drawId)
    .is('deleted_at', null)
    .maybeSingle();

  if (!current) {
    return NextResponse.json({ error: 'Sorteo no encontrado.' }, { status: 404 });
  }

  if (current.status === 'completed' || current.status === 'closed') {
    return NextResponse.json({ ok: true, alreadyCompleted: true, draw: current });
  }

  if (current.status !== 'running') {
    return NextResponse.json(
      { error: 'El sorteo ya fue detenido o no está en curso.' },
      { status: 409 }
    );
  }

  if (current.animation_start_ms === null) {
    return NextResponse.json(
      { error: 'Primero debe extraerse la bola antes de finalizar.' },
      { status: 409 }
    );
  }

  const elapsedMs = Date.now() - Number(current.animation_start_ms);
  const minRequired = Math.max(0, (current.animation_duration_ms ?? 5500) - 900);
  if (elapsedMs < minRequired) {
    return NextResponse.json(
      { error: 'La animación todavía está en curso.', remainingMs: minRequired - elapsedMs },
      { status: 409 }
    );
  }

  const nowIso = new Date().toISOString();
  // Atomic guard: WHERE id = $1 AND status = 'running' prevents overwriting a stopped draw
  const { data: updated, error } = await admin
    .from('draws')
    .update({
      status: 'completed',
      completed_at: nowIso,
      version: (current.version ?? 1) + 1,
    })
    .eq('id', current.id)
    .eq('status', 'running')
    .is('deleted_at', null)
    .select('*')
    .maybeSingle();

  if (error || !updated) {
    return NextResponse.json(
      { error: 'No se pudo finalizar: el sorteo cambió de estado.' },
      { status: 409 }
    );
  }

  await logAuditEvent({
    eventType: 'draw_finalized',
    actorName: session.actorName,
    drawId: updated.id,
    details: {
      winnerNum: updated.winner_num,
      completedAt: nowIso,
    },
  });

  recordMetric('sorteo.draw_finalized', 1, { outcome: 'success' });

  await broadcastDrawEvent({
    type: 'draw_completed',
    drawId: updated.id,
    status: 'completed',
    version: updated.version,
    winnerNum: updated.winner_num,
    ts: Date.now(),
  });

  return NextResponse.json({ draw: updated }, { headers: { 'Cache-Control': 'no-store' } });
}
