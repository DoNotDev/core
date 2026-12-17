// @vitest-environment node
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { withFirstLoadReport } from '../firstLoadReport.js';

/**
 * Contract test of `withFirstLoadReport` against the REAL installed `next`. The hook calls
 * Next's unexported `writeRouteBundleStats` (`next/dist/build/route-bundle-stats`) and
 * reads the file it writes; `firstLoadReport.test.ts` uses a hand-written fake `next`, so
 * it cannot see Next moving the module or changing the output shape. This test can: it
 * fails (a warning instead of the rows) when Next renames or moves the module, stops
 * reading these manifests, or changes the stats file's shape.
 *
 * Fixture: a dist dir with the files `writeRouteBundleStats` reads, in a temp app whose
 * `node_modules/next` is a link to the installed `next`:
 * - `server/app-paths-manifest.json` (route list),
 * - `server/app/<page>_client-reference-manifest.js` (the entry JS files of each page),
 * - `build-manifest.json` (`rootMainFiles`, the chunks every page loads),
 * - the chunk files themselves (sizes come from them).
 */

let projectDir: string;
const logger = () => ({ info: vi.fn(), warn: vi.fn() });

function write(rel: string, content: string | Buffer) {
  const path = join(projectDir, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

/** The shape Next's bundler writes: a script setting `globalThis.__RSC_MANIFEST[<app path>]`. */
function clientReferenceManifest(appPath: string, entryJSFiles: string[]) {
  return `globalThis.__RSC_MANIFEST = globalThis.__RSC_MANIFEST || {};
globalThis.__RSC_MANIFEST[${JSON.stringify(appPath)}] = ${JSON.stringify({
    entryJSFiles: { [`[project]/app${appPath}`]: entryJSFiles },
  })};`;
}

describe('withFirstLoadReport against the real next', () => {
  beforeEach(() => {
    projectDir = mkdtempSync(join(tmpdir(), 'dndev-first-load-contract-'));
    const nextDir = dirname(createRequire(import.meta.url).resolve('next/package.json'));
    mkdirSync(join(projectDir, 'node_modules'), { recursive: true });
    symlinkSync(nextDir, join(projectDir, 'node_modules/next'), 'dir');
  });
  afterEach(() => rmSync(projectDir, { recursive: true, force: true }));

  it('prints the routes with non-zero sizes from what Next itself writes', async () => {
    // incompressible chunks: a non-zero gzip size
    write('.next/static/chunks/main.js', randomBytes(2000));
    write('.next/static/chunks/home.js', randomBytes(5000));
    write('.next/static/chunks/shop.js', randomBytes(3000));
    write(
      '.next/server/app-paths-manifest.json',
      JSON.stringify({ '/page': 'app/page.js', '/shop/page': 'app/shop/page.js' })
    );
    write(
      '.next/server/app/page_client-reference-manifest.js',
      clientReferenceManifest('/page', ['static/chunks/home.js'])
    );
    write(
      '.next/server/app/shop/page_client-reference-manifest.js',
      clientReferenceManifest('/shop/page', ['static/chunks/shop.js'])
    );
    write(
      '.next/build-manifest.json',
      JSON.stringify({ pages: {}, rootMainFiles: ['static/chunks/main.js'] })
    );

    const log = logger();
    await withFirstLoadReport(undefined, log)({ projectDir, distDir: '.next' });

    expect(log.warn).not.toHaveBeenCalled();
    expect(log.info).toHaveBeenCalledTimes(1);
    const lines = log.info.mock.calls[0][0].split('\n');
    expect(lines[0]).toBe('First-load JS per page');
    // raw = the page's chunk + the shared main chunk; gzip is summed per chunk file
    expect(lines[2]).toMatch(/^ {2}\/ +7\.0 KB +[1-9]\.\d KB$/);
    expect(lines[3]).toMatch(/^ {2}\/shop +5\.0 KB +[1-9]\.\d KB$/);
    expect(lines).toHaveLength(4);
  });
});
