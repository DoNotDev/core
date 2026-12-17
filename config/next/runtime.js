// ----- config/next/runtime.js -----
/**
 * @fileoverview Next.js server runtime entry
 * @description What Next apps' server code imports at request time: route handlers and
 * server components (`@donotdev/core/next` under the `react-server` condition, see
 * package.json). No build tooling (webpack plugins, babel, fast-glob): a route handler
 * that imports it bundles only this. `next.config` gets index.js (config + this).
 * @version 0.2.0
 * @since 0.2.3
 * @author AMBROISE PARK Consulting
 */

// Server-side SEO utilities
export {
  getMetadataForPath,
  clearMetadataCache,
} from './getMetadataForPath.js';

// Sitemap / llms.txt (generated app/sitemap.xml and app/llms.txt route handlers)
export { buildSitemap, formatSitemapXml } from '../utils/sitemap.js';
export { buildLlmsTxt } from '../utils/llmsTxt.js';
// « For AI agents » of llms.txt: the `ai` function's public summary (decision 2026-12-14-agent-access)
export { agentsSummaryUrl } from '../utils/agentAccess.js';
export { appBaseUrl } from './seo/baseUrl.js';

// generateStaticParams of the generated entity pages (same records as the sitemap)
export { listStaticParams } from '../utils/publicPages.js';

// Read schemas and read rules of the record readers (sitemap, llms.txt, entity pages)
export { entityReadRules, entityReadSchemas } from '../utils/entityRecordSeo.js';
// A time-conditioned read lowers the cached route's revalidate to its next change
export { expireRouteAt } from './seo/readExpiry.js';

// Server identity of the generated entity pages (generateMetadata, JSON-LD, 404)
export {
  entityPageSeo,
  jsonLdScript,
  readEntityPageRecord,
} from './seo/entityPage.js';

// On-demand revalidation (generated app/api/dndev/revalidate route handler)
export {
  handleRevalidationWebhook,
  revalidationPaths,
  REVALIDATE_ROUTE_PATH,
  REVALIDATE_SECRET_ENV,
  // IndexNow notification of the revalidation webhook (DNDEV_INDEXNOW_KEY)
  indexNowKey,
  indexNowUrls,
  INDEXNOW_ENDPOINT,
  INDEXNOW_KEY_ENV,
} from './revalidation.js';
