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

import { createBuildError } from './buildError.js';
import { isLucideExport } from './themeIcons.js';

/**
 * Icon names declared by the routes (`meta.icon`). Identifier-shaped names must be
 * lucide-react exports: anything else fails the build. Other strings (emoji) are not
 * icon names and are skipped.
 *
 * @param {Array<{ path?: string, meta?: { icon?: unknown } }>} routes - Discovered routes
 * @returns {string[]} Sorted, unique lucide-react export names
 * @throws {Error} When a route's icon name is not a lucide-react export
 */
export function getRouteIconNames(routes) {
  const names = new Set();
  for (const route of routes) {
    const raw = route.meta?.icon;
    if (typeof raw !== 'string') continue;
    const name = raw.trim();
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(name)) continue;
    if (isLucideExport(name)) {
      names.add(name);
    } else {
      throw createBuildError(
        'dndev-routes',
        `Route "${route.path}": icon '${name}' is not a lucide-react icon name. Use an exact lucide-react export name (for example <Home /> imported from 'lucide-react').`,
        'invalid-route-icon'
      );
    }
  }
  return [...names].sort();
}
