import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ADMIN_COOKIE_NAME,
  createSessionToken,
  getAdminSessionFromRequest,
  verifyAdminPassword,
  verifySessionToken,
} from '../auth.ts';
import { isValidIanaTimezone } from '../time.ts';
import { sanitizePublicDraw, type DrawRow } from '../types.ts';
import {
  deleteDrawSchema,
  drawParamsSchema,
  loginSchema,
  stopDrawSchema,
} from '../validation.ts';

const TEST_SECRET = 'adversarial-secret-key-0123456789abcdef';

function makeFullDrawRow(overrides: Partial<DrawRow> = {}): DrawRow {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Sorteo Oficial',
    draw_year: 2027,
    min_num: 1,
    max_num: 40,
    pool_size: 40,
    excluded_numbers: [],
    no_repeat_enabled: false,
    no_repeat_window: 3,
    spin_mode: 'manual',
    baffles_enabled: true,
    winner_num: 17,
    rng_method: 'node:crypto.randomInt',
    status: 'completed',
    animation_start_ms: 1700000000000,
    animation_duration_ms: 5500,
    started_by: 'Moderadora Secreta',
    started_at: '2027-01-01T10:00:00Z',
    completed_at: '2027-01-01T10:01:00Z',
    stopped_by: 'Otro Moderador',
    stopped_at: null,
    closed_by: 'Cerrador Interno',
    closed_at: '2027-01-01T10:05:00Z',
    close_reason: 'manual',
    deleted_at: null,
    deleted_by: 'Admin Interno',
    delete_reason: 'Motivo confidencial',
    version: 3,
    created_at: '2027-01-01T09:59:00Z',
    updated_at: '2027-01-01T10:05:00Z',
    ...overrides,
  };
}

describe('Adversarial Security & Input Fuzzing', () => {
  it('rejects session token passed in query string instead of HttpOnly cookie', () => {
    process.env.ADMIN_SESSION_SECRET = TEST_SECRET;
    const { token } = createSessionToken('Ana', TEST_SECRET);
    const req = new Request(`https://example.com/api/admin/draws?token=${encodeURIComponent(token)}`);
    assert.equal(getAdminSessionFromRequest(req), null);

    const cookieReq = new Request('https://example.com/api/admin/draws', {
      headers: { cookie: `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}` },
    });
    const session = getAdminSessionFromRequest(cookieReq);
    assert.ok(session);
    assert.equal(session.actorName, 'Ana');
  });

  it('rejects tampered, truncated, extra-dot, or wrong-secret HMAC tokens', () => {
    const { token } = createSessionToken('Carlos', TEST_SECRET);
    const [payload, sig] = token.split('.');
    assert.equal(verifySessionToken(`${payload}.${sig.slice(0, -1)}`, TEST_SECRET), null);
    assert.equal(verifySessionToken(`${payload}.${sig}.extra`, TEST_SECRET), null);
    assert.equal(verifySessionToken(`${payload}.${sig}`, 'different-secret-0123456789abcdef'), null);
    assert.equal(verifySessionToken(`..${sig}`, TEST_SECRET), null);
    assert.equal(verifyAdminPassword('Tseyor-123 ', 'Tseyor-123'), false);
    assert.equal(verifyAdminPassword('', ''), false);
  });

  it('blocks malicious, inverted, oversized, and out-of-bounds draw parameters', () => {
    assert.equal(drawParamsSchema.safeParse({ minNum: -5, maxNum: 40 }).success, false);
    assert.equal(drawParamsSchema.safeParse({ minNum: 40, maxNum: 40 }).success, false);
    assert.equal(drawParamsSchema.safeParse({ minNum: 50, maxNum: 10 }).success, false);
    assert.equal(drawParamsSchema.safeParse({ minNum: 1, maxNum: 500 }).success, false);
    assert.equal(drawParamsSchema.safeParse({ minNum: 1.5, maxNum: 40 }).success, false);
    assert.equal(
      drawParamsSchema.safeParse({ minNum: 1, maxNum: 40, title: 'x'.repeat(121) }).success,
      false
    );
    assert.equal(drawParamsSchema.safeParse({ minNum: 1, maxNum: 40, spinMode: 'hacked' }).success, false);
  });

  it('enforces actor name length and UUID validity on stop/delete/login', () => {
    const validUuid = '11111111-1111-4111-8111-111111111111';
    assert.equal(stopDrawSchema.safeParse({ drawId: 'not-a-uuid', actorName: 'Ana' }).success, false);
    assert.equal(stopDrawSchema.safeParse({ drawId: validUuid, actorName: 'A' }).success, false);
    assert.equal(
      stopDrawSchema.safeParse({ drawId: validUuid, actorName: 'A'.repeat(61) }).success,
      false
    );
    assert.equal(deleteDrawSchema.safeParse({ actorName: '   ' }).success, false);
    assert.equal(loginSchema.safeParse({ password: '', actorName: 'Ana' }).success, false);
    assert.equal(stopDrawSchema.safeParse({ drawId: validUuid, actorName: 'Ana' }).success, true);
  });

  it('strictly strips moderator PII and unextracted/stopped winner_num in public draws', () => {
    const completed = sanitizePublicDraw(makeFullDrawRow());
    assert.equal('started_by' in completed, false);
    assert.equal('stopped_by' in completed, false);
    assert.equal('closed_by' in completed, false);
    assert.equal('deleted_by' in completed, false);
    assert.equal('delete_reason' in completed, false);
    assert.equal('close_reason' in completed, false);
    assert.equal(completed.winner_num, 17);

    // Manual draw still spinning before extraction: MUST hide winner_num
    const manualRunning = sanitizePublicDraw(
      makeFullDrawRow({ status: 'running', animation_start_ms: null, winner_num: 17 })
    );
    assert.equal(manualRunning.winner_num, null);

    // Stopped draw: MUST hide winner_num
    const stopped = sanitizePublicDraw(makeFullDrawRow({ status: 'stopped', winner_num: 17 }));
    assert.equal(stopped.winner_num, null);
  });

  it('validates IANA timezones and rejects SQLi/XSS payloads', () => {
    assert.equal(isValidIanaTimezone('Europe/Madrid'), true);
    assert.equal(isValidIanaTimezone('America/Argentina/Buenos_Aires'), true);
    assert.equal(isValidIanaTimezone('America/Mexico_City'), true);
    assert.equal(isValidIanaTimezone('UTC'), true);
    assert.equal(isValidIanaTimezone("Europe/Madrid'; DROP TABLE draws;--"), false);
    assert.equal(isValidIanaTimezone('<script>alert(1)</script>'), false);
    assert.equal(isValidIanaTimezone('Mars/Olympus_Mons'), false);
    assert.equal(isValidIanaTimezone(''), false);
  });
});
