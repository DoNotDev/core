/**
 * @fileoverview Page expiry of time-conditioned reads (Next runtime)
 * @description A cached page (ISR) that lists or shows records of an entity with a time
 * read condition (`access.readWhen` against `{ now: 'date' }` or `{ now: 'instant' }`)
 * changes when time passes, without a write: the database webhook never fires. The route's
 * `export const revalidate` must be a literal, so the generated readers lower it per render
 * instead: Next keeps the lowest revalidate an `unstable_cache` entry declares during a
 * prerender ("Individual fetch requests can set a lower revalidate than the route's default
 * … to increase the revalidation frequency of the entire route", Caching (Previous Model);
 * `unstable_cache` updates the render's revalidate the same way, next 16.2
 * `spec-extension/unstable-cache.js`). Server only.
 *
 * @version 0.1.0
 * @since 0.4.0
 * @author AMBROISE PARK Consulting
 */

/**
 * Re-render the current route at `expiry` at the latest: the seconds left go to an empty
 * `unstable_cache` entry, which lowers the route's revalidation for this render. Never
 * above the app's own `revalidate` (it keeps its value when the expiry is further away).
 *
 * @param {Date} expiry - When the read's answer next changes (`readExpiryOf`)
 * @param {Date} at - When the read ran
 * @param {number | false} revalidate - The app's revalidate (`appConfig.revalidate`, the route's literal)
 * @param {typeof import('next/cache').unstable_cache} unstableCache - `unstable_cache` from next/cache
 * @returns {Promise<void>}
 * @since 0.4.0
 *
 * @example
 * const READ_RULES = entityReadRules(entities, ROUTES, READ_CORE, (expiry, at) => expireRouteAt(expiry, at, 3600, unstable_cache));
 */
export async function expireRouteAt(expiry, at, revalidate, unstableCache) {
  const seconds = Math.max(1, Math.ceil((expiry.getTime() - at.getTime()) / 1000));
  if (revalidate !== false && seconds >= revalidate) return;
  await unstableCache(async () => seconds, ['dndev-read-expiry', String(seconds)], { revalidate: seconds })();
}
