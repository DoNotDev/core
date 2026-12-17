// packages/core/schemas/src/common/crud/__tests__/access.contract.test.ts
//
// The write access contract (fixtures/accessContract.ts) against the descriptor's edit
// rules and the shared write check (`writeAccessRefusal` / `assertCanWrite`). The same
// table runs against the generated SQL on Postgres: supabase enforcement/__tests__/db.

import { describe, expect, it } from 'vitest';

import { DoNotDevError, type Caller } from '@donotdev/types';

import {
  CONTRACT,
  CONTRACT_EDIT_RULES,
  CONTRACT_FIELDS,
  CONTRACT_OWNER,
  CONTRACT_ROLES,
  CONTRACT_ROWS,
  CONTRACT_STATUS,
  contractNoteEntity,
  ownedTaskEntity,
  type ContractKind,
} from '../../__tests__/fixtures/accessContract';
import { ownedNoteEntity } from '../../__tests__/fixtures/testEntities';
import { describeEntity } from '../../fieldSemantics';
import { assertCanWrite, writeAccessRefusal } from '../access';

const descriptor = describeEntity(contractNoteEntity);
const OWNER = '11111111-1111-1111-1111-111111111111';
const OTHER = '22222222-2222-2222-2222-222222222222';
const uidOf = (role: string): string | null => (role === 'guest' ? null : OWNER);
/** A caller of a role (lowest tier, no tenant); a guest has no id */
const callerOf = (role: string, uid: string | null = uidOf(role)): Caller => ({ uid, role, tier: 'free', memberships: [] });
const stored = { id: 'r1', createdById: OWNER, body: 'b', adminNote: 'a', createOnly: 'c', program: 'p' };
const kinds = Object.keys(CONTRACT_FIELDS) as ContractKind[];

describe('write access contract: roles x operations x field kinds', () => {
  it.each(kinds)('%s: the descriptor carries the edit rule as data', (kind) => {
    expect(descriptor.fields[CONTRACT_FIELDS[kind]]!.editRule).toEqual(CONTRACT_EDIT_RULES[kind]);
  });

  for (const kind of kinds) {
    const field = CONTRACT_FIELDS[kind];
    for (const role of CONTRACT_ROLES) {
      it(`${kind} field, ${role}: create ${CONTRACT[kind].create.includes(role) ? 'allowed' : 'refused'}`, () => {
        const refusal = writeAccessRefusal(descriptor, { op: 'create', caller: callerOf(role), values: { [field]: 'x' } });
        expect(refusal === null).toBe(CONTRACT[kind].create.includes(role));
        if (refusal && role !== 'guest') expect(refusal).toMatchObject({ reason: 'field', field });
      });
      it(`${kind} field, ${role}: update of an owned row ${CONTRACT[kind].update.includes(role) ? 'allowed' : 'refused'}`, () => {
        const refusal = writeAccessRefusal(descriptor, {
          op: 'update',
          caller: callerOf(role),
          values: { [field]: 'changed' },
          stored,
        });
        expect(refusal === null).toBe(CONTRACT[kind].update.includes(role));
      });
    }
  }

  it.each(CONTRACT_ROLES)('%s: update and delete of an owned row / of another user\'s row', (role) => {
    for (const op of ['update', 'delete'] as const) {
      const own = writeAccessRefusal(descriptor, { op, caller: callerOf(role), values: { body: 'n' }, stored });
      const other = writeAccessRefusal(descriptor, {
        op,
        caller: callerOf(role),
        values: { body: 'n' },
        stored: { ...stored, createdById: OTHER },
      });
      expect(own === null).toBe(CONTRACT_ROWS.ownRow.includes(role));
      expect(other === null).toBe(CONTRACT_ROWS.otherRow.includes(role));
    }
  });
});

