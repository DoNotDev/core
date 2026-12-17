// packages/core/config/next/index.d.ts

/**
 * @fileoverview Next.js Configuration Type Definitions
 * @description TypeScript type definitions for Next.js configuration.
 *
 * @version 0.2.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

// Re-export only the function signature and types, not all types (avoids circular dependency)
export type { NextConfigOptions } from '../index.js';
export { defineNextConfig } from '../index.js';

/**
 * Create PostCSS configuration for Next.js consumer apps.
 * Workspace-aware package resolution (no font goes through CSS: the font plan ships fonts as head tags).
 *
 * @example
 * ```js
 * // postcss.config.js
 * import { definePostCSSConfig } from '@donotdev/core/next';
 * export default definePostCSSConfig();
 * ```
 */
export function definePostCSSConfig(): Promise<{ plugins: Array<unknown> }>;

/**
 * Next.js Metadata object (simplified)
 */
interface NextMetadata {
  title?: string;
  description?: string;
  keywords?: string | string[];
  openGraph?: {
    title?: string;
    description?: string;
    type?: string;
    images?: string[];
    siteName?: string;
  };
  twitter?: {
    card?: 'summary' | 'summary_large_image';
    title?: string;
    description?: string;
    images?: string[];
  };
  robots?: {
    index?: boolean;
    follow?: boolean;
  };
}

/**
 * Get Next.js Metadata object for a given path.
 * Reads pre-built metadata from manifest generated at build time.
 *
 * @example
 * ```tsx
 * // app/layout.next.tsx
 * import { getMetadataForPath } from '@donotdev/core/next';
 *
 * export async function generateMetadata() {
 *   return getMetadataForPath('/');
 * }
 * ```
 *
 * @param path - Route path (e.g., '/', '/about')
 * @param locale - Current locale (defaults to manifest's defaultLocale)
 * @param options - Additional options
 * @returns The page metadata, with the AutoMetaTags defaults: image
 *   `appConfig.seo.defaultImage` (else `/og-image.png`); `robots` `{ index: false }` on
 *   auth-only pages (opt back in with `seo: { noindex: false }`), `{ index: false, follow: false }`
 *   with `seo: { noindex: true }`
 */
export function getMetadataForPath(
  path: string,
  locale?: string,
  options?: { siteName?: string }
): NextMetadata;

/**
 * Clear the metadata manifest cache.
 * Useful for development hot-reload scenarios.
 */
export function clearMetadataCache(): void;

// ---------------------------------------------------------------------------
// Sitemap / llms.txt (server runtime of the generated route handlers)
// ---------------------------------------------------------------------------

import type { Metadata } from 'next';

import type {
  AnyEntity,
  BreadcrumbRoute,
  Caller,
  EntityDescriptor,
  EntitySeo,
  EntitySeoOptions,
  EntitySeoRecord,
  ICrudAdapter,
  LanguageRouting,
  OperationSchemas,
  QueryWhereClause,
  buildBreadcrumbJsonLd,
  dndevSchema,
  formatTrailingSlash,
  languageUrl,
  languageUrls,
} from '@donotdev/core/server';

/** One public route, as written by the build into a generated SEO route. */
export interface PublicRoute {
  /** Route path in React Router syntax (`/produits/:slug`) */
  path: string;
  /** Collection whose published records fill the `:param` segment. Required for dynamic routes. */
  collection?: string;
}

/** One public route of the sitemap. */
export interface SitemapRoute extends PublicRoute {
  /** Pre-computed lastmod (blog posts), ISO date */
  lastModified?: string;
  /** 0.0–1.0 */
  priority?: number;
  changeFrequency?: SitemapEntry['changeFrequency'];
}

/** Sitemap entry. */
export interface SitemapEntry {
  url: string;
  lastModified?: string;
  changeFrequency?:
    | 'always'
    | 'hourly'
    | 'daily'
    | 'weekly'
    | 'monthly'
    | 'yearly'
    | 'never';
  priority?: number;
  /** URL of the same page in every language (2+ languages) */
  alternates?: { languages: Record<string, string> };
}

