/**
 * @fileoverview On-demand revalidation (Next runtime)
 * @description Server side of the generated `src/app/api/dndev/revalidate` route handler,
 * which a database webhook calls on every insert, update or delete of a watched table.
 * Maps the changed record to the cached pages that show it ({@link revalidationPaths})
 * and invalidates them (`revalidatePath`), so the long-lived ISR cache of the site tree
 * stays fresh without waiting for `revalidate`. The proxy does not run for on-demand
 * revalidation: paths are the internal ones Next caches (`/<lang>/…` for every
 * language with 2+ languages), never the public unprefixed URL. Optional IndexNow
 * notification ({@link INDEXNOW_KEY_ENV} set): after the invalidation, the public URLs of
 * the changed record's entity pages are submitted to IndexNow (Naver, Bing, Yandex, Seznam,
 * Yep… share submissions), so search engines recrawl them. Server only.
 *
 * @version 0.2.0
 * @since 0.3.2
 * @author AMBROISE PARK Consulting
 */

import { createHash, timingSafeEqual } from 'node:crypto';

import { routeParams } from '../utils/publicPages.js';
import { appBaseUrl } from './seo/baseUrl.js';

/** Env variable holding the webhook's shared secret (`Authorization: Bearer <secret>`). */
export const REVALIDATE_SECRET_ENV = 'DNDEV_REVALIDATE_SECRET';

/** URL of the generated revalidation route handler. */
export const REVALIDATE_ROUTE_PATH = '/api/dndev/revalidate';

/** Shortest accepted secret (characters): a guessable secret fails like an unset one. */
export const REVALIDATE_SECRET_MIN_LENGTH = 32;

/**
 * Env variable holding the app's IndexNow key (server env, never `NEXT_PUBLIC_`). Unset or
 * empty: IndexNow is off (no key file, no submission). Set: the build writes the key file
 * (`public/<key>.txt`) and the revalidation webhook submits the changed record's URLs.
 * @since 0.3.12
 */
export const INDEXNOW_KEY_ENV = 'DNDEV_INDEXNOW_KEY';

/** IndexNow bulk submission endpoint (shared by every participating search engine). */
export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';

/** IndexNow key rule (indexnow.org/documentation): 8 to 128 characters, a-z A-Z 0-9 and `-`. */
const INDEXNOW_KEY_PATTERN = /^[a-zA-Z0-9-]{8,128}$/;

/** Longest wait for the IndexNow answer (ms): the webhook caller waits for the route. */
const INDEXNOW_TIMEOUT_MS = 5000;

/** Postgres schema of the tables the public reader reads (`.from(collection)`). */
const PUBLIC_SCHEMA = 'public';

/** Generated feeds listing records (sitemap, llms.txt): outside the language tree. */
const RECORD_FEEDS = ['/sitemap.xml', '/llms.txt'];

/**
 * A param value in the form of Next's cache tags. Next tags a rendered page with its
 * pathname decoded per segment, then path delimiters re-escaped (`decodePathParams` →
 * `escapePathDelimiters(…, true)` in next/dist/server/lib/router-utils/decode-path-params.js),
 * and `revalidatePath` compares that string as given (both sides then go through
 * `encodeHeaderSafe`, which percent-encodes non-ASCII only). So `a&b`, `x+y`, `p,q;r=s@t$`
 * stay raw (an `encodeURIComponent` form `a%26b` would never match), and only `/ # ? \`
 * (raw, or already as `%2f %23 %3f %5c`) are percent-encoded.
 */
