// packages/core/config/utils/__tests__/startupSummary.test.ts
/**
 * @fileoverview The framework's one startup line: counts, plurals, printed once.
 */

import { describe, expect, it, vi } from 'vitest';

import { createStartupSummary, formatStartupSummary } from '../startupSummary.js';

const discovered = {
  routes: { routes: [{ auth: false }, { auth: { required: true } }] },
  i18n: { supportedLanguages: ['fr'] },
  themes: { themes: [{}, {}] },
  assets: { assets: [{}, {}, {}] },
};

describe('formatStartupSummary', () => {
  it('counts what was found, in a fixed order', () => {
    expect(formatStartupSummary(discovered, 532)).toBe(
      'DoNotDev  2 routes (1 protected) · 1 language · 2 themes · 3 assets · 532ms'
    );
  });

  it('leaves out a discovery that failed, and "protected" when every page is public', () => {
    expect(
      formatStartupSummary({ routes: { routes: [{ auth: false }] }, i18n: null }, 10)
    ).toBe('DoNotDev  1 route · 10ms');
  });
});

describe('createStartupSummary', () => {
  it('prints once, when the last discovery is in', () => {
    const info = vi.fn();
    const summary = createStartupSummary({ info });
    summary.start();
    summary.add('assets', discovered.assets);
    summary.add('routes', discovered.routes);
    summary.add('i18n', discovered.i18n);
    expect(info).not.toHaveBeenCalled();
    summary.add('themes', null);
    summary.add('routes', discovered.routes);
    expect(info).toHaveBeenCalledTimes(1);
    expect(info.mock.calls[0]![0]).toMatch(
      /^DoNotDev {2}2 routes \(1 protected\) · 1 language · 3 assets · \d+ms$/
    );
  });
});