/** What the generated sitemap route passes besides its routes. */
export interface SitemapContext {
  /** Absolute production URL, no trailing slash */
  baseUrl: string;
  /** App languages (one language: one URL per page, no alternates) */
  routing: LanguageRouting;
  /** The app's next.config `trailingSlash`: page URLs end with `/` when true */
  trailingSlash: boolean;
  /** Public (anonymous) CRUD reader; required when a route lists records (`collection`) */
  crud?: ICrudAdapter;
  /** {@link entityReadSchemas} of the app's entities; required when a route lists records */
  readSchemas?: EntityReadSchemas;
  /** `languageUrls` from @donotdev/core/server */
  languageUrls: typeof languageUrls;
  /** {@link entityReadRules} of the app's entities; required when a route lists records */
  readRules?: EntityReadRules;
}

/**
 * Build the sitemap entries: static routes, plus one URL per published record of each
 * single-param route's collection; with 2+ languages once per language URL, with alternates.
 *
 * @throws When a dynamic route has no collection or several params, or the read fails
 */
export function buildSitemap(
  routes: readonly SitemapRoute[],
  context: SitemapContext
): Promise<SitemapEntry[]>;

/**
 * Base URL of the generated sitemap / llms.txt routes, resolved at request time:
 * `appBaseUrl(process.env.NEXT_PUBLIC_APP_URL)`. Trimmed, no trailing slash, `https://`
 * added when the value has no scheme.
 *
 * @throws When the URL is unset
 * @since 0.3.1
 */
export function appBaseUrl(raw: string | undefined): string;

/** Serialize sitemap entries to sitemap.xml (with hreflang alternates). */
export function formatSitemapXml(entries: readonly SitemapEntry[]): string;

/** One public route of llms.txt, as written by the build. */
export interface LlmsTxtRoute extends PublicRoute {
  /** Page title in the app's language, its `<title>` (`routeSeo`; static routes; a dynamic route uses each record's title) */
  title?: string;
  /** Page description in the app's language (static routes) */
  description?: string;
  /** Section heading (static default: the pages heading; dynamic default: the entity's plural name) */
  section?: string;
}

/** Build-written part of llms.txt. */
export interface LlmsTxtSource {
  /** Site name (appConfig.app.name) */
  name: string;
  /** Site summary (appConfig.app.description) */
  summary?: string;
  /** Absolute production URL, no trailing slash */
  baseUrl: string;
  /** Heading of the static pages section, in the app's language */
  pagesHeading: string;
  /** Same routes as the sitemap, in sitemap order */
  routes: readonly LlmsTxtRoute[];
  /** Entity i18n namespace (`entity-product`) → plural name in the app's language */
  entityHeadings: Readonly<Record<string, string>>;
  /** App default language: record titles/descriptions are formatted in it */
  language: string;
  /** Entity namespaces and `crud` in `language` (namespace → translation JSON) */
  translations: Readonly<Record<string, Record<string, unknown>>>;
  /**
   * The « For AI agents » texts in `language` (`seo.llmsAgents*`) and the MCP server name for
   * `claude mcp add`: present when the app's `ai` function has an MCP server (Next + Supabase)
   * @since 0.5.0
   */
  agents?: LlmsTxtAgentsTexts;
}

/** The « For AI agents » texts of llms.txt; `{{url}}`, `{{name}}`, `{{audiences}}` filled at request time. @since 0.5.0 */
export interface LlmsTxtAgentsTexts {
  heading: string;
  intro: string;
  connect: string;
  accounts: string;
  signIn: string;
  capabilities: string;
  /** MCP server name from the site name (`claude mcp add … <name> <url>`) */
  name: string;
}

/** What the generated llms.txt route passes besides the build-written source. */
export interface LlmsTxtContext {
  /** The app's next.config `trailingSlash`: page URLs end with `/` when true */
  trailingSlash: boolean;
  /** `formatTrailingSlash` from @donotdev/core/server */
  formatTrailingSlash: typeof formatTrailingSlash;
  /** The app's entity definitions (`import * as entities from 'entities'`) */
  entities: Readonly<Record<string, unknown>>;
  /** Public (anonymous) CRUD reader; required when a route lists records (`collection`) */
  crud?: ICrudAdapter;
  /** {@link entityReadSchemas} of the app's entities; required when a route lists records */
  readSchemas?: EntityReadSchemas;
  /** `deriveEntitySeo` from @donotdev/core/server */
  deriveEntitySeo: (
    entity: AnyEntity,
    data: EntitySeoRecord,
    options: EntitySeoOptions
  ) => EntitySeo;
  /** {@link entityReadRules} of the app's entities; required when a route lists records */
  readRules?: EntityReadRules;
  /**
   * {@link agentsSummaryUrl} of the app's Supabase project; required when the source has
   * `agents` (its summary is read when the route renders)
   * @since 0.5.0
   */
  agentsUrl?: string;
}

