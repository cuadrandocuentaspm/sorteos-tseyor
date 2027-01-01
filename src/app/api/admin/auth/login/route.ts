import { NextResponse } from 'next/server';
import { logAuditEvent } from '@/lib/audit';
import {
  buildAdminCookieOptions,
  createSessionToken,
  verifyAdminPassword,
} from '@/lib/auth';
import { isAdminAuthConfigured } from '@/lib/env';
import { loginSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!isAdminAuthConfigured()) {
    return NextResponse.json(
      {
        error:
          'Falta configurar ADMIN_PASSWORD o ADMIN_SESSION_SECRET (mínimo 16 caracteres) en el servidor.',
      },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Datos inválidos.' },
      { status: 400 }
    );
  }

  const { password, actorName } = parsed.data;
  if (!verifyAdminPassword(password)) {
    await logAuditEvent({
      eventType: 'admin_login_failed',
      actorName,
      details: { reason: 'invalid_password' },
    });
    return NextResponse.json(
      { error: 'Clave de moderación incorrecta.' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { token, session } = createSessionToken(actorName);
  await logAuditEvent({
    eventType: 'admin_login',
    actorName: session.actorName,
    details: { sessionId: session.sessionId },
  });

  const response = NextResponse.json(
    {
      ok: true,
      session: {
        actorName: session.actorName,
        sessionId: session.sessionId,
        expiresAt: session.expiresAt,
      },
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
  response.cookies.set(buildAdminCookieOptions().name, token, buildAdminCookieOptions());
  return response;
}
