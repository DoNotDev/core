// packages/core/schemas/src/common/entityExtensions.ts

/**
 * @fileoverview 1:1 entity extensions: the contract's rules (pure, server-safe)
 * @description An extension (`EntityExtensions`, `types/src/crud/components.ts`) is another entity
 * whose reference `field` points at the extended record, one row per record (`where` picks it
 * when there are several). One set of rules for every reader of the contract: the CRUD forms and
 * lists (`@donotdev/crud`, `forms/extend.ts`) and the AI entity verbs (`@donotdev/functions`,
 * `shared/ai/entities`). A key is a name without `.` that is no field of the extended entity;
 * `field` is a reference of the extension entity to the extended entity's collection; `where`
 * names other fields of the extension entity. The link field, the `where` fields, `status` and
 * the backend-stamped fields belong to the framework: never shown nor written through it.
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */

import { BACKEND_GENERATED_FIELD_NAMES } from '@donotdev/types';
import type { AnyEntity, EntityExtensions } from '@donotdev/types';

/** An extension checked against the extended entity. */
export interface CheckedExtension {
  /** Name its fields are addressed under (`offer`) */
  key: string;
  /** The extension entity */
  entity: AnyEntity;
  /** Its reference field pointing at the extended record */
  field: string;
  /** Which of the record's rows (equality filter, `{}`: its only row) */
  where: Readonly<Record<string, string | number | boolean>>;
  /** Only the records that have one (the AI entity verbs; lists and forms refuse it) */
  required: boolean;
}

/**
 * The problems of `extend` for an entity, one message each, in the order of the extensions.
 *
 * @param entity - The extended entity
 * @param extend - The extensions (`undefined`: none)
 * @returns The problems (none: the extensions hold)
 */
export function entityExtensionProblems(entity: AnyEntity, extend: EntityExtensions | undefined): string[] {
  const problems: string[] = [];
  for (const [key, spec] of Object.entries(extend ?? {})) {
    if (key.includes('.') || key in entity.fields)
      problems.push(`extend: key "${key}" must not contain "." nor be a field of entity "${entity.name}".`);
    const link = spec.entity.fields[spec.field];
    if (link?.type !== 'reference' || link.validation?.reference !== entity.collection)
      problems.push(
        `extend.${key}: "${spec.field}" is not a reference of entity "${spec.entity.name}" to "${entity.collection}".`
      );
    for (const name of Object.keys(spec.where ?? {}))
      if (!(name in spec.entity.fields) || name === spec.field)
        problems.push(
          `extend.${key}.where: "${name}" is not a field of entity "${spec.entity.name}" (other than "${spec.field}").`
        );
  }
  return problems;
}

/**
 * The extensions of an entity, checked ({@link entityExtensionProblems}).
 *
 * @param entity - The extended entity
 * @param extend - The extensions (`undefined`: none)
 * @returns One per key, `where` defaulted to `{}`, `required` to false
 * @throws {Error} The first problem found
 */
export function checkEntityExtensions(entity: AnyEntity, extend: EntityExtensions | undefined): CheckedExtension[] {
  const [problem] = entityExtensionProblems(entity, extend);
  if (problem !== undefined) throw new Error(problem);
  return Object.entries(extend ?? {}).map(([key, spec]) => ({
    key,
    entity: spec.entity,
    field: spec.field,
    where: spec.where ?? {},
    required: spec.required ?? false,
  }));
}

/**
 * Whether a field of the extension entity belongs to the framework: its link, a `where` field,
 * `status` or a backend-stamped field (never shown nor written through the extension).
 *
 * @param ext - The extension's link field and `where`
 * @param name - A field of the extension entity
 * @returns True for a field the framework owns
 */
export function isExtensionOwnedField(
  ext: Pick<CheckedExtension, 'field' | 'where'>,
  name: string
): boolean {
  return (
    name === ext.field ||
    Object.hasOwn(ext.where, name) ||
    name === 'status' ||
    BACKEND_GENERATED_FIELD_NAMES.includes(name as (typeof BACKEND_GENERATED_FIELD_NAMES)[number])
  );
}