/**
 * URL of the `ai` function's public agents summary (`GET ai/agents`), read by the generated
 * llms.txt route for « For AI agents »: `agentsSummaryUrl(process.env.NEXT_PUBLIC_SUPABASE_URL)`.
 *
 * @throws When the Supabase URL is unset
 * @since 0.5.0
 */
export function agentsSummaryUrl(supabaseUrl: string | undefined): string;

/**
 * Build the app's llms.txt: the sitemap's pages, static ones under the pages heading,
 * entity records under their entity's plural name with their `deriveEntitySeo` title
 * (the site name for a record without one, as its page). With `agents`, a first « For AI
 * agents » section: the MCP server, how to connect and what a connected agent can do, from
 * the `ai` function's public summary (`agentsUrl`).
 *
 * @throws When a collection has no entity definition or heading, a static route of the
 *   source has no title (a source not from `getLlmsTxtSource`), or the read fails; with
 *   `agents`, without `agentsUrl`, when the summary cannot be read or its MCP server is not
 *   this site's `/mcp`
 */
export function buildLlmsTxt(
  source: LlmsTxtSource & LlmsTxtContext
): Promise<string>;

/**
 * `generateStaticParams` of a generated entity page (`/produits/:slug`): one params object
 * per public record of the route's collection (its read rule, {@link entityReadRules}), the
 * same records as the route's sitemap and llms.txt URLs. Values are raw (Next encodes them).
 *
 * @throws When the route has no collection or several params, no read rule or read schema
 *   is given for its collection, or the read fails
 * @since 0.3.1
 */
export function listStaticParams(
  route: PublicRoute,
  crud: ICrudAdapter,
  readRules: EntityReadRules,
  readSchemas: EntityReadSchemas
): Promise<Array<Record<string, string>>>;

/**
 * Read rule of a collection for a signed-out visitor ({@link entityReadRules}).
 *
 * @since 0.4.0
 */
export interface PublicReadRule {
  /** Whether a read condition compares a field with the time (the answer changes without a write) */
  readonly timed: boolean;
  /** Query filter at `at`: hidden statuses, the read conditions resolved then (`readFilterOf`) */
  filter(at: Date): QueryWhereClause[];
  /** Next change of the answer for these rows (`readExpiryOf`), handed to the rule's `onExpiry`; null when none */
  expire(rows: readonly Record<string, unknown>[], at: Date): Promise<Date | null>;
}

/** Collection → read rule, from {@link entityReadRules}. */
export type EntityReadRules = Readonly<Record<string, PublicReadRule>>;

/** The read functions of @donotdev/core/server {@link entityReadRules} builds the rules with. */
export interface EntityReadCore {
  describeEntity: (entity: AnyEntity) => EntityDescriptor;
  readFilterOf: (descriptor: EntityDescriptor, caller: Caller, at: Date) => QueryWhereClause[];
  readExpiryOf: (descriptor: EntityDescriptor, rows: readonly Record<string, unknown>[], at: Date) => Date | null;
  hasTimeCondition: (descriptor: EntityDescriptor) => boolean;
}

/**
 * Read rule of each record route's collection for a signed-out visitor, from the entity
 * definition: the query filter (hidden statuses, read conditions `access.readWhen` at the
 * time of the read) and the next change of a read, handed to `onExpiry`.
 *
 * @param entities - The app's entity definitions (`import * as entities from 'entities'`)
 * @param routes - Routes; each one with a collection gets its rule
 * @param core - `describeEntity`, `readFilterOf`, `readExpiryOf`, `hasTimeCondition` from @donotdev/core/server
 * @param onExpiry - Called with the next change of a read (Next: {@link expireRouteAt})
 * @throws When a route's collection has no entity definition
 * @since 0.4.0
 */
export function entityReadRules(
  entities: Readonly<Record<string, unknown>>,
  routes: readonly PublicRoute[],
  core: EntityReadCore,
  onExpiry?: (expiry: Date, at: Date) => Promise<void> | void
): EntityReadRules;

