// packages/core/config/vite/__tests__/optimizeDeps.test.ts

/**
 * @fileoverview Vite dev optimizer: packages that load their own .wasm stay excluded
 * @description The optimizer moves a package's JS to .vite/deps/ without its .wasm, so
 *   `new URL('x.wasm', import.meta.url)` gets index.html in dev. @jsquash/webp (crud image
 *   uploads) must stay out of it, even when the app adds its own excludes.
 */

import { describe, expect, it } from 'vitest';

import { BUNDLING } from '../../constants.js';
import { DEFAULT_OPTIONS, mergeOptions } from '../options.js';
import { createOptimizeDepsConfig } from '../resolveConfig.js';

describe('optimizeDeps exclude', () => {
  it('lists the WebP encoder of image uploads', () => {
    expect(BUNDLING.wasmPackages).toContain('@jsquash/webp');
  });

  it('excludes every wasm package by default', () => {
    const { exclude } = createOptimizeDepsConfig(DEFAULT_OPTIONS.optimizeDeps);
    for (const pkg of BUNDLING.wasmPackages) expect(exclude).toContain(pkg);
  });

  it('keeps them excluded when the app adds its own excludes', () => {
    const merged = mergeOptions({ optimizeDeps: { exclude: ['some-dep'] } });
    const { exclude } = createOptimizeDepsConfig(merged.optimizeDeps);
    expect(exclude).toEqual(expect.arrayContaining(['some-dep', '@jsquash/webp']));
  });
});
