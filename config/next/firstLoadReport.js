/**
 * @fileoverview Next first-load report
 * @description Next 16 (Turbopack) computes each route's first-load JS with its own
 * `writeRouteBundleStats` (`next/dist/build/route-bundle-stats`), which writes
 * `<distDir>/diagnostics/route-bundle-stats.json`: per route, its first-load JS bytes and
 * the chunk files it loads (paths relative to the app root). Next calls it at the very end
 * of the build, after `compiler.runAfterProductionCompile`, so a file read in the hook would
 * be the previous build's. `withFirstLoadReport` is that hook: it calls the same function
 * itself, from the compile's own manifests (`server/app-paths-manifest.json`,
 * `server/pages-manifest.json`, `build-manifest.json`, all written by then), reads the file
 * it just wrote, and prints the rows (raw and gzip) with the shared table (no rows: nothing
 * printed, as the Vite plugin). The file is never
 * read unless this run wrote it. Never fails the build: any failure (Next moved the module,
 * a manifest is missing, a chunk is gone) is one warning line. The module is a Next
 * internal, not a documented API.
 *
 * @version 0.0.2
 * @since 0.4.1
 * @author AMBROISE PARK Consulting
 */

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

import { formatFirstLoadTable, gzipSize } from '../utils/firstLoadReport.js';

/** Where Next writes the stats, relative to the dist dir. */
const STATS_FILE = join('diagnostics', 'route-bundle-stats.json');

/**
 * Write the stats of this build with Next's own function (resolved from the app).
 *
 * @param {string} projectDir - App root
 * @param {string} distDir - Absolute dist dir
 * @returns {Promise<void>}
 * @throws {Error} Next's module not found, or a manifest missing
 */
async function writeStats(projectDir, distDir) {
  const appRequire = createRequire(join(projectDir, 'package.json'));
  const { writeRouteBundleStats } = appRequire('next/dist/build/route-bundle-stats');
  const { normalizeAppPath } = appRequire('next/dist/shared/lib/router/utils/app-paths');
  const readJson = (rel, optional) => {
    try {
      return JSON.parse(readFileSync(join(distDir, rel), 'utf8'));
    } catch (error) {
      if (optional && error?.code === 'ENOENT') return {};
      throw error;
    }
  };
  const lists = {
    app: [...new Set(Object.keys(readJson('server/app-paths-manifest.json', false)).map(normalizeAppPath))],
    pages: Object.keys(readJson('server/pages-manifest.json', true)),
  };
  await writeRouteBundleStats(lists, readJson('build-manifest.json', false), distDir, projectDir);
}

/**
 * Rows of the stats file: raw bytes from Next, gzip from the chunk files (summed per file,
 * as each is served on its own).
 *
 * @param {string} projectDir - App root (chunk paths are relative to it)
 * @param {string} statsPath - The stats file
 * @returns {Array<{ route: string, rawBytes: number, gzipBytes: number }>}
 * @throws {Error} Stats unreadable, malformed, or a listed chunk missing
 */
function readRows(projectDir, statsPath) {
  const stats = JSON.parse(readFileSync(statsPath, 'utf8'));
  if (!Array.isArray(stats)) throw new Error('not an array');
  const gzipByChunk = new Map();
  const gzipOf = (chunkPath) => {
    if (!gzipByChunk.has(chunkPath)) {
      gzipByChunk.set(chunkPath, gzipSize(readFileSync(resolve(projectDir, chunkPath))));
    }
    return gzipByChunk.get(chunkPath);
  };
  return stats.map((entry) => {
    if (
      typeof entry?.route !== 'string' ||
      typeof entry.firstLoadUncompressedJsBytes !== 'number' ||
      !Array.isArray(entry.firstLoadChunkPaths)
    ) {
      throw new Error('unexpected entry shape');
    }
    return {
      route: entry.route,
      rawBytes: entry.firstLoadUncompressedJsBytes,
      gzipBytes: entry.firstLoadChunkPaths.reduce((sum, p) => sum + gzipOf(p), 0),
    };
  });
}

/**
 * `runAfterProductionCompile` hook composed from the framework's report and the app's own
 * hook. The report runs first and never throws; the app's hook then runs as it would alone
 * (its own errors still fail the build, as Next does).
 *
 * @param {Function | undefined} appHook - The app's `compiler.runAfterProductionCompile`
 * @param {{ info: Function, warn: Function }} logger - Config logger
 * @returns {(metadata: { projectDir: string, distDir: string }) => Promise<void>}
 */
export function withFirstLoadReport(appHook, logger) {
  return async function runAfterProductionCompile(metadata) {
    try {
      const distDir = resolve(metadata.projectDir, metadata.distDir);
      await writeStats(metadata.projectDir, distDir);
      const statsPath = join(distDir, STATS_FILE);
      const rows = readRows(metadata.projectDir, statsPath);
      if (rows.length > 0) logger.info(formatFirstLoadTable(rows).join('\n'));
    } catch (error) {
      try {
        logger.warn(`First-load JS table skipped: ${error?.message ?? error}`);
      } catch {
        // the report never fails the build
      }
    }
    if (appHook) await appHook(metadata);
  };
}
