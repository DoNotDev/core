/**
 * @fileoverview Route icon registry
 * @description Lucide icons the app's routes declare (`PageMeta.icon: <Home />`, which route
 * discovery turns into the name `'Home'`). The generated route modules (Vite `virtual:routes`,
 * Next `src/config/dndev-config-route.js`) import exactly these icons by name and publish
 * them as `_DNDEV_CONFIG_.routes.icons`, so navigation items render them statically
 * (server-rendered on Next, no Suspense, no placeholder) without the lucide namespace.
 * Rendering reuses the import/map renderers of the theme registry (`themeIcons.js`).
 *
 * @version 0.1.0
 * @since 0.3.2
 * @author AMBROISE PARK Consulting
 */

import { isLucideExport } from './themeIcons.js';

/**
 * Icon names declared by the routes (`meta.icon`), kept when they are lucide-react exports.
 * Identifier-shaped names that are not lucide-react exports are reported (the navigation
 * shows its fallback icon for them); other strings (emoji) are not icon names.
 *
 * @param {Array<{ path?: string, meta?: { icon?: unknown } }>} routes - Discovered routes
 * @param {{ warn: (message: string) => void }} logger - Discovery logger
 * @returns {string[]} Sorted, unique lucide-react export names
 */
export function getRouteIconNames(routes, logger) {
  const names = new Set();
  for (const route of routes) {
    const raw = route.meta?.icon;
    if (typeof raw !== 'string') continue;
    const name = raw.trim();
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(name)) continue;
    if (isLucideExport(name)) {
      names.add(name);
    } else {
      logger.warn(
        `Route "${route.path}": icon '${name}' is not a lucide-react icon name (navigation shows its fallback icon)`
      );
    }
  }
  return [...names].sort();
}
