import { NextResponse } from 'next/server';
import { getAdminSessionFromRequest } from '@/lib/auth';
import { runAutoCloseCheck } from '@/lib/auto-close';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }

  const result = await runAutoCloseCheck();
  return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
}