/**
 * Re-render the current cached route at `expiry` at the latest (an `unstable_cache` entry
 * with the seconds left lowers the route's revalidate), never above the app's `revalidate`.
 *
 * @param expiry - Next change of a read (`readExpiryOf`)
 * @param at - When the read ran
 * @param revalidate - The app's revalidate (`appConfig.revalidate`)
 * @param unstableCache - `unstable_cache` from next/cache
 * @since 0.4.0
 */
export function expireRouteAt(
  expiry: Date,
  at: Date,
  revalidate: number | false,
  unstableCache: <T>(
    fn: () => Promise<T>,
    keyParts: string[],
    options: { revalidate: number }
  ) => () => Promise<T>
): Promise<void>;

/** Collection → read schema (`createSchemas(entity).get`), from {@link entityReadSchemas}. */
export type EntityReadSchemas = Readonly<Record<string, dndevSchema<unknown>>>;

/**
 * Read schema of each record route's collection: `createSchemas(entity).get` of its entity
 * definition, the schema the client lists pass to `crud.query`. The record readers
 * (sitemap, llms.txt, `listStaticParams`, `readEntityPageRecord`) query with it, so rows
 * come back keyed by the entity's field names, with everything the database returns to a
 * signed-out visitor (the public readers filter nothing: RLS / Security Rules decide).
 *
 * @param entities - The app's entity definitions (`import * as entities from 'entities'`)
 * @param routes - Routes; each one with a collection gets its schema
 * @param createSchemas - `createSchemas` from @donotdev/core/server
 * @throws When a route's collection has no entity definition
 * @since 0.3.2
 */
export function entityReadSchemas(
  entities: Readonly<Record<string, unknown>>,
  routes: readonly PublicRoute[],
  createSchemas: (entity: AnyEntity) => OperationSchemas
): EntityReadSchemas;

// ---------------------------------------------------------------------------
// Entity pages (server runtime of the generated entity page.tsx)
// ---------------------------------------------------------------------------

/**
 * The public record an entity page URL names: `<param> == value` and the collection's read
 * rule ({@link entityReadRules}; the read's expiry goes to its `onExpiry`), read with the
 * public (anonymous) reader and the collection's read schema (same filter and schema as
 * {@link listStaticParams} and the sitemap). The generated page wraps it in React `cache`:
 * its `generateMetadata` and component read it once per request.
 *
 * @returns The record, null when no public record has that value (the page 404s)
 * @throws When the route has no collection or several params, no read rule or read schema
 *   is given for its collection, or the read fails
 * @since 0.3.2
 */
export function readEntityPageRecord(
  route: PublicRoute,
  value: string,
  crud: ICrudAdapter,
  readRules: EntityReadRules,
  readSchemas: EntityReadSchemas
): Promise<Record<string, unknown> | null>;

/** What the generated entity page passes to {@link entityPageSeo}. */
export interface EntityPageContext {
  /** The page's route (`/produits/:slug`) and the collection filling its param */
  route: PublicRoute & { collection: string };
  /** The URL's param value */
  value: string;
  /** The page's language (the URL's `[lang]`, or the app language) */
  language: string;
  /** App languages */
  routing: LanguageRouting;
  /** Absolute app URL, no trailing slash (`appBaseUrl`) */
  baseUrl: string;
  /** The app's next.config `trailingSlash` */
  trailingSlash: boolean;
  /** Site name (`appConfig.seo.siteName`, else `appConfig.app.name`): title suffix */
  siteName: string;
  /**
   * Link-preview image of a record without one (`appConfig.seo.defaultImage`, else
   * `DEFAULT_OG_IMAGE`, `/og-image.png`): the default of every other page
   */
  defaultImage: string;
  /** The page's PageMeta `seo.type` (default `website`); `product` adds Product JSON-LD */
  type: 'website' | 'article' | 'product';
  /** The app's entity definitions (`import * as entities from 'entities'`) */
  entities: Readonly<Record<string, unknown>>;
  /** Translation function for namespaces in `language` (`useTranslation` from @donotdev/core/rsc) */
  translate: (namespaces: string[]) => EntitySeoOptions['t'];
  /** `deriveEntitySeo` from @donotdev/core/server */
  deriveEntitySeo: (
    entity: AnyEntity,
    data: EntitySeoRecord,
    options: EntitySeoOptions
  ) => EntitySeo;
  /** `buildProductJsonLd` from @donotdev/core/server */
  buildProductJsonLd: (seo: EntitySeo, url: string) => Record<string, unknown> | null;
  /** `languageUrl` from @donotdev/core/server */
  languageUrl: typeof languageUrl;
  /** `buildBreadcrumbJsonLd` from @donotdev/core/server (BreadcrumbList ending with the record title) */
  buildBreadcrumbJsonLd: typeof buildBreadcrumbJsonLd;
  /**
   * Routes the BreadcrumbList reads: the page's route and its ancestors (`routeAncestors`:
   * URL prefixes that are routes, PageMeta `parent`) with their PageMeta `namespace`,
   * `seo` and `parent` (the generated page embeds them; the Vite build passes the manifest)
   */
  routes: readonly BreadcrumbRoute[];
  /** `appConfig.seo.defaultNamespace` (`home`): labels of ancestors without a namespace (`routeLabel`) */
  defaultNamespace: string;
}