function cacheTagSegment(value) {
  return value.replace(/[/#?\\]|%(2f|23|3f|5c)/gi, (char) => encodeURIComponent(char));
}

/**
 * Internal (cached) paths of an app path: `/<lang>/…` for every language with 2+
 * languages (the app/[lang] route, the default language included), the path itself
 * with one.
 */
function internalPaths(path, routing) {
  if (routing.languages.length < 2) return [path];
  return routing.languages.map(
    (language) => `/${language}${path === '/' ? '' : path}`
  );
}

/**
 * Cached paths a record change makes stale.
 *
 * - Entity route (`/produits/:slug`, one param, `collection` = the changed table): the
 *   page of the new and of the old record (a changed or removed slug leaves its old page
 *   stale), the param read from the record field of the same name (as the sitemap does),
 *   in Next's cache-tag form ({@link cacheTagSegment}).
 * - Static routes: every one. Any of them may list the collection (home, catalogue);
 *   the build cannot tell which, so all are invalidated (regenerated on their next visit).
 * - Feeds (`/sitemap.xml`, `/llms.txt`) when an entity route uses the table.
 * - Other dynamic routes (several params, no entity) are not revalidated: they refresh
 *   on their `revalidate` timer. Same for entity pages showing records of another table
 *   (a brand page listing products).
 *
 * @param {readonly import('./index.js').PublicRoute[]} routes - Cached routes, as written by the build
 * @param {import('./index.js').RecordChange} change - Changed table and rows (app field names)
 * @param {import('@donotdev/core/server').LanguageRouting} routing - App languages
 * @returns {string[]} Internal paths, each language, sorted, no duplicates
 */
export function revalidationPaths(routes, change, routing) {
  const appPaths = new Set();
  const paths = new Set();
  for (const route of routes) {
    const params = routeParams(route.path);
    if (params.length === 0) {
      appPaths.add(route.path);
      continue;
    }
    const [param] = params;
    if (params.length !== 1 || !param || route.collection !== change.table) continue;
    for (const row of [change.record, change.oldRecord]) {
      const value = row?.[param];
      if (typeof value !== 'string' && typeof value !== 'number') continue;
      appPaths.add(route.path.replace(`:${param}`, cacheTagSegment(String(value))));
    }
    for (const feed of RECORD_FEEDS) paths.add(feed);
  }
  for (const path of appPaths) {
    for (const internal of internalPaths(path, routing)) paths.add(internal);
  }
  return [...paths].sort();
}

/**
 * The app's IndexNow key, from {@link INDEXNOW_KEY_ENV}.
 *
 * @param {string | undefined} raw - `process.env.DNDEV_INDEXNOW_KEY`
 * @returns {string | null} The key, or null when unset or empty (IndexNow off)
 * @throws {Error} When set but not 8 to 128 characters of a-z, A-Z, 0-9 and `-` (the value is not printed)
 * @since 0.3.12
 */
export function indexNowKey(raw) {
  if (raw === undefined || raw === '') return null;
  if (!INDEXNOW_KEY_PATTERN.test(raw)) {
    throw new Error(
      `[dndev] ${INDEXNOW_KEY_ENV} must be 8 to 128 characters, only a-z, A-Z, 0-9 and "-" (IndexNow key rule); the value set has ${raw.length} characters. Fix it, or unset it to turn IndexNow off.`
    );
  }
  return raw;
}

/**
 * Name of the IndexNow key file at the site root (`public/<key>.txt`, content = the key).
 *
 * @param {string} key - A valid key ({@link indexNowKey})
 * @returns {string} `<key>.txt`
 * @since 0.3.12
 */
export function indexNowKeyFileName(key) {
  return `${key}.txt`;
}

/**
 * Whether a `public/` file is an IndexNow key file the build wrote: `<name>.txt`, `<name>`
 * a valid key and the content exactly `<name>`. The build removes the ones it did not
 * rewrite (previous key, key unset).
 *
 * @param {string} fileName - File name in `public/`
 * @param {string | null} content - Its text
 * @returns {boolean}
 * @since 0.3.12
 */
export function isIndexNowKeyFile(fileName, content) {
  if (!fileName.endsWith('.txt')) return false;
  const name = fileName.slice(0, -'.txt'.length);
  return INDEXNOW_KEY_PATTERN.test(name) && content === name;
}

/**
 * Public URLs a record change asks search engines to recrawl: the entity pages of the new
 * and old record (route `collection` = the changed table, one param read from the record
 * field of the same name), in every language, as the sitemap lists them (param
 * `encodeURIComponent`'d, `languageUrl` form). A deleted or hidden record's URL is
 * included: IndexNow accepts removed URLs. No static page, no feed.
 *
 * @param {readonly import('./index.js').PublicRoute[]} routes - Cached routes, as written by the build
 * @param {import('./index.js').RecordChange} change - Changed table and rows (app field names)
 * @param {{ baseUrl: string, routing: import('@donotdev/core/server').LanguageRouting, trailingSlash: boolean, languageUrl: typeof import('@donotdev/core/server').languageUrl }} context - Absolute site URL, languages, trailing slash, `languageUrl` from @donotdev/core/server
 * @returns {string[]} Absolute URLs, sorted, no duplicates
 * @since 0.3.12
 */
export function indexNowUrls(routes, change, { baseUrl, routing, trailingSlash, languageUrl }) {
  const urls = new Set();
  for (const route of routes) {
    const params = routeParams(route.path);
    const [param] = params;
    if (params.length !== 1 || !param || route.collection !== change.table) continue;
    for (const row of [change.record, change.oldRecord]) {
      const value = row?.[param];
      if (typeof value !== 'string' && typeof value !== 'number') continue;
      const path = route.path.replace(`:${param}`, encodeURIComponent(String(value)));
      for (const language of routing.languages) {
        urls.add(languageUrl(path, language, baseUrl, routing, trailingSlash));
      }
    }
  }
  return [...urls].sort();
}

/**
 * Submit URLs to IndexNow ({@link INDEXNOW_ENDPOINT}, key file at the site root). A
 * non-2xx answer (400 format, 403 key, 422 host / key mismatch, 429 rate) or a network
 * error / timeout is logged with console.error and returned, never thrown: the
 * revalidation already succeeded.
 *
 * @param {readonly string[]} urls - Absolute URLs of the site ({@link indexNowUrls})
 * @param {{ key: string, baseUrl: string }} options - Valid key, absolute site URL
 * @returns {Promise<{ status: number, urls: number } | { status: number, urls: number, error: string } | { error: string, urls: number }>}
 * @since 0.3.12
 */
async function submitIndexNow(urls, { key, baseUrl }) {
  const { host } = new URL(baseUrl);
  const body = {
    host,
    key,
    keyLocation: `${baseUrl}/${indexNowKeyFileName(key)}`,
    urlList: urls,
  };
  try {
    const response = await fetch(INDEXNOW_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(INDEXNOW_TIMEOUT_MS),
    });
    if (response.ok) return { status: response.status, urls: urls.length };
    const detail = (await response.text()).trim() || response.statusText;
    const error = `IndexNow answered ${response.status}: ${detail}`;
    console.error(`[dndev] ${error} (${urls.length} URLs of ${host})`);
    return { status: response.status, urls: urls.length, error };
  } catch (error) {
    const message = `IndexNow request failed: ${error instanceof Error ? error.message : String(error)}`;
    console.error(`[dndev] ${message} (${urls.length} URLs of ${host})`);
    return { error: message, urls: urls.length };
  }
}

/** Constant-time comparison of a bearer token with the secret (hashes: equal lengths). */
function isAuthorized(authorization, secret) {
  const match = /^Bearer (.+)$/.exec(authorization ?? '');
  if (!match) return false;
  const digest = (value) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(match[1]), digest(secret));
}

