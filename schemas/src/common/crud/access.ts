// packages/core/schemas/src/common/crud/access.ts

/**
 * @fileoverview CRUD write access rule
 * @description The one write check of every write site that is not the database: the CRUD
 * service (Supabase Edge, Firebase, Vercel functions) and the client adapter before it sends
 * a write. It translates the entity descriptor (`describeEntity(entity)`: the normalized
 * audiences of `access`, the tenant field and each field's `editRule`), the same data the
 * generated database rules translate, so a write the database would refuse is refused here
 * first, with the field and the rule.
 *
 * Rules, for a {@link Caller}:
 * 0. View: a read-only view entity (`view`) is never written ({@link assertNotView}).
 * 1. Tenant (scoped entity, caller below admin): the row's tenant (`scope` field) is one of
 *    the caller's tenants (memberships, a visitor's site tenant): the created row, the
 *    stored row, and an updated row after the update.
 * 2. Audience: the caller passes `access.audience[op]` (`audienceVerdict`) on the row: the
 *    created row (owner fields the backend stamps count as the caller's), the stored row on
 *    update / delete, and an updated row after the update (no hand-off out of the audience,
 *    the database's `WITH CHECK`). A stored row missing the owner / tenant fields a rule
 *    reads (a client's cached row its audience reads partly), or no stored row, leaves those
 *    rules to the database.
 * 3. Owners (caller below admin): a create leaves every one of `access.owners` empty or sets
 *    it to the caller's id (no row is created for another owner; `createdById`, stamped with
 *    the caller by the backend, is not read).
 * 4. Removal: an update setting the removed status (`REMOVED_STATUS`, what `remove(id)`
 *    writes) on a row not removed yet is a delete: the caller passes `access.delete`.
 * 5. Fields (create / update): every sent field of `access.checked` (a `<field>I18n`
 *    companion counts as its field) follows its `editRule` for the operation: an
 *    `{ audience }` rule admits the caller on the row (admins included: an `editable:
 *    'super'` field is super's); a `{ locked }` rule admits admin and above only. A create
 *    counts a field as written when its value is not null / undefined (a companion: not an
 *    empty object); an update with the stored row counts it when the value changes (deep
 *    equality), without the stored row whenever it is sent. The same answer per field
 *    (`fieldWriteOf`, fieldSemantics) decides what a caller must send (CRUD rule 9,
 *    `fieldSupplied`, `writeSchemasFor`: a locked field is demanded from nobody).
 * Base fields (`WRITE_CHECK_EXEMPT_FIELDS`: id, timestamps, author ids, status) and keys the
 * entity does not have are left to the CRUD rules (`prepareCreate` / `prepareUpdate`);
 * `status` is checked like a field when the entity declares its rule
 * (`fields.status.editable`), except the default status on create and a removal (rule 4).
 *
 * Isomorphic code (client and server).
 *
 * @version 0.2.1
 * @since 0.3.16
 * @author AMBROISE PARK Consulting
 */

import {
  BACKEND_GENERATED_FIELD_NAMES,
  DEFAULT_STATUS,
  DoNotDevError,
  ERROR_CODES,
  REMOVED_STATUS,
  type Caller,
} from '@donotdev/types';
import {
  audienceVerdict,
  describeAudience,
  isAdminCaller,
  scopeVerdict,
  type AudienceRow,
  type AudienceVerdict,
} from '@donotdev/utils/server';

import { fieldWriteOf, type EntityDescriptor, type FieldWrite } from '../fieldSemantics';

/** Operation a write check is made for. */
export type WriteAccessOperation = 'create' | 'update' | 'delete';

/** One write to check ({@link writeAccessRefusal}). */
export interface WriteAccessCheck {
  /** Operation */
  op: WriteAccessOperation;
  /** Who writes */
  caller: Caller;
  /** create / update: the values sent, keyed by entity field name */
  values?: Readonly<Record<string, unknown>>;
  /**
   * update / delete: the stored row, keyed by entity field name. Needed for the owner and
   * tenant rules (left to the database without it, or when the row lacks the fields they
   * read) and to count only changed values on update.
   */
  stored?: Readonly<Record<string, unknown>> | null;
}

/** Why a write is refused. */
export interface WriteAccessRefusal {
  /**
   * `view`: a read-only view entity; `audience`: not admitted by `access[op]`; `scope`: a row
   * outside the caller's tenants; `owner`: a row created for, or handed to, someone else;
   * `field`: a field written against its rule
   */
  reason: 'view' | 'audience' | 'scope' | 'owner' | 'field';
  /** The field written against its rule (`reason: 'field'`) */
  field?: string;
  /**
   * The rule: the audience (`access.<op>`, `describeAudience`), the owner fields, the tenant
   * field, or the field's rule (an audience, or the lock: `never`, `program`, `technical`,
   * `create-only`)
   */
  rule?: string;
  /** Message naming the entity, the field and the fix */
  message: string;
}

