import { describe, expect, it } from 'vitest';

import type { PageMetaAuth } from '@donotdev/types';

import { isPublicPage, pageAuthGuard } from '../pageAuth';

/** Every PageMeta `auth` shape and its guard (`null`: public). */
const SHAPES: Array<[string, PageMetaAuth | undefined, ReturnType<typeof pageAuthGuard>]> = [
  ['true', true, {}],
  ['false', false, null],
  ['undefined', undefined, null],
  ['{}', {}, null],
  ['{ required: false }', { required: false }, null],
  ['{ required: true }', { required: true }, {}],
  ['{ required: false, role }', { required: false, role: 'admin' }, { role: 'admin' }],
  ['{ tier }', { tier: 'pro' }, { tier: 'pro' }],
];

describe('pageAuthGuard (the one public-or-guarded rule of every page auth reader)', () => {
  it.each(SHAPES)('%s', (_, auth, guard) => {
    expect(pageAuthGuard(auth)).toEqual(guard);
    expect(isPublicPage(auth)).toBe(guard === null);
  });

  it('treats null (a JSON route manifest) as public', () => {
    expect(pageAuthGuard(null)).toBeNull();
    expect(isPublicPage(null)).toBe(true);
  });
});
