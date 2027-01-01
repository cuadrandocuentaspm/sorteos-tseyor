import { NextResponse } from 'next/server';
import { logAuditEvent } from '@/lib/audit';
import { getAdminSessionFromRequest } from '@/lib/auth';
import { recordMetric } from '@/lib/metrics';
import { broadcastDrawEvent, getSupabaseAdmin } from '@/lib/supabase-admin';
import { deleteDrawSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Supabase no está configurado.' }, { status: 503 });
  }

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'ID de sorteo inválido.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
  }

  const parsed = deleteDrawSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Nombre obligatorio para eliminar.' },
      { status: 400 }
    );
  }

  const { actorName, reason } = parsed.data;
  const { data: snapshot } = await admin
    .from('draws')
    .select('*')
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle();

  if (!snapshot) {
    return NextResponse.json({ error: 'Sorteo no encontrado o ya eliminado.' }, { status: 404 });
  }

  if (snapshot.status === 'running') {
    return NextResponse.json(
      { error: 'No puedes eliminar un sorteo en directo. Primero debes pararlo.' },
      { status: 409 }
    );
  }

  const nowIso = new Date().toISOString();
  // Strictly soft-delete: never physical DELETE.
  const { data: deleted, error } = await admin
    .from('draws')
    .update({
      deleted_at: nowIso,
      deleted_by: actorName,
      delete_reason: reason || null,
      version: (snapshot.version ?? 1) + 1,
    })
    .eq('id', id)
    .is('deleted_at', null)
    .select('*')
    .maybeSingle();

  if (error || !deleted) {
    return NextResponse.json(
      { error: 'No se pudo marcar el sorteo como eliminado.' },
      { status: 500 }
    );
  }

  await logAuditEvent({
    eventType: 'draw_deleted',
    actorName,
    drawId: id,
    details: {
      reason: reason || null,
      deletedAt: nowIso,
      snapshot,
    },
  });

  recordMetric('sorteo.draw_deleted', 1, { outcome: 'success' });

  await broadcastDrawEvent({
    type: 'draw_deleted',
    drawId: id,
    ts: Date.now(),
  });

  return NextResponse.json({ draw: deleted }, { headers: { 'Cache-Control': 'no-store' } });
}
