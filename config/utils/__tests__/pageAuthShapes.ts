// packages/core/config/utils/__tests__/pageAuthShapes.ts
// Every PageMeta `auth` shape and whether the page is guarded (core pageAuth.ts): the
// table each config-side auth reader's test runs.

/** `[label, auth, guarded]` */
export const PAGE_AUTH_SHAPES: Array<[string, unknown, boolean]> = [
  ['true', true, true],
  ['false', false, false],
  ['undefined', undefined, false],
  ['{}', {}, false],
  ['{ required: false }', { required: false }, false],
  ['{ required: true }', { required: true }, true],
  ['{ required: false, role }', { required: false, role: 'admin' }, true],
  ['{ tier }', { tier: 'pro' }, true],
];
