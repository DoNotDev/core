// packages/core/schemas/src/common/crud/__tests__/audience.rules.test.ts
//
// Audiences through the shared rules: tier audiences on reads, tenant scope and tenant roles
// on writes and reads (memberships, visitor), the read filter of a scoped entity, the
// framework membership entity.

import { describe, expect, it } from 'vitest';

import type { Caller } from '@donotdev/types';

import { readCampaignItemEntity, ruleTipEntity } from '@dndev/test-entities';

import { defineEntity } from '../../defineEntity';
import { describeEntity } from '../../fieldSemantics';
import { membershipEntity } from '../../membership';
import { writeAccessRefusal } from '../access';
import { assertCanRead, readAccessRefusal, readFilterOf } from '../read';

const AT = new Date('2026-12-15T12:00:00.000Z');

/** A caller of a role (lowest tier, no tenant unless given); a guest has no id */
const as = (role: string, over: Partial<Caller> = {}): Caller => ({
  uid: role === 'guest' ? null : 'u1',
  role,
  tier: 'free',
  memberships: [],
  ...over,
});

/** Editor of s1, viewer of s2 */
const editor = as('user', {
  memberships: [
    { tenantId: 's1', role: 'editor' },
    { tenantId: 's2', role: 'viewer' },
  ],
});
const viewer = as('user', { memberships: [{ tenantId: 's1', role: 'viewer' }] });
const visitor = as('guest', { visitor: { tenantId: 's1', visitorId: 'v1' } });

/** Rows of a tenant: members read, editors of the tenant write, admins delete. */
const siteNotes = describeEntity(
  defineEntity({
    name: 'SiteNote',
    collection: 'site_notes',
    access: { create: { tenantRole: 'editor' }, read: { tenantRole: true }, update: { tenantRole: 'editor' }, delete: 'admin' },
    scope: { field: 'siteId', provider: 'site' },
    fields: { body: { name: 'body', label: 'body', type: 'text', visibility: 'user' } },
  })
);

/** Public pages of a tenant site: anyone reads the rows of the tenant they are on. */
const sitePages = describeEntity(
  defineEntity({
    name: 'SitePage',
    collection: 'site_pages',
    access: { read: 'guest' },
    scope: { field: 'siteId', provider: 'site' },
    fields: { title: { name: 'title', label: 'title', type: 'text', visibility: 'guest' } },
  })
);

const row = (siteId: string | null, over: Record<string, unknown> = {}) => ({ id: 'n1', status: 'available', siteId, body: 'b', ...over });

describe('scoped writes: tenant, then tenant role', () => {
  it('create: an editor in the row tenant; another tenant or none is refused for the scope', () => {
    expect(writeAccessRefusal(siteNotes, { op: 'create', caller: editor, values: { siteId: 's1', body: 'b' } })).toBeNull();
    expect(writeAccessRefusal(siteNotes, { op: 'create', caller: editor, values: { siteId: 's3', body: 'b' } })).toMatchObject({
      reason: 'scope',
      rule: 'siteId',
    });
    expect(writeAccessRefusal(siteNotes, { op: 'create', caller: editor, values: { body: 'b' } })).toMatchObject({ reason: 'scope' });
  });

  it('create: a member without the tenant role is refused for the audience, naming it', () => {
    expect(writeAccessRefusal(siteNotes, { op: 'create', caller: viewer, values: { siteId: 's1', body: 'b' } })).toMatchObject({
      reason: 'audience',
      rule: 'tenant editor | admin',
    });
    // Editor of s1 only: viewer in s2
    expect(writeAccessRefusal(siteNotes, { op: 'create', caller: editor, values: { siteId: 's2', body: 'b' } })).toMatchObject({
      reason: 'audience',
    });
  });

  it('update: the stored tenant decides; a move out of the caller\'s tenants or reach is refused', () => {
    expect(writeAccessRefusal(siteNotes, { op: 'update', caller: editor, values: { body: 'n' }, stored: row('s1') })).toBeNull();
    expect(writeAccessRefusal(siteNotes, { op: 'update', caller: editor, values: { body: 'n' }, stored: row('s3') })).toMatchObject({
      reason: 'scope',
    });
    expect(writeAccessRefusal(siteNotes, { op: 'update', caller: editor, values: { siteId: 's3' }, stored: row('s1') })).toMatchObject({
      reason: 'scope',
    });
    // s2: a tenant of the caller, where they are not an editor
    expect(writeAccessRefusal(siteNotes, { op: 'update', caller: editor, values: { siteId: 's2' }, stored: row('s1') })).toMatchObject({
      reason: 'audience',
      rule: 'tenant editor | admin',
    });
  });

  it('without the stored row, the tenant is left to the database', () => {
    expect(writeAccessRefusal(siteNotes, { op: 'update', caller: editor, values: { body: 'n' } })).toBeNull();
  });

  it('a caller with no tenant writes no row of a scoped entity', () => {
    expect(writeAccessRefusal(siteNotes, { op: 'update', caller: as('user'), values: { body: 'n' } })).toMatchObject({ reason: 'scope' });
  });

  it('delete: the role audience after the tenant; admins pass both', () => {
    expect(writeAccessRefusal(siteNotes, { op: 'delete', caller: editor, stored: row('s1') })).toMatchObject({
      reason: 'audience',
      rule: 'admin',
    });
    expect(writeAccessRefusal(siteNotes, { op: 'delete', caller: as('admin'), stored: row('s9') })).toBeNull();
  });
});

