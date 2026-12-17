/**
 * @fileoverview First-load report: the table every app build prints
 * @description One page's first-load JS is what the browser downloads to show it. Next
 * and Vite builds each compute their rows (route, raw bytes, gzip bytes) and print them
 * with {@link formatFirstLoadTable}: numbers only, no budget, never a build failure.
 *
 * @version 0.0.1
 * @since 0.4.1
 * @author AMBROISE PARK Consulting
 */

import { gzipSync } from 'node:zlib';

/** Title line of the table. */
export const FIRST_LOAD_TITLE = 'First-load JS per page';

/**
 * Gzip size of some bytes (default zlib level, as a CDN's on-the-fly compression).
 *
 * @param {Buffer | string} content - The file's bytes
 * @returns {number} Size in bytes once gzipped
 */
export function gzipSize(content) {
  return gzipSync(content).length;
}

/**
 * KB as Next prints them: 1 KB = 1000 bytes, one decimal.
 *
 * @param {number} bytes
 * @returns {string}
 */
function kb(bytes) {
  return `${(bytes / 1000).toFixed(1)} KB`;
}

/**
 * The table lines of a first-load report: title, then one row per page sorted by route
 * (route, raw KB, gzip KB). A row with a `note` ends with it (what the numbers leave out).
 *
 * @param {Array<{ route: string, rawBytes: number, gzipBytes: number, note?: string }>} rows
 * @returns {string[]} Lines, no trailing newline
 */
export function formatFirstLoadTable(rows) {
  const sorted = [...rows].sort((a, b) => a.route.localeCompare(b.route));
  const routeWidth = Math.max('Route'.length, ...sorted.map((r) => r.route.length));
  const raws = sorted.map((r) => kb(r.rawBytes));
  const gzips = sorted.map((r) => kb(r.gzipBytes));
  const rawWidth = Math.max('Raw'.length, ...raws.map((s) => s.length));
  const gzipWidth = Math.max('Gzip'.length, ...gzips.map((s) => s.length));
  const line = (route, raw, gzip, note = '') =>
    `  ${route.padEnd(routeWidth)}  ${raw.padStart(rawWidth)}  ${gzip.padStart(gzipWidth)}${note ? `  ${note}` : ''}`;

  return [
    FIRST_LOAD_TITLE,
    line('Route', 'Raw', 'Gzip'),
    ...sorted.map((r, i) => line(r.route, raws[i], gzips[i], r.note)),
  ];
}