/** Fields the backend stamps whatever a client sends (`createdById`: the caller). */
const STAMPED: ReadonlySet<string> = new Set(BACKEND_GENERATED_FIELD_NAMES);

/** Field each `<field>I18n` companion follows, per descriptor. */
const companionsCache = new WeakMap<EntityDescriptor, ReadonlyMap<string, string>>();

function companionsOf(descriptor: EntityDescriptor): ReadonlyMap<string, string> {
  let map = companionsCache.get(descriptor);
  if (!map) {
    const entries: [string, string][] = [];
    for (const [name, field] of Object.entries(descriptor.fields)) {
      if (field.companion) entries.push([field.companion, name]);
    }
    map = new Map(entries);
    companionsCache.set(descriptor, map);
  }
  return map;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Deep equality of stored and sent values (key order ignored). */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if ((a === null || a === undefined) && (b === null || b === undefined)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => sameValue(item, b[i]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) if (!sameValue(a[key], b[key])) return false;
    return true;
  }
  return false;
}

/** Whether a create leaves the value unset (null / undefined; a companion: no language). */
function isUnset(value: unknown, companion: boolean): boolean {
  if (value === null || value === undefined) return true;
  return companion && isPlainObject(value) && Object.keys(value).length === 0;
}

function refuseField(
  descriptor: EntityDescriptor,
  check: WriteAccessCheck,
  field: string,
  rule: string,
  locked: boolean
): WriteAccessRefusal {
  const what = locked ? `is locked (${rule}): only admins and server code write it` : `needs editable ${rule}`;
  return {
    reason: 'field',
    field,
    rule,
    message: `${descriptor.name}.${field} ${what}; the caller (role '${check.caller.role}', tier '${check.caller.tier}') may not write it on ${check.op}. Fix the field's editable declaration or move the write to server code.`,
  };
}

/**
 * The row a create makes, as rules read it: the values sent, the owner fields the backend
 * stamps (`createdById`) set to the caller, every owner and tenant field present (empty
 * when not sent). Shared with the caller's write schemas (`writer.ts`).
 */
export function createdRow(
  descriptor: EntityDescriptor,
  check: Pick<WriteAccessCheck, 'caller' | 'values'>
): AudienceRow {
  const row: Record<string, unknown> = { ...check.values };
  for (const field of descriptor.access.owners) {
    row[field] = STAMPED.has(field) ? check.caller.uid : (check.values?.[field] ?? null);
  }
  const scope = descriptor.access.scope;
  if (scope !== null) row[scope] = check.values?.[scope] ?? null;
  return row;
}

/** The row after an update: the stored row with the sent values (stamped fields kept). */
function updatedRow(stored: AudienceRow, values: Readonly<Record<string, unknown>>): AudienceRow {
  const after: Record<string, unknown> = { ...stored };
  for (const [key, value] of Object.entries(values)) {
    if (!STAMPED.has(key)) after[key] = value;
  }
  return after;
}

function refuseScope(descriptor: EntityDescriptor, check: WriteAccessCheck, after: boolean): WriteAccessRefusal {
  const scope = descriptor.access.scope ?? '';
  return {
    reason: 'scope',
    rule: scope,
    message: after
      ? `${descriptor.name}: only an admin moves a row to a tenant the caller is not a member of (${scope}).`
      : `${descriptor.name}: the row's tenant (${scope}) is not one of the caller's tenants.`,
  };
}

function refuseAudience(
  descriptor: EntityDescriptor,
  check: WriteAccessCheck,
  op: WriteAccessOperation,
  after: boolean
): WriteAccessRefusal {
  const rule = describeAudience(descriptor.access.audience[op]);
  return {
    reason: 'audience',
    rule,
    message: after
      ? `${descriptor.name}: after the update the caller must still pass access.update ${rule}: only an admin hands a row out of the caller's reach.`
      : `${descriptor.name}: ${op} needs access.${op} ${rule}; the caller (role '${check.caller.role}', tier '${check.caller.tier}') does not pass it on this row.`,
  };
}

/** `no` refuses; `yes` and `row` (left to the database) let the write go on. */
function refused(verdict: AudienceVerdict): boolean {
  return verdict === 'no';
}

