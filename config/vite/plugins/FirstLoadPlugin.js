/**
 * @fileoverview First-load Plugin - each page's first-load JS in the build output
 * @description At the end of a Vite production build, prints each discovered route's
 * first-load JS (raw and gzip) with the shared table. A page loads the entry chunk and its
 * static imports, plus the page's own chunk (the route component is a dynamic import the
 * router starts on navigation) and its static imports; a chunk shared by both counts once.
 * The page's chunk is the one holding the route's page module (`importPath`). A route
 * without a page module (blog posts expanded from frontmatter) is not listed (its page is
 * the dynamic blog route's); a route whose module is in no chunk shows the entry chunks only,
 * with a note. Never fails the build: any error is one warning line.
 *
 * @version 0.0.1
 * @since 0.4.1
 * @author AMBROISE PARK Consulting
 */

import { formatFirstLoadTable, gzipSize } from '../../utils/firstLoadReport.js';

/**
 * Chunks reachable through static imports from some chunks (their own included). Dynamic
 * imports are not followed, imports outside the bundle (externals) are ignored.
 *
 * @param {Record<string, Object>} bundle - Rollup output bundle (file name → chunk)
 * @param {string[]} fileNames - Starting chunks
 * @param {Set<string>} [into] - Set to fill
 * @returns {Set<string>} File names
 */
function staticClosure(bundle, fileNames, into = new Set()) {
  for (const fileName of fileNames) {
    const chunk = bundle[fileName];
    if (chunk?.type !== 'chunk' || into.has(fileName)) continue;
    into.add(fileName);
    staticClosure(bundle, chunk.imports, into);
  }
  return into;
}

/**
 * Rows of the first-load report: for each route with a page module, the entry closure and
 * the page chunk's closure.
 *
 * @param {Record<string, Object>} bundle - Rollup output bundle (file name → chunk or asset)
 * @param {Array<{ path: string, importPath?: string }>} routes - Route manifest routes
 * @returns {Array<{ route: string, rawBytes: number, gzipBytes: number, note?: string }>}
 */
export function computeFirstLoadRows(bundle, routes) {
  const chunks = Object.values(bundle).filter((c) => c.type === 'chunk');
  const sizes = new Map();
  const sizeOf = (fileName) => {
    if (!sizes.has(fileName)) {
      const { code } = bundle[fileName];
      sizes.set(fileName, { raw: Buffer.byteLength(code), gzip: gzipSize(code) });
    }
    return sizes.get(fileName);
  };
  const entryClosure = staticClosure(
    bundle,
    chunks.filter((c) => c.isEntry).map((c) => c.fileName)
  );
  const ids = (chunk) => [chunk.facadeModuleId, ...chunk.moduleIds].filter(Boolean);
  const holds = (chunk, importPath) =>
    ids(chunk).some((id) => id.split('?')[0].replaceAll('\\', '/').endsWith(importPath));

  return routes
    .filter((route) => route.importPath)
    .map((route) => {
      const pageChunk = chunks.find((c) => holds(c, route.importPath));
      const files = new Set(entryClosure);
      if (pageChunk) staticClosure(bundle, [pageChunk.fileName], files);
      let rawBytes = 0;
      let gzipBytes = 0;
      for (const fileName of files) {
        const { raw, gzip } = sizeOf(fileName);
        rawBytes += raw;
        gzipBytes += gzip;
      }
      return {
        route: route.path,
        rawBytes,
        gzipBytes,
        ...(pageChunk ? {} : { note: '(entry chunks only: page chunk not found)' }),
      };
    });
}

/**
 * First-load report plugin (production build only).
 *
 * @param {Object} options
 * @param {Object} options.routeManifest - The build's route manifest (`createRouteManifestStore`)
 * @param {{ info: Function, warn: Function }} options.logger - Plugin logger
 * @returns {import('vite').Plugin}
 */
export function createViteFirstLoadPlugin({ routeManifest, logger }) {
  let table = null;
  return {
    name: 'dndev-first-load',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      try {
        const rows = computeFirstLoadRows(bundle, routeManifest.get().routes);
        table = rows.length > 0 ? formatFirstLoadTable(rows).join('\n') : null;
      } catch (error) {
        table = null;
        logger.warn(`First-load JS table skipped: ${error?.message ?? error}`);
      }
    },
    closeBundle() {
      if (table) logger.info(table);
      table = null;
    },
  };
}
