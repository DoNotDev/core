// packages/core/utils/src/common/schema/getVisibleFields.ts

/**
 * @fileoverview Field visibility utility
 * @description Who sees a field: its `visibility` (a shorthand or audience rules,
 * `FieldVisibility`) evaluated for a caller, on a row when the rule needs one
 * (`normalizeVisibility` + `audienceVerdict`, `../audience.ts`).
 *
 * Shorthands: `guest` < `user` < `admin` < `super` (that role and above); `technical`:
 * admins and above; `hidden`: nobody; `owner`: the row's owners (and admins). Rules: role,
 * tier, owner, tenant role (`AudienceRule`).
 *
 * @version 0.2.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

import type * as v from 'valibot';

import type { Caller, dndevSchema, FieldVisibility } from '@donotdev/types';

import {
  admitsAudience,
  normalizeVisibility,
  type AudienceContext,
  type AudienceRow,
} from '../audience';

/**
 * Whether a caller sees a field: its visibility admits them, on `row` when given. Without
 * the row (or without `context`), an owner or tenant rule does not admit them (fail closed).
 *
 * @param visibility - The field's visibility (undefined: anyone)
 * @param caller - The caller
 * @param row - The row the field belongs to
 * @param context - Owner fields and tenant field of the entity
 * @returns True if the field is visible
 *
 * @version 0.2.0
 * @since 0.0.1
 */
export function isFieldVisible(
  visibility: FieldVisibility | undefined,
  caller: Caller,
  row?: AudienceRow,
  context?: AudienceContext
): boolean {
  return admitsAudience(normalizeVisibility(visibility), caller, context, row);
}

/** Visibility a schema field carries (`createSchema` attaches the field's `visibility`). */
function visibilityOf(field: unknown): FieldVisibility | undefined {
  if (typeof field !== 'object' || field === null || !('visibility' in field)) return undefined;
  // why: `createSchema` attaches the entity field's `visibility` (`FieldVisibility`) as is
  return field.visibility as FieldVisibility | undefined;
}

/**
 * Owner fields and tenant field a schema carries (`createSchema` copies them into its
 * metadata), or none.
 *
 * @param schema - A Valibot schema or dndevSchema
 * @returns The context of owner and tenant rules
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function audienceContextOf(schema: unknown): AudienceContext {
  const metadata =
    typeof schema === 'object' && schema !== null && 'metadata' in schema && typeof schema.metadata === 'object'
      ? // why: a dndevSchema's metadata (`SchemaMetadata`); only `owners` and `scope` are read
        (schema.metadata as { owners?: readonly string[]; scope?: string } | null)
      : null;
  return { owners: metadata?.owners ?? [], scope: metadata?.scope ?? null };
}

/**
 * Names of the fields of a Valibot object schema the caller sees, on `row` when given (an
 * owner / tenant visibility needs it; the schema's metadata names the owner and tenant
 * fields).
 *
 * @param schema - The Valibot schema, expected to be an object schema (v.object)
 * @param caller - The caller
 * @param row - The row the fields belong to
 * @returns An array of visible field names
 *
 * @version 0.2.0
 * @since 0.0.1
 */
export function getVisibleFields(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- why: accepts schemas of any output type; v.GenericSchema would make InferOutput unknown for callers (breaking)
  schema: v.BaseSchema<unknown, any, v.BaseIssue<unknown>> | dndevSchema<any>,
  caller: Caller,
  row?: AudienceRow
): string[] {
  if (
    !schema ||
    typeof schema !== 'object' ||
    !('entries' in schema) ||
    !schema.entries
  ) {
    console.warn(
      'getVisibleFields expects a Valibot object schema (v.object).'
    );
    return [];
  }

  // why: BaseSchema does not type object-schema `entries`; presence checked above
  const entries = schema.entries as Record<string, unknown>;
  const context = audienceContextOf(schema);
  return Object.entries(entries)
    .filter(([, field]) => isFieldVisible(visibilityOf(field), caller, row, context))
    .map(([key]) => key);
}
