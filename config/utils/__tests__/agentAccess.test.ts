// Decision 2026-12-14-agent-access (D1): the « For AI agents » section of llms.txt, from the
// `ai` function's public summary, checked against the site's own URL.

import { describe, expect, it, vi } from 'vitest';

import {
  AGENT_LINK_HEADER,
  agentsSummaryUrl,
  buildAgentsSection,
  mcpServerName,
} from '../agentAccess.js';
import { formatLlmsTxt } from '../llmsTxtFormat.js';

const BASE = 'https://shop.example';
const TEXTS = {
  heading: 'For AI agents',
  intro: 'MCP server: {{url}}.',
  connect: 'Run `claude mcp add --transport http {{name}} {{url}}`, then sign in (OAuth).',
  accounts: 'Accounts: {{audiences}}. Sign in at {{url}}.',
  signIn: 'Sign in at {{url}}.',
  capabilities: 'What a connected agent can do:',
  name: 'boutique',
};

function answering(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status }));
}

const section = (fetch: ReturnType<typeof answering>, texts = TEXTS) =>
  buildAgentsSection({
    texts,
    baseUrl: BASE,
    language: 'fr',
    summaryUrl: 'https://x.supabase.co/functions/v1/ai/agents',
    fetch,
  });

describe('agentsSummaryUrl', () => {
  it('is the ai function’s agents path; fails without a Supabase URL', () => {
    expect(agentsSummaryUrl('https://x.supabase.co/')).toBe('https://x.supabase.co/functions/v1/ai/agents');
    expect(() => agentsSummaryUrl(undefined)).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });
});

describe('mcpServerName', () => {
  it('slugs the site name', () => {
    expect(mcpServerName('Boutique SOHEE K-beauty')).toBe('boutique-sohee-k-beauty');
    expect(mcpServerName('Café Élysée')).toBe('cafe-elysee');
    expect(() => mcpServerName('—')).toThrow(/no MCP server name/);
  });
});

describe('buildAgentsSection', () => {
  it('names the MCP server, how to connect, who gets an account and what an agent can do', async () => {
    const fetch = answering(200, {
      resource: `${BASE}/mcp`,
      accounts: [
        { label: 'Signed in' },
        { label: 'Pro', access: 'Create an account, ask for pro access in My account, the shop validates.' },
      ],
      capabilities: [
        { title: 'Questions', description: 'A question about the shop', audiences: ['Signed in', 'Pro'] },
        { title: 'Orders', audiences: ['Pro'] },
      ],
    });
    const agents = await section(fetch);
    expect(fetch).toHaveBeenCalledWith('https://x.supabase.co/functions/v1/ai/agents?language=fr', expect.anything());
    expect(formatLlmsTxt({ name: 'Boutique', sections: [agents] })).toBe(
      [
        '# Boutique',
        '',
        '## For AI agents',
        '',
        `MCP server: ${BASE}/mcp.`,
        '',
        `Run \`claude mcp add --transport http boutique ${BASE}/mcp\`, then sign in (OAuth).`,
        '',
        `Accounts: Signed in, Pro. Sign in at ${BASE}.`,
        '',
        '- **Pro**: Create an account, ask for pro access in My account, the shop validates.',
        '',
        'What a connected agent can do:',
        '',
        '- **Questions**: A question about the shop (Signed in, Pro)',
        '- **Orders** (Pro)',
        '',
      ].join('\n')
    );
  });

  it('without personas: the sign-in line, no audiences', async () => {
    const agents = await section(answering(200, { resource: `${BASE}/mcp/`, accounts: [], capabilities: [{ title: 'Questions', audiences: [] }] }));
    expect(agents.body).toContain(`Sign in at ${BASE}.`);
    expect(agents.body).toContain('- **Questions**');
  });

  it('fails when the function’s MCP server is not this site’s /mcp', async () => {
    await expect(
      section(answering(200, { resource: 'https://other.example/mcp', accounts: [], capabilities: [] }))
    ).rejects.toThrow(/https:\/\/other\.example\/mcp, but this site's is https:\/\/shop\.example\/mcp/);
  });

  it('fails when the function does not answer a summary', async () => {
    await expect(section(answering(404, { error: 'Unknown path' }))).rejects.toThrow(/answered 404/);
    await expect(section(answering(200, { tools: [] }))).rejects.toThrow(/no agents summary/);
  });

  it('fails on a text placeholder the code does not fill', async () => {
    await expect(
      section(answering(200, { resource: `${BASE}/mcp`, accounts: [], capabilities: [] }), { ...TEXTS, intro: '{{nope}}' })
    ).rejects.toThrow(/\{\{nope\}\}/);
  });
});

describe('AGENT_LINK_HEADER', () => {
  it('points to llms.txt as the service documentation', () => {
    expect(AGENT_LINK_HEADER).toMatch(/^<\/llms\.txt>; rel="service-doc"; type="text\/plain"; title="[^"]*\/mcp[^"]*"$/);
  });
});
