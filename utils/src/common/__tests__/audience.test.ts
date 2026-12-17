import { describe, it, expect } from 'vitest';

import type { Caller } from '@donotdev/types';

import {
  admitsAudience,
  audienceVerdict,
  callerTenants,
  describeAudience,
  guestCaller,
  isAdminCaller,
  normalizeAudience,
  normalizeVisibility,
  scopeVerdict,
} from '../audience';

/** A caller of a role (lowest tier, no tenant); a guest has no id */
const as = (role: string, over: Partial<Caller> = {}): Caller => ({
  uid: role === 'guest' ? null : 'u1',
  role,
  tier: 'free',
  memberships: [],
  ...over,
});

const OWNED = { owners: ['ownerId'], scope: null };
const SCOPED = { owners: [], scope: 'siteId' };
const BOTH = { owners: ['ownerId'], scope: 'siteId' };

describe('normalizeAudience', () => {
  it('role shorthands: one rule; server: no caller; owner: the owner rule', () => {
    expect(normalizeAudience('guest')).toEqual([{ role: 'guest' }]);
    expect(normalizeAudience('admin', { op: 'update' })).toEqual([{ role: 'admin' }]);
    expect(normalizeAudience('server')).toEqual([]);
    expect(normalizeAudience('owner')).toEqual([{ owner: true }, { role: 'admin' }]);
  });

  it('update / delete below admin: the rows the caller owns, admins by role', () => {
    expect(normalizeAudience('user', { op: 'update', owners: ['ownerId'] })).toEqual([
      { role: 'user', owner: true },
      { role: 'admin' },
    ]);
    expect(normalizeAudience('guest', { op: 'delete', owners: ['ownerId'] })).toEqual([
      { role: 'guest', owner: true },
      { role: 'admin' },
    ]);
    // create and read keep the role alone
    expect(normalizeAudience('user', { op: 'create', owners: ['ownerId'] })).toEqual([{ role: 'user' }]);
  });

  it('rule form: copied as is, admins added when a condition would exclude them', () => {
    expect(normalizeAudience({ tier: 'pro' })).toEqual([{ tier: 'pro' }, { role: 'admin' }]);
    expect(normalizeAudience([{ role: 'user', tier: 'pro' }, { tenantRole: 'editor' }])).toEqual([
      { role: 'user', tier: 'pro' },
      { tenantRole: 'editor' },
      { role: 'admin' },
    ]);
    // A role-only rule already admits admins
    expect(normalizeAudience([{ tier: 'pro' }, { role: 'user' }])).toEqual([{ tier: 'pro' }, { role: 'user' }]);
    // A rule whose role is above admin does not admit admins: nothing added
    expect(normalizeAudience({ role: 'super', tier: 'pro' })).toEqual([{ role: 'super', tier: 'pro' }]);
  });

  it('read of an entity with owners: owners read their own rows, unless open or server only', () => {
    expect(normalizeAudience('user', { op: 'read', owners: ['ownerId'] })).toEqual([{ role: 'user' }, { owner: true }]);
    expect(normalizeAudience({ tier: 'pro' }, { op: 'read', owners: ['ownerId'] })).toEqual([
      { tier: 'pro' },
      { role: 'admin' },
      { owner: true },
    ]);
    // super-only read: owners read theirs, admins still do not
    expect(normalizeAudience('super', { op: 'read', owners: ['ownerId'] })).toEqual([{ role: 'super' }, { owner: true }]);
    expect(normalizeAudience('guest', { op: 'read', owners: ['ownerId'] })).toEqual([{ role: 'guest' }]);
    expect(normalizeAudience('server', { op: 'read', owners: ['ownerId'] })).toEqual([]);
  });
});

describe('normalizeVisibility', () => {
  it('technical: admins; hidden: nobody; undefined: anyone; others as audiences', () => {
    expect(normalizeVisibility('technical')).toEqual([{ role: 'admin' }]);
    expect(normalizeVisibility('hidden')).toEqual([]);
    expect(normalizeVisibility(undefined)).toEqual([{ role: 'guest' }]);
    expect(normalizeVisibility('user')).toEqual([{ role: 'user' }]);
    expect(normalizeVisibility('owner')).toEqual([{ owner: true }, { role: 'admin' }]);
    expect(normalizeVisibility({ tier: 'ai' })).toEqual([{ tier: 'ai' }, { role: 'admin' }]);
  });
});

