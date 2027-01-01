import { NextResponse } from 'next/server';
import { runAutoCloseCheck } from '@/lib/auto-close';
import { isSupabaseAdminConfigured } from '@/lib/env';
import { getSupabaseAdmin } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const configured = isSupabaseAdminConfigured();
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get('authorization');
  const isCronAuthorized = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

  if (!configured) {
    return NextResponse.json(
      {
        ok: true,
        configured: false,
        message: 'Supabase aún no está configurado en variables de entorno.',
        ts: Date.now(),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    return NextResponse.json({ ok: false, configured: false }, { status: 500 });
  }

  try {
    const { error } = await admin.from('moderator_leases').select('id').limit(1);
    if (error) {
      return NextResponse.json(
        { ok: false, configured: true, dbError: error.message },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    let autoClose = { closedCount: 0, closedIds: [] as string[] };
    if (isCronAuthorized) {
      autoClose = await runAutoCloseCheck();
    }

    return NextResponse.json(
      {
        ok: true,
        configured: true,
        autoClose,
        ts: Date.now(),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error de conexión' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