/**
 * Handle a database webhook call (POST): authenticate the shared secret, read the
 * change, invalidate its paths.
 *
 * - Secret unset or shorter than {@link REVALIDATE_SECRET_MIN_LENGTH}: throws (the route
 *   answers 500 and logs it). Never a default secret.
 * - Missing or wrong `Authorization: Bearer <secret>`: 401.
 * - Body not JSON, or not a change `readChange` accepts: 400 with the reason.
 * - A table outside the `public` schema: 400 (the public reader only reads `public`).
 * - Otherwise: `revalidatePath` on every {@link revalidationPaths} path, 200 with the list
 *   (`{ revalidated }`).
 * - IndexNow (`indexNow.key` set, see {@link indexNowKey}): then the record's public entity
 *   page URLs ({@link indexNowUrls}) are submitted and awaited (serverless); the answer adds
 *   `indexNow: { status, urls }`, or `{ …, error }` when IndexNow refused or failed (logged
 *   with console.error, still 200: the revalidation succeeded). No URL (the table fills no
 *   entity route): no submission, no `indexNow` field. Key malformed: throws on every call.
 *
 * @param {Request} request - The webhook request
 * @param {import('./index.js').RevalidationContext} context - Secret, routes, languages, reader, Next's revalidatePath, IndexNow
 * @returns {Promise<Response>}
 * @throws {Error} When the secret is unset or too short; when the IndexNow key is malformed, or set while the app URL is unset; anything `readChange` throws that is not an Error
 *
 * @example
 * export async function POST(request: Request) {
 *   return handleRevalidationWebhook(request, {
 *     secret: process.env.DNDEV_REVALIDATE_SECRET, routes: ROUTES, routing: LANGUAGE_ROUTING,
 *     readChange: readDatabaseWebhook, revalidatePath,
 *     indexNow: { key: process.env.DNDEV_INDEXNOW_KEY, appUrl: process.env.NEXT_PUBLIC_APP_URL,
 *       trailingSlash: TRAILING_SLASH, languageUrl },
 *   });
 * }
 */
export async function handleRevalidationWebhook(
  request,
  { secret, routes, routing, readChange, revalidatePath, indexNow }
) {
  if (!secret || secret.length < REVALIDATE_SECRET_MIN_LENGTH) {
    throw new Error(
      `[dndev] Set ${REVALIDATE_SECRET_ENV} to a random secret of at least ${REVALIDATE_SECRET_MIN_LENGTH} characters: the revalidation webhook (${REVALIDATE_ROUTE_PATH}) authenticates with it.`
    );
  }
  const key = indexNowKey(indexNow?.key);
  const baseUrl = key ? appBaseUrl(indexNow.appUrl) : null;
  if (!isAuthorized(request.headers.get('authorization'), secret)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }
  let change;
  try {
    change = readChange(await request.json());
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    return Response.json({ error: error.message }, { status: 400 });
  }
  if (change.schema !== PUBLIC_SCHEMA) {
    return Response.json(
      {
        error: `Table "${change.schema}.${change.table}" is not in the "${PUBLIC_SCHEMA}" schema: only public content tables are revalidated.`,
      },
      { status: 400 }
    );
  }
  const paths = revalidationPaths(routes, change, routing);
  for (const path of paths) revalidatePath(path);
  if (!key) return Response.json({ revalidated: paths });
  const urls = indexNowUrls(routes, change, {
    baseUrl,
    routing,
    trailingSlash: indexNow.trailingSlash,
    languageUrl: indexNow.languageUrl,
  });
  if (urls.length === 0) return Response.json({ revalidated: paths });
  return Response.json({
    revalidated: paths,
    indexNow: await submitIndexNow(urls, { key, baseUrl }),
  });
}
