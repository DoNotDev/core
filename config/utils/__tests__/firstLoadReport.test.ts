// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { formatFirstLoadTable, gzipSize } from '../firstLoadReport.js';

describe('formatFirstLoadTable', () => {
  it('prints a title, a header and one row per route sorted by route, in KB', () => {
    const lines = formatFirstLoadTable([
      { route: '/shop', rawBytes: 812_345, gzipBytes: 241_000 },
      { route: '/', rawBytes: 5_000, gzipBytes: 1_800 },
    ]);
    expect(lines).toEqual([
      'First-load JS per page',
      '  Route       Raw      Gzip',
      '  /        5.0 KB    1.8 KB',
      '  /shop  812.3 KB  241.0 KB',
    ]);
  });

  it('ends a row with its note', () => {
    const lines = formatFirstLoadTable([
      { route: '/a', rawBytes: 1000, gzipBytes: 500, note: '(partial)' },
    ]);
    expect(lines[2]).toMatch(/\(partial\)$/);
  });
});

describe('gzipSize', () => {
  it('is the gzip byte length', () => {
    expect(gzipSize('a'.repeat(10_000))).toBeLessThan(100);
  });
});
