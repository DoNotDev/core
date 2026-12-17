/**
 * @fileoverview Browser support floor (SSOT)
 * @description The minimum browser versions every DoNotDev app supports, defined once.
 * Derived from it: the browserslist query (Next.js lowers CSS and JS syntax for it) and the
 * esbuild target list (Vite build target). Next's own default (Chrome/Edge/Firefox 111,
 * Safari 16.4) drops Windows 7/8.1 Chrome 109 and keeps framework CSS larger than this floor
 * needs; Chrome 100 keeps the CSS at the same size while dropping far less traffic.
 *
 * @version 0.0.1
 * @author AMBROISE PARK Consulting
 */

/**
 * Minimum supported major version per browser. Keys are browserslist names.
 * @type {Readonly<Record<'chrome'|'edge'|'firefox'|'opera'|'safari'|'ios_saf', number>>}
 */
export const MIN_BROWSER_VERSIONS = Object.freeze({
  chrome: 100,
  edge: 100,
  firefox: 78,
  opera: 86,
  safari: 15,
  ios_saf: 15,
});

/** esbuild target names differ from browserslist for iOS Safari. */
const ESBUILD_NAMES = Object.freeze({ ios_saf: 'ios' });

/**
 * The browserslist query of the support floor.
 * @type {string}
 */
export const BROWSERSLIST_QUERY = `${Object.entries(MIN_BROWSER_VERSIONS)
  .map(([browser, version]) => `${browser} >= ${version}`)
  .join(', ')}, not dead`;

/**
 * The esbuild-style target list of the support floor (Vite `build.target`).
 * @type {readonly string[]}
 */
export const ESBUILD_TARGETS = Object.freeze(
  Object.entries(MIN_BROWSER_VERSIONS).map(
    ([browser, version]) => `${ESBUILD_NAMES[browser] ?? browser}${version}`
  )
);