describe('describeAudience', () => {
  it('rules joined with |, keys with &, no rule is server', () => {
    expect(describeAudience([{ role: 'admin' }])).toBe('admin');
    expect(describeAudience([{ role: 'user', owner: true }, { role: 'admin' }])).toBe('user & owner | admin');
    expect(describeAudience([{ tier: 'pro' }, { tenantRole: true }, { tenantRole: 'editor' }])).toBe(
      'tier pro | tenant member | tenant editor'
    );
    expect(describeAudience([])).toBe('server');
  });
});

describe('audienceVerdict: each audience kind', () => {
  it('role: the role hierarchy; guest admits anyone, a session or not', () => {
    const users = normalizeAudience('user');
    expect(audienceVerdict(users, as('guest'))).toBe('no');
    expect(audienceVerdict(users, as('user'))).toBe('yes');
    expect(audienceVerdict(users, as('super'))).toBe('yes');
    expect(audienceVerdict(normalizeAudience('guest'), as('guest'))).toBe('yes');
    expect(audienceVerdict(normalizeAudience('guest'), as('unknown-role'))).toBe('yes');
    expect(audienceVerdict(normalizeAudience('user'), as('unknown-role'))).toBe('no');
  });

  it('server: no caller passes, admins included', () => {
    expect(audienceVerdict([], as('super'))).toBe('no');
  });

  it('tier: the tier levels (free < pro < ai), any role; admins by their own rule', () => {
    const pro = normalizeAudience({ tier: 'pro' });
    expect(audienceVerdict(pro, as('user'))).toBe('no');
    expect(audienceVerdict(pro, as('user', { tier: 'pro' }))).toBe('yes');
    expect(audienceVerdict(pro, as('user', { tier: 'ai' }))).toBe('yes');
    expect(audienceVerdict(pro, as('guest', { tier: 'pro' }))).toBe('yes');
    expect(audienceVerdict(pro, as('user', { tier: 'unknown' }))).toBe('no');
    expect(audienceVerdict(pro, as('admin'))).toBe('yes');
  });

  it('owner: the caller is named by an owner field; row when the row is not given', () => {
    const owner = normalizeAudience('owner');
    expect(audienceVerdict(owner, as('user'), OWNED, { ownerId: 'u1' })).toBe('yes');
    expect(audienceVerdict(owner, as('user'), OWNED, { ownerId: 'u2' })).toBe('no');
    expect(audienceVerdict(owner, as('user'), OWNED, { ownerId: null })).toBe('no');
    expect(audienceVerdict(owner, as('user'), OWNED)).toBe('row');
    expect(audienceVerdict(owner, as('user'), OWNED, { body: 'b' })).toBe('row');
    // no session: never an owner
    expect(audienceVerdict(owner, as('guest'), OWNED, { ownerId: null })).toBe('no');
    // an entity without owner fields: no row is owned
    expect(audienceVerdict(owner, as('user'), SCOPED, { ownerId: 'u1' })).toBe('no');
    expect(admitsAudience(owner, as('user'), OWNED)).toBe(false);
  });

  it('tenantRole true: any membership of the row tenant', () => {
    const members = normalizeAudience({ tenantRole: true });
    const member = as('user', { memberships: [{ tenantId: 's1', role: 'viewer' }] });
    expect(audienceVerdict(members, member, SCOPED, { siteId: 's1' })).toBe('yes');
    expect(audienceVerdict(members, member, SCOPED, { siteId: 's2' })).toBe('no');
    expect(audienceVerdict(members, member, SCOPED)).toBe('row');
    expect(audienceVerdict(members, as('user'), SCOPED, { siteId: 's1' })).toBe('no');
    // an entity without scope: no tenant rule holds
    expect(audienceVerdict(members, member, OWNED, { siteId: 's1' })).toBe('no');
  });

  it('tenantRole name: that role in the row tenant only', () => {
    const editors = normalizeAudience({ tenantRole: 'editor' });
    const caller = as('user', {
      memberships: [
        { tenantId: 's1', role: 'editor' },
        { tenantId: 's2', role: 'viewer' },
      ],
    });
    expect(audienceVerdict(editors, caller, SCOPED, { siteId: 's1' })).toBe('yes');
    expect(audienceVerdict(editors, caller, SCOPED, { siteId: 's2' })).toBe('no');
    expect(audienceVerdict(editors, as('admin'), SCOPED, { siteId: 's9' })).toBe('yes');
  });
});

