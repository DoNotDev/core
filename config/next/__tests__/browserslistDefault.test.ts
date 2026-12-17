// @vitest-environment node
// packages/core/config/next/__tests__/browserslistDefault.test.ts

/**
 * @fileoverview Next browserslist framework default: process.env.BROWSERSLIST is set to the
 * support floor only when the app has no browserslist of its own and the env var is unset.
 */

import { describe, expect, it, vi } from 'vitest';

import { BROWSERSLIST_QUERY } from '../../utils/browserSupport.js';
import { applyBrowserslistDefault } from '../browserslistDefault.js';

const browserslistWith = (config: unknown) => ({
  findConfig: vi.fn(() => config),
});

describe('applyBrowserslistDefault', () => {
  it('sets the support floor when the app has no browserslist config', () => {
    const env: Record<string, string | undefined> = {};
    const browserslist = browserslistWith(undefined);
    expect(applyBrowserslistDefault('/app', { env, browserslist })).toBe(true);
    expect(env.BROWSERSLIST).toBe(BROWSERSLIST_QUERY);
    expect(browserslist.findConfig).toHaveBeenCalledWith('/app');
  });

  it('leaves the env untouched when the app has its own browserslist', () => {
    const env: Record<string, string | undefined> = {};
    const browserslist = browserslistWith({ defaults: ['chrome >= 120'] });
    expect(applyBrowserslistDefault('/app', { env, browserslist })).toBe(false);
    expect(env.BROWSERSLIST).toBeUndefined();
  });

  it('leaves BROWSERSLIST untouched when already set', () => {
    const env: Record<string, string | undefined> = { BROWSERSLIST: 'chrome >= 120' };
    const browserslist = browserslistWith(undefined);
    expect(applyBrowserslistDefault('/app', { env, browserslist })).toBe(false);
    expect(env.BROWSERSLIST).toBe('chrome >= 120');
    expect(browserslist.findConfig).not.toHaveBeenCalled();
  });
});
