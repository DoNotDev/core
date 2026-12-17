// packages/core/utils/src/common/schema/filterVisibleFields.ts

/**
 * @fileoverview Field visibility filter utility
 * @description Keeps the fields of a row a caller sees: each field's `visibility`
 * (`FieldVisibility`: shorthand or audience rules) evaluated for the caller on that row
 * (`getVisibleFields`).
 *
 * @version 0.2.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

import type * as v from 'valibot';

import type { Caller, dndevSchema } from '@donotdev/types';

import { getVisibleFields } from './getVisibleFields';

/**
 * Filters the fields of a row to those the caller sees: role and tier rules from the
 * caller, owner and tenant rules on the row itself (owner and tenant fields named by the
 * schema's metadata, `createSchema`).
 *
 * @template T - The expected type of the data object
 * @param data - The row to filter
 * @param schema - The Valibot schema with visibility metadata on each field
 * @param caller - The caller
 * @returns A new object containing only the fields visible to the caller
 *
 * @version 0.2.0
 * @since 0.0.1
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- why: interface-typed records have no implicit index signature; Record<string, unknown> would reject them
export function filterVisibleFields<T extends Record<string, any>>(
  data: T | null | undefined,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- why: accepts schemas of any output type; v.GenericSchema would make InferOutput unknown for callers (breaking)
  schema: v.BaseSchema<unknown, any, v.BaseIssue<unknown>> | dndevSchema<any>,
  caller: Caller
): Partial<T> {
  if (!data) {
    return {};
  }

  const result: Partial<T> = {};

  for (const key of getVisibleFields(schema, caller, data)) {
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      // why: field names come from the schema at runtime; TS cannot relate a string to keyof T
      result[key as keyof T] = data[key as keyof T];
    }
  }

  return result;
}
