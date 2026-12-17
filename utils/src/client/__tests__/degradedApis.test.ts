/**
 * @fileoverview Unit tests for `DEGRADED_AUTH_API` loud methods.
 * @description Without auth, listing users, confirming a code and answering an OAuth
 *   consent reject with an `unavailable` DoNotDevError: never an empty list, a "wrong code"
 *   or an answered consent.
 */

import { describe, it, expect } from 'vitest';

import { DoNotDevError, ERROR_CODES } from '@donotdev/types';

import { DEGRADED_AUTH_API } from '../degradedApis';

describe('DEGRADED_AUTH_API', () => {
  it.each([
    ['listUsers', () => DEGRADED_AUTH_API.listUsers()],
    ['verifyEmailCode', () => DEGRADED_AUTH_API.verifyEmailCode('a@b.co', '1')],
    ['getOAuthConsent', () => DEGRADED_AUTH_API.getOAuthConsent('id')],
    ['approveOAuthConsent', () => DEGRADED_AUTH_API.approveOAuthConsent('id')],
    ['denyOAuthConsent', () => DEGRADED_AUTH_API.denyOAuthConsent('id')],
    ['listOAuthGrants', () => DEGRADED_AUTH_API.listOAuthGrants()],
    ['revokeOAuthGrant', () => DEGRADED_AUTH_API.revokeOAuthGrant('c1')],
  ])('%s rejects with an unavailable DoNotDevError', async (_name, call) => {
    const error = await call().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DoNotDevError);
    expect(error).toMatchObject({
      message: 'Authentication is unavailable',
      code: ERROR_CODES.UNAVAILABLE,
    });
  });

  it('answers can.navigate without crashing (navigation filter without @donotdev/auth)', () => {
    const { navigate } = DEGRADED_AUTH_API.can;
    expect(navigate(false)).toBe(true);
    expect(navigate({ tier: 'pro' })).toBe(true);
    expect(navigate({ required: true, tier: 'pro' })).toBe(false);
  });
});
