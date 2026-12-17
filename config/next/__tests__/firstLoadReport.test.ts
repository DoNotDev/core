// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { withFirstLoadReport } from '../firstLoadReport.js';

let projectDir: string;
const metadata = () => ({ projectDir, distDir: '.next' });
const logger = () => ({ info: vi.fn(), warn: vi.fn() });

function write(rel: string, content: string) {
  const path = join(projectDir, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

/**
 * A fake `next` in the app: `writeRouteBundleStats` records the lists it got and writes
 * the stats file from `STATS` (CJS, as Next's), `normalizeAppPath` strips a final `/page` or `/route`, as Next's.
 */
function fakeNext(stats: unknown[]) {
  write(
    'node_modules/next/dist/build/route-bundle-stats.js',
    `const fs = require('fs'); const path = require('path');
exports.writeRouteBundleStats = async (lists, buildManifest, distDir, dir) => {
  fs.mkdirSync(path.join(distDir, 'diagnostics'), { recursive: true });
  fs.writeFileSync(path.join(distDir, 'called.json'), JSON.stringify({ lists, buildManifest, distDir, dir }));
  fs.writeFileSync(path.join(distDir, 'diagnostics/route-bundle-stats.json'), ${JSON.stringify(JSON.stringify(stats))});
};`
  );
  write(
    'node_modules/next/dist/shared/lib/router/utils/app-paths.js',
    `exports.normalizeAppPath = (p) => p.replace(/\\/(page|route)$/, '') || '/';`
  );
}

function manifests() {
  write('.next/server/app-paths-manifest.json', JSON.stringify({ '/page': 'a', '/shop/page': 'b', '/shop/route': 'c' }));
  write('.next/server/pages-manifest.json', JSON.stringify({ '/_app': 'x' }));
  write('.next/build-manifest.json', JSON.stringify({ pages: {} }));
}

describe('withFirstLoadReport', () => {
  beforeEach(() => {
    projectDir = mkdtempSync(join(tmpdir(), 'dndev-first-load-'));
  });
  afterEach(() => rmSync(projectDir, { recursive: true, force: true }));

  it('computes this build\'s stats with Next\'s function, then logs the table: raw from Next, gzip from the chunk files', async () => {
    write('.next/static/chunks/a.js', 'a'.repeat(5000));
    write('.next/static/chunks/b.js', 'b'.repeat(3000));
    manifests();
    fakeNext([
      { route: '/shop', firstLoadUncompressedJsBytes: 8000, firstLoadChunkPaths: ['.next/static/chunks/a.js', '.next/static/chunks/b.js'] },
      { route: '/', firstLoadUncompressedJsBytes: 5000, firstLoadChunkPaths: ['.next/static/chunks/a.js'] },
    ]);
    const log = logger();
    await withFirstLoadReport(undefined, log)(metadata());
    expect(log.warn).not.toHaveBeenCalled();
    const called = JSON.parse(readFileSync(join(projectDir, '.next/called.json'), 'utf8'));
    expect(called.lists).toEqual({ app: ['/', '/shop'], pages: ['/_app'] });
    expect(called.buildManifest).toEqual({ pages: {} });
    expect(called.distDir).toBe(join(projectDir, '.next'));
    expect(called.dir).toBe(projectDir);
    const lines = log.info.mock.calls[0][0].split('\n');
    expect(lines[0]).toBe('First-load JS per page');
    expect(lines[2]).toMatch(/^ {2}\/ +5\.0 KB +0\.\d KB$/);
    expect(lines[3]).toMatch(/^ {2}\/shop +8\.0 KB/);
  });

  it('prints nothing when Next computed no rows', async () => {
    manifests();
    fakeNext([]);
    const log = logger();
    await withFirstLoadReport(undefined, log)(metadata());
    expect(log.info).not.toHaveBeenCalled();
    expect(log.warn).not.toHaveBeenCalled();
  });

  it('never reads a stale stats file: a failure computing this build\'s is one warning', async () => {
    write(
      '.next/diagnostics/route-bundle-stats.json',
      JSON.stringify([{ route: '/old', firstLoadUncompressedJsBytes: 1, firstLoadChunkPaths: [] }])
    );
    manifests();
    // no fake `next` in the app: the module cannot be resolved
    const log = logger();
    await expect(withFirstLoadReport(undefined, log)(metadata())).resolves.toBeUndefined();
    expect(log.info).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn.mock.calls[0][0]).toMatch(/First-load JS table skipped/);
  });

  it('a missing app paths manifest is one warning, and resolves', async () => {
    fakeNext([]);
    const log = logger();
    await expect(withFirstLoadReport(undefined, log)(metadata())).resolves.toBeUndefined();
    expect(log.info).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it('a missing chunk file is one warning, never a rejection', async () => {
    manifests();
    fakeNext([{ route: '/', firstLoadUncompressedJsBytes: 1, firstLoadChunkPaths: ['.next/gone.js'] }]);
    const log = logger();
    await expect(withFirstLoadReport(undefined, log)(metadata())).resolves.toBeUndefined();
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it('a throwing logger never rejects', async () => {
    const log = {
      info: vi.fn(),
      warn: vi.fn(() => {
        throw new Error('boom');
      }),
    };
    await expect(withFirstLoadReport(undefined, log)(metadata())).resolves.toBeUndefined();
  });

  it('still calls the app\'s own hook, with the same metadata', async () => {
    const appHook = vi.fn(async () => {});
    await withFirstLoadReport(appHook, logger())(metadata());
    expect(appHook).toHaveBeenCalledWith(metadata());
  });
});
