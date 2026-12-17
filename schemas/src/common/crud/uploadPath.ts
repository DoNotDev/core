// packages/core/schemas/src/common/crud/uploadPath.ts

/**
 * @fileoverview Paths of entity files and who writes them
 * @description An entity file is stored at `<collection>/[<tenant>/][<owner>/][<storagePath>/]<file>`
 * (`EntityAccessDescriptor.files`): every segment is known before the row is inserted, so a
 * create form uploads before its row exists and the row keeps its database-generated id.
 * - The collection folder binds a file to its entity: a writer of one entity never touches
 *   another entity's files, even in a shared bucket.
 * - `tenant` (scoped entity): the tenant the row belongs to, checked like the row's tenant.
 * - `owner` (an owner rule among the writers): the row owner's id, the value of the entity's
 *   first owner field (`access.owners[0]`; on create the caller unless an admin sets another
 *   owner). An `owner` rule passes in the caller's own folder only (folder = the caller's uid), a
 *   rule without owner part (a role, admins) in any. Several owner fields: only the first keys
 *   the folder, so an owner through another field neither reads nor writes the row's files.
 * The folders are read as the row the entity's rules read (`uploadPathRow`: the tenant folder
 * as the scope field, the owner folder as the first owner field), so a path is checked with the
 * same evaluation as a row (`audienceVerdict`, `scopeVerdict`). The upload fields build the
 * folder ({@link uploadFolder}); the CRUD service checks a path ({@link uploadPathRefusal});
 * the generated storage rules of the database translate the same data
 * (`describeEntity(entity).access`).
 *
 * Isomorphic code (client and server).
 *
 * @version 0.1.0
 * @since 0.6.0
 * @author AMBROISE PARK Consulting
 */

import type { Caller } from '@donotdev/types';
import { admitsAudience, describeAudience, isAdminCaller, scopeVerdict, type AudienceRow } from '@donotdev/utils/server';

import type { EntityDescriptor } from '../fieldSemantics';

/**
 * One segment of an entity file's path: letters, digits, `.`, `_`, `-` (no separator, no `.`
 * or `..`, nothing a storage key would reinterpret), 200 characters at most.
 *
 * @version 0.1.0
 * @since 0.6.0
 */
export const UPLOAD_PATH_SEGMENT = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,200}$/;

/** What a path check reads of an entity: its name, collection, fields and access. */
export type UploadPathEntity = Pick<EntityDescriptor, 'name' | 'collection' | 'fields' | 'access'>;

/**
 * Whose files, as the scope folders need it: the row owner's id (`owner` folder) and the
 * tenant the client works in (`tenant` folder: the scope provider's value, the one a create
 * writes in the scope field).
 *
 * @version 0.1.0
 * @since 0.6.0
 */
export interface UploadFolderOwner {
  /**
   * The row owner's id: the form's value of the entity's first owner field, else (a create
   * before the database stamps it) the caller's uid; null when neither is known
   */
  ownerId: string | null;
  /** The current tenant (`getScopeValue(entity.scope.provider)`), null when none */
  tenantId: string | null;
}

/** Checked segments of a folder option (`a/b`), or throws naming the option. */
function folderSegments(folder: string, what: string, entity: string): string[] {
  const segments = folder.split('/');
  const bad = segments.find((segment) => !UPLOAD_PATH_SEGMENT.test(segment));
  if (bad !== undefined) {
    throw new Error(`${entity}: ${what} '${folder}' has an invalid segment '${bad}' (letters, digits, '.', '_', '-')`);
  }
  return segments;
}

/**
 * The folder of an entity field's files (`UploadOptions.storagePath`):
 * `<collection>/[<tenant>/][<owner>/][<storagePath>]`.
 *
 * @param entity - `describeEntity(entity)`
 * @param who - The row owner's id and the current tenant
 * @param storagePath - The field's sub-folder (`fieldSpecific.storagePath`), if any
 * @returns The folder, no leading or trailing `/`
 * @throws Error when a scope folder has no value (no current tenant; no owner id for an owner
 *   folder) or a segment is invalid
 *
 * @example
 * ```typescript
 * uploadFolder(describeEntity(stockMovementEntity), { ownerId: null, tenantId: null }, 'stock');
 * // 'stock_movements/stock'
 * ```
 *
 * @version 0.1.0
 * @since 0.6.0
 */
export function uploadFolder(entity: UploadPathEntity, who: UploadFolderOwner, storagePath?: string): string {
  const segments = [entity.collection];
  for (const scope of entity.access.files) {
    const value = scope === 'tenant' ? who.tenantId : who.ownerId;
    if (value === null || value === '') {
      throw new Error(
        scope === 'tenant'
          ? `${entity.name}: its files are stored under the row's tenant and no tenant is selected (the entity's scope provider returned none)`
          : `${entity.name}: its files are stored under the row owner's id (${entity.access.owners[0] ?? 'owner field'}) and the form has neither that value nor a signed-in caller (pass caller: useCaller() to useEntityForm)`
      );
    }
    segments.push(...folderSegments(value, scope === 'tenant' ? 'tenant id' : 'owner id', entity.name));
  }
  if (storagePath) segments.push(...folderSegments(storagePath, 'fieldSpecific.storagePath', entity.name));
  return segments.join('/');
}

