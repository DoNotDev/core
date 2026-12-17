// packages/core/schemas/src/common/crud/writer.ts

/**
 * @fileoverview CRUD rule 9 (field behaviour comes from the entity): what a caller must send
 * @description A required field is demanded from a caller who supplies it, and only from
 * them. "Supplies" is the per-field write answer (`fieldSupplied` of `access.ts`, from
 * `fieldWriteOf`, the answer rule 5 and the forms' `editableFor` read too): the field's
 * `editRule` for the operation admits the caller on the created row or the stored row, and is
 * not a lock. A required field the caller does not supply is not demanded from that caller:
 * one it may not write stays refused when sent (rule 5); a locked one (`editable: false`,
 * `technical`, `create-only` on update) is filled by program, database or server code and is
 * demanded from nobody, admins included. Rules 5 (drafts) and 6 (status) are unchanged;
 * `status` keeps the status rules.
 *
 * A field required by a condition (`conditions.required`, while `conditions.visible` holds) follows
 * the same rule on the row the write makes ({@link requiredByConditions}): the values sent, or the
 * stored row with the patch. An update demands it only when the patch makes it missing (rule 2), or
 * when the row leaves draft. A condition reading a value the row does not hold (a form-only one,
 * never stored) is the form's alone. It has no database CHECK.
 *
 * {@link writeSchemasFor} gives the schemas the CRUD rules (`prepareCreate` /
 * `prepareUpdate`) validate a caller's write with: the entity's `create` / `update` schema
 * with the fields not supplied optional and the fields a condition demands refused while empty.
 * Every write site calls it: the server CRUD service with the verified caller; server code
 * (`createEntityStore`) without one, which supplies every field; forms and child-row grids with
 * the signed-in caller (UX only); the client CRUD service, which holds no verified caller, with
 * the guest (only what every caller must send).
 *
 * The stored row still holds every required field outside the statuses that may hold an incomplete row (`INCOMPLETE_STATUSES`): on Supabase
 * the generated `required` CHECK refuses it (`buildEntityChecks`, sqlChecks.ts); a store
 * without that check (Firestore: the Firebase CRUD functions, the Firebase bulk; the Vercel bulk passes rows through unchecked, W22)
 * refuses the row it is about to store with {@link storedRequiredIssues}.
 *
 * Performance: the required fields the rule reads are listed once per descriptor; a caller's
 * schema is built once per schema and set of fields it changes (any role, tier,
 * owner or tenant answer leading to the same set shares it).
 *
 * Isomorphic code (client and server).
 *
 * @version 0.1.0
 * @since 0.6.0
 * @author AMBROISE PARK Consulting
 */

import * as v from 'valibot';

import { DoNotDevError, INCOMPLETE_STATUSES, WRITE_CHECK_EXEMPT_FIELDS, type Caller } from '@donotdev/types';
import { evaluateFieldConditions, getConditionDependencies } from '@donotdev/utils/server';

import type { EntityDescriptor } from '../fieldSemantics';
import { createdRow, fieldSupplied } from './access';
import type { WriteIssue, WriteSchema, WriteSchemas } from './prepared';
import { statusOf } from './status';
import { updateCheck } from './update';

/** One caller's write: a create (the values sent) or an update (the stored row). */
export interface CallerWrite {
  /** Operation */
  op: 'create' | 'update';
  /** Who writes: the verified caller on the server, the signed-in user on the client; none: server code, which supplies every field */
  caller?: Caller;
  /** create: the values sent (owner and tenant rules read the row they make); update: the patch (conditions read the row it makes) */
  values?: Readonly<Record<string, unknown>>;
  /** update: the stored row (owner and tenant rules read it) */
  stored?: Readonly<Record<string, unknown>> | null;
}

/** Required fields the write rule covers (`access.checked`, `status` aside), per descriptor. */
const requiredCache = new WeakMap<EntityDescriptor, readonly string[]>();

function requiredChecked(descriptor: EntityDescriptor): readonly string[] {
  let names = requiredCache.get(descriptor);
  if (!names) {
    names = descriptor.access.checked.filter(
      (name) => name !== 'status' && descriptor.fields[name]?.required === 'always'
    );
    requiredCache.set(descriptor, names);
  }
  return names;
}

