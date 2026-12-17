/**
 * @fileoverview Startup summary
 * @description The one line the framework prints when an app starts or builds (Vite and Next):
 * `DoNotDev  17 routes (12 protected) · 1 language · 2 themes · 7 assets · 532ms`. The detail
 * of each discovery is verbose (`dndev dev --verbose`).
 *
 * @version 0.0.1
 * @since 0.4.3
 * @author AMBROISE PARK Consulting
 */

import { isPublicPage } from './pageAuth.js';

/** Discoveries counted in the line, in its order (the plugins' `configKey`). */
const SUMMARY_PARTS = ['routes', 'i18n', 'themes', 'assets'];

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const COUNTERS = {
  routes: ({ routes = [] }) => {
    const guarded = routes.filter((route) => !isPublicPage(route.auth)).length;
    return count(routes.length, 'route') + (guarded > 0 ? ` (${guarded} protected)` : '');
  },
  i18n: ({ supportedLanguages = [] }) => count(supportedLanguages.length, 'language'),
  themes: ({ themes = [] }) => count(themes.length, 'theme'),
  assets: ({ assets = [] }) => count(assets.length, 'asset'),
};

/**
 * The startup line. A discovery that is off or failed (no data) is left out.
 *
 * @param {Partial<Record<'routes' | 'i18n' | 'themes' | 'assets', object | null>>} discovered - Discovery results
 * @param {number} durationMs - Time the discoveries took
 * @returns {string}
 */
export function formatStartupSummary(discovered, durationMs) {
  const parts = SUMMARY_PARTS.filter((part) => discovered[part]).map((part) =>
    COUNTERS[part](discovered[part])
  );
  return `DoNotDev  ${[...parts, `${durationMs}ms`].join(' · ')}`;
}

/**
 * Collects the discoveries of a Vite run (their plugins run in parallel) and prints the
 * startup line once, when the last one is in.
 *
 * @param {{ info: (message: string) => void }} logger - Config logger
 * @returns {{ start: () => void, add: (part: string, data: object | null) => void }} `start`:
 *   a discovery begins (the first one starts the clock); `add`: its result, `null` when it failed
 */
export function createStartupSummary(logger) {
  const discovered = {};
  let startedAt = 0;
  let printed = false;
  return {
    start() {
      startedAt ||= Date.now();
    },
    add(part, data) {
      discovered[part] = data;
      if (printed || !SUMMARY_PARTS.every((name) => name in discovered)) return;
      printed = true;
      logger.info(formatStartupSummary(discovered, Date.now() - startedAt));
    },
  };
}
