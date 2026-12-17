// packages/core/schemas/src/common/crud/__tests__/writer.conditions.test.ts
//
// A field required by a condition (`conditions.required`) is demanded by the write rules, not
// only by the form: on create from the values sent, on update when the patch makes it missing,
// on every field when the row leaves draft. Never on a draft, a delete, a hidden field, a row
// already missing it, or from a caller who does not supply it.

import { describe, expect, it } from 'vitest';

import type { Caller } from '@donotdev/types';
import { conditionalAddressEntity } from '@dndev/test-entities';

import { createSchemas } from '../../createSchema';
import { describeEntity } from '../../fieldSemantics';
import { prepareCreate } from '../create';
import { prepareRemove, prepareUpdate } from '../update';
import { requiredByConditions, writeSchemasFor } from '../writer';

const schemas = createSchemas(conditionalAddressEntity);
const descriptor = describeEntity(conditionalAddressEntity);
const UID = '11111111-1111-1111-1111-111111111111';
const as = (role: 'user' | 'admin'): Caller => ({ uid: UID, role, tier: 'free', memberships: [] });
const user = as('user');

const paths = (result: ReturnType<typeof prepareCreate>) =>
  result.ok ? [] : result.issues.map((issue) => issue.path?.[0]?.key);

const create = (values: Record<string, unknown>, caller = user) =>
  paths(prepareCreate(writeSchemasFor(schemas, descriptor, { op: 'create', caller, values }), values));

const update = (stored: Record<string, unknown>, patch: Record<string, unknown>) =>
  paths(
    prepareUpdate(writeSchemasFor(schemas, descriptor, { op: 'update', caller: user, values: patch, stored }), {
      id: UID,
      patch,
      stored,
    })
  );

const row = (values: Record<string, unknown>) => ({ id: UID, createdById: UID, status: 'available', ...values });

describe('conditions.required on create', () => {
  it.each([[undefined], [null], ['']])('refuses %j while the condition holds', (city) => {
    expect(create({ sameAddress: false, city })).toEqual(['city']);
  });

  it('refuses the field left out', () => {
    expect(create({ sameAddress: false })).toEqual(['city']);
  });

  it('takes the field filled, or empty while the condition does not hold', () => {
    expect(create({ sameAddress: false, city: 'Lyon' })).toEqual([]);
    expect(create({ sameAddress: true })).toEqual([]);
  });

  it('a draft saves incomplete', () => {
    expect(create({ status: 'draft', sameAddress: false })).toEqual([]);
  });

  it('is demanded only from a caller who supplies it', () => {
    const values = { sameAddress: false, city: 'Lyon' };
    expect(requiredByConditions(descriptor, { op: 'create', caller: user, values })).toEqual([]);
    expect(requiredByConditions(descriptor, { op: 'create', caller: as('admin'), values })).toEqual(['review']);
  });
});

describe('conditions.required on update', () => {
  it('refuses a patch that makes the field missing', () => {
    expect(update(row({ sameAddress: true }), { sameAddress: false })).toEqual(['city']);
    expect(update(row({ sameAddress: false, city: 'Lyon' }), { city: null })).toEqual(['city']);
  });

  it('takes the patch that fills it, or a stored value', () => {
    expect(update(row({ sameAddress: true }), { sameAddress: false, city: 'Lyon' })).toEqual([]);
    expect(update(row({ sameAddress: true, city: 'Lyon' }), { sameAddress: false })).toEqual([]);
  });

  it('an undefined value is not a write', () => {
    expect(update(row({ sameAddress: false, city: 'Lyon' }), { note: 'n', city: undefined })).toEqual([]);
  });

  it('a row already missing it still takes another change', () => {
    expect(update(row({ sameAddress: false }), { note: 'n' })).toEqual([]);
  });

  it('a row leaving draft holds it', () => {
    expect(update(row({ status: 'draft', sameAddress: false }), { status: 'available' })).toEqual(['city']);
  });

  it('a delete asks nothing', () => {
    const stored = row({ sameAddress: false });
    const write = writeSchemasFor(schemas, descriptor, { op: 'update', caller: user, values: { status: 'deleted' }, stored });
    expect(prepareRemove(write, stored.id).ok).toBe(true);
  });
});

describe('who and what the rule reads', () => {
  it('server code (no caller) supplies every field', () => {
    const values = { sameAddress: false };
    expect(requiredByConditions(descriptor, { op: 'create', values })).toEqual(['city', 'review']);
    expect(writeSchemasFor(schemas, descriptor, { op: 'create', values: { sameAddress: true } })).toBe(schemas);
  });

  it('a condition on a value the row does not hold is judged only where that value is', () => {
    // `inCreation` is a tick of the form, never stored: the row cannot tell why `siret` is empty.
    const demanded = (values: Record<string, unknown>) =>
      requiredByConditions(descriptor, { op: 'create', values: { sameAddress: true, ...values } });
    expect(demanded({})).toEqual([]);
    expect(demanded({ inCreation: true })).toEqual([]);
    expect(demanded({ inCreation: false })).toEqual(['siret']);
  });
});