/**
 * The required fields a caller does not supply for this write (CRUD rule 9,
 * `fieldSupplied`): not demanded from them. One it may not write is refused when sent
 * (rule 5); a locked one is demanded from nobody (an admin may still send it).
 *
 * @param descriptor - `describeEntity(entity)`
 * @param write - Operation, caller, values (create) or stored row (update)
 * @returns Field names, in the entity's order (empty: every required field is demanded)
 *
 * @example
 * ```typescript
 * // contact: name required, editable 'admin'; access.create 'guest'
 * unwritableRequired(describeEntity(contact), { op: 'create', caller: guestCaller(), values }); // ['name']
 * ```
 *
 * @version 0.2.0
 * @since 0.6.0
 * @author AMBROISE PARK Consulting
 */
export function unwritableRequired(descriptor: EntityDescriptor, write: CallerWrite): string[] {
  const names = requiredChecked(descriptor);
  return names.length === 0 ? [] : names.filter((name) => !supplies(descriptor, write, name));
}

/** True when the write's caller supplies the field (`fieldSupplied`); server code (no caller) supplies them all. */
function supplies(descriptor: EntityDescriptor, write: CallerWrite, name: string): boolean {
  const { caller, op, values, stored } = write;
  if (!caller) return true;
  const row = op === 'create' ? createdRow(descriptor, { caller, values }) : (stored ?? undefined);
  return fieldSupplied(descriptor, caller, op, name, row);
}

/** A required field a stored row holds outside the statuses that may hold an incomplete row. */
export interface StoredRequirement {
  /** Field name */
  readonly name: string;
  /** Text kind: `''` counts as empty, as `null` does */
  readonly text: boolean;
}

const BASE_FIELDS: ReadonlySet<string> = new Set(WRITE_CHECK_EXEMPT_FIELDS);
const INCOMPLETE: ReadonlySet<string> = new Set(INCOMPLETE_STATUSES);
const storedCache = new WeakMap<EntityDescriptor, readonly StoredRequirement[]>();

/**
 * The required fields every stored row holds outside the statuses that may hold an incomplete row:
 * each field with `required: 'always'`, base fields aside (`WRITE_CHECK_EXEMPT_FIELDS`: id,
 * timestamps, author ids, status). The rule of the generated `required` CHECK on Supabase
 * (`buildEntityChecks`, sqlChecks.ts: `status IN (incomplete) OR col IS NOT NULL [AND col <> '']`);
 * a parity test keeps the two lists equal.
 *
 * @param descriptor - `describeEntity(entity)`
 * @returns The requirements, in the entity's order (cached per descriptor)
 *
 * @version 0.1.0
 * @since 0.6.0
 * @author AMBROISE PARK Consulting
 */
export function storedRequired(descriptor: EntityDescriptor): readonly StoredRequirement[] {
  let list = storedCache.get(descriptor);
  if (!list) {
    list = Object.entries(descriptor.fields)
      .filter(([name, field]) => !BASE_FIELDS.has(name) && field.required === 'always')
      .map(([name, field]) => ({ name, text: field.value.kind === 'text' }));
    storedCache.set(descriptor, list);
  }
  return list;
}

/** Whether a stored value is empty for a requirement (`null` / absent; text: `''` too). */
function isEmptyStored(value: unknown, text: boolean): boolean {
  return value === null || value === undefined || (text && value === '');
}

/**
 * Why a row about to be stored breaks the required rule outside the statuses that may hold an incomplete row
 * ({@link storedRequired}): what the Supabase `required` CHECK refuses, for a store without
 * one (Firestore). The CRUD rules no longer demand a required field from a caller who does
 * not supply it (CRUD rule 9): server code, or an admin, must fill it before the row leaves a
 * status that may hold one. The server write sites throw them as their validation error
 * (`assertStoredRow`, `@donotdev/functions` written.ts, as `writtenOf` does for the rules).
 *
 * @param descriptor - `describeEntity(entity)`
 * @param row - The whole row as it will be stored: the created row, or the stored row with
 *   the update's written values
 * @returns One issue per empty required field (`path[0].key` the field), in the entity's
 *   order; empty when the row holds them all or its status may hold an incomplete row (`INCOMPLETE_STATUSES`: draft, deleted)
 *
 * @example
 * ```typescript
 * storedRequiredIssues(descriptor, { ...stored, ...written }); // [] when the row is complete
 * ```
 *
 * @version 0.1.0
 * @since 0.6.0
 * @author AMBROISE PARK Consulting
 */
