import { NextResponse } from 'next/server';
import { logAuditEvent } from '@/lib/audit';
import { getAdminSessionFromRequest } from '@/lib/auth';
import { recordMetric } from '@/lib/metrics';
import { broadcastDrawEvent, getSupabaseAdmin } from '@/lib/supabase-admin';
import { stopDrawSchema } from '@/lib/validation';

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

  const parsed = stopDrawSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Nombre obligatorio para parar el sorteo.' },
      { status: 400 }
    );
  }

  const { drawId, actorName, reason } = parsed.data;
  const { data: current } = await admin
    .from('draws')
    .select('id, status, version, started_by, title')
    .eq('id', drawId)
    .is('deleted_at', null)
    .maybeSingle();

  if (!current || current.status !== 'running') {
    return NextResponse.json(
      { error: 'El sorteo ya no está en ejecución.' },
      { status: 409 }
    );
  }

  const nowIso = new Date().toISOString();
  // Atomic stop: clears winner_num so stopped draws never count as valid winners
  const { data: stopped, error } = await admin
    .from('draws')
    .update({
      status: 'stopped',
      winner_num: null,
      stopped_by: actorName,
      stopped_at: nowIso,
      close_reason: 'stopped',
      version: (current.version ?? 1) + 1,
    })
    .eq('id', drawId)
    .eq('status', 'running')
    .is('deleted_at', null)
    .select('*')
    .maybeSingle();

  if (error || !stopped) {
    return NextResponse.json(
      { error: 'No se pudo parar el sorteo: cambió de estado simultáneamente.' },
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
    eventType: 'draw_stopped',
    actorName,
    drawId,
    details: {
      startedBy: current.started_by,
      reason: reason || null,
      stoppedAt: nowIso,
      title: current.title,
    },
  });

  recordMetric('sorteo.draw_stopped', 1, { outcome: 'success' });

  await broadcastDrawEvent({
    type: 'draw_stopped',
    drawId,
    status: 'stopped',
    version: stopped.version,
    winnerNum: null,
    ts: Date.now(),
  });

  return NextResponse.json({ draw: stopped }, { headers: { 'Cache-Control': 'no-store' } });
}