describe('owner contract (ownedTaskEntity: custom owner field ownerId)', () => {
  const tasks = describeEntity(ownedTaskEntity);
  it.each(CONTRACT_ROLES)('%s: create a row owned by themself / by another user', (role) => {
    const uid = uidOf(role);
    const self = writeAccessRefusal(tasks, { op: 'create', caller: callerOf(role, uid), values: { body: 'b', ownerId: uid ?? OWNER } });
    const other = writeAccessRefusal(tasks, { op: 'create', caller: callerOf(role, uid), values: { body: 'b', ownerId: OTHER } });
    expect(self === null).toBe(CONTRACT_OWNER.createForSelf.includes(role));
    expect(other === null).toBe(CONTRACT_OWNER.createForOther.includes(role));
    if (role === 'user') expect(other).toMatchObject({ reason: 'owner', rule: 'ownerId' });
  });

  it.each(CONTRACT_ROLES)('%s: hand a row they own to another user', (role) => {
    const uid = uidOf(role);
    const refusal = writeAccessRefusal(tasks, {
      op: 'update',
      caller: callerOf(role, uid),
      values: { ownerId: OTHER },
      stored: { id: 't1', ownerId: uid ?? OWNER, body: 'b' },
    });
    expect(refusal === null).toBe(CONTRACT_OWNER.handOff.includes(role));
    // The row after the update leaves the caller's update audience (the database's WITH CHECK)
    if (role === 'user') expect(refusal).toMatchObject({ reason: 'audience', rule: 'user & owner | admin' });
  });

  it('a stored row without the owner fields (a partly read cache row) leaves the owner to the database', () => {
    expect(
      writeAccessRefusal(tasks, { op: 'update', caller: callerOf('user', OTHER), values: { body: 'n' }, stored: { id: 't1', body: 'b' } })
    ).toBeNull();
  });

  it('a create below admin may leave the owner field empty', () => {
    expect(writeAccessRefusal(tasks, { op: 'create', caller: callerOf('user', OWNER), values: { body: 'b' } })).toBeNull();
  });
});

describe('status contract (declared status rules, removal is a delete)', () => {
  const tasks = describeEntity(ownedTaskEntity);
  const update = (d: typeof descriptor, role: string, status: string, owner: string | null) =>
    writeAccessRefusal(d, {
      op: 'update',
      caller: callerOf(role),
      values: { status },
      stored: { id: 'r1', createdById: owner ?? OWNER, ownerId: owner ?? OWNER, status: 'available' },
    });

  it('the descriptor checks status only where the entity declares its rule', () => {
    expect(descriptor.access.checked).toContain('status');
    expect(tasks.access.checked).toContain('status');
    expect(describeEntity(ownedNoteEntity).access.checked).not.toContain('status');
  });

  it.each(CONTRACT_ROLES)('%s: status rules and removal by update', (role) => {
    const uid = uidOf(role);
    const create = writeAccessRefusal(descriptor, { op: 'create', caller: callerOf(role, uid), values: { body: 'b', status: 'draft' } });
    expect(create === null).toBe(CONTRACT_STATUS.declaredAdmin.create.includes(role));
    expect(update(descriptor, role, 'draft', uid) === null).toBe(CONTRACT_STATUS.declaredAdmin.update.includes(role));
    expect(update(descriptor, role, 'deleted', uid) === null).toBe(CONTRACT_STATUS.removeOwnRow.includes(role));
    expect(update(tasks, role, 'approved', uid) === null).toBe(CONTRACT_STATUS.customStatus.includes(role));
    expect(update(tasks, role, 'deleted', uid) === null).toBe(CONTRACT_STATUS.removeByUpdate.includes(role));
  });

  it('the default status of a create is not a write of the status rule', () => {
    expect(
      writeAccessRefusal(descriptor, { op: 'create', caller: callerOf('guest', null), values: { body: 'b', status: 'available' } })
    ).toBeNull();
  });

  it('a removal outside access.delete is refused for the audience, naming access.delete', () => {
    expect(update(tasks, 'user', 'deleted', OWNER)).toMatchObject({ reason: 'audience', rule: 'admin' });
  });
});

