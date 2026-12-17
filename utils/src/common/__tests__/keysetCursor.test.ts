// packages/core/utils/src/common/__tests__/keysetCursor.test.ts

/**
 * @fileoverview The one keyset cursor
 * @description Round trip (unicode included), anything it did not make refused
 * (`invalid-argument`), order values read by key.
 */

import { describe, expect, it } from 'vitest';

import { decodeKeysetCursor, encodeKeysetCursor, keysetCursorValue } from '../keysetCursor';

const invalid = expect.objectContaining({ code: 'invalid-argument' });

describe('keyset cursor', () => {
  it('round-trips the id and the order values, unicode included', () => {
    const cursor = { id: 'p-1', orderBy: { name: 'Crème brûlée', price: 12.5, flag: true, note: null } };
    expect(decodeKeysetCursor(encodeKeysetCursor(cursor))).toEqual(cursor);
  });

  it('a numeric id is kept as its string', () => {
    expect(decodeKeysetCursor(encodeKeysetCursor({ id: 7, orderBy: {} }))).toEqual({ id: '7', orderBy: {} });
  });

  it('refuses to encode a row without an id or with a non-scalar order value', () => {
    expect(() => encodeKeysetCursor({ id: '', orderBy: {} })).toThrow(invalid);
    expect(() => encodeKeysetCursor({ id: 'a', orderBy: { meta: { x: 1 } } })).toThrow(invalid);
  });

  it('refuses a cursor it did not make', () => {
    const foreign = [
      '42',
      '%%%',
      btoa('{"id":""}'),
      btoa('{"id":1,"orderBy":{}}'),
      btoa('{"id":"a","orderBy":[]}'),
      btoa('{"id":"a","orderBy":{"x":{}}}'),
      btoa('{"id":"a","orderBy":{},"extra":1}'),
    ];
    for (const bad of foreign) expect(() => decodeKeysetCursor(bad)).toThrow(invalid);
  });

  it('reads an order value by key; a missing key is refused', () => {
    const cursor = { id: 'a', orderBy: { price: null, name: 'x' } };
    expect(keysetCursorValue(cursor, 'name')).toBe('x');
    expect(keysetCursorValue(cursor, 'price')).toBeNull();
    expect(() => keysetCursorValue(cursor, 'constructor')).toThrow(invalid);
  });
});
