import { NextResponse } from 'next/server';
import { getAdminSessionFromRequest } from '@/lib/auth';
import { isAdminAuthConfigured, isSupabaseAdminConfigured } from '@/lib/env';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const session = getAdminSessionFromRequest(request);
  return NextResponse.json(
    {
      authenticated: Boolean(session),
      actorName: session?.actorName ?? null,
      sessionId: session?.sessionId ?? null,
      authConfigured: isAdminAuthConfigured(),
      supabaseConfigured: isSupabaseAdminConfigured(),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