/** Server identity of one entity page. */
export interface EntityPageSeo {
  /**
   * Return value of the page's `generateMetadata`: `title` / `openGraph.title` /
   * `twitter.title` absolute, description, Open Graph (`type` when `website` or `article`,
   * absolute image), Twitter card (`summary_large_image` with an image)
   */
  metadata: Metadata;
  /** og:type the metadata API cannot render (`product`): the page renders `<meta property="og:type">` */
  ogType: string | null;
  /** Product JSON-LD (`type: 'product'`), null otherwise */
  jsonLd: Record<string, unknown> | null;
  /**
   * BreadcrumbList JSON-LD: site home, the page's ancestors named by their titles as the
   * visible breadcrumb names them, the record title last (null without a record title). AutoMetaTags emits no
   * breadcrumb on these routes (`routes.manifest.recordBreadcrumbPaths`).
   */
  breadcrumb: Record<string, unknown> | null;
}

/**
 * Next `Metadata` and JSON-LD of an entity page from its record: title `<record title> |
 * <site name>` (absolute), description, Open Graph, Twitter card, og:type, Product JSON-LD,
 * text in the page language (`deriveEntitySeo` with the entity's `seo` option and
 * translations). No canonical / hreflang / og:url: AutoMetaTags emits them on every route.
 *
 * @throws When the route's collection has no entity definition
 * @since 0.3.2
 */
export function entityPageSeo(
  record: Record<string, unknown>,
  context: EntityPageContext
): EntityPageSeo;

/**
 * JSON-LD as `<script type="application/ld+json">` text, `<` escaped.
 *
 * @since 0.3.2
 */
export function jsonLdScript(jsonLd: Record<string, unknown>): string;

// ---------------------------------------------------------------------------
// On-demand revalidation (server runtime of the generated revalidate route handler)
// ---------------------------------------------------------------------------

/**
 * A changed database record, as a webhook reader returns it: table name and rows with
 * app field names (`readDatabaseWebhook` from @donotdev/supabase/server).
 *
 * @since 0.3.2
 */
export interface RecordChange {
  /** Postgres schema of the table: only `public` is revalidated (400 otherwise) */
  schema: string;
  /** Table (collection) of the record */
  table: string;
  /** Row after the change (`null` on delete) */
  record: Readonly<Record<string, unknown>> | null;
  /** Row before the change (`null` on insert) */
  oldRecord: Readonly<Record<string, unknown>> | null;
}

/**
 * IndexNow notification of the revalidation webhook (generated route: always passed, the
 * env read at request time). `key` unset or empty: off.
 *
 * @since 0.3.12
 */
export interface IndexNowContext {
  /** `process.env.DNDEV_INDEXNOW_KEY`: 8–128 characters of a-z A-Z 0-9 `-`; unset = off, malformed throws */
  key: string | undefined;
  /** `process.env.NEXT_PUBLIC_APP_URL` (normalized by {@link appBaseUrl}); unset while the key is set throws */
  appUrl: string | undefined;
  /** The app's next.config `trailingSlash`: submitted URLs end with `/` when true */
  trailingSlash: boolean;
  /** `languageUrl` from @donotdev/core/server */
  languageUrl: typeof languageUrl;
}

/**
 * What {@link handleRevalidationWebhook} answers (200): the invalidated paths, and with
 * IndexNow on and URLs to submit, IndexNow's answer (`status`, 200 / 202 accepted) or the
 * failure (`error`: a refusal such as 403 / 422 / 429, a network error or timeout).
 *
 * @since 0.3.12
 */
