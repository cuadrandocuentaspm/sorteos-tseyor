import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { AdminSession } from './types';

export const ADMIN_COOKIE_NAME = 'tseyor_admin_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 horas

function sha256Buffer(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

export function verifySecretEqual(candidate: string, expected: string): boolean {
  if (!candidate || !expected) return false;
  const a = sha256Buffer(candidate);
  const b = sha256Buffer(expected);
  return timingSafeEqual(a, b);
}

export function verifyAdminPassword(candidate: string, expectedPassword?: string): boolean {
  const expected = expectedPassword ?? process.env.ADMIN_PASSWORD ?? '';
  if (!expected) return false;
  return verifySecretEqual(candidate, expected);
}

function getSigningSecret(explicitSecret?: string): string {
  const secret = explicitSecret ?? process.env.ADMIN_SESSION_SECRET ?? '';
  if (!secret || secret.length < 16) {
    throw new Error('ADMIN_SESSION_SECRET no está configurado o es demasiado corto (mín. 16 caracteres).');
  }
  return secret;
}

function signPayload(payloadB64: string, secret: string): string {
  return createHmac('sha256', secret).update(payloadB64, 'utf8').digest('base64url');
}

export function createSessionToken(
  actorName: string,
  explicitSecret?: string
): { token: string; session: AdminSession } {
  const secret = getSigningSecret(explicitSecret);
  const nowSec = Math.floor(Date.now() / 1000);
  const session: AdminSession = {
    sessionId: randomUUID(),
    actorName: actorName.trim(),
    issuedAt: nowSec,
    expiresAt: nowSec + SESSION_TTL_SECONDS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
  const signature = signPayload(payloadB64, secret);
  return {
    token: `${payloadB64}.${signature}`,
    session,
  };
}

export function verifySessionToken(
  token: string | undefined | null,
  explicitSecret?: string
): AdminSession | null {
  if (!token || typeof token !== 'string') return null;
  const secret = explicitSecret ?? process.env.ADMIN_SESSION_SECRET ?? '';
  if (!secret || secret.length < 16) return null;

  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1) return null;
  const payloadB64 = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  if (providedSig.includes('.')) return null;

  const expectedSig = signPayload(payloadB64, secret);
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as AdminSession;
    if (
      !parsed ||
      typeof parsed.sessionId !== 'string' ||
      typeof parsed.actorName !== 'string' ||
      typeof parsed.expiresAt !== 'number'
    ) {
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (parsed.expiresAt <= nowSec) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function readCookieFromHeader(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return null;
}

export function getAdminSessionFromRequest(req: Request): AdminSession | null {
  // Strictly reads from HttpOnly cookie; NEVER accepts query string tokens.
  const token = readCookieFromHeader(req.headers.get('cookie'), ADMIN_COOKIE_NAME);
  return verifySessionToken(token);
}

export function buildAdminCookieOptions(maxAge = SESSION_TTL_SECONDS) {
  return {
    name: ADMIN_COOKIE_NAME,
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  };
}
