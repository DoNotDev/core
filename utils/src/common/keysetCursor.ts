// packages/core/utils/src/common/keysetCursor.ts

/**
 * @fileoverview The keyset cursor of every CRUD read and server list
 * @description `lastVisible` / `startAfter` of the CRUD contract (`QueryOptions`,
 * `PaginatedQueryResult`) and of the AI list capabilities: opaque to the client (base64 of the
 * JSON of the previous page's last row: its id and its order values). A page starts after that
 * row in the read's order (the order fields, then the id ascending as the tie-break), never by
 * offset, so a page costs one index range however deep it is. Each provider turns the cursor
 * into its own filter (Supabase: `keysetFilter` of `@donotdev/supabase/server`). The cursor
 * comes from the client: decoding refuses anything this module did not make
 * (`invalid-argument`).
 *
 * Browser, Deno and Node: no `Buffer` (TextEncoder + `btoa` / `atob`).
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */

import { DoNotDevError, ERROR_CODES } from '@donotdev/types';

/**
 * A decoded cursor: the previous page's last row, its id and its order values (order key →
 * string, number, boolean or null; the key is the field or column the reader orders by).
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export interface KeysetCursor {
  id: string;
  orderBy: Record<string, KeysetValue>;
}

/**
 * An order value a cursor carries.
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export type KeysetValue = string | number | boolean | null;

/** A refused cursor: not one {@link encodeKeysetCursor} made. */
function invalidCursor(reason: string): DoNotDevError {
  return new DoNotDevError(`Invalid cursor: ${reason}`, ERROR_CODES.INVALID_ARGUMENT, {
    source: 'validation',
  });
}

/** An order value a cursor may carry. */
function isOrderValue(value: unknown): value is KeysetValue {
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

/**
 * The opaque cursor of a row.
 *
 * @param row - The row's id and order values (as read: a value that is not a string, a number,
 *   a boolean or null cannot be paged on)
 * @returns The cursor string (`lastVisible`)
 * @throws {DoNotDevError} `invalid-argument` on an empty id or an order value that is not a scalar
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function encodeKeysetCursor(row: { id: unknown; orderBy: Readonly<Record<string, unknown>> }): string {
  if ((typeof row.id !== 'string' && typeof row.id !== 'number') || row.id === '') {
    throw invalidCursor('a row without an id');
  }
  for (const [key, value] of Object.entries(row.orderBy)) {
    if (!isOrderValue(value)) throw invalidCursor(`the order value of '${key}' is not a string, a number, a boolean or null`);
  }
  const cursor = { id: String(row.id), orderBy: row.orderBy };
  const bytes = new TextEncoder().encode(JSON.stringify(cursor));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * The client's cursor, decoded.
 *
 * @param cursor - The cursor string (`startAfter`)
 * @returns The id and order values
 * @throws {DoNotDevError} `invalid-argument` when it is not one {@link encodeKeysetCursor} made
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function decodeKeysetCursor(cursor: string): KeysetCursor {
  let parsed: unknown;
  try {
    const binary = atob(cursor);
    parsed = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))));
  } catch {
    throw invalidCursor('not a cursor');
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    Object.keys(parsed).length !== 2 ||
    !('id' in parsed) ||
    typeof parsed.id !== 'string' ||
    !parsed.id ||
    !('orderBy' in parsed) ||
    !parsed.orderBy ||
    typeof parsed.orderBy !== 'object' ||
    Array.isArray(parsed.orderBy) ||
    !Object.values(parsed.orderBy).every(isOrderValue)
  ) {
    throw invalidCursor('content');
  }
  // why: shape checked above; JSON.parse output is untyped
  return parsed as KeysetCursor;
}

/**
 * The cursor's value of the order key `key`.
 *
 * @param cursor - The decoded cursor
 * @param key - The order field or column
 * @returns The value (null when the row's value was null)
 * @throws {DoNotDevError} `invalid-argument` when the cursor carries no value for `key`
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function keysetCursorValue(cursor: KeysetCursor, key: string): KeysetValue {
  const value = cursor.orderBy[key];
  if (value === undefined || !Object.hasOwn(cursor.orderBy, key)) throw invalidCursor(`no value for '${key}'`);
  return value;
}
