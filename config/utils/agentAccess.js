/**
 * @fileoverview Agent access: how an AI agent given only the site's URL finds its MCP server
 * @description Decision `2026-12-14-agent-access` (D1, Next + Supabase). An app whose `ai` Edge
 * Function gets `createAIFunction({ ai, mcp })` declares nothing else: the Next build
 * (`next/agentAccess.js`) routes `/mcp` to the function, the site's llms.txt says where the
 * MCP server is and how to connect (« For AI agents », built here at request time), every page
 * points to it (a `<head>` link and a `Link` header, {@link AGENT_HINT}). What a connected agent
 * can do comes from the function's own public summary (`GET ai/agents`, `@donotdev/functions`
 * agents.ts: never an admin-only capability), read when the route renders, so the capabilities'
 * texts are the server's and no server code runs at build. The summary carries the MCP
 * server's `resource` (the function's `mcp.resource`): it must be this site's `/mcp`, else the
 * route fails (never a published URL that disagrees with the site). No Node imports: the
 * generated llms.txt route imports this.
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */

/** The site path of the MCP server (rewritten to the `ai` function's `mcp` path). */
export const MCP_PATH = '/mcp';

/** The `ai` Edge Function's name (same value as `AI_ROUTE.FUNCTION` in @donotdev/core). */
export const AI_FUNCTION = 'ai';

/** The site path of the llms.txt the hint points to. */
export const LLMS_TXT_PATH = '/llms.txt';

/**
 * The page hint for agents: a `<link>` in every page's `<head>` (the generated root layout)
 * and the same as a `Link` header (RFC 8288; `service-doc`, RFC 8631: the documentation of the
 * site's service, here its MCP server). Machine-read, not shown to visitors.
 */
export const AGENT_HINT = Object.freeze({
  rel: 'service-doc',
  type: 'text/plain',
  href: LLMS_TXT_PATH,
  title: `AI agents: MCP server at ${MCP_PATH}, how to connect in ${LLMS_TXT_PATH}`,
});

/** The `Link` header value of {@link AGENT_HINT}. */
export const AGENT_LINK_HEADER = `<${AGENT_HINT.href}>; rel="${AGENT_HINT.rel}"; type="${AGENT_HINT.type}"; title="${AGENT_HINT.title}"`;

/**
 * The `ai` function's base URL on a Supabase project.
 *
 * @param {string | undefined} supabaseUrl - The project URL (`NEXT_PUBLIC_SUPABASE_URL`)
 * @returns {string} `<project>/functions/v1/ai`, no trailing slash
 * @throws {Error} When the URL is unset
 */
export function aiFunctionUrl(supabaseUrl) {
  if (!supabaseUrl || !supabaseUrl.trim()) {
    throw new Error(
      `[dndev] Set NEXT_PUBLIC_SUPABASE_URL: the site's ${MCP_PATH} and llms.txt use its "${AI_FUNCTION}" function.`
    );
  }
  return `${supabaseUrl.trim().replace(/\/+$/, '')}/functions/v1/${AI_FUNCTION}`;
}

/**
 * URL of the `ai` function's public agents summary (`GET ai/agents`), read by the generated
 * llms.txt route.
 *
 * @param {string | undefined} supabaseUrl - The project URL (`NEXT_PUBLIC_SUPABASE_URL`)
 * @returns {string}
 * @throws {Error} When the URL is unset
 *
 * @example
 * agentsSummaryUrl('https://x.supabase.co'); // 'https://x.supabase.co/functions/v1/ai/agents'
 */
export function agentsSummaryUrl(supabaseUrl) {
  return `${aiFunctionUrl(supabaseUrl)}/agents`;
}

/** A name for `claude mcp add` from the site name: lowercase ASCII words joined by `-`. */
export function mcpServerName(siteName) {
  const name = siteName
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!name) {
    throw new Error(
      `[dndev] llms.txt: the site name "${siteName}" gives no MCP server name (no letter or digit).`
    );
  }
  return name;
}

/** Replace `{{name}}` placeholders; a placeholder without a value fails (a text/code mismatch). */
function fill(text, values) {
  return text.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!Object.hasOwn(values, key)) {
      throw new Error(`[dndev] llms.txt: agents text has an unknown placeholder {{${key}}}.`);
    }
    return values[key];
  });
}