describe('writeAccessRefusal details', () => {
  it('a guest outside the operation audience is refused, naming it', () => {
    expect(writeAccessRefusal(descriptor, { op: 'update', caller: callerOf('guest', null), values: { body: 'x' } })).toMatchObject({
      reason: 'audience',
      rule: 'user & owner | admin',
    });
  });

  it('a non-owner is refused for the row: the audience reads the owner fields', () => {
    expect(
      writeAccessRefusal(descriptor, { op: 'delete', caller: callerOf('user', OTHER), stored })
    ).toMatchObject({ reason: 'audience', rule: 'user & owner | admin' });
  });

  it('without the stored row the owner check is left to the database', () => {
    expect(writeAccessRefusal(descriptor, { op: 'delete', caller: callerOf('user', OTHER) })).toBeNull();
  });

  it('update with the stored row: an unchanged locked value passes, a changed one is refused', () => {
    const base = { op: 'update' as const, caller: callerOf('user', OWNER), stored };
    expect(writeAccessRefusal(descriptor, { ...base, values: { program: 'p', createOnly: 'c', adminNote: 'a' } })).toBeNull();
    expect(writeAccessRefusal(descriptor, { ...base, values: { createOnly: 'other' } })).toMatchObject({
      reason: 'field',
      field: 'createOnly',
      rule: 'create-only',
    });
  });

  it('update without the stored row: every sent locked value counts', () => {
    expect(
      writeAccessRefusal(descriptor, { op: 'update', caller: callerOf('user', OWNER), values: { program: 'p' } })
    ).toMatchObject({ field: 'program', rule: 'program' });
  });

  it('create: null / undefined locked values and an empty companion are not writes', () => {
    expect(
      writeAccessRefusal(descriptor, {
        op: 'create',
        caller: callerOf('guest'),
        values: { body: 'x', program: null, derived: undefined, titleI18n: {} },
      })
    ).toBeNull();
  });

  it('a translation companion follows its field', () => {
    expect(
      writeAccessRefusal(descriptor, { op: 'create', caller: callerOf('user', OWNER), values: { titleI18n: { fr: 'x' } } })
    ).toMatchObject({ field: 'title', rule: 'admin' });
  });

  it('base fields (author ids, timestamps, status) and unknown keys are left to the CRUD rules', () => {
    expect(
      writeAccessRefusal(descriptor, {
        op: 'create',
        caller: callerOf('guest'),
        values: { id: 'x', createdById: OTHER, updatedAt: 'now', status: 'available', nope: 1 },
      })
    ).toBeNull();
  });

  it('a derived field: whoever writes the row, the owner rule applying', () => {
    const base = { op: 'update' as const, caller: callerOf('user', OWNER), values: { derived: 'recomputed' } };
    expect(writeAccessRefusal(descriptor, { ...base, stored })).toBeNull();
    expect(writeAccessRefusal(descriptor, { ...base, stored: { ...stored, createdById: OTHER } })).toMatchObject({
      reason: 'audience',
    });
    expect(writeAccessRefusal(descriptor, { op: 'create', caller: callerOf('guest', null), values: { derived: 'd' } })).toBeNull();
    // Written, not an input
    expect(descriptor.fields.derived!.editableFor(callerOf('user'), 'edit')).toBe(false);
  });

  it('admins pass locks but not a super-only field', () => {
    const base = { op: 'update' as const, caller: callerOf('admin', OTHER), stored };
    expect(writeAccessRefusal(descriptor, { ...base, values: { program: 'q', hiddenNote: 'h', createOnly: 'z' } })).toBeNull();
    expect(writeAccessRefusal(descriptor, { ...base, values: { superNote: 's' } })).toMatchObject({ rule: 'super' });
  });
});

describe('assertCanWrite', () => {
  it('throws permission-denied with collection, op, reason, field and rule', () => {
    let error: unknown;
    try {
      assertCanWrite(descriptor, { op: 'update', caller: callerOf('user', OWNER), values: { adminNote: 'x' }, stored });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(DoNotDevError);
    expect(error).toMatchObject({
      code: 'permission-denied',
      details: { collection: 'contract_notes', op: 'update', reason: 'field', field: 'adminNote', rule: 'admin' },
    });
    expect((error as Error).message).toContain('ContractNote.adminNote needs editable admin');
  });

  it('returns for an allowed write', () => {
    expect(() =>
      assertCanWrite(descriptor, { op: 'create', caller: callerOf('guest', null), values: { body: 'x', createOnly: 'y' } })
    ).not.toThrow();
  });
});
