// packages/core/utils/src/common/pageAuth.ts

/**
 * @fileoverview Page auth: public or guarded
 * @description The one reading of a page's PageMeta `auth` (`PageMetaAuth`): is the page
 * public, or guarded (signed-in visitors only, plus its role or tier)?
 * Runtime readers import it from `@donotdev/core` (the Vite router, AutoMetaTags' robots
 * noindex); tooling imports this file. The build: `bun run bpr` compiles this file into
 * `config/utils/pageAuth.js`, the copy the plain-Node config side imports (sitemap and
 * llms.txt, robots noindex, the Next guard and proxy, the Vite prerender, the route
 * counts). Edit this file, never the `.js`.
 *
 * @version 0.1.0
 * @since 0.4.3
 * @author AMBROISE PARK Consulting
 */

import type { PageMetaAuth } from '@donotdev/types';

/**
 * Checks of a guarded page beyond a signed-in visitor: its `role` and `tier` as PageMeta
 * sets them (each absent when not set). An empty guard: sign-in only.
 */
export type PageAuthGuard = Pick<Exclude<PageMetaAuth, boolean>, 'role' | 'tier'>;

/**
 * The guard of a page, from its PageMeta `auth`. Guarded: `true`, or an object with
 * `required: true`, a `role` or a `tier`. Public (`null`): anything else
 * (`false`, absent, `{}`, `{ required: false }`).
 *
 * @param auth - The page's PageMeta `auth`, as route discovery reads it
 * @returns The page's checks (`{}` for `true` or `{ required: true }`), or `null` when
 *   the page is public
 *
 * @example
 * pageAuthGuard({ required: true, role: 'admin' }); // { role: 'admin' }
 * pageAuthGuard({ tier: 'pro' }); // { tier: 'pro' }
 * pageAuthGuard({ required: false }); // null
 *
 * @version 0.1.0
 * @since 0.4.3
 * @author AMBROISE PARK Consulting
 */
export function pageAuthGuard(
  auth: PageMetaAuth | null | undefined
): PageAuthGuard | null {
  if (auth === true) return {};
  if (!auth) return null;
  const { required, role, tier } = auth;
  if (required !== true && !role && !tier) return null;
  return {
    ...(role && { role }),
    ...(tier && { tier }),
  };
}

/**
 * Whether a page is public by its PageMeta `auth`: it has no guard
 * ({@link pageAuthGuard}). A guarded page is out of the sitemap, llms.txt and the
 * prerender, noindex, and behind the auth guard.
 *
 * @param auth - The page's PageMeta `auth`
 * @returns `true` for `false`, absent, `{}` or `{ required: false }`
 *
 * @example
 * isPublicPage(undefined); // true
 * isPublicPage({ required: true }); // false
 *
 * @version 0.1.0
 * @since 0.4.3
 * @author AMBROISE PARK Consulting
 */
export function isPublicPage(auth: PageMetaAuth | null | undefined): boolean {
  return pageAuthGuard(auth) === null;
}