/** The caller's write of a field ({@link fieldWriteOf}), null for a field the entity does not have. */
function writeOfField(
  descriptor: EntityDescriptor,
  caller: Caller,
  op: 'create' | 'update',
  name: string,
  row: AudienceRow | undefined
): FieldWrite | null {
  const field = descriptor.fields[name];
  if (!field) return null;
  return fieldWriteOf(field.editRule[op === 'create' ? 'create' : 'edit'], caller, descriptor.access, row);
}

/**
 * Whether the caller may send a field of the entity (rule 5): its `editRule` for the
 * operation is an `{ audience }` the caller passes on the row (an answer that needs row
 * values not given is left to the database: may), or a `{ locked }` rule and the caller is
 * admin or above. Derived with {@link fieldSupplied} from one answer (`fieldWriteOf`).
 *
 * @param descriptor - `describeEntity(entity)`
 * @param caller - Who writes
 * @param op - `create` or `update`
 * @param name - The field (a key of `descriptor.fields`)
 * @param row - The row the rule reads: the created row on create, the stored row on update
 * @returns True when the caller may send it
 *
 * @version 0.2.0
 * @since 0.6.0
 */
export function fieldWritable(
  descriptor: EntityDescriptor,
  caller: Caller,
  op: 'create' | 'update',
  name: string,
  row: AudienceRow | undefined
): boolean {
  const write = writeOfField(descriptor, caller, op, name, row);
  return write !== null && !refused(write.verdict);
}

/**
 * Whether the caller supplies a field of the entity: the value is its input (or a derived
 * value the app writes with the row) and it may send it. What CRUD rule 9 demands of a
 * required field (`writeSchemasFor`). A locked field (`editable: false`, `technical`,
 * `create-only` on update, write class `never`) is filled by program, database or server
 * code: supplied by nobody, admins included, though an admin may still send it (rule 5,
 * {@link fieldWritable}). Both read one answer per field (`fieldWriteOf`, fieldSemantics),
 * as the forms' `editableFor` does.
 *
 * @param descriptor - `describeEntity(entity)`
 * @param caller - Who writes
 * @param op - `create` or `update`
 * @param name - The field (a key of `descriptor.fields`)
 * @param row - The row the rule reads: the created row on create, the stored row on update
 * @returns True when the caller supplies it
 *
 * @example
 * ```typescript
 * // reference: required, editable: false
 * fieldWritable(descriptor, admin, 'create', 'reference', row); // true: an admin may send it
 * fieldSupplied(descriptor, admin, 'create', 'reference', row); // false: demanded from nobody
 * ```
 *
 * @version 0.1.0
 * @since 0.6.0
 */
export function fieldSupplied(
  descriptor: EntityDescriptor,
  caller: Caller,
  op: 'create' | 'update',
  name: string,
  row: AudienceRow | undefined
): boolean {
  const write = writeOfField(descriptor, caller, op, name, row);
  return write !== null && write.by !== 'locked' && !refused(write.verdict);
}

/**
 * Why a write is refused by the entity's access rule, or null when it is allowed.
 *
 * @param descriptor - `describeEntity(entity)`
 * @param check - Operation, caller, values, stored row
 * @returns The refusal (reason, field, rule, message), or null
 *
 * @example
 * ```typescript
 * const refusal = writeAccessRefusal(describeEntity(profileEntity), {
 *   op: 'update', caller, values: { credits: 10 }, stored,
 * });
 * refusal?.field; // 'credits'
 * refusal?.rule;  // 'admin'
 * ```
 *
 * @version 0.2.0
 * @since 0.3.16
 * @author AMBROISE PARK Consulting
 */
