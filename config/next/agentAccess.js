/**
 * @fileoverview Agent access at build (Next + Supabase): the app declares nothing
 * @description Decision `2026-12-14-agent-access` (D1). The build finds the app's `ai` Edge
 * Function (`supabase/functions/ai/index.ts`, the app's own or the one app of the repo that
 * holds it, e.g. an admin app deploying the project's functions) and whether it serves an MCP
 * server (`createAIFunction({ ai, mcp })`). When it does, the build:
 * - routes the MCP server: `/mcp`, `/mcp/:path*` and the RFC 9728 well-known URL
 *   `/.well-known/oauth-protected-resource/mcp` rewritten to the function's `mcp` path (before
 *   the pages; the generated proxy passes `/mcp` through, `findAppRouteSegments`). An app's own
 *   rewrite of these sources fails the build: one way;
 * - writes the « For AI agents » section of llms.txt (SEO handler, `agents`; none when the
 *   app has no llms.txt: SEO off or `llmsTxt: false`);
 * - with llms.txt, points every page to it: the `<head>` link of the generated root layout and
 *   the `Link` header (`AGENT_HINT`, utils/agentAccess.js);
 * - sets `NEXT_PUBLIC_DNDEV_MCP_PATH` (the client's account page shows « Connected agents »,
 *   `@donotdev/templates` `ConnectedAgents`, D3).
 * Not covered: a static export (no rewrites: the build fails), Firebase, Vite.
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */

import fs from 'node:fs';
import path from 'node:path';

import {
  AGENT_LINK_HEADER,
  AI_FUNCTION,
  aiFunctionUrl,
  MCP_PATH,
} from '../utils/agentAccess.js';

/** Public env variable telling the client the app has an MCP server (its site path). */
export const MCP_PATH_ENV = 'NEXT_PUBLIC_DNDEV_MCP_PATH';

/** The `ai` function's entry, relative to an app root. */
const AI_FUNCTION_ENTRY = path.join('supabase', 'functions', AI_FUNCTION, 'index.ts');

/** The function's protected-resource metadata path (RFC 9728, `MCP_RESOURCE_METADATA_PATH` of @donotdev/functions). */
const RESOURCE_METADATA = '.well-known/oauth-protected-resource';

/** Code without its comments (a commented-out `mcp` serves nothing). */
function withoutComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

/**
 * Whether an `ai` function entry serves an MCP server: it calls `createAIFunction` with an
 * `mcp` option (`mcp: { … }` or the shorthand `{ ai, mcp }`).
 *
 * @param {string} code - The entry's source
 * @returns {boolean}
 */
export function servesMcp(code) {
  return /\bcreateAIFunction\s*\(\s*\{[\s\S]*?\bmcp\b\s*[:,}]/.test(withoutComments(code));
}

/**
 * The app's `ai` function entry: its own `supabase/functions/ai/index.ts`, else the one app of
 * the repo's `apps/` holding one (the project's functions deployed by another app).
 *
 * @param {import('../utils/PathResolver.js').PathResolver} pathResolver - App root set
 * @returns {string | null} Absolute path, or null when no app has one
 * @throws {Error} When several other apps hold one: which one serves this app is not known
 */
export function findAiFunction(pathResolver) {
  const own = pathResolver.resolveAppPath(AI_FUNCTION_ENTRY);
  if (fs.existsSync(own)) return own;
  const appsDir = pathResolver.resolveRepoPath('apps');
  if (!fs.existsSync(appsDir)) return null;
  const found = fs
    .readdirSync(appsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(appsDir, entry.name, AI_FUNCTION_ENTRY))
    .filter((file) => fs.existsSync(file));
  if (found.length > 1) {
    throw new Error(
      `[dndev] Several apps hold an "${AI_FUNCTION}" function (${found.join(', ')}): this app's /mcp cannot know which one serves it. ` +
        'Keep one per repository.'
    );
  }
  return found[0] ?? null;
}

/**
 * Whether this app has an MCP server: its `ai` function ({@link findAiFunction}) calls
 * `createAIFunction` with `mcp`.
 *
 * @param {import('../utils/PathResolver.js').PathResolver} pathResolver - App root set
 * @returns {boolean}
 */
export function hasAgentServer(pathResolver) {
  const entry = findAiFunction(pathResolver);
  return entry !== null && servesMcp(fs.readFileSync(entry, 'utf8'));
}

/**
 * The rewrites of the MCP server to the `ai` function (beforeFiles).
 *
 * @param {string | undefined} supabaseUrl - `NEXT_PUBLIC_SUPABASE_URL`
 * @returns {Array<{ source: string, destination: string }>}
 * @throws {Error} When the URL is unset
 *
 * @example
 * agentRewrites('https://x.supabase.co');
 * // [{ source: '/mcp', destination: 'https://x.supabase.co/functions/v1/ai/mcp' }, …]
 */
export function agentRewrites(supabaseUrl) {
  const mcp = `${aiFunctionUrl(supabaseUrl)}${MCP_PATH}`;
  return [
    { source: MCP_PATH, destination: mcp },
    { source: `${MCP_PATH}/:path*`, destination: `${mcp}/:path*` },
    { source: `/${RESOURCE_METADATA}${MCP_PATH}`, destination: `${mcp}/${RESOURCE_METADATA}` },
  ];
}

/** Every rewrite of a Next `rewrites()` result, whatever its shape. */
function allRewrites(rewrites) {
  return Array.isArray(rewrites)
    ? rewrites
    : [
        ...(rewrites?.beforeFiles ?? []),
        ...(rewrites?.afterFiles ?? []),
        ...(rewrites?.fallback ?? []),
      ];
}

/**
 * The app's own `rewrites` with the MCP server's first (beforeFiles): what the generated proxy
 * passes through and what Next serves. Absent app rewrites: the framework's alone.
 *
 * @param {(() => Promise<any>) | undefined} appRewrites - The app's next.config `rewrites`
 * @param {Array<{ source: string, destination: string }>} rules - {@link agentRewrites}
 * @returns {() => Promise<{ beforeFiles: Array, afterFiles: Array, fallback: Array }>}
 * @throws {Error} (when called) When the app rewrites a source the framework writes
 */
export function withAgentRewrites(appRewrites, rules) {
  return async function rewrites() {
    const own = appRewrites ? await appRewrites() : [];
    const sources = new Set(rules.map((rule) => rule.source));
    const clash = allRewrites(own).filter((rule) => sources.has(rule.source));
    if (clash.length > 0) {
      throw new Error(
        `[dndev] next.config rewrites ${clash.map((rule) => rule.source).join(', ')}: the framework routes the MCP server ` +
          `itself (the "${AI_FUNCTION}" function has mcp). Remove them from next.config.`
      );
    }
    return Array.isArray(own)
      ? { beforeFiles: rules, afterFiles: own, fallback: [] }
      : {
          beforeFiles: [...rules, ...(own?.beforeFiles ?? [])],
          afterFiles: own?.afterFiles ?? [],
          fallback: own?.fallback ?? [],
        };
  };
}

/**
 * The `Link` header rule of every page (`AGENT_HINT`), after the header policy's.
 *
 * @returns {{ source: string, headers: Array<{ key: string, value: string }> }}
 */
export function agentLinkHeaderRule() {
  return { source: '/:path*', headers: [{ key: 'Link', value: AGENT_LINK_HEADER }] };
}
