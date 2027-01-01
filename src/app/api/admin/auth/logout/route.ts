import { NextResponse } from 'next/server';
import { logAuditEvent } from '@/lib/audit';
import { buildAdminCookieOptions, getAdminSessionFromRequest } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const session = getAdminSessionFromRequest(request);
  if (session) {
    await logAuditEvent({
      eventType: 'admin_logout',
      actorName: session.actorName,
      details: { sessionId: session.sessionId },
    });
  }

  const response = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  const opts = buildAdminCookieOptions(0);
  response.cookies.set(opts.name, '', opts);
  return response;
}