/**
 * The row an entity file's path stands for, as the entity's rules read it: the `tenant`
 * folder as the scope field, the `owner` folder as the first owner field. Null when the path is
 * not one of the entity's (another collection, a scope folder missing, no file name, an
 * invalid segment).
 *
 * @param entity - `describeEntity(entity)`
 * @param path - Object path within the bucket
 * @returns The row, or null
 *
 * @version 0.1.0
 * @since 0.6.0
 */
export function uploadPathRow(entity: UploadPathEntity, path: string): AudienceRow | null {
  const segments = path.split('/');
  const { files, owners, scope } = entity.access;
  // collection, the scope folders, at least the file name
  if (segments.length < 2 + files.length || !segments.every((segment) => UPLOAD_PATH_SEGMENT.test(segment))) return null;
  if (segments[0] !== entity.collection) return null;
  const row: Record<string, unknown> = {};
  files.forEach((folder, i) => {
    const value = segments[1 + i];
    if (folder === 'tenant' && scope !== null) row[scope] = value;
    // the first owner field keys the folder (several owner fields: the others are not read)
    if (folder === 'owner' && owners[0] !== undefined) row[owners[0]] = value;
  });
  return row;
}

/** What a caller does on an entity file: store it (`upload`) or remove it (`remove`). */
export type UploadPathOperation = 'upload' | 'remove';

/** One path to check ({@link uploadPathRefusal}). */
export interface UploadPathCheck {
  /** `upload`: create or update rules; `remove`: update rules */
  op: UploadPathOperation;
  /** Who acts */
  caller: Caller;
  /** Object path within the bucket */
  path: string;
  /** The entity's upload fields the file may belong to (those storing in the bucket, of the file's type and size) */
  fields: readonly string[];
}

/** Why a path is refused. */
export interface UploadPathRefusal {
  /**
   * `path`: not a path of the entity's files; `scope`: a tenant folder outside the caller's
   * tenants; `audience`: the caller writes no row of that folder; `field`: the caller writes
   * none of the fields
   */
  reason: 'path' | 'scope' | 'audience' | 'field';
  /** The rule, as people read it */
  rule?: string;
  /** Message naming the entity, the path and the rule */
  message: string;
}

/**
 * Why a caller may not store or remove an entity file at a path, or null when they may.
 * The path's folders are read as a row ({@link uploadPathRow}) and checked like one:
 * 1. Tenant (scoped entity): the tenant folder is one of the caller's tenants (any for an admin).
 * 2. Audience: `upload` passes `access.create` or `access.update`, `remove` passes
 *    `access.update` (an owner rule: the owner folder is the caller's uid; a role rule: any
 *    owner folder, e.g. an editor storing a file of a user's row). Below admin the
 *    create rules count in the caller's own owner folder only (a row is created for its
 *    creator only, `writeAccessRefusal` rule 3).
 * 3. Field: the caller writes one of `fields` (its edit rule on create or edit for an
 *    upload, on edit for a removal; a lock: admins).
 *
 * @param entity - `describeEntity(entity)`
 * @param check - Operation, caller, path, candidate fields
 * @returns The refusal, or null
 *
 * @example
 * ```typescript
 * uploadPathRefusal(describeEntity(noteEntity), { op: 'upload', caller, path: `notes/${caller.uid}/a.pdf`, fields: ['attachment'] });
 * // null
 * ```
 *
 * @version 0.1.0
 * @since 0.6.0
 */
export function uploadPathRefusal(entity: UploadPathEntity, check: UploadPathCheck): UploadPathRefusal | null {
  const { access } = entity;
  const { caller, path, op } = check;
  const row = uploadPathRow(entity, path);
  if (row === null) {
    const layout = [entity.collection, ...access.files.map((folder) => `<${folder}>`), '[<storagePath>/]<file>'].join('/');
    return { reason: 'path', rule: layout, message: `${entity.name}: '${path}' is not a path of its files (${layout})` };
  }
  if (scopeVerdict(caller, access, row) !== 'yes') {
    return {
      reason: 'scope',
      rule: access.scope ?? '',
      message: `${entity.name}: the tenant folder of '${path}' is not one of the caller's tenants.`,
    };
  }
  // Below admin a row is created for its creator only (`writeAccessRefusal` rule 3): the
  // create rules admit the caller in their own owner folder
  const ownFolder =
    !access.files.includes('owner') || isAdminCaller(caller) || (access.owners[0] !== undefined && row[access.owners[0]] === caller.uid);
  const creates = op === 'upload' && ownFolder;
  const rules = creates ? [...access.audience.create, ...access.audience.update] : access.audience.update;
  if (!admitsAudience(rules, caller, access, row)) {
    const rule = describeAudience(rules);
    return {
      reason: 'audience',
      rule,
      message: `${entity.name}: ${op === 'upload' ? 'storing' : 'removing'} '${path}' needs ${op === 'upload' ? 'access.create or access.update' : 'access.update'} ${rule} in that folder; the caller (role '${caller.role}') does not pass it.`,
    };
  }
  const writes = check.fields.some((name) => {
    const field = entity.fields[name];
    if (!field) return false;
    const editRules = creates ? [field.editRule.create, field.editRule.edit] : [field.editRule.edit];
    return editRules.some((rule) => ('audience' in rule ? admitsAudience(rule.audience, caller, access, row) : isAdminCaller(caller)));
  });
  if (!writes) {
    return {
      reason: 'field',
      rule: check.fields.join(' | '),
      message: `${entity.name}: the caller (role '${caller.role}') writes none of ${check.fields.join(', ')}, the fields whose files '${path}' may hold.`,
    };
  }
  return null;
}