export function storedRequiredIssues(
  descriptor: EntityDescriptor,
  row: Readonly<Record<string, unknown>>
): WriteIssue[] {
  const status = statusOf(row);
  if (status !== null && INCOMPLETE.has(status)) return [];
  return storedRequired(descriptor)
    .filter(({ name, text }) => isEmptyStored(row[name], text))
    .map(({ name }) => storedIssue(descriptor, row, name));
}

/** The issue of a required field missing from a stored row (a Valibot issue, as the rules give). */
function storedIssue(
  descriptor: EntityDescriptor,
  row: Readonly<Record<string, unknown>>,
  name: string
): WriteIssue {
  const value = row[name];
  return {
    kind: 'validation',
    type: 'required',
    input: value,
    expected: 'a value',
    received: value === '' ? '""' : String(value),
    message: `${descriptor.name}.${name} is required outside draft and deleted rows; the caller does not supply it, so server code must fill it before the row is stored`,
    path: [{ type: 'object', origin: 'value', input: row, key: name, value }],
  };
}

/** A field required by a condition, with the values its conditions read that are no field of the entity. */
interface ConditionalField {
  readonly name: string;
  readonly formOnly: readonly string[];
}

/** Fields required by a condition that the write rule covers, per descriptor. */
const conditionalCache = new WeakMap<EntityDescriptor, readonly ConditionalField[]>();

function conditionalChecked(descriptor: EntityDescriptor): readonly ConditionalField[] {
  let fields = conditionalCache.get(descriptor);
  if (!fields) {
    fields = descriptor.access.checked
      .filter((name) => descriptor.fields[name]?.required === 'conditional')
      .map((name) => {
        const { visible, required } = descriptor.fields[name]?.conditions ?? {};
        const read = [visible, required].flatMap((condition) => (condition ? [...getConditionDependencies(condition)] : []));
        return { name, formOnly: read.map((path) => path.split('.')[0]!).filter((root) => !(root in descriptor.fields)) };
      });
    conditionalCache.set(descriptor, fields);
  }
  return fields;
}

/**
 * The fields this write leaves empty although their conditions require them on the row it makes
 * (`conditions.required`, while `conditions.visible` holds), among those the caller supplies.
 * An update names only those its patch makes missing, or every one when the row leaves draft;
 * none without the stored row and the patch, which give the row. A condition reading a value that
 * is no field of the entity (a form-only one) is judged only where that value is: in the form.
 *
 * @param descriptor - `describeEntity(entity)`
 * @param write - Operation, caller, values sent (create) or stored row and patch (update)
 * @returns Field names, in the entity's order
 *
 * @example
 * ```typescript
 * // shippingCity: conditions.required = when('sameAddress').notEquals(true)
 * requiredByConditions(describeEntity(account), { op: 'create', caller, values: { sameAddress: false } }); // ['shippingCity']
 * ```
 *
 * @version 0.1.0
 * @since 0.6.0
 * @author AMBROISE PARK Consulting
 */
export function requiredByConditions(descriptor: EntityDescriptor, write: CallerWrite): string[] {
  const fields = conditionalChecked(descriptor);
  if (fields.length === 0 || !write.values) return [];
  if (write.op === 'update' && !write.stored) return [];
  const stored = write.op === 'update' ? (write.stored ?? null) : null;
  // An undefined value is not a write: the stored one stays.
  const row: Record<string, unknown> = {
    ...stored,
    ...Object.fromEntries(Object.entries(write.values).filter(([, value]) => value !== undefined)),
  };
  const onlyNew = stored !== null && !updateCheck(write.values, stored).whole;
  const missing = (name: string, values: Record<string, unknown>): boolean => {
    const field = descriptor.fields[name];
    const state = evaluateFieldConditions(field?.conditions, values);
    return state.visible && state.required && isEmptyStored(values[name], field?.value.kind === 'text');
  };
  return fields
    .filter(
      ({ name, formOnly }) =>
        formOnly.every((value) => value in row) &&
        missing(name, row) &&
        !(onlyNew && missing(name, { ...stored })) &&
        supplies(descriptor, write, name)
    )
    .map(({ name }) => name);
}

/** A caller's schema per base schema, keyed by the fields it does not demand and those a condition demands. */
const narrowedCache = new WeakMap<WriteSchema, Map<string, WriteSchema>>();

