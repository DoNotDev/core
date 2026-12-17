/**
 * @fileoverview Next.js browserslist framework default
 * @description Next lowers CSS/JS for the app's browserslist and reads it through
 * browserslist's loadConfig, which returns process.env.BROWSERSLIST before any config file
 * (next/dist/build/get-supported-browsers.js). The framework default is therefore that env var,
 * set only when the app has no browserslist of its own: an app list always wins.
 *
 * @version 0.0.1
 * @author AMBROISE PARK Consulting
 */

import { createRequire } from 'node:module';
import { join } from 'node:path';

import { BROWSERSLIST_QUERY } from '../utils/browserSupport.js';

/**
 * Next's own browserslist (the one Next reads the app's config with), resolved from the app.
 * @param {string} appRoot - App root directory
 * @returns {{ findConfig: (dir: string) => unknown }}
 */
function loadNextBrowserslist(appRoot) {
  const appRequire = createRequire(join(appRoot, 'package.json'));
  return appRequire('next/dist/compiled/browserslist');
}

/**
 * Apply the framework browserslist default.
 * @param {string} appRoot - App root directory
 * @param {Object} [deps] - Injection points (tests)
 * @param {Record<string, string | undefined>} [deps.env] - Environment to write (default process.env)
 * @param {{ findConfig: (dir: string) => unknown }} [deps.browserslist] - browserslist module
 * @returns {boolean} true when the default was applied
 */
export function applyBrowserslistDefault(
  appRoot,
  { env = process.env, browserslist } = {}
) {
  if (env.BROWSERSLIST) return false;
  const module = browserslist ?? loadNextBrowserslist(appRoot);
  if (module.findConfig(appRoot)) return false;
  env.BROWSERSLIST = BROWSERSLIST_QUERY;
  return true;
}
