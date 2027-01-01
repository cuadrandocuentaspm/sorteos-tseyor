import { NextResponse } from 'next/server';
import { logAuditEvent } from '@/lib/audit';
import { getAdminSessionFromRequest } from '@/lib/auth';
import { recordMetric } from '@/lib/metrics';
import { broadcastDrawEvent, getSupabaseAdmin } from '@/lib/supabase-admin';
import { closeDrawSchema } from '@/lib/validation';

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

  const parsed = closeDrawSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Nombre obligatorio para cerrar.' },
      { status: 400 }
    );
  }

  const { drawId, actorName } = parsed.data;
  const { data: current } = await admin
    .from('draws')
    .select('id, status, version, winner_num')
    .eq('id', drawId)
    .is('deleted_at', null)
    .maybeSingle();

  if (!current || (current.status !== 'completed' && current.status !== 'stopped')) {
    return NextResponse.json(
      { error: 'Solo se pueden cerrar sorteos finalizados o detenidos.' },
      { status: 409 }
    );
  }

  const closeReason = current.status === 'stopped' ? 'stopped' : 'manual';
  const nowIso = new Date().toISOString();

  const { data: closed, error } = await admin
    .from('draws')
    .update({
      status: 'closed',
      closed_by: actorName,
      closed_at: nowIso,
      close_reason: closeReason,
      version: (current.version ?? 1) + 1,
    })
    .eq('id', drawId)
    .in('status', ['completed', 'stopped'])
    .is('deleted_at', null)
    .select('*')
    .maybeSingle();

  if (error || !closed) {
    return NextResponse.json(
      { error: 'No se pudo cerrar el sorteo.' },
      { status: 409 }
    );
  }

  await admin
    .from('moderator_leases')
    .update({
      holder_name: null,
      holder_session_id: null,
      draw_id: null,
      expires_at: null,
      updated_at: nowIso,
    })
    .eq('id', 1)
    .eq('draw_id', drawId);

  await logAuditEvent({
    eventType: 'draw_closed_manual',
    actorName,
    drawId,
    details: {
      previousStatus: current.status,
      closeReason,
      winnerNum: current.winner_num,
      closedAt: nowIso,
    },
  });

  recordMetric('sorteo.draw_closed', 1, { reason: closeReason });

  await broadcastDrawEvent({
    type: 'draw_closed',
    drawId,
    status: 'closed',
    version: closed.version,
    winnerNum: closed.winner_num,
    ts: Date.now(),
  });

  return NextResponse.json({ draw: closed }, { headers: { 'Cache-Control': 'no-store' } });
}
