import { NextResponse } from 'next/server';
import { getAdminSessionFromRequest } from '@/lib/auth';
import { runAutoCloseCheck } from '@/lib/auto-close';
import { getSupabaseAdmin } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    return NextResponse.json({ lease: null, serverTimeMs: Date.now() });
  }

  await runAutoCloseCheck();

  const { data: currentLease } = await admin
    .from('moderator_leases')
    .select('*')
    .eq('id', 1)
    .maybeSingle();

  if (currentLease && currentLease.holder_session_id === session.sessionId) {
    const now = new Date();
    const expires = new Date(now.getTime() + 2 * 60 * 1000);
    await admin
      .from('moderator_leases')
      .update({
        expires_at: expires.toISOString(),
        updated_at: now.toISOString(),
      })
      .eq('id', 1);
  }

  const { data: updatedLease } = await admin
    .from('moderator_leases')
    .select('*')
    .eq('id', 1)
    .maybeSingle();

  return NextResponse.json(
    {
      lease: updatedLease ?? null,
      serverTimeMs: Date.now(),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