/** What {@link narrow} reads on an object schema. */
interface ObjectSchemaParts {
  type?: unknown;
  entries?: Record<string, WriteSchema & { visibility?: unknown }>;
  pipe?: unknown;
  metadata?: unknown;
}

/** A field a condition demands: there and filled. Its value rules run once it is. */
const filled = () => v.custom<unknown>((value) => !isEmptyStored(value, true), 'Required');

/**
 * `schema` with each of `optional` optional and nullable (left out, or `null`: not written by
 * this caller) and each of `demanded` refused while empty; every other entry, the object kind
 * and the metadata kept.
 *
 * @throws {DoNotDevError} `internal` when the schema is not a plain object schema
 *   (`createSchemas(entity)`): its fields cannot be changed one by one
 */
function narrow(schema: WriteSchema, optional: readonly string[], demanded: readonly string[]): WriteSchema {
  const key = `${optional.join(',')}|${demanded.join(',')}`;
  let byNames = narrowedCache.get(schema);
  const cached = byNames?.get(key);
  if (cached) return cached;

  const parts = schema as unknown as ObjectSchemaParts;
  if ((parts.type !== 'object' && parts.type !== 'strict_object') || !parts.entries || parts.pipe !== undefined) {
    throw new DoNotDevError(
      `CRUD rule 9: the write schema must be an object schema without pipe (createSchemas(entity)) to change ${[...optional, ...demanded].join(', ')}.`,
      'internal'
    );
  }
  const entries = { ...parts.entries };
  const replace = (name: string, change: (entry: WriteSchema) => WriteSchema): void => {
    const entry = entries[name];
    if (!entry) return;
    entries[name] = Object.assign(
      change(entry),
      entry.visibility !== undefined ? { visibility: entry.visibility } : {}
    );
  };
  for (const name of optional) replace(name, (entry) => v.optional(v.nullable(entry)));
  for (const name of demanded) replace(name, filled);
  const object = parts.type === 'strict_object' ? v.strictObject(entries) : v.object(entries);
  const narrowed: WriteSchema = parts.metadata !== undefined ? Object.assign(object, { metadata: parts.metadata }) : object;

  if (!byNames) {
    byNames = new Map();
    narrowedCache.set(schema, byNames);
  }
  byNames.set(key, narrowed);
  return narrowed;
}

/**
 * The schemas a caller's write is validated with (CRUD rule 9): `schemas` with, on create
 * the `create` schema, on update the `update` schema, leaving optional the required fields
 * the caller does not supply ({@link unwritableRequired}), and refusing the fields a condition
 * requires that the write leaves empty ({@link requiredByConditions}). `draft` is unchanged. Pass the
 * result to `prepareCreate` / `prepareUpdate`, and to the adapter as the write's schema. A
 * store without a database `required` check refuses the row with {@link storedRequiredIssues}.
 *
 * @param schemas - `createSchemas(entity)` (or its create / draft / update schemas)
 * @param descriptor - `describeEntity(entity)`
 * @param write - Operation, caller, values (create) or stored row and patch (update)
 * @returns `schemas` itself when no field differs from them, else a copy with the
 *   caller's schema (built once per schema and field set)
 * @throws {DoNotDevError} `internal` when the operation's schema is missing, or is not a
 *   plain object schema and a field must change
 *
 * @example
 * ```typescript
 * const schemas = writeSchemasFor(target.schemas, describeEntity(entity), { op: 'create', caller, values });
 * const row = assertWrite(prepareCreate(schemas, values), 'create(contacts)');
 * ```
 *
 * @version 0.1.0
 * @since 0.6.0
 * @author AMBROISE PARK Consulting
 */
export function writeSchemasFor<S extends Partial<WriteSchemas>>(
  schemas: S,
  descriptor: EntityDescriptor,
  write: CallerWrite
): S {
  const key = write.op === 'create' ? 'create' : 'update';
  const schema: WriteSchema | undefined = schemas[key];
  if (!schema) {
    throw new DoNotDevError(`CRUD rule 9: ${write.op} of ${descriptor.name} needs its '${key}' schema.`, 'internal');
  }
  const optional = unwritableRequired(descriptor, write);
  const demanded = requiredByConditions(descriptor, write);
  if (optional.length === 0 && demanded.length === 0) return schemas;
  return { ...schemas, [key]: narrow(schema, optional, demanded) };
}