export function writeAccessRefusal(
  descriptor: EntityDescriptor,
  check: WriteAccessCheck
): WriteAccessRefusal | null {
  // 0. A view is read-only
  if (descriptor.view !== undefined) {
    return { reason: 'view', message: viewWriteMessage(descriptor.name, check.op) };
  }

  const { access } = descriptor;
  const { caller } = check;
  const trusted = isAdminCaller(caller);
  const stored = check.stored ?? undefined;
  const created = check.op === 'create' ? createdRow(descriptor, check) : undefined;
  const after = check.op === 'update' && stored && check.values ? updatedRow(stored, check.values) : undefined;
  // The row the operation's rules read: the created row, else the stored row
  const subject = created ?? stored;

  // 1. Tenant
  if (refused(scopeVerdict(caller, access, subject))) return refuseScope(descriptor, check, false);
  if (after && refused(scopeVerdict(caller, access, after))) return refuseScope(descriptor, check, true);

  // 2. Audience, on the row and (update) on the row after it
  const verdict = audienceVerdict(access.audience[check.op], caller, access, subject);
  if (refused(verdict)) return refuseAudience(descriptor, check, check.op, false);
  if (after && verdict === 'yes' && refused(audienceVerdict(access.audience.update, caller, access, after))) {
    return refuseAudience(descriptor, check, 'update', true);
  }

  // 3. Below admin, a row is created for its creator only
  if (!trusted && check.op === 'create' && check.values) {
    const values = check.values;
    const other = access.owners.find((field) => {
      if (STAMPED.has(field)) return false;
      const value = values[field];
      return value !== null && value !== undefined && String(value) !== caller.uid;
    });
    if (other !== undefined) {
      return {
        reason: 'owner',
        rule: access.owners.join(' | '),
        message: `${descriptor.name}: a row is created for its creator only: below admin, ${other} must be empty or the caller's id.`,
      };
    }
  }

  // 4. A change to the removed status is a delete (CrudService.remove): access.delete decides
  const removes =
    check.op === 'update' &&
    check.values?.['status'] === REMOVED_STATUS &&
    check.stored?.['status'] !== REMOVED_STATUS;
  if (removes && refused(audienceVerdict(access.audience.delete, caller, access, stored))) {
    const rule = describeAudience(access.audience.delete);
    return {
      reason: 'audience',
      rule,
      message: `${descriptor.name}: setting status '${REMOVED_STATUS}' deletes the row: it needs access.delete ${rule}; the caller (role '${caller.role}') does not pass it.`,
    };
  }

  // 5. Fields
  if (check.op === 'delete' || !check.values) return null;
  const checked = new Set(access.checked);
  const companions = companionsOf(descriptor);
  for (const [key, value] of Object.entries(check.values)) {
    const name = companions.get(key) ?? key;
    if (!checked.has(name)) continue;
    const field = descriptor.fields[name];
    if (!field) continue;
    if (fieldWritable(descriptor, caller, check.op, name, subject)) continue;
    const rule = field.editRule[check.op === 'create' ? 'create' : 'edit'];
    if (check.op === 'create' && isUnset(value, key !== name)) continue;
    // status (a declared rule): the default status of a create and a removal are not its writes
    if (name === 'status' && ((check.op === 'create' && value === DEFAULT_STATUS) || removes)) continue;
    if (check.op === 'update' && check.stored && sameValue(check.stored[key], value)) continue;
    return 'audience' in rule
      ? refuseField(descriptor, check, name, describeAudience(rule.audience), false)
      : refuseField(descriptor, check, name, rule.locked, true);
  }
  return null;
}

/**
 * Throws when the entity's access rule refuses the write ({@link writeAccessRefusal}).
 *
 * @param descriptor - `describeEntity(entity)`
 * @param check - Operation, caller, values, stored row
 * @throws {DoNotDevError} `permission-denied`, `details: { collection, op, reason, field, rule }`
 *
 * @example
 * ```typescript
 * assertCanWrite(describeEntity(entity), { op: 'create', caller, values: written });
 * ```
 *
 * @version 0.2.0
 * @since 0.3.16
 * @author AMBROISE PARK Consulting
 */
export function assertCanWrite(
  descriptor: EntityDescriptor,
  check: WriteAccessCheck
): void {
  const refusal = writeAccessRefusal(descriptor, check);
  if (!refusal) return;
  throw new DoNotDevError(refusal.message, ERROR_CODES.PERMISSION_DENIED, {
    details: {
      collection: descriptor.collection,
      op: check.op,
      reason: refusal.reason,
      ...(refusal.field !== undefined && { field: refusal.field }),
      ...(refusal.rule !== undefined && { rule: refusal.rule }),
    },
  });
}

/** The message of a write to a read-only view entity. */
function viewWriteMessage(entityName: string, op: string): string {
  return `${entityName} is a read-only view (view): no ${op}. Write to the tables it selects from.`;
}

/**
 * Refuses any write to a read-only view entity (`view`), whoever writes. Every write site
 * calls it before anything else: the client adapters' service writes (`serviceWrites`), the
 * CRUD service's write pipeline and bulk, {@link writeAccessRefusal} (rule 0).
 *
 * @param entity - The entity (its name, collection and `view`)
 * @param op - The write (`create`, `update`, `delete`, `bulk`)
 * @throws {DoNotDevError} `permission-denied`, `details.reason` `view`, on a view entity
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */
export function assertNotView(
  entity: { readonly name: string; readonly collection: string; readonly view?: string },
  op: WriteAccessOperation | 'bulk'
): void {
  if (entity.view === undefined) return;
  throw new DoNotDevError(viewWriteMessage(entity.name, op), ERROR_CODES.PERMISSION_DENIED, {
    details: { collection: entity.collection, op, reason: 'view' },
  });
}