describe('scoped reads: tenant, visitor, filter', () => {
  it('members read the rows of their tenants; another tenant is hidden (not-found)', () => {
    const check = (caller: Caller, siteId: string) => readAccessRefusal(siteNotes, { caller, row: row(siteId), at: AT });
    expect(check(viewer, 's1')).toBeNull();
    expect(check(viewer, 's2')).toMatchObject({ reason: 'scope' });
    expect(() => assertCanRead(siteNotes, { caller: viewer, row: row('s2'), at: AT })).toThrow(
      expect.objectContaining({ code: 'not-found' })
    );
    expect(check(as('admin'), 's9')).toBeNull();
  });

  it('a visitor reads the open rows of the site tenant only, not a members-only audience', () => {
    expect(readAccessRefusal(sitePages, { caller: visitor, row: row('s1'), at: AT })).toBeNull();
    expect(readAccessRefusal(sitePages, { caller: visitor, row: row('s2'), at: AT })).toMatchObject({ reason: 'scope' });
    expect(readAccessRefusal(siteNotes, { caller: visitor, row: row('s1'), at: AT })).toMatchObject({ reason: 'audience' });
    // No tenant at all: no row of a scoped entity, even an open one
    expect(readAccessRefusal(sitePages, { caller: as('guest'), row: row('s1'), at: AT })).toMatchObject({ reason: 'scope' });
  });

  it('readFilterOf: below admin, the caller\'s tenants first; admins no filter', () => {
    expect(readFilterOf(sitePages, editor, AT)[0]).toEqual({ field: 'siteId', operator: 'in', value: ['s1', 's2'] });
    expect(readFilterOf(sitePages, visitor, AT)[0]).toEqual({ field: 'siteId', operator: 'in', value: ['s1'] });
    expect(readFilterOf(sitePages, as('user'), AT)[0]).toEqual({ field: 'siteId', operator: 'in', value: [] });
    expect(readFilterOf(sitePages, as('admin'), AT)).toEqual([]);
  });
});

describe('tier audiences on reads', () => {
  const tips = describeEntity(ruleTipEntity);
  const items = describeEntity(readCampaignItemEntity);
  const tip = { id: 't', status: 'available', body: 'b' };
  const item = (campaignStatus: string) => ({ id: 'i', status: 'available', campaignId: 'c', campaignStatus });

  it('the descriptor carries the tier audience as data', () => {
    expect(tips.access.audience.read).toEqual([{ tier: 'pro' }, { role: 'admin' }]);
    expect(items.access.audience.read).toEqual([{ role: 'user', tier: 'pro' }, { role: 'admin' }]);
  });

  it('a tier alone: any caller on the tier or above, admins', () => {
    expect(readAccessRefusal(tips, { caller: as('user'), row: tip, at: AT })).toMatchObject({ reason: 'audience' });
    expect(readAccessRefusal(tips, { caller: as('user', { tier: 'pro' }), row: tip, at: AT })).toBeNull();
    expect(readAccessRefusal(tips, { caller: as('guest', { tier: 'ai' }), row: tip, at: AT })).toBeNull();
    expect(readAccessRefusal(tips, { caller: as('admin'), row: tip, at: AT })).toBeNull();
    expect(() => assertCanRead(tips, { caller: as('user'), row: tip, at: AT })).toThrow(
      expect.objectContaining({ code: 'permission-denied' })
    );
  });

  it('role and tier, then the read condition', () => {
    expect(readAccessRefusal(items, { caller: as('guest', { tier: 'pro' }), row: item('available'), at: AT })).toMatchObject({
      reason: 'audience',
    });
    expect(readAccessRefusal(items, { caller: as('user', { tier: 'pro' }), row: item('available'), at: AT })).toBeNull();
    expect(readAccessRefusal(items, { caller: as('user', { tier: 'pro' }), row: item('draft'), at: AT })).toMatchObject({
      reason: 'condition',
      field: 'campaignStatus',
    });
  });
});

describe('membershipEntity', () => {
  const memberships = describeEntity(membershipEntity);
  const own = { id: 'm1', status: 'available', userId: 'u1', tenantId: 's1', role: 'editor' };

  it('collection, owner field, unique per user and tenant', () => {
    expect(membershipEntity.collection).toBe('dndev_memberships');
    expect(memberships.access.owners).toEqual(['userId']);
    expect(membershipEntity.uniqueKeys).toEqual([{ fields: ['userId', 'tenantId'] }]);
  });

  it('admins write; a member reads their own rows only', () => {
    expect(memberships.access.audience).toEqual({
      create: [{ role: 'admin' }],
      read: [{ role: 'admin' }, { owner: true }],
      update: [{ role: 'admin' }],
      delete: [{ role: 'admin' }],
    });
    expect(readAccessRefusal(memberships, { caller: as('user'), row: own, at: AT })).toBeNull();
    expect(readAccessRefusal(memberships, { caller: as('user'), row: { ...own, userId: 'u2' }, at: AT })).toMatchObject({
      reason: 'audience',
    });
    expect(
      writeAccessRefusal(memberships, { op: 'create', caller: as('user'), values: { userId: 'u1', tenantId: 's1', role: 'admin' } })
    ).toMatchObject({ reason: 'audience', rule: 'admin' });
    expect(
      writeAccessRefusal(memberships, { op: 'create', caller: as('admin'), values: { userId: 'u2', tenantId: 's1', role: 'editor' } })
    ).toBeNull();
  });
});
