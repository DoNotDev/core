// @vitest-environment node
// packages/core/config/utils/__tests__/browserSupport.test.ts

/**
 * @fileoverview The browser support floor is defined once (MIN_BROWSER_VERSIONS); the
 * browserslist query (Next) and the esbuild targets (Vite) both derive from it.
 */

import { describe, expect, it } from 'vitest';

import {
  BROWSERSLIST_QUERY,
  ESBUILD_TARGETS,
  MIN_BROWSER_VERSIONS,
} from '../browserSupport.js';

describe('browser support floor', () => {
  it('holds the owner-validated minimums (decision 2026-12-13-bundle-next-steps D1 A)', () => {
    expect(MIN_BROWSER_VERSIONS).toEqual({
      chrome: 100,
      edge: 100,
      firefox: 78,
      opera: 86,
      safari: 15,
      ios_saf: 15,
    });
  });

  it('derives the browserslist query from the minimums', () => {
    expect(BROWSERSLIST_QUERY).toBe(
      'chrome >= 100, edge >= 100, firefox >= 78, opera >= 86, safari >= 15, ios_saf >= 15, not dead'
    );
  });

  it('derives the esbuild targets from the same minimums (iOS is "ios" in esbuild)', () => {
    expect([...ESBUILD_TARGETS]).toEqual([
      'chrome100',
      'edge100',
      'firefox78',
      'opera86',
      'safari15',
      'ios15',
    ]);
  });

  it('has one query clause and one esbuild target per browser', () => {
    const count = Object.keys(MIN_BROWSER_VERSIONS).length;
    expect(ESBUILD_TARGETS).toHaveLength(count);
    expect(BROWSERSLIST_QUERY.split(', ')).toHaveLength(count + 1);
  });
});