describe('audienceVerdict: combinations', () => {
  it('AND inside a rule: role and tier', () => {
    const rules = normalizeAudience([{ role: 'user', tier: 'pro' }]);
    expect(audienceVerdict(rules, as('guest', { tier: 'pro' }))).toBe('no');
    expect(audienceVerdict(rules, as('user'))).toBe('no');
    expect(audienceVerdict(rules, as('user', { tier: 'pro' }))).toBe('yes');
  });

  it('AND inside a rule: role and owner (update shorthand)', () => {
    const rules = normalizeAudience('user', { op: 'update', owners: ['ownerId'] });
    expect(audienceVerdict(rules, as('user'), OWNED, { ownerId: 'u1' })).toBe('yes');
    expect(audienceVerdict(rules, as('user'), OWNED, { ownerId: 'u2' })).toBe('no');
    expect(audienceVerdict(rules, as('admin'), OWNED, { ownerId: 'u2' })).toBe('yes');
  });

  it('AND inside a rule: tier and tenant role', () => {
    const rules = normalizeAudience({ tier: 'pro', tenantRole: 'editor' });
    const editor = { memberships: [{ tenantId: 's1', role: 'editor' }] };
    expect(audienceVerdict(rules, as('user', editor), SCOPED, { siteId: 's1' })).toBe('no');
    expect(audienceVerdict(rules, as('user', { ...editor, tier: 'pro' }), SCOPED, { siteId: 's1' })).toBe('yes');
  });

  it('AND inside a rule: owner and tenant (a row value missing gives row)', () => {
    const rules = normalizeAudience({ owner: true, tenantRole: true });
    const member = as('user', { memberships: [{ tenantId: 's1', role: 'viewer' }] });
    expect(audienceVerdict(rules, member, BOTH, { ownerId: 'u1', siteId: 's1' })).toBe('yes');
    expect(audienceVerdict(rules, member, BOTH, { ownerId: 'u2', siteId: 's1' })).toBe('no');
    expect(audienceVerdict(rules, member, BOTH, { ownerId: 'u1', siteId: 's2' })).toBe('no');
    expect(audienceVerdict(rules, member, BOTH, { ownerId: 'u1' })).toBe('row');
  });

  it('OR between rules: one rule that holds is enough; row wins over no', () => {
    const rules = normalizeAudience([{ tier: 'ai' }, { owner: true }]);
    expect(audienceVerdict(rules, as('user', { tier: 'ai' }), OWNED, { ownerId: 'u2' })).toBe('yes');
    expect(audienceVerdict(rules, as('user'), OWNED, { ownerId: 'u1' })).toBe('yes');
    expect(audienceVerdict(rules, as('user'), OWNED, { ownerId: 'u2' })).toBe('no');
    expect(audienceVerdict(rules, as('user'), OWNED)).toBe('row');
  });
});

describe('scopeVerdict and callerTenants', () => {
  const visitor = as('guest', { visitor: { tenantId: 's3', visitorId: 'v1' } });
  const member = as('user', { memberships: [{ tenantId: 's1', role: 'viewer' }] });

  it('an entity without scope: yes', () => {
    expect(scopeVerdict(as('guest'), OWNED)).toBe('yes');
  });

  it('below admin: the row tenant is one of the memberships or the visitor tenant', () => {
    expect(scopeVerdict(member, SCOPED, { siteId: 's1' })).toBe('yes');
    expect(scopeVerdict(member, SCOPED, { siteId: 's2' })).toBe('no');
    expect(scopeVerdict(visitor, SCOPED, { siteId: 's3' })).toBe('yes');
    expect(scopeVerdict(visitor, SCOPED, { siteId: 's1' })).toBe('no');
    expect(scopeVerdict(member, SCOPED, { siteId: null })).toBe('no');
    expect(scopeVerdict(member, SCOPED)).toBe('row');
    // no tenant at all: no row of a scoped entity
    expect(scopeVerdict(as('user'), SCOPED)).toBe('no');
  });

  it('admins pass the tenant rule', () => {
    expect(scopeVerdict(as('admin'), SCOPED, { siteId: 's9' })).toBe('yes');
  });

  it('callerTenants: memberships and the visitor tenant, once each', () => {
    const both = as('user', {
      memberships: [
        { tenantId: 's1', role: 'viewer' },
        { tenantId: 's1', role: 'editor' },
      ],
      visitor: { tenantId: 's3', visitorId: 'v1' },
    });
    expect(callerTenants(both)).toEqual(['s1', 's3']);
    expect(callerTenants(as('user'))).toEqual([]);
  });
});

describe('guestCaller and isAdminCaller', () => {
  it('the guest caller has no session, the lowest tier and no tenant', () => {
    expect(guestCaller()).toEqual({ uid: null, role: 'guest', tier: 'free', memberships: [] });
  });

  it('admins and above', () => {
    expect(isAdminCaller(as('user'))).toBe(false);
    expect(isAdminCaller(as('admin'))).toBe(true);
    expect(isAdminCaller(as('super'))).toBe(true);
  });
});
