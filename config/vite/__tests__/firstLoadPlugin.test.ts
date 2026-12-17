// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import { computeFirstLoadRows, createViteFirstLoadPlugin } from '../plugins/FirstLoadPlugin.js';

const chunk = (fileName: string, code: string, extra: Record<string, unknown> = {}) => ({
  type: 'chunk',
  fileName,
  code,
  imports: [],
  moduleIds: [],
  isEntry: false,
  facadeModuleId: null,
  ...extra,
});

/** entry → vendor (static); Home chunk → shared (static); Shop chunk; a lazy chunk no first load reaches. */
const bundle = () => ({
  'assets/index.js': chunk('assets/index.js', 'e'.repeat(1000), {
    isEntry: true,
    imports: ['assets/vendor.js'],
  }),
  'assets/vendor.js': chunk('assets/vendor.js', 'v'.repeat(4000)),
  'assets/Home.js': chunk('assets/Home.js', 'h'.repeat(200), {
    facadeModuleId: '/app/src/pages/HomePage.tsx',
    moduleIds: ['/app/src/pages/HomePage.tsx'],
    imports: ['assets/shared.js'],
  }),
  'assets/shared.js': chunk('assets/shared.js', 's'.repeat(300)),
  'assets/Shop.js': chunk('assets/Shop.js', 'p'.repeat(500), {
    moduleIds: ['/app/src/pages/ShopPage.tsx?used'],
    imports: ['assets/shared.js', 'assets/vendor.js', 'react'],
  }),
  'assets/lazy.js': chunk('assets/lazy.js', 'z'.repeat(9000)),
  'assets/style.css': { type: 'asset', fileName: 'assets/style.css', source: 'x' },
});

describe('computeFirstLoadRows', () => {
  it('sums the entry closure and the page chunk closure, each chunk once', () => {
    const rows = computeFirstLoadRows(bundle(), [
      { path: '/', importPath: '/src/pages/HomePage.tsx' },
      { path: '/shop', importPath: '/src/pages/ShopPage.tsx' },
    ]);
    expect(rows.map((r) => [r.route, r.rawBytes])).toEqual([
      ['/', 1000 + 4000 + 200 + 300],
      ['/shop', 1000 + 4000 + 500 + 300],
    ]);
    expect(rows.every((r) => r.gzipBytes > 0 && r.gzipBytes < r.rawBytes && !r.note)).toBe(true);
  });

  it('shows a route whose page chunk is not found with the entry closure and a note', () => {
    const [row] = computeFirstLoadRows(bundle(), [
      { path: '/gone', importPath: '/src/pages/GonePage.tsx' },
    ]);
    expect(row.rawBytes).toBe(5000);
    expect(row.note).toMatch(/page chunk not found/);
  });

  it('skips a route without a page module (expanded blog post)', () => {
    expect(computeFirstLoadRows(bundle(), [{ path: '/blog/hello' }])).toEqual([]);
  });
});

describe('createViteFirstLoadPlugin', () => {
  const logger = () => ({ info: vi.fn(), warn: vi.fn() });

  it('is build-only and logs the table once the bundle is closed', () => {
    const log = logger();
    const plugin = createViteFirstLoadPlugin({
      routeManifest: {
        get: () => ({ routes: [{ path: '/', importPath: '/src/pages/HomePage.tsx' }] }),
      },
      logger: log,
    });
    expect(plugin.apply).toBe('build');
    plugin.generateBundle({}, bundle());
    expect(log.info).not.toHaveBeenCalled();
    plugin.closeBundle();
    expect(log.info.mock.calls[0][0]).toMatch(/^First-load JS per page\n/);
  });

  it('warns once and never throws when the manifest is unavailable', () => {
    const log = logger();
    const plugin = createViteFirstLoadPlugin({
      routeManifest: {
        get: () => {
          throw new Error('unavailable');
        },
      },
      logger: log,
    });
    expect(() => plugin.generateBundle({}, bundle())).not.toThrow();
    plugin.closeBundle();
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.info).not.toHaveBeenCalled();
  });
});
