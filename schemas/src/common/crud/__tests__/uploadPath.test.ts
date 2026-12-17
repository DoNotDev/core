// packages/core/schemas/src/common/crud/__tests__/uploadPath.test.ts
//
// Paths of entity files (decision 2026-12-14 A3, scope folders): every segment is known before
// the row is inserted (`<collection>/[<tenant>/][<owner>/][<storagePath>/]<file>`), and a path
// is checked with the entity's rules as a row: tenant isolation, owner isolation, role writers
// in any folder, the collection folder binding a file to its entity.

import { describe, expect, it } from 'vitest';

import type { Caller } from '@donotdev/types';

import { defineEntity } from '../../defineEntity';
import { describeEntity } from '../../fieldSemantics';
import { uploadFolder, uploadPathRefusal, uploadPathRow } from '../uploadPath';

const as = (role: string, over: Partial<Caller> = {}): Caller => ({
  uid: role === 'guest' ? null : 'u1',
  role,
  tier: 'free',
  memberships: [],
  ...over,
});

const doc = (extra: Record<string, unknown> = {}) => ({
  name: 'proof',
  label: 'proof',
  type: 'document',
  visibility: 'user',
  options: { fieldSpecific: { private: true, storagePath: 'proofs' } },
  ...extra,
});

/** Admin-only, unscoped (shopkb products / brands / stock movements) */
const products = describeEntity(
  defineEntity({
    name: 'Product',
    collection: 'products',
    fields: { images: { name: 'images', label: 'images', type: 'images', visibility: 'guest' } },
  })
);

/** Tenant rows: editors of the tenant write, admins too */
const siteDocs = describeEntity(
  defineEntity({
    name: 'SiteDoc',
    collection: 'site_docs',
    access: { create: { tenantRole: 'editor' }, read: { tenantRole: true }, update: { tenantRole: 'editor' }, delete: 'admin' },
    scope: { field: 'siteId', provider: 'site' },
    fields: { proof: doc() },
  })
);

/** Owner rows: a user creates, the owner (or an admin) updates */
const notes = describeEntity(
  defineEntity({
    name: 'Note',
    collection: 'notes',
    access: { create: 'user', read: 'user', update: 'user', delete: 'user' },
    ownership: { ownerFields: ['createdById'] },
    fields: { proof: doc() },
  })
);

const editorS1 = as('user', { uid: 'u1', memberships: [{ tenantId: 's1', role: 'editor' }] });
const viewerS1 = as('user', { uid: 'u2', memberships: [{ tenantId: 's1', role: 'viewer' }] });
const admin = as('admin', { uid: 'a1' });

describe('access.files: the scope folders of an entity', () => {
  it('none for an unscoped entity without owner writers; tenant; owner', () => {
    expect(products.access.files).toEqual([]);
    expect(siteDocs.access.files).toEqual(['tenant']);
    expect(notes.access.files).toEqual(['owner']);
  });
});

describe('uploadFolder', () => {
  it('unscoped: <collection>/<storagePath>, existing <collection>/<file> fits', () => {
    expect(uploadFolder(products, { ownerId: 'a1', tenantId: null }, 'products')).toBe('products/products');
    expect(uploadFolder(products, { ownerId: 'a1', tenantId: null })).toBe('products');
    expect(uploadPathRow(products, 'products/1700000000-abc.webp')).toEqual({});
  });

  it('tenant: <collection>/<tenant>/<storagePath>; no tenant fails loud', () => {
    expect(uploadFolder(siteDocs, { ownerId: 'u1', tenantId: 's1' }, 'proofs')).toBe('site_docs/s1/proofs');
    expect(() => uploadFolder(siteDocs, { ownerId: 'u1', tenantId: null })).toThrow(/no tenant is selected/);
  });

  it("owner: <collection>/<row owner's id>; none known fails loud", () => {
    expect(uploadFolder(notes, { ownerId: 'u1', tenantId: null }, 'proofs')).toBe('notes/u1/proofs');
    expect(() => uploadFolder(notes, { ownerId: null, tenantId: null })).toThrow(/neither that value nor a signed-in caller/);
  });

  it('refuses an invalid storagePath segment', () => {
    expect(() => uploadFolder(products, { ownerId: 'a1', tenantId: null }, '../x')).toThrow(/invalid segment/);
  });
});