/** Collapse whitespace: one value per markdown line. */
function inline(value) {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Read and check the `ai` function's agents summary.
 *
 * @param {string} url - {@link agentsSummaryUrl}
 * @param {string} language - The llms.txt language
 * @param {typeof fetch} fetchFn
 * @returns {Promise<{ resource: string, accounts: Array<{ label: string, access?: string }>, capabilities: Array<{ title: string, description?: string, audiences: string[] }> }>}
 * @throws {Error} When the function does not answer 200 with a summary
 */
async function readAgentsSummary(url, language, fetchFn) {
  const response = await fetchFn(`${url}?language=${encodeURIComponent(language)}`, {
    headers: { accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(
      `[dndev] llms.txt: ${url} answered ${response.status}. Deploy the "${AI_FUNCTION}" function with createAIFunction({ ai, mcp }).`
    );
  }
  const body = await response.json();
  const valid =
    body &&
    typeof body.resource === 'string' &&
    Array.isArray(body.accounts) &&
    body.accounts.every(
      (a) =>
        a && typeof a.label === 'string' && (a.access === undefined || typeof a.access === 'string')
    ) &&
    Array.isArray(body.capabilities) &&
    body.capabilities.every(
      (c) =>
        c &&
        typeof c.title === 'string' &&
        (c.description === undefined || typeof c.description === 'string') &&
        Array.isArray(c.audiences) &&
        c.audiences.every((a) => typeof a === 'string')
    );
  if (!valid) {
    throw new Error(`[dndev] llms.txt: ${url} answered no agents summary.`);
  }
  return body;
}

/**
 * The « For AI agents » section of llms.txt: where the MCP server is, how to connect
 * (`claude mcp add`, then the OAuth sign-in), who gets an account, and what a connected agent
 * can do (the function's public summary). One line per account type that has an `access` text
 * says how a person gets it (`AIPersona.access`, the server's own text). Fails when the function's MCP resource is not this
 * site's `/mcp`: the public URL never disagrees silently with the site.
 *
 * @param {Object} options
 * @param {{ heading: string, intro: string, connect: string, accounts: string, signIn: string, capabilities: string, name: string }} options.texts - Build-written texts in `language` (`getLlmsTxtSource` `agents`)
 * @param {string} options.baseUrl - The site's URL, no trailing slash
 * @param {string} options.language - The llms.txt language
 * @param {string} options.summaryUrl - {@link agentsSummaryUrl}
 * @param {typeof fetch} [options.fetch] - Default: the global fetch
 * @returns {Promise<{ heading: string, body: string[], links: [] }>} An llms.txt section (`formatLlmsTxt`)
 * @throws {Error} When the summary cannot be read, or its resource is not `<baseUrl>/mcp`
 */
export async function buildAgentsSection({
  texts,
  baseUrl,
  language,
  summaryUrl,
  fetch: fetchFn = fetch,
}) {
  const url = `${baseUrl}${MCP_PATH}`;
  const summary = await readAgentsSummary(summaryUrl, language, fetchFn);
  if (summary.resource.replace(/\/+$/, '') !== url) {
    throw new Error(
      `[dndev] llms.txt: the "${AI_FUNCTION}" function's MCP server is ${summary.resource}, but this site's is ${url}. ` +
        `Set createAIFunction's mcp.resource to ${url}, or NEXT_PUBLIC_APP_URL to the site the function serves.`
    );
  }
  const audiences = [...new Set(summary.capabilities.flatMap((c) => c.audiences))];
  const body = [
    fill(texts.intro, { url }),
    '',
    fill(texts.connect, { url, name: texts.name }),
    '',
    audiences.length > 0
      ? fill(texts.accounts, { audiences: audiences.join(', '), url: baseUrl })
      : fill(texts.signIn, { url: baseUrl }),
  ];
  const how = summary.accounts.filter((account) => account.access !== undefined);
  if (how.length > 0) {
    body.push('');
    for (const { label, access } of how) body.push(`- **${inline(label)}**: ${inline(access)}`);
  }
  if (summary.capabilities.length > 0) {
    body.push('', texts.capabilities, '');
    for (const { title, description, audiences: who } of summary.capabilities) {
      const line = `- **${inline(title)}**${description ? `: ${inline(description)}` : ''}`;
      body.push(who.length > 0 ? `${line} (${who.join(', ')})` : line);
    }
  }
  return { heading: texts.heading, body, links: [] };
}
