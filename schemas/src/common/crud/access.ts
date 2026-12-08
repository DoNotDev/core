// packages/core/schemas/src/common/crud/access.ts

/**
 * @fileoverview CRUD write access rule
 * @description The one write check of every write site that is not the database: the
 * Supabase CRUD Edge functions, the Firebase CRUD functions and the Supabase client adapter
 * (before it sends a write). It translates the entity descriptor (`describeEntity(entity)`:
 * `access` and each field's `editRule`), the same data the generated SQL translates into
 * row-level security (role per operation, owner condition) and the editable guard trigger,
 * so a write the database would refuse is refused here first, with the field and the rule.
 *
 * Rules, for a caller of role `role` and id `uid`:
 * 1. Role: the caller reaches `access.roles[op]` (`hasRoleAccess`; `guest` admits anyone).
 * 2. Rows (caller below admin): a create leaves every one of `access.owners` empty or sets
 *    it to the caller's id (no row is created for another owner; `createdById`, stamped with
 *    the caller by the backend, is not read); an update / delete with the stored row needs
 *    one of `access.owners` holding the caller's id, and an update must leave one holding it
 *    (no hand-off to another owner, the database's `WITH CHECK`). A stored row that carries
 *    none of the owner fields (a client's cached row its role reads partly) leaves the owner
 *    check to the database. No owner fields: updates and deletes refused (only admins change
 *    those rows).
 * 3. Fields (create / update): every sent field of `access.checked` (a `<field>I18n`
 *    companion counts as its field) follows its `editRule` for the operation: a `{ role }`
 *    rule needs that role (admins included: an `editable: 'super'` field is super's); a
 *    `{ locked }` rule admits admin and above only. A create counts a field as written when
 *    its value is not null / undefined (a companion: not an empty object); an update with
 *    the stored row counts it when the value changes (deep equality), without the stored row
 *    whenever it is sent.
 * 4. Removal: an update setting the removed status (`REMOVED_STATUS`, what `remove(id)`
 *    writes) on a row not removed yet is a delete: the caller reaches `access.delete`.
 * Base fields (`WRITE_CHECK_EXEMPT_FIELDS`: id, timestamps, author ids, status) and keys the
 * entity does not have are left to the CRUD rules (`prepareCreate` / `prepareUpdate`);
 * `status` is checked like a field when the entity declares its rule
 * (`fields.status.editable`), except the default status on create and a removal (rule 4).
 *
 * Isomorphic code (client and server).
 *
 * @version 0.1.0
 * @since 0.3.16
 * @author AMBROISE PARK Consulting
 */

import {
  BACKEND_GENERATED_FIELD_NAMES,
  DEFAULT_STATUS,
  DoNotDevError,
  ERROR_CODES,
  REMOVED_STATUS,
} from '@donotdev/types';
import { hasRoleAccess } from '@donotdev/utils/server';

import { reachesEditRule, type EntityDescriptor } from '../fieldSemantics';

/** Operation a write check is made for. */
export type WriteAccessOperation = 'create' | 'update' | 'delete';

/** One write to check ({@link writeAccessRefusal}). */
export interface WriteAccessCheck {
  /** Operation */
  op: WriteAccessOperation;
  /** Caller role (`'guest'` without a session) */
  role: string;
  /** Caller id (`null` without a session) */
  uid: string | null;
  /** create / update: the values sent, keyed by entity field name */
  values?: Readonly<Record<string, unknown>>;
  /**
   * update / delete: the stored row, keyed by entity field name. Needed for the owner
   * check (left to the database without it, or when the row carries no owner field) and to
   * count only changed values on update.
   */
  stored?: Readonly<Record<string, unknown>> | null;
}

/** Why a write is refused. */
export interface WriteAccessRefusal {
  /** `role`: below `access.roles[op]`; `owner`: not an owner of the row; `field`: a field written against its rule */
  reason: 'role' | 'owner' | 'field';
  /** The field written against its rule (`reason: 'field'`) */
  field?: string;
  /** The rule: the role needed, or the lock (`never`, `program`, `derived`, `technical`, `create-only`) */
  rule?: string;
  /** Message naming the entity, the field and the fix */
  message: string;
}

/** Fields the backend stamps whatever a client sends (`createdById`: the caller). */
const STAMPED: ReadonlySet<string> = new Set(BACKEND_GENERATED_FIELD_NAMES);