describe('uploadPathRefusal', () => {
  const check = (entity: typeof notes, caller: Caller, path: string, op: 'upload' | 'remove' = 'upload', fields = ['proof']) =>
    uploadPathRefusal(entity, { op, caller, path, fields })?.reason ?? null;

  it('tenant isolation: an editor writes in their tenant only; a viewer nowhere; an admin anywhere', () => {
    expect(check(siteDocs, editorS1, 'site_docs/s1/proofs/a.pdf')).toBeNull();
    expect(check(siteDocs, editorS1, 'site_docs/s2/proofs/a.pdf')).toBe('scope');
    expect(check(siteDocs, viewerS1, 'site_docs/s1/proofs/a.pdf')).toBe('audience');
    expect(check(siteDocs, admin, 'site_docs/s9/a.pdf')).toBeNull();
  });

  it('owner isolation: a user writes and removes in their own folder only; an admin in any', () => {
    expect(check(notes, as('user', { uid: 'u1' }), 'notes/u1/proofs/a.pdf')).toBeNull();
    expect(check(notes, as('user', { uid: 'u1' }), 'notes/u1/a.pdf', 'remove')).toBeNull();
    // the create rule (role user) counts in the caller's own folder only, the update rule is the owner's
    expect(check(notes, as('user', { uid: 'u2' }), 'notes/u1/a.pdf')).toBe('audience');
    expect(check(notes, as('user', { uid: 'u2' }), 'notes/u1/a.pdf', 'remove')).toBe('audience');
    expect(check(notes, admin, 'notes/u1/a.pdf')).toBeNull();
    expect(check(notes, admin, 'notes/u1/a.pdf', 'remove')).toBeNull();
  });

  it("the owner folder is the row owner's: a role rule of the writers or readers passes in any; an owner through another owner field does not", () => {
    const shared = describeEntity(
      defineEntity({
        name: 'SharedNote',
        collection: 'shared_notes',
        access: { create: 'user', read: [{ owner: true }, { role: 'user', tier: 'pro' }], update: [{ owner: true }, { role: 'user', tier: 'pro' }], delete: 'admin' },
        ownership: { ownerFields: ['createdById', 'assigneeId'] },
        fields: { assigneeId: { name: 'assigneeId', label: 'assignee', type: 'text', visibility: 'user' }, proof: doc() },
      })
    );
    expect(shared.access.files).toEqual(['owner']);
    // a pro (role rule of the updaters) stores and removes a file of u1's row
    expect(check(shared, as('user', { uid: 'u2', tier: 'pro' }), 'shared_notes/u1/a.pdf')).toBeNull();
    expect(check(shared, as('user', { uid: 'u2', tier: 'pro' }), 'shared_notes/u1/a.pdf', 'remove')).toBeNull();
    // u2 owning the row through its second owner field only: the first keys the folder
    expect(check(shared, as('user', { uid: 'u2' }), 'shared_notes/u1/a.pdf', 'remove')).toBe('audience');
  });

  it('cross-collection: a path of another collection, or missing its scope folder, is not the entity\'s', () => {
    expect(check(notes, admin, 'products/a.webp')).toBe('path');
    expect(check(siteDocs, admin, 'site_docs/a.pdf')).toBe('path');
    expect(check(notes, admin, 'notes/../a.pdf')).toBe('path');
  });

  it('role writers: admin-only entity, a user is refused, an admin passes', () => {
    expect(check(products, as('user'), 'products/products/a.webp', 'upload', ['images'])).toBe('audience');
    expect(check(products, admin, 'products/products/a.webp', 'upload', ['images'])).toBeNull();
  });

  it('field rule: a field the caller may not write refuses', () => {
    const locked = describeEntity(
      defineEntity({
        name: 'Memo',
        collection: 'memos',
        access: { create: 'user', read: 'user', update: 'admin', delete: 'admin' },
        fields: { proof: doc({ editable: 'admin' }) },
      })
    );
    expect(check(locked, as('user'), 'memos/a.pdf')).toBe('field');
    expect(check(locked, admin, 'memos/a.pdf')).toBeNull();
  });
});
