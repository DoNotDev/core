// Decision 2026-12-14-agent-access (D1): the Next build finds the app's `ai` function with an
// MCP server and routes /mcp itself; the app declares nothing.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  agentLinkHeaderRule,
  agentRewrites,
  findAiFunction,
  hasAgentServer,
  servesMcp,
  withAgentRewrites,
} from '../agentAccess.js';

const MCP = 'https://x.supabase.co/functions/v1/ai/mcp';
const RULES = agentRewrites('https://x.supabase.co/');

describe('servesMcp', () => {
  it('reads createAIFunction with an mcp option, not a commented-out one', () => {
    expect(servesMcp("Deno.serve(createAIFunction({ ai, mcp: { resource: 'https://s/mcp' } }));")).toBe(true);
    expect(servesMcp('Deno.serve(createAIFunction({ ai, mcp }));')).toBe(true);
    expect(servesMcp('Deno.serve(createAIFunction({ ai }));')).toBe(false);
    expect(servesMcp('Deno.serve(createAIFunction({ ai /* , mcp: x */ }));')).toBe(false);
    expect(servesMcp("// createAIFunction({ ai, mcp: {} })\nDeno.serve(createAIFunction({ ai }));")).toBe(false);
  });
});

describe('agentRewrites', () => {
  it('routes /mcp, its sub-paths and the RFC 9728 well-known URL to the ai function', () => {
    expect(RULES).toEqual([
      { source: '/mcp', destination: MCP },
      { source: '/mcp/:path*', destination: `${MCP}/:path*` },
      {
        source: '/.well-known/oauth-protected-resource/mcp',
        destination: `${MCP}/.well-known/oauth-protected-resource`,
      },
    ]);
    expect(() => agentRewrites(undefined)).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });
});

describe('withAgentRewrites', () => {
  it('puts the MCP server first, whatever the app rewrites’ shape', async () => {
    expect(await withAgentRewrites(undefined, RULES)()).toEqual({ beforeFiles: RULES, afterFiles: [], fallback: [] });
    const feed = { source: '/feed', destination: '/api/feed' };
    expect(await withAgentRewrites(async () => [feed], RULES)()).toEqual({
      beforeFiles: RULES,
      afterFiles: [feed],
      fallback: [],
    });
    expect(await withAgentRewrites(async () => ({ beforeFiles: [feed], fallback: [feed] }), RULES)()).toEqual({
      beforeFiles: [...RULES, feed],
      afterFiles: [],
      fallback: [feed],
    });
  });

  it('fails when the app still rewrites an MCP source itself', async () => {
    await expect(
      withAgentRewrites(async () => ({ beforeFiles: [{ source: '/mcp', destination: MCP }] }), RULES)()
    ).rejects.toThrow(/next\.config rewrites \/mcp/);
  });
});

describe('agentLinkHeaderRule', () => {
  it('sets the Link header on every page', () => {
    expect(agentLinkHeaderRule()).toMatchObject({ source: '/:path*', headers: [{ key: 'Link' }] });
  });
});

describe('findAiFunction / hasAgentServer', () => {
  let repo: string;
  const write = (rel: string, content: string) => {
    const file = join(repo, rel);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, content);
  };
  const resolver = (app: string) =>
    ({
      resolveAppPath: (rel: string) => join(repo, 'apps', app, rel),
      resolveRepoPath: (rel: string) => join(repo, rel),
    }) as unknown as Parameters<typeof findAiFunction>[0];

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'dndev-agents-'));
    mkdirSync(join(repo, 'apps', 'shop'), { recursive: true });
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  it('finds the function another app of the repo deploys', () => {
    write('apps/admin/supabase/functions/ai/index.ts', "Deno.serve(createAIFunction({ ai, mcp: { resource: 'r' } }));");
    expect(findAiFunction(resolver('shop'))).toBe(join(repo, 'apps/admin/supabase/functions/ai/index.ts'));
    expect(hasAgentServer(resolver('shop'))).toBe(true);
  });

  it('prefers the app’s own function; no function, no MCP server', () => {
    expect(hasAgentServer(resolver('shop'))).toBe(false);
    write('apps/shop/supabase/functions/ai/index.ts', 'Deno.serve(createAIFunction({ ai }));');
    write('apps/admin/supabase/functions/ai/index.ts', 'Deno.serve(createAIFunction({ ai, mcp }));');
    expect(hasAgentServer(resolver('shop'))).toBe(false);
  });

  it('fails when several other apps hold one', () => {
    write('apps/a/supabase/functions/ai/index.ts', 'x');
    write('apps/b/supabase/functions/ai/index.ts', 'x');
    expect(() => findAiFunction(resolver('shop'))).toThrow(/Several apps hold an "ai" function/);
  });
});