/** Role from which the write check lets a caller through locks and owner checks. */
const TRUSTED_ROLE = 'admin';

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
  rule: string
): WriteAccessRefusal {
  const what = rule.startsWith('editable ')
    ? `needs ${rule}`
    : `is locked (${rule}): only admins and server code write it`;
  return {
    reason: 'field',
    field,
    rule: rule.startsWith('editable ') ? rule.slice('editable '.length) : rule,
    message: `${descriptor.name}.${field} ${what}; role '${check.role}' may not write it on ${check.op}. Fix the field's editable declaration or move the write to server code.`,
  };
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
 *   op: 'update', role: 'user', uid, values: { credits: 10 }, stored,
 * });
 * refusal?.field; // 'credits'
 * refusal?.rule;  // 'admin'
 * ```
 *
 * @version 0.1.0
 * @since 0.3.16
 * @author AMBROISE PARK Consulting
 */
export function writeAccessRefusal(
  descriptor: EntityDescriptor,
  check: WriteAccessCheck
): WriteAccessRefusal | null {
  const { access } = descriptor;
  const required = access.roles[check.op];
  if (!hasRoleAccess(check.role, required)) {
    return {
      reason: 'role',
      rule: required,
      message: `${descriptor.name}: ${check.op} needs role '${required}' (access.${check.op}); the caller's role is '${check.role}'.`,
    };
  }
  const trusted = hasRoleAccess(check.role, TRUSTED_ROLE);

  // The stored row decides the owner check when it carries the owner fields (a client's
  // cached row may lack fields its role does not read: the database checks those rows)
  const ownedBy = (row: Readonly<Record<string, unknown>>): boolean =>
    check.uid !== null &&
    access.owners.some((field) => {
      const value = row[field];
      return value !== null && value !== undefined && String(value) === check.uid;
    });
  const stored = check.stored;
  const ownersKnown =
    stored != null && (access.owners.length === 0 || access.owners.some((field) => Object.hasOwn(stored, field)));
  if (!trusted && check.op !== 'create' && stored && ownersKnown) {
    if (!ownedBy(stored)) {
      return {
        reason: 'owner',
        rule: access.owners.length > 0 ? access.owners.join(' | ') : TRUSTED_ROLE,
        message:
          access.owners.length > 0
            ? `${descriptor.name}: only the row's owners (${access.owners.join(', ')}) or an admin may ${check.op} it.`
            : `${descriptor.name}: the entity declares no ownership.ownerFields, so only an admin may ${check.op} its rows.`,
      };
    }
    // Hand-off: after the update the caller must still own the row (the database's WITH CHECK)
    if (check.op === 'update' && check.values) {
      const after: Record<string, unknown> = { ...stored };
      for (const field of access.owners) {
        if (!STAMPED.has(field) && Object.hasOwn(check.values, field)) after[field] = check.values[field];
      }
      if (!ownedBy(after)) {
        return {
          reason: 'owner',
          rule: access.owners.join(' | '),
          message: `${descriptor.name}: only an admin may hand a row to another owner: after the update one of ${access.owners.join(', ')} must still be the caller's id.`,
        };
      }
    }
  }

  if (!trusted && check.op === 'create' && check.values) {
    const values = check.values;
    const other = access.owners.find((field) => {
      if (STAMPED.has(field)) return false;
      const value = values[field];
      return value !== null && value !== undefined && String(value) !== check.uid;
    });
    if (other !== undefined) {
      return {
        reason: 'owner',
        rule: access.owners.join(' | '),
        message: `${descriptor.name}: a row is created for its creator only: below admin, ${other} must be empty or the caller's id.`,
      };
    }
  }

  // A change to the removed status is a delete (CrudService.remove): access.delete decides
  const removes =
    check.op === 'update' &&
    check.values?.['status'] === REMOVED_STATUS &&
    check.stored?.['status'] !== REMOVED_STATUS;
  if (removes && !hasRoleAccess(check.role, access.roles.delete)) {
    return {
      reason: 'role',
      rule: access.roles.delete,
      message: `${descriptor.name}: setting status '${REMOVED_STATUS}' deletes the row: it needs role '${access.roles.delete}' (access.delete); the caller's role is '${check.role}'.`,
    };
  }

  if (check.op === 'delete' || !check.values) return null;
  const op = check.op === 'create' ? 'create' : 'edit';
  const checked = new Set(access.checked);
  const companions = companionsOf(descriptor);
  for (const [key, value] of Object.entries(check.values)) {
    const name = companions.get(key) ?? key;
    if (!checked.has(name)) continue;
    const field = descriptor.fields[name];
    if (!field) continue;
    const rule = field.editRule[op];
    if ('role' in rule) {
      if (reachesEditRule(rule, check.role)) continue;
    } else if (trusted) {
      continue;
    }
    if (check.op === 'create' && isUnset(value, key !== name)) continue;
    // status (a declared rule): the default status of a create and a removal are not its writes
    if (name === 'status' && ((check.op === 'create' && value === DEFAULT_STATUS) || removes)) continue;
    if (check.op === 'update' && check.stored && sameValue(check.stored[key], value)) continue;
    return refuseField(descriptor, check, name, 'role' in rule ? `editable ${rule.role}` : rule.locked);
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
 * assertCanWrite(describeEntity(entity), { op: 'create', role, uid, values: written });
 * ```
 *
 * @version 0.1.0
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