export interface RevalidationResult {
  revalidated: string[];
  indexNow?:
    | { status: number; urls: number }
    | { status: number; urls: number; error: string }
    | { error: string; urls: number };
}

/** What the generated revalidation route passes to {@link handleRevalidationWebhook}. */
export interface RevalidationContext {
  /** Shared secret (`process.env.DNDEV_REVALIDATE_SECRET`, 32+ characters); unset or shorter throws */
  secret: string | undefined;
  /** Cached routes: static ones, and entity routes with their `collection` */
  routes: readonly PublicRoute[];
  /** App languages */
  routing: LanguageRouting;
  /** Webhook body → change; throws on a body it does not accept (answered 400) */
  readChange: (body: unknown) => RecordChange;
  /** `revalidatePath` from `next/cache` */
  revalidatePath: (path: string) => void;
  /** IndexNow notification after the invalidation; absent = off */
  indexNow?: IndexNowContext;
}

/** Env variable of the revalidation webhook's shared secret: `DNDEV_REVALIDATE_SECRET`. */
export const REVALIDATE_SECRET_ENV: 'DNDEV_REVALIDATE_SECRET';

/** URL of the generated revalidation route handler: `/api/dndev/revalidate`. */
export const REVALIDATE_ROUTE_PATH: '/api/dndev/revalidate';

/**
 * Env variable of the app's IndexNow key: `DNDEV_INDEXNOW_KEY` (server env, never
 * `NEXT_PUBLIC_`). Unset: IndexNow off. Set: the build writes `public/<key>.txt` and the
 * revalidation webhook submits the changed record's entity page URLs.
 *
 * @since 0.3.12
 */
export const INDEXNOW_KEY_ENV: 'DNDEV_INDEXNOW_KEY';

/** IndexNow bulk submission endpoint: `https://api.indexnow.org/indexnow`. @since 0.3.12 */
export const INDEXNOW_ENDPOINT: 'https://api.indexnow.org/indexnow';

/**
 * The app's IndexNow key from `DNDEV_INDEXNOW_KEY`: null when unset or empty (off).
 *
 * @throws When set but not 8–128 characters of a-z A-Z 0-9 `-` (the value is not printed)
 * @since 0.3.12
 */
export function indexNowKey(raw: string | undefined): string | null;

/**
 * Public URLs a record change submits to IndexNow: the entity pages of the new and old row
 * (route `collection` = the table), every language, in the sitemap's form (param
 * `encodeURIComponent`'d, `languageUrl`). Removed / hidden records included (IndexNow
 * accepts removed URLs); no static page, no feed. Sorted, no duplicates.
 *
 * @since 0.3.12
 */
export function indexNowUrls(
  routes: readonly PublicRoute[],
  change: RecordChange,
  context: {
    baseUrl: string;
    routing: LanguageRouting;
    trailingSlash: boolean;
    languageUrl: typeof languageUrl;
  }
): string[];

/**
 * Cached paths a record change makes stale: the entity pages of the new and old row (every
 * language, internal `/<lang>/…` paths with 2+ languages), every static route (any may
 * list the table), and `/sitemap.xml` + `/llms.txt` when an entity route uses the table.
 * Other dynamic routes and cross-entity pages refresh on their `revalidate` timer. Param
 * values are written in Next's cache-tag form: raw, except `/ # ? \` percent-encoded.
 *
 * @since 0.3.2
 */
export function revalidationPaths(
  routes: readonly PublicRoute[],
  change: RecordChange,
  routing: LanguageRouting
): string[];

/**
 * Handle a database webhook call: `Authorization: Bearer <secret>` checked in constant
 * time (401 otherwise), body read by `readChange` (400 when refused or the table is not in
 * the `public` schema), then `revalidatePath` on every {@link revalidationPaths} path;
 * answers {@link RevalidationResult}. With an IndexNow key, the record's
 * {@link indexNowUrls} are then submitted to IndexNow (awaited; key file
 * `<appUrl>/<key>.txt`) and the answer added as `indexNow`; a refusal or network error is
 * logged (console.error) and reported there, the call still answers 200. No URL: no
 * submission.
 *
 * @throws When the secret is unset or shorter than 32 characters (no default secret); when the IndexNow key is malformed, or set without `NEXT_PUBLIC_APP_URL`
 * @since 0.3.2
 */
export function handleRevalidationWebhook(
  request: Request,
  context: RevalidationContext
): Promise<Response>;
