import { describe, it, expect } from 'vitest';

import type { Caller } from '@donotdev/types';

import { filterVisibleFields } from '../filterVisibleFields';

/** A caller of a role (lowest tier, no tenant); a guest has no id */
const as = (role: string, over: Partial<Caller> = {}): Caller => ({
  uid: role === 'guest' ? null : 'user-1',
  role,
  tier: 'free',
  memberships: [],
  ...over,
});

describe('filterVisibleFields', () => {
  const schema = {
    entries: {
      name: { visibility: 'guest' },
      email: { visibility: 'user' },
      secret: { visibility: 'admin' },
      internal: { visibility: 'hidden' },
    },
  };
  const data = { name: 'John', email: 'j@e.com', secret: 'abc', internal: 'x' };

  it('returns empty object for null or undefined data', () => {
    expect(filterVisibleFields(null, schema as any, as('admin'))).toEqual({});
    expect(filterVisibleFields(undefined, schema as any, as('admin'))).toEqual({});
  });

  it('keeps the fields the caller sees', () => {
    expect(filterVisibleFields(data, schema as any, as('guest'))).toEqual({ name: 'John' });
    expect(filterVisibleFields(data, schema as any, as('user'))).toEqual({ name: 'John', email: 'j@e.com' });
    expect(filterVisibleFields(data, schema as any, as('admin'))).toEqual({ name: 'John', email: 'j@e.com', secret: 'abc' });
  });

  it('never includes hidden fields even for super', () => {
    expect(filterVisibleFields(data, schema as any, as('super'))).not.toHaveProperty('internal');
  });

  it('only includes fields that exist in data', () => {
    const result = filterVisibleFields({ name: 'John' }, schema as any, as('admin'));
    expect(Object.keys(result)).toEqual(['name']);
  });

  it("owner fields: kept on the caller's own row, read from the row itself", () => {
    const ownerSchema = {
      entries: { name: { visibility: 'guest' }, private: { visibility: 'owner' } },
      metadata: { owners: ['userId'] },
    };
    const own = { name: 'John', private: 'secret', userId: 'user-1' };
    expect(filterVisibleFields(own, ownerSchema as any, as('user'))).toHaveProperty('private', 'secret');
    expect(filterVisibleFields({ ...own, userId: 'other' }, ownerSchema as any, as('user'))).not.toHaveProperty('private');
  });

  it('tier fields: kept for callers on the tier or above', () => {
    const tierSchema = { entries: { name: { visibility: 'guest' }, tip: { visibility: { tier: 'pro' } } } };
    const row = { name: 'n', tip: 't' };
    expect(filterVisibleFields(row, tierSchema as any, as('user'))).toEqual({ name: 'n' });
    expect(filterVisibleFields(row, tierSchema as any, as('user', { tier: 'ai' }))).toEqual(row);
  });
});
