import { describe, it, expect } from 'vitest';

import {
  getBearerToken,
  getClientIp,
  isUserAccessToken,
  rateLimitKey,
  readJwtPayload,
  UNKNOWN_CLIENT_IP,
} from '../requestCaller';

/** An unsigned JWT with this payload (the signature is never checked). */
function jwt(payload: Record<string, unknown>): string {
  const part = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'HS256', typ: 'JWT' })}.${part(payload)}.signature`;
}

describe('getClientIp', () => {
  it('takes the rightmost x-forwarded-for entry (the proxy-appended one)', () => {
    const headers = new Headers({
      'x-forwarded-for': '1.1.1.1, 203.0.113.7',
    });
    expect(getClientIp(headers)).toBe('203.0.113.7');
  });

  it('accepts an IPv6 entry', () => {
    const headers = new Headers({ 'x-forwarded-for': '2001:db8::1' });
    expect(getClientIp(headers)).toBe('2001:db8::1');
  });

  it('ignores a malformed x-forwarded-for entry and reads cf-connecting-ip', () => {
    const headers = new Headers({
      'x-forwarded-for': '203.0.113.7, not-an-ip',
      'cf-connecting-ip': '198.51.100.2',
    });
    expect(getClientIp(headers)).toBe('198.51.100.2');
  });

  it('is unknown without a valid proxy header', () => {
    expect(getClientIp(new Headers())).toBe(UNKNOWN_CLIENT_IP);
    expect(
      getClientIp(new Headers({ 'cf-connecting-ip': '<script>' }))
    ).toBe(UNKNOWN_CLIENT_IP);
  });
});

describe('getBearerToken', () => {
  it('returns the token of a Bearer header', () => {
    expect(
      getBearerToken(new Headers({ authorization: 'Bearer abc.def' }))
    ).toBe('abc.def');
  });

  it('is null without a header, with another scheme or an empty token', () => {
    expect(getBearerToken(new Headers())).toBeNull();
    expect(
      getBearerToken(new Headers({ authorization: 'Basic dXNlcg==' }))
    ).toBeNull();
    expect(
      getBearerToken(new Headers({ authorization: 'Bearer   ' }))
    ).toBeNull();
  });
});

describe('isUserAccessToken', () => {
  it('accepts a JWT that names a subject (a user session)', () => {
    expect(
      isUserAccessToken(jwt({ sub: 'user-1', role: 'authenticated' }))
    ).toBe(true);
  });

  it('refuses the project keys: anon / service-role JWTs (no sub), sb_ keys', () => {
    expect(isUserAccessToken(jwt({ iss: 'supabase', role: 'anon' }))).toBe(
      false
    );
    expect(isUserAccessToken(jwt({ role: 'service_role' }))).toBe(false);
    expect(isUserAccessToken('sb_publishable_abc123')).toBe(false);
  });

  it('refuses malformed tokens and an empty subject', () => {
    expect(isUserAccessToken('a.b')).toBe(false);
    expect(isUserAccessToken('a.%%%.c')).toBe(false);
    expect(isUserAccessToken(jwt({ sub: '' }))).toBe(false);
    expect(isUserAccessToken(jwt({ sub: 42 }))).toBe(false);
    const notObject = `x.${Buffer.from('"text"').toString('base64url')}.y`;
    expect(isUserAccessToken(notObject)).toBe(false);
  });
});

describe('readJwtPayload', () => {
  it('reads the claims of a JWT, null for anything else', () => {
    expect(readJwtPayload(jwt({ sub: 'u1', client_id: 'c1' }))).toEqual({
      sub: 'u1',
      client_id: 'c1',
    });
    expect(readJwtPayload('sb_publishable_abc123')).toBeNull();
    expect(readJwtPayload('a.%%%.c')).toBeNull();
    expect(
      readJwtPayload(`x.${Buffer.from('"text"').toString('base64url')}.y`)
    ).toBeNull();
  });
});

describe('rateLimitKey', () => {
  it('keys a user by account and a guest by client IP', () => {
    expect(rateLimitKey('op', { kind: 'user', uid: 'u1' })).toBe('op_uid_u1');
    expect(rateLimitKey('op', { kind: 'guest', ip: '203.0.113.7' })).toBe(
      'op_ip_203.0.113.7'
    );
  });
});
