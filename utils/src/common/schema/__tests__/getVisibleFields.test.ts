import { describe, it, expect } from 'vitest';

import type { Caller } from '@donotdev/types';

import { audienceContextOf, isFieldVisible, getVisibleFields } from '../getVisibleFields';

/** A caller of a role (lowest tier, no tenant); a guest has no id */
const as = (role: string, over: Partial<Caller> = {}): Caller => ({
  uid: role === 'guest' ? null : 'user-123',
  role,
  tier: 'free',
  memberships: [],
  ...over,
});

const OWNED = { owners: ['userId'], scope: null };

describe('isFieldVisible', () => {
  it('hidden fields are never visible', () => {
    expect(isFieldVisible('hidden', as('super'))).toBe(false);
  });

  it('undefined visibility: visible to all', () => {
    for (const role of ['guest', 'user', 'admin', 'super']) expect(isFieldVisible(undefined, as(role))).toBe(true);
  });

  it('role shorthands follow the role hierarchy', () => {
    for (const role of ['guest', 'user', 'admin', 'super']) expect(isFieldVisible('guest', as(role))).toBe(true);
    expect(isFieldVisible('user', as('guest'))).toBe(false);
    expect(isFieldVisible('user', as('user'))).toBe(true);
    expect(isFieldVisible('admin', as('user'))).toBe(false);
    expect(isFieldVisible('admin', as('super'))).toBe(true);
    expect(isFieldVisible('super', as('admin'))).toBe(false);
    expect(isFieldVisible('super', as('super'))).toBe(true);
  });

  it('technical visibility is visible to admin and super only', () => {
    expect(isFieldVisible('technical', as('user'))).toBe(false);
    expect(isFieldVisible('technical', as('admin'))).toBe(true);
    expect(isFieldVisible('technical', as('super'))).toBe(true);
  });

  it('owner visibility: the row owner and admins; fail closed without the row', () => {
    expect(isFieldVisible('owner', as('user'), { userId: 'user-123' }, OWNED)).toBe(true);
    expect(isFieldVisible('owner', as('user'), { userId: 'other' }, OWNED)).toBe(false);
    expect(isFieldVisible('owner', as('user'), undefined, OWNED)).toBe(false);
    expect(isFieldVisible('owner', as('user'), { userId: 'user-123' })).toBe(false);
    expect(isFieldVisible('owner', as('admin'), { userId: 'other' }, OWNED)).toBe(true);
  });

  it('rule form: tier, and role & tier', () => {
    expect(isFieldVisible({ tier: 'pro' }, as('user'))).toBe(false);
    expect(isFieldVisible({ tier: 'pro' }, as('user', { tier: 'pro' }))).toBe(true);
    expect(isFieldVisible({ tier: 'pro' }, as('guest', { tier: 'ai' }))).toBe(true);
    expect(isFieldVisible({ tier: 'pro' }, as('admin'))).toBe(true);
    expect(isFieldVisible([{ role: 'user', tier: 'pro' }], as('guest', { tier: 'pro' }))).toBe(false);
  });
});

describe('audienceContextOf', () => {
  it('reads owners and scope from the schema metadata', () => {
    expect(audienceContextOf({ metadata: { owners: ['userId'], scope: 'siteId' } })).toEqual({ owners: ['userId'], scope: 'siteId' });
    expect(audienceContextOf({ metadata: {} })).toEqual({ owners: [], scope: null });
    expect(audienceContextOf({})).toEqual({ owners: [], scope: null });
  });
});

describe('getVisibleFields', () => {
  it('returns empty array for non-object schema', () => {
    expect(getVisibleFields({} as any, as('admin'))).toEqual([]);
  });

  it('filters by the caller', () => {
    const schema = {
      entries: {
        name: { visibility: 'guest' },
        email: { visibility: 'user' },
        secret: { visibility: 'admin' },
        internal: { visibility: 'hidden' },
        pro: { visibility: { tier: 'pro' } },
      },
    };
    expect(getVisibleFields(schema as any, as('guest'))).toEqual(['name']);
    expect(getVisibleFields(schema as any, as('user'))).toEqual(['name', 'email']);
    expect(getVisibleFields(schema as any, as('user', { tier: 'pro' }))).toEqual(['name', 'email', 'pro']);
    expect(getVisibleFields(schema as any, as('super'))).toEqual(['name', 'email', 'secret', 'pro']);
  });

  it('owner fields: visible on a row the caller owns (owner fields from the schema metadata)', () => {
    const schema = {
      entries: {
        name: { visibility: 'guest' },
        private: { visibility: 'owner' },
      },
      metadata: { owners: ['userId'] },
    };
    expect(getVisibleFields(schema as any, as('user'), { userId: 'user-123' })).toEqual(['name', 'private']);
    expect(getVisibleFields(schema as any, as('user'), { userId: 'other-user' })).toEqual(['name']);
  });

  it('treats fields without visibility as visible to all', () => {
    const schema = { entries: { name: {}, email: {} } };
    expect(getVisibleFields(schema as any, as('guest'))).toEqual(['name', 'email']);
  });
});
