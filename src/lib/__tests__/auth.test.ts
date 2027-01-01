import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ADMIN_COOKIE_NAME,
  createSessionToken,
  readCookieFromHeader,
  verifyAdminPassword,
  verifySessionToken,
} from '../auth.ts';

const TEST_SECRET = '0123456789abcdef0123456789abcdef';

describe('Auth HMAC & timingSafeEqual', () => {
  it('verifies matching password and rejects wrong or empty password', () => {
    assert.equal(verifyAdminPassword('super-secret', 'super-secret'), true);
    assert.equal(verifyAdminPassword('wrong-secret', 'super-secret'), false);
    assert.equal(verifyAdminPassword('', 'super-secret'), false);
    assert.equal(verifyAdminPassword('abc', ''), false);
  });

  it('creates and verifies valid signed session token', () => {
    const { token, session } = createSessionToken('Ana Moderadora', TEST_SECRET);
    const verified = verifySessionToken(token, TEST_SECRET);
    assert.ok(verified);
    assert.equal(verified.actorName, 'Ana Moderadora');
    assert.equal(verified.sessionId, session.sessionId);
  });

  it('rejects tampered payload or wrong secret', () => {
    const { token } = createSessionToken('Carlos', TEST_SECRET);
    const [payload, sig] = token.split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({ sessionId: 'x', actorName: 'Admin', issuedAt: 1, expiresAt: 9999999999 }),
      'utf8'
    ).toString('base64url');
    assert.equal(verifySessionToken(`${forgedPayload}.${sig}`, TEST_SECRET), null);
    assert.equal(verifySessionToken(`${payload}.${sig}`, 'another-secret-0123456789abcdef'), null);
    assert.equal(verifySessionToken('invalid-token', TEST_SECRET), null);
  });

  it('parses HttpOnly cookie header strictly by name', () => {
    const header = `foo=bar; ${ADMIN_COOKIE_NAME}=abc.def; other=1`;
    assert.equal(readCookieFromHeader(header, ADMIN_COOKIE_NAME), 'abc.def');
    assert.equal(readCookieFromHeader(header, 'missing'), null);
    assert.equal(readCookieFromHeader(null, ADMIN_COOKIE_NAME), null);
  });
});
