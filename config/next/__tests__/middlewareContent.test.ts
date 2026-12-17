import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

import { hasSupabaseSessionCookie } from '../../../../providers/supabase/src/server/proxySession';
import * as utils from '../../../utils/src/common';
import { NEXT_RENDER } from '../../constants.js';
import { NextRouteHandler } from '../handlers/RouteHandler.js';
import { SEOGenerator } from '../../utils/SEOGenerator.js';
import { PAGE_AUTH_SHAPES } from '../../utils/__tests__/pageAuthShapes';

const transpile = (code: string) =>
  ts.transpileModule(code, {
    reportDiagnostics: true,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.Preserve,
    },
  });

/** A font plan as runDiscoveries hands it to the route handler (useFonts). */
const FONT_PLAN = {
  css: "@font-face{font-family:'Inter';font-display:optional;src:url(/fonts/inter-latin-400-normal.1a2b3c4d.woff2) format('woff2');}",
  preloads: { fr: ['/fonts/inter-latin-400-normal.1a2b3c4d.woff2'], en: ['/fonts/inter-latin-400-normal.1a2b3c4d.woff2'] },
};

type Result = { type: string; url?: string; status?: number };

/** Supabase auth cookie (name only matters: refreshSupabaseSession is stubbed). */
const AUTH_COOKIE = 'sb-ref-auth-token=x';

/**
 * Proxy request stub: URL, headers and the cookies of its `cookie` header.
 *
 * @param path - Path and query
 * @param headers - Request headers (`cookie` feeds `cookies.getAll()`)
 */
function makeRequest(path: string, headers: Record<string, string> = {}) {
  const url = `https://shop.example${path}`;
  const cookies = (headers.cookie ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const eq = part.indexOf('=');
      return { name: part.slice(0, eq), value: part.slice(eq + 1) };
    });
  return {
    url,
    nextUrl: new URL(url),
    headers: new Headers(headers),
    cookies: { getAll: () => cookies },
  };
}

/** Request of a visitor with an auth cookie (`signedIn`) or without. */
const withCookie = (path: string) => makeRequest(path, { cookie: AUTH_COOKIE });

/**
 * Run generated proxy content: real language rules (@donotdev/utils) and auth-cookie
 * check (@donotdev/supabase), NextResponse and refreshSupabaseSession stubs. `applied` = responses passed through the session's
 * `apply`; `forwarded` = next / rewrite responses that forward the request.
 */
function loadProxy(content: string, session: unknown) {
  const js = transpile(content)
    .outputText.replace(/^import .*$/gm, '')
    .replace(/^export (async function|function|const)/gm, '$1');
  const applied: Result[] = [];
  const forwarded: Result[] = [];
  const forward = (result: Result, init?: { request?: unknown }) => {
    if (init?.request) forwarded.push(result);
    return result;
  };
  const NextResponse = Object.assign(
    function NextResponse(_body: unknown, init: { status: number }): Result {
      return { type: 'status', status: init.status };
    },
    {
      next: (init?: { request?: unknown }): Result =>
        forward({ type: 'next' }, init),
      redirect: (url: URL, status?: number): Result => ({
        type: 'redirect',
        url: url.pathname + url.search,
        status,
      }),
      rewrite: (url: URL, init?: { request?: unknown }): Result =>
        forward({ type: 'rewrite', url: url.pathname + url.search }, init),
    }
  );
  const refreshSupabaseSession = vi.fn(async () => ({
    session,
    apply: (response: Result) => {
      applied.push(response);
      return response;
    },
  }));
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://ref.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLIC_KEY: 'sb_publishable_x',
  };
  const factory = new Function(
    'NextResponse',
    'utils',
    'refreshSupabaseSession',
    'hasSupabaseSessionCookie',
    'process',
    `const { LANGUAGE_COOKIE, localizePath, parseAcceptLanguage, readCookieValue, resolveLanguageRoute, splitLanguagePath, hasRoleAccess } = utils;\n${js}\nreturn { proxy, config };`
  );
  const loaded = factory(
    NextResponse,
    utils,
    refreshSupabaseSession,
    hasSupabaseSessionCookie,
    { env }
  ) as {
    proxy: (request: unknown) => Result | Promise<Result>;
    config: { matcher: string[] };
  };
  return { ...loaded, applied, forwarded, refreshSupabaseSession };
}

/**
 * Regression: the old generated middleware did not parse (`/\*\/g` lost its
 * backslash inside a template literal), matched catch-alls on one segment only and
 * read an `auth-token` cookie no provider sets.
 */
describe('RouteHandler proxy.ts', () => {
  const handler = new NextRouteHandler({
    auth: { authRoute: '/connexion', roleRoute: '/404' },
  });
  const content = handler.generateMiddlewareContent([
    { path: '/commandes/:id', auth: { required: true } },
    { path: '/docs/*', auth: true },
    { path: '/admin', auth: { required: true, role: 'admin' } },
  ]);

  it('emits a proxy that parses', () => {
    expect(transpile(content).diagnostics ?? []).toEqual([]);
    expect(content).toContain('export async function proxy(');
    expect(content).toContain(
      "import { hasSupabaseSessionCookie, refreshSupabaseSession, type SupabaseProxySession } from '@donotdev/supabase/server';"
    );
    expect(content).not.toContain('readSupabaseSessionCookie');
  });

  it('matches dynamic, catch-all and exact protected routes', () => {
    const js = transpile(content).outputText;
    const routesSrc = js.slice(
      js.indexOf('const protectedRoutes'),
      js.indexOf('export async function proxy')
    );
    const routes = new Function(
      `${routesSrc}\nreturn protectedRoutes;`
    )() as Array<{
      pattern: RegExp;
      role?: string;
    }>;
    const match = (p: string) => routes.find((r) => r.pattern.test(p));

    expect(match('/commandes/42')).toBeTruthy();
    expect(match('/commandes/42/x')).toBeUndefined();
    expect(match('/docs/a/b')).toBeTruthy();
    expect(match('/admin')?.role).toBe('admin');
    expect(match('/produits/x')).toBeUndefined();
  });

  it('inlines the configured redirect targets', () => {
    expect(content).toContain('const AUTH_ROUTE: string | null = "/connexion"');
    expect(content).toContain('const ROLE_ROUTE: string | null = "/404"');
  });

  it('runs on every page request (fresh session snapshot), not on API routes or files', () => {
    const { config } = loadProxy(content, { user: null });
    expect(config.matcher).toEqual(['/((?!api|_next|.*\\..*).*)']);
    const re = new RegExp(`^${config.matcher[0]}$`);
    expect(re.test('/')).toBe(true);
    expect(re.test('/catalogue')).toBe(true);
    expect(re.test('/api/checkout')).toBe(false);
    expect(re.test('/_next/static/a.js')).toBe(false);
    expect(re.test('/favicon.ico')).toBe(false);
  });
});

/**
 * Regression (stale session): the proxy redirected on the unverified cookie user, so a
 * visitor whose session was dead was sent to the signed-in page. It now refreshes the
 * Supabase session first and decides on the verified verdict only.
 */
describe('RouteHandler proxy.ts session refresh', () => {
  const handler = new NextRouteHandler({ auth: { authRoute: '/' } });
  const home = { path: '/', meta: { signedInRedirect: '/catalogue' } };
  const compte = { path: '/compte', auth: { required: true } };

  it('refreshes once per request with an auth cookie, and redirects on the verdict', async () => {
    const content = handler.generateMiddlewareContent(
      [compte],
      [home, compte],
      [home],
      true
    );
    expect(content).toContain('process.env.NEXT_PUBLIC_SUPABASE_URL');
    expect(content).toContain('process.env.NEXT_PUBLIC_SUPABASE_PUBLIC_KEY');
    const signedOut = loadProxy(content, { user: null });
    expect(await signedOut.proxy(withCookie('/'))).toEqual({ type: 'next' });
    expect(await signedOut.proxy(withCookie('/compte'))).toEqual({
      type: 'redirect',
      url: '/?returnTo=%2Fcompte',
      status: undefined,
    });
    expect(signedOut.refreshSupabaseSession).toHaveBeenCalledTimes(2);
    expect(signedOut.refreshSupabaseSession.mock.calls[0]).toEqual([
      expect.anything(),
      'https://ref.supabase.co',
      'sb_publishable_x',
    ]);
  });

  it('writes the session cookies on every response, redirects included, and forwards the request', async () => {
    const content = handler.generateMiddlewareContent(
      [compte],
      [home, compte],
      [home],
      true
    );
    const signedIn = loadProxy(content, { user: { role: 'user' } });
    const redirect = await signedIn.proxy(withCookie('/'));
    const page = await signedIn.proxy(withCookie('/compte'));
    expect(page).toEqual({ type: 'rewrite', url: '/dndev-session/compte' });
    expect(signedIn.applied).toEqual([redirect, page]);
    expect(signedIn.forwarded).toEqual([page]);
  });

  it('serves a guest (no auth cookie) the cached page: no refresh, no cookie write, signed-out redirects', async () => {
    const content = handler.generateMiddlewareContent(
      [compte],
      [home, compte],
      [home],
      true
    );
    const guest = loadProxy(content, { user: { role: 'user' } });
    expect(await guest.proxy(makeRequest('/'))).toEqual({ type: 'next' });
    expect(await guest.proxy(makeRequest('/compte'))).toEqual({
      type: 'redirect',
      url: '/?returnTo=%2Fcompte',
      status: undefined,
    });
    expect(
      await guest.proxy(makeRequest('/', { cookie: 'dndev-lang=fr' }))
    ).toEqual({ type: 'next' });
    expect(guest.refreshSupabaseSession).not.toHaveBeenCalled();
    expect(guest.applied).toEqual([]);
  });

  it('renders protected pages per request for every visitor not redirected: they have no cached copy', async () => {
    const noAuthRoute = new NextRouteHandler({ auth: {} });
    const content = noAuthRoute.generateMiddlewareContent(
      [compte],
      [home, compte],
      [],
      true
    );
    expect(transpile(content).diagnostics ?? []).toEqual([]);
    const guest = loadProxy(content, { user: null });
    expect(await guest.proxy(makeRequest('/compte?paiement=ok'))).toEqual({
      type: 'rewrite',
      url: '/dndev-session/compte?paiement=ok',
    });
    expect(await guest.proxy(makeRequest('/'))).toEqual({ type: 'next' });
    expect(guest.refreshSupabaseSession).not.toHaveBeenCalled();
    // Session gone (refresh failed): signed out, still per request
    expect(await guest.proxy(withCookie('/compte'))).toEqual({
      type: 'rewrite',
      url: '/dndev-session/compte',
    });
    expect(await guest.proxy(withCookie('/'))).toEqual({ type: 'next' });
  });

  it('renders per request when signed in or unknown, the cached page when the session is gone', async () => {
    const content = handler.generateMiddlewareContent([], [home], [], true);
    expect(transpile(content).diagnostics ?? []).toEqual([]);
    expect(content).not.toContain('authRedirect');
    expect(content).not.toContain('SupabaseProxySession');
    const unknown = loadProxy(content, null);
    const result = await unknown.proxy(withCookie('/?x=1'));
    expect(result).toEqual({ type: 'rewrite', url: '/dndev-session?x=1' });
    expect(unknown.applied).toEqual([result]);
    expect(unknown.forwarded).toEqual([result]);
    expect(
      await loadProxy(content, { user: { role: 'user' } }).proxy(
        withCookie('/')
      )
    ).toEqual({ type: 'rewrite', url: '/dndev-session' });
    const gone = loadProxy(content, { user: null });
    expect(await gone.proxy(withCookie('/'))).toEqual({ type: 'next' });
    expect(gone.applied).toHaveLength(1);
  });

  it('leaves hand-written routes alone and 404s a direct hit on the internal tree', async () => {
    const content = handler.generateMiddlewareContent([], [home], [], true);
    const signedIn = loadProxy(content, { user: { role: 'user' } });
    expect(await signedIn.proxy(withCookie('/hand-written'))).toEqual({
      type: 'next',
    });
    for (const path of ['/dndev-session', '/dndev-session/compte']) {
      expect(await signedIn.proxy(withCookie(path))).toEqual({
        type: 'status',
        status: 404,
      });
      expect(await signedIn.proxy(makeRequest(path))).toEqual({
        type: 'status',
        status: 404,
      });
    }
  });

  it('composes the per-request tree with the language rewrite (2+ languages)', async () => {
    const multi = new NextRouteHandler({ auth: { authRoute: '/' } });
    multi.useLanguages({ languages: ['fr', 'en'], defaultLanguage: 'fr' });
    const content = multi.generateMiddlewareContent(
      [],
      [home, { path: '/produits/:slug' }],
      [],
      true
    );
    expect(transpile(content).diagnostics ?? []).toEqual([]);
    const signedOut = loadProxy(content, { user: null });
    const result = await signedOut.proxy(withCookie('/'));
    expect(result).toEqual({ type: 'rewrite', url: '/fr' });
    expect(signedOut.applied).toEqual([result]);
    expect(signedOut.forwarded).toEqual([result]);
    const signedIn = loadProxy(content, { user: { role: 'user' } });
    const guest = loadProxy(content, null);
    expect(await signedIn.proxy(withCookie('/produits/serum?x=1'))).toEqual({
      type: 'rewrite',
      url: '/fr/dndev-session/produits/serum?x=1',
    });
    expect(await signedIn.proxy(withCookie('/en/produits/serum'))).toEqual({
      type: 'rewrite',
      url: '/en/dndev-session/produits/serum',
    });
    expect(await signedIn.proxy(withCookie('/en'))).toEqual({
      type: 'rewrite',
      url: '/en/dndev-session',
    });
    // Direct hits on the internal tree, after the language or first
    for (const path of ['/fr/dndev-session/produits/serum', '/en/dndev-session', '/dndev-session']) {
      expect(await signedIn.proxy(withCookie(path))).toEqual({
        type: 'status',
        status: 404,
      });
      expect(await guest.proxy(makeRequest(path))).toEqual({
        type: 'status',
        status: 404,
      });
    }
    // First-visit language redirect first, never cached
    expect(
      await signedIn.proxy(
        makeRequest('/produits/serum', {
          cookie: AUTH_COOKIE,
          'accept-language': 'en',
        })
      )
    ).toEqual({ type: 'redirect', url: '/en/produits/serum', status: 307 });
    expect(await guest.proxy(makeRequest('/produits/serum'))).toEqual({
      type: 'rewrite',
      url: '/fr/produits/serum',
    });
    expect(guest.refreshSupabaseSession).not.toHaveBeenCalled();
  });

  it('uses the internal tree of NEXT_RENDER, the segment the routing hooks strip', () => {
    expect(NEXT_RENDER.sessionSegment).toBe(utils.SESSION_RENDER_SEGMENT);
    expect(utils.publicPathname('/en/dndev-session/x')).toBe('/en/x');
    expect(utils.publicPathname('/en/dndev-session')).toBe('/en');
    expect(utils.publicPathname('/dndev-session/x')).toBe('/x');
    expect(utils.publicPathname('/dndev-session')).toBe('/');
    expect(utils.publicPathname('/en/a/dndev-session')).toBe('/en/a/dndev-session');
    expect(utils.publicPathname('/dndev-sessions/x')).toBe('/dndev-sessions/x');
  });

  it('fails loud without the Supabase env', () => {
    const content = handler.generateMiddlewareContent(
      [compte],
      [compte],
      [],
      true
    );
    const js = transpile(content)
      .outputText.replace(/^import .*$/gm, '')
      .replace(/^export (async function|function|const)/gm, '$1');
    expect(() =>
      new Function(
        'NextResponse',
        'utils',
        'refreshSupabaseSession',
        'process',
        js
      )({}, {}, () => {}, { env: {} })
    ).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });
});

describe('RouteHandler generated page guard', () => {
  const handler = new NextRouteHandler({});
  const page = (auth: unknown) =>
    handler.generatePageFileContent({
      path: '/compte',
      filePath: '/app/src/pages/AccountPage.tsx',
      relativePath: 'src/pages/AccountPage.tsx',
      auth,
    });

  it('wraps a page whose PageMeta sets auth in AuthGuard (parity with Vite)', () => {
    const code = page({ required: true });
    expect(code).toContain("import { AuthGuard } from '@donotdev/ui';");
    expect(code).toContain('<AuthGuard auth={{"required":true}}>');
  });

  it('leaves public pages unwrapped', () => {
    expect(page(false)).not.toContain('AuthGuard');
  });

  it.each(PAGE_AUTH_SHAPES)(
    'guards exactly the guarded pages (core pageAuth.ts): auth %s',
    (_, auth, guarded) => {
      expect(page(auth).includes('<AuthGuard')).toBe(guarded);
    }
  );
});

describe('RouteHandler per-request tree and proxy entries (core pageAuth.ts)', () => {
  const handler = Object.assign(new NextRouteHandler({ auth: { authRoute: '/' } }), {
    rendersSessionTree: true,
  });

  it.each(PAGE_AUTH_SHAPES)(
    'renders a guarded page per request only: auth %s',
    (_, auth, guarded) => {
      expect(handler.isSessionOnlyRoute({ path: '/compte', auth })).toBe(guarded);
    }
  );

  it('checks the role of a guarded page whose required is false', () => {
    const content = handler.generateMiddlewareContent([
      { path: '/admin', auth: { required: false, role: 'admin' } },
    ]);
    expect(content).toContain('role: "admin"');
  });
});

/**
 * P-a: one URL per language. The proxy content is executed with the real language
 * rules (@donotdev/utils) and a NextResponse stub.
 */
describe('RouteHandler proxy.ts with 2+ languages', () => {
  const handler = new NextRouteHandler({
    auth: { authRoute: '/connexion', roleRoute: null },
  });
  handler.useLanguages({
    languages: ['fr', 'en', 'ko'],
    defaultLanguage: 'fr',
  });
  // src/app/hand-written/route.next.ts (findAppRouteSegments)
  handler.appRouteSegments = ['hand-written'];
  const pages = [
    { path: '/' },
    { path: '/produits/:slug' },
    { path: '/compte', auth: { required: true } },
  ];

  const run = (content: string, session: unknown = { user: null }) =>
    loadProxy(content, session);
  const request = makeRequest;

  const languageOnly = handler.generateMiddlewareContent([], pages);
  const withAuth = handler.generateMiddlewareContent([pages[2]!], pages);

  it('emits proxies that parse, with and without auth', () => {
    expect(transpile(languageOnly).diagnostics ?? []).toEqual([]);
    expect(transpile(withAuth).diagnostics ?? []).toEqual([]);
    expect(languageOnly).not.toContain('@donotdev/supabase/server');
    expect(withAuth).toContain('@donotdev/supabase/server');
  });

  it('serves unprefixed URLs as the default language (internal rewrite)', async () => {
    const { proxy } = run(languageOnly);
    expect(await proxy(request('/produits/serum?x=1'))).toEqual({
      type: 'rewrite',
      url: '/fr/produits/serum?x=1',
    });
    expect(await proxy(request('/'))).toEqual({ type: 'rewrite', url: '/fr' });
  });

  it('redirects a first visit once to the visitor language: cookie, then Accept-Language', async () => {
    const { proxy } = run(languageOnly);
    expect(
      await proxy(
        request('/produits/serum', { 'accept-language': 'ko-KR,ko;q=0.9' })
      )
    ).toEqual({ type: 'redirect', url: '/ko/produits/serum', status: 307 });
    expect(
      await proxy(
        request('/', { cookie: 'dndev-lang=en', 'accept-language': 'ko' })
      )
    ).toEqual({ type: 'redirect', url: '/en', status: 307 });
    // The visitor picked the default language (switcher wrote the cookie): served
    expect(
      await proxy(
        request('/', { cookie: 'dndev-lang=fr', 'accept-language': 'ko' })
      ).type
    ).toBe('rewrite');
  });

  it('passes prefixed URLs, sends /<default>/… to the root URL, ignores non-pages', async () => {
    const { proxy } = run(languageOnly);
    expect(await proxy(request('/en/produits/serum'))).toEqual({
      type: 'next',
    });
    expect(await proxy(request('/fr/produits/serum'))).toEqual({
      type: 'redirect',
      url: '/produits/serum',
      status: 308,
    });
    expect(
      await proxy(request('/hand-written', { 'accept-language': 'ko' }))
    ).toEqual({
      type: 'next',
    });
    // An unknown unprefixed URL is not read as a language segment: default-language 404
    expect(await proxy(request('/nope/produits/serum?x=1'))).toEqual({
      type: 'rewrite',
      url: '/fr/nope/produits/serum?x=1',
    });
    expect(await proxy(request('/en/nope'))).toEqual({ type: 'next' });
  });

  it('runs on every page path, not on API routes or files', () => {
    const { config } = run(languageOnly);
    const [matcher] = config.matcher;
    const re = new RegExp(`^${matcher}$`);
    expect(re.test('/produits/serum')).toBe(true);
    expect(re.test('/api/routes')).toBe(false);
    expect(re.test('/_next/static/a.js')).toBe(false);
    expect(re.test('/sitemap.xml')).toBe(false);
  });

  it('localizes the auth redirect and keeps the language URL as returnTo', async () => {
    const { proxy } = run(withAuth);
    expect(await proxy(request('/en/compte'))).toEqual({
      type: 'redirect',
      url: '/en/connexion?returnTo=%2Fen%2Fcompte',
      status: undefined,
    });
    expect(await proxy(request('/compte'))).toEqual({
      type: 'redirect',
      url: '/connexion?returnTo=%2Fcompte',
      status: undefined,
    });
    expect(
      await run(withAuth, { user: { role: 'user' } }).proxy(
        withCookie('/compte')
      )
    ).toEqual({
      type: 'rewrite',
      url: '/fr/dndev-session/compte',
    });
  });
});

describe('RouteHandler pages with 2+ languages', () => {
  const handler = new NextRouteHandler({ ssr: true });
  handler.useLanguages({ languages: ['fr', 'en'], defaultLanguage: 'fr' });

  it('puts pages under app/[lang]/(site) and imports two levels further up', () => {
    expect(handler.appDirFor('/produits/:slug')).toBe(
      '/[lang]/(site)/produits/[slug]'
    );
    expect(handler.appDirFor('/')).toBe('/[lang]/(site)');
    expect(handler.appDirFor('/', 'session')).toBe('/[lang]/dndev-session');
    expect(
      handler.calculateRelativeImportPath('src/pages/HomePage.tsx', '/')
    ).toBe('../../../pages/HomePage');
    expect(
      handler.calculateRelativeImportPath(
        'src/pages/products/ProductPage.tsx',
        '/produits/:slug'
      )
    ).toBe('../../../../../pages/products/ProductPage');
  });

  it("generates the root layout under [lang]: the page's <html lang>, the languages listed, other segments 404", () => {
    const layout = handler.generateRootLayoutContent();
    expect(transpile(layout).diagnostics ?? []).toEqual([]);
    expect(layout).toContain(
      'const LANGUAGES: readonly string[] = ["fr","en"]'
    );
    expect(layout).toContain('export function generateStaticParams()');
    expect(layout).toContain('if (!LANGUAGES.includes(lang)) notFound();');
    // The framework's font tags (the URL language's preloads) inside the app's document
    expect(layout).toMatch(
      /<AppDocument lang=\{lang\}>\s*<FontHead fonts=\{FONTS\} lang=\{lang\} \/>\s*\{children\}\s*<\/AppDocument>/
    );
    expect(layout).toContain("import { FontHead } from '@donotdev/ui/next';");
    expect(layout).toContain("import { FONTS } from '../fonts.generated';");
    expect(layout).toContain("export { metadata } from '../AppDocument';");
    const written: Array<{ path: string; content: string }> = [];
    Object.assign(Object.create(handler), {
      fonts: FONT_PLAN,
      writeGeneratedFile: (path: string, content: string) => written.push({ path, content }),
    }).generateRootLayout();
    expect(written.map((w) => w.path)).toEqual([
      'src/app/fonts.generated.ts',
      'src/app/[lang]/layout.next.tsx',
    ]);
    const fonts = written[0]!.content;
    expect(transpile(fonts).diagnostics ?? []).toEqual([]);
    expect(fonts).toContain("import type { FontHeadData } from '@donotdev/ui/next';");
    expect(fonts).toContain(`export const FONTS: FontHeadData = ${JSON.stringify(
      { css: FONT_PLAN.css, preloads: FONT_PLAN.preloads },
      null,
      2
    )};`);
    expect(() => Object.create(handler).generateFontsContent()).toThrow('the font plan is not set');
  });

  it('renders the tree layouts under [lang], importing ClientLayout two levels up', () => {
    for (const layout of [
      handler.generateSiteLayoutContent(),
      handler.generateSessionLayoutContent(),
    ]) {
      expect(layout).toContain("import { ClientLayout } from '../../ClientLayout';");
    }
  });

  it("generates the 404 pages: [lang]/not-found, and the global one in the proxy's language", () => {
    const written: Array<{ path: string; content: string }> = [];
    Object.assign(Object.create(handler), {
      writeGeneratedFile: (path: string, content: string) =>
        written.push({ path, content }),
    }).generateNotFoundPages();
    expect(written.map((w) => w.path)).toEqual([
      'src/app/[lang]/not-found.next.tsx',
      'src/app/global-not-found.next.tsx',
    ]);
    const [notFound, global] = written.map((w) => w.content);
    for (const code of [notFound!, global!]) {
      expect(transpile(code).diagnostics ?? []).toEqual([]);
      expect(code).toContain('<ClientLayout serverCookies="" acceptLanguage={null}>');
      expect(code).toContain('<NotFoundPage showRequestedPath={false} />');
      // Regression: URL-derived JSON-LD of the static 404 (built at /_not-found) broke hydration (React #418)
      expect(code).toContain(
        "import { NotFoundDocument, NotFoundPage } from '@donotdev/ui';"
      );
      expect(code).toMatch(/<NotFoundDocument>\s*<ClientLayout /);
    }
    expect(notFound).toContain("import { ClientLayout } from '../ClientLayout';");
    expect(global).toContain(
      `(await headers()).get(${JSON.stringify(NEXT_RENDER.languageHeader)})`
    );
    expect(global).toContain(
      'requested && LANGUAGES.includes(requested) ? requested : "fr"'
    );
    expect(global).toContain('<AppDocument lang={lang}>');
    expect(global).toContain("export { metadata } from './AppDocument';");
  });

  it('sets the URL language on requests that are not a page (the 404 reads it)', async () => {
    const multi = new NextRouteHandler({});
    multi.useLanguages({ languages: ['fr', 'en'], defaultLanguage: 'fr' });
    const { proxy } = loadProxy(
      multi.generateMiddlewareContent([], [{ path: '/' }]),
      null
    );
    for (const [path, language, result] of [
      ['/en/nope', 'en', { type: 'next' }],
      ['/nope', 'fr', { type: 'rewrite', url: '/fr/nope' }],
      ['/zz/nope', 'fr', { type: 'rewrite', url: '/fr/zz/nope' }],
    ] as const) {
      const request = makeRequest(path, { 'accept-language': 'en' });
      expect(await proxy(request)).toEqual(result);
      expect(request.headers.get(NEXT_RENDER.languageHeader)).toBe(language);
    }
  });

  it('refuses a default language without translations', () => {
    expect(() =>
      new NextRouteHandler({}).useLanguages({
        languages: ['en', 'ko'],
        defaultLanguage: 'fr',
      })
    ).toThrow(/fallbackLanguage "fr"/);
  });
});

/**
 * Guests are served cached pages: the claim that the provider tree cannot render
 * without a request (force-dynamic on every page) was wrong; the prerender failure was
 * the layout reading the query string (useLocation → useSearchParams).
 */
describe('RouteHandler render trees (cached pages, per-request pages)', () => {
  const handler = new NextRouteHandler({ ssr: true });
  const page = (route: Record<string, unknown>) =>
    handler.generatePageFileContent({
      filePath: '/app/src/pages/AccountPage.tsx',
      relativePath: 'src/pages/AccountPage.tsx',
      ...route,
    });

  it('exports no dynamic segment config on pages, auth pages included', () => {
    for (const auth of [false, { required: true }]) {
      const code = page({ path: '/compte', auth });
      expect(code).not.toContain('export const dynamic');
      expect(code).not.toContain('generateStaticParams');
      expect(transpile(code).diagnostics ?? []).toEqual([]);
    }
  });

  it('renders dynamic-segment pages on first request, then caches them', () => {
    for (const path of ['/produits/:slug', '/docs/*']) {
      const code = page({ path, auth: false });
      expect(code).toContain(
        'export function generateStaticParams() {\n  return [];\n}'
      );
      expect(transpile(code).diagnostics ?? []).toEqual([]);
    }
  });

  describe('entity pages prerender their published records', () => {
    /** Handler of an app (one language, fr) whose package.json lists `deps` (appDependsOn stubbed). */
    const app = (deps: string[], options: Record<string, unknown> = {}) => {
      const handler = Object.assign(
        new NextRouteHandler({ ssr: true, siteName: 'Shop', ...options }),
        { appDependsOn: (name: string) => deps.includes(name) }
      );
      handler.useLanguages({ languages: ['fr'], defaultLanguage: 'fr' });
      return handler;
    };
    const supabase = app(['@donotdev/supabase', 'entities']);
    const entityPage = (h: NextRouteHandler, route: Record<string, unknown> = {}, tree?: 'site' | 'session') => {
      const page = {
        filePath: '/app/src/pages/products/ProductPage.tsx',
        relativePath: 'src/pages/products/ProductPage.tsx',
        path: '/produits/:slug',
        auth: false,
        meta: { namespace: 'product', entity: 'products' },
        ...route,
      };
      return h.generatePageFileContent(page, tree, [page]);
    };

    it('lists every published record at build with the public reader', () => {
      const code = entityPage(supabase);
      expect(transpile(code).diagnostics ?? []).toEqual([]);
      expect(code).toMatch(/^import \{ [^}]*\breadFilterOf\b[^}]*\} from '@donotdev\/core\/server';$/m);
      expect(code).toMatch(/^import \{ listStaticParams\b[^}]*\} from '@donotdev\/core\/next';$/m);
      expect(code).toContain(
        "import { createPublicServerClient, SupabasePublicReader } from '@donotdev/supabase/server';"
      );
      expect(code).toContain(
        'new SupabasePublicReader(\n  createPublicServerClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY)\n)'
      );
      expect(code).toContain(
        'export async function generateStaticParams() {\n' +
          '  return listStaticParams({"path":"/produits/:slug","collection":"products"}, CRUD, READ_RULES, READ_SCHEMAS);\n}'
      );
      // REGRESSION: records read with the entity's read schema (rows keyed by the entity's
      // field names); without it Supabase camelCased snake_case fields
      expect(code).toContain("import * as entities from 'entities';");
      expect(code).toContain(
        'const READ_SCHEMAS = entityReadSchemas(entities, [{"path":"/produits/:slug","collection":"products"}], createSchemas);'
      );
      expect(code).toMatch(/^import \{ [^}]*\bcreateSchemas, describeEntity, hasTimeCondition, readExpiryOf, readFilterOf \} from '@donotdev\/core\/server';$/m);
      expect(code).toMatch(/^import \{ listStaticParams\b[^}]*\bentityReadRules, entityReadSchemas, expireRouteAt \} from '@donotdev\/core\/next';$/m);
      // Anonymous key only; dynamicParams default (records published later render on demand)
      expect(code).not.toMatch(/SERVICE_ROLE|SECRET_KEY|service_role/i);
      expect(code).not.toContain('dynamicParams');
      expect(code).not.toContain('return [];');
      // Imports before code: all import lines precede the first statement
      const firstStatement = code.search(/^(const|export|if) /m);
      expect(code.lastIndexOf('\nimport ')).toBeLessThan(firstStatement);
    });

    it('prerenders exactly the sitemap\'s dynamic routes (one route → collection decision)', () => {
      const routes = [
        { path: '/produits/:slug', auth: false, meta: { entity: 'products' } },
        { path: '/marques/:slug', auth: false, meta: { entity: 'brands' } },
        { path: '/brouillons/:slug', auth: false, meta: { entity: 'drafts', seo: { noindex: true } } },
        { path: '/commandes/:id', auth: { required: true }, meta: { entity: 'orders' } },
        { path: '/recherche/:q', auth: false, meta: {} },
      ];
      const sitemap = new SEOGenerator({ baseUrl: 'https://shop.example', siteName: 'Shop' })
        .getSitemapRoutes(routes)
        .filter((route: { collection?: string }) => route.collection);
      const prerendered = routes
        .map((route) => supabase.prerenderedRecordsRoute(route))
        .filter(Boolean);
      expect(prerendered).toEqual(sitemap);
      expect(prerendered.map((route) => route!.collection)).toEqual(['products', 'brands']);
    });

    it('keeps on-demand rendering for other dynamic routes and per-request pages', () => {
      const onDemand = 'export function generateStaticParams() {\n  return [];\n}';
      expect(entityPage(supabase, { meta: { namespace: 'product', entity: 'products', seo: { noindex: true } } })).toContain(onDemand);
      expect(entityPage(supabase, { auth: { required: true } })).toContain(onDemand);
      expect(entityPage(supabase, { meta: { namespace: 'product' } })).toContain(onDemand);
      expect(entityPage(supabase, { path: '/produits/:brand/:slug' })).toContain(onDemand);
      expect(entityPage(supabase, {}, 'session')).not.toContain('generateStaticParams');
    });

    it('opts out with appConfig.prerenderRecords: false; other values fail', () => {
      const off = entityPage(app(['@donotdev/supabase', 'entities'], { prerenderRecords: false }));
      expect(off).toContain('export function generateStaticParams() {\n  return [];\n}');
      expect(off).not.toContain('listStaticParams');
      // The page still reads its record per request (metadata, 404): same public reader
      expect(off).toContain('readEntityPageRecord(ROUTE, value, CRUD, READ_RULES, READ_SCHEMAS)');
      expect(transpile(off).diagnostics ?? []).toEqual([]);
      expect(() => entityPage(app(['@donotdev/supabase', 'entities'], { prerenderRecords: 'yes' }))).toThrow(
        'appConfig.prerenderRecords must be true or false'
      );
    });

    it('lists every published record of a Firebase app with the anonymous Firestore reader', () => {
      const code = entityPage(app(['@donotdev/firebase', 'entities']));
      expect(transpile(code).diagnostics ?? []).toEqual([]);
      expect(code).toContain(
        "import { createPublicServerFirestore, FirestorePublicReader } from '@donotdev/firebase/public';"
      );
      expect(code).toContain(
        "'[dndev] Set NEXT_PUBLIC_FIREBASE_API_KEY and NEXT_PUBLIC_FIREBASE_PROJECT_ID: entity pages read their record on the server (metadata, JSON-LD, 404); entity pages prerender their published records at build.'"
      );
      expect(code).toContain(
        'const CRUD = new FirestorePublicReader(\n' +
          '  createPublicServerFirestore({ apiKey: FIREBASE_API_KEY, projectId: FIREBASE_PROJECT_ID })\n);'
      );
      expect(code).toContain(
        'export async function generateStaticParams() {\n' +
          '  return listStaticParams({"path":"/produits/:slug","collection":"products"}, CRUD, READ_RULES, READ_SCHEMAS);\n}'
      );
      // Public web config only: never the Admin SDK entry or a service account
      expect(code).not.toContain('@donotdev/firebase/server');
      expect(code).not.toMatch(/ADMIN|PRIVATE_KEY|CLIENT_EMAIL|SERVICE_ACCOUNT/i);
      expect(code).not.toContain('@donotdev/supabase');
      const firstStatement = code.search(/^(const|export|if) /m);
      expect(code.lastIndexOf('\nimport ')).toBeLessThan(firstStatement);
    });

    it('fails the build when the provider has no server reader', () => {
      expect(() => entityPage(app(['@donotdev/graphql', 'entities']))).toThrow(
        /no server reader \(supported: @donotdev\/supabase, @donotdev\/firebase\)\. Mark the page `seo: \{ noindex: true \}`, or export `generateMetadata` from a server page module and set `appConfig\.prerenderRecords: false`\./
      );
    });
  });

  it('renders the cached tree without request data, revalidated per NEXT_RENDER', () => {
    const layout = handler.generateSiteLayoutContent();
    expect(transpile(layout).diagnostics ?? []).toEqual([]);
    expect(layout).toContain(
      `export const revalidate = ${NEXT_RENDER.revalidateSeconds};`
    );
    expect(NEXT_RENDER.revalidateSeconds).toBe(3600);
    expect(layout).toContain('<ClientLayout serverCookies="" acceptLanguage={null}>');
    // No page-wide boundary: React would outline the page and reveal it after the first paint.
    expect(layout).not.toContain('Suspense');
    expect(layout).toContain('{children}');
    expect(layout).not.toContain('next/headers');
    expect(layout).not.toContain('export const dynamic');
  });

  it('writes appConfig.revalidate into the cached tree, false = until the next deploy', () => {
    const yearly = new NextRouteHandler({ ssr: true, revalidate: 31536000 }).generateSiteLayoutContent();
    expect(yearly).toContain('export const revalidate = 31536000;');
    expect(yearly).toContain('re-rendered at most every 31536000s');
    const deploy = new NextRouteHandler({ ssr: true, revalidate: false }).generateSiteLayoutContent();
    expect(transpile(deploy).diagnostics ?? []).toEqual([]);
    expect(deploy).toContain('export const revalidate = false;');
    expect(deploy).toContain('kept until the next deploy');
    for (const invalid of [0, -1, 1.5, '3600', true]) {
      expect(() => new NextRouteHandler({ revalidate: invalid }).generateSiteLayoutContent()).toThrow(
        'appConfig.revalidate must be'
      );
    }
  });

  it('renders the per-request tree with the request cookies', () => {
    const layout = handler.generateSessionLayoutContent();
    expect(transpile(layout).diagnostics ?? []).toEqual([]);
    expect(layout).toContain("import { headers } from 'next/headers';");
    expect(layout).toContain("serverCookies={requestHeaders.get('cookie') ?? ''}");
    expect(layout).not.toContain('revalidate');
  });

  it('re-exports the cached page in the per-request tree', () => {
    const multi = new NextRouteHandler({ ssr: true });
    multi.useLanguages({ languages: ['fr', 'en'], defaultLanguage: 'fr' });
    const written: Array<{ path: string; content: string }> = [];
    Object.assign(multi, {
      writeGeneratedFile: (path: string, content: string) =>
        written.push({ path, content }),
    });
    multi.generateSessionPage({ path: '/produits/:slug' });
    multi.generateSessionPage({ path: '/' });
    multi.generateSessionPage({
      path: '/blog/:slug',
      metaExport: { namespace: 'blog' },
    });
    expect(written.map((w) => w.path)).toEqual([
      'src/app/[lang]/dndev-session/produits/[slug]/page.next.tsx',
      'src/app/[lang]/dndev-session/page.next.tsx',
      'src/app/[lang]/dndev-session/blog/[slug]/page.next.tsx',
    ]);
    expect(written[0]!.content).toContain(
      "export { default } from '../../../../[lang]/(site)/produits/[slug]/page.next';"
    );
    expect(written[1]!.content).toContain(
      "export { default } from '../../[lang]/(site)/page.next';"
    );
    expect(written[2]!.content).toContain(
      "export { default, generateMetadata } from '../../../../[lang]/(site)/blog/[slug]/page.next';"
    );
  });

  it('generates auth pages only in the per-request tree, public pages in both', async () => {
    const generate = async (rendersSessionTree: boolean) => {
      const app = new NextRouteHandler({ ssr: true });
      const written: string[] = [];
      Object.assign(app, {
        rendersSessionTree,
        pathResolver: { resolveAppPath: (p: string) => p, pathExists: () => false },
        cleanGeneratedPageFiles: async () => {},
        generateRootLayout: () => {},
        generateNotFoundPages: () => {},
        generateTreeLayout: async () => {},
        isClientComponent: () => false,
        writeGeneratedFile: (path: string, content: string) =>
          written.push(`${path}\n${content}`),
      });
      await app.generateAppPageFiles({
        routes: [
          { path: '/catalogue', file: 'src/pages/CataloguePage.tsx' },
          { path: '/commandes/:id', file: 'src/pages/OrderPage.tsx', auth: { required: true } },
        ],
      });
      return written;
    };
    const session = await generate(true);
    expect(session.map((w) => w.split('\n')[0])).toEqual([
      'src/app/(site)/catalogue/page.next.tsx',
      'src/app/dndev-session/catalogue/page.next.tsx',
      'src/app/dndev-session/commandes/[id]/page.next.tsx',
    ]);
    // Per request: renders the page itself (no cached copy to re-export), no static params
    const order = session[2]!;
    expect(order).toContain("import OrderPage from '../../../../pages/OrderPage';");
    expect(order).toContain('<AuthGuard');
    expect(order).not.toContain('generateStaticParams');
    // No per-request tree (session the server cannot read): the cached tree only
    expect((await generate(false)).map((w) => w.split('\n')[0])).toEqual([
      'src/app/(site)/catalogue/page.next.tsx',
      'src/app/(site)/commandes/[id]/page.next.tsx',
    ]);
  });

  // Decision 2026-12-14-agent-access (D1): every page points AI agents to llms.txt
  it('puts the AI agents hint in the root layout only with useAgentHint(true)', () => {
    const single = new NextRouteHandler({ ssr: true });
    single.useLanguages({ languages: ['fr'], defaultLanguage: 'fr' });
    expect(single.generateRootLayoutContent()).not.toContain('<link ');
    single.useAgentHint(true);
    const layout = single.generateRootLayoutContent();
    expect(transpile(layout).diagnostics ?? []).toEqual([]);
    expect(layout).toMatch(
      /<FontHead fonts=\{FONTS\} lang=\{lang\} \/>\s*<link rel="service-doc" type="text\/plain" href="\/llms\.txt" title="[^"]*\/mcp[^"]*" \/>\s*\{children\}/
    );
    const multi = new NextRouteHandler({ ssr: true });
    multi.useLanguages({ languages: ['fr', 'en'], defaultLanguage: 'fr' });
    multi.useAgentHint(true);
    expect(multi.generateRootLayoutContent()).toContain('<link rel="service-doc"');
  });

  it('generates the root layout in the default language with one language', () => {
    const single = new NextRouteHandler({ ssr: true });
    single.useLanguages({ languages: ['fr'], defaultLanguage: 'fr' });
    const layout = single.generateRootLayoutContent();
    expect(transpile(layout).diagnostics ?? []).toEqual([]);
    expect(layout).toContain('const lang = "fr";');
    expect(layout).toMatch(
      /<AppDocument lang=\{lang\}>\s*<FontHead fonts=\{FONTS\} lang=\{lang\} \/>\s*\{children\}/
    );
    expect(layout).toContain("import { FONTS } from './fonts.generated';");
    expect(layout).toContain("export { metadata } from './AppDocument';");
    expect(layout).not.toContain('[lang]');
    const written: string[] = [];
    single.useFonts(FONT_PLAN);
    Object.assign(single, {
      writeGeneratedFile: (path: string) => written.push(path),
    });
    single.generateRootLayout();
    single.generateNotFoundPages();
    expect(written).toEqual([
      'src/app/fonts.generated.ts',
      'src/app/layout.next.tsx',
      'src/app/not-found.next.tsx',
      'src/app/global-not-found.next.tsx',
    ]);
    const global = single.generateGlobalNotFoundContent();
    expect(transpile(global).diagnostics ?? []).toEqual([]);
    expect(global).toContain('const lang = "fr";');
    expect(global).toContain("import { FONTS } from './fonts.generated';");
    expect(global).toMatch(/<AppDocument lang=\{lang\}>\s*<FontHead fonts=\{FONTS\} lang=\{lang\} \/>\s*<NotFoundDocument>/);
    for (const code of [global, single.generateNotFoundContent()]) {
      expect(code).toContain('<NotFoundPage showRequestedPath={false} />');
      expect(code).toContain('<Suspense fallback={null}>');
      expect(code).toContain('<ClientLayout serverCookies="" acceptLanguage={null}>');
      expect(code).toMatch(/<NotFoundDocument>\s*<ClientLayout /);
    }
    expect(global).not.toContain('next/headers');
    expect(single.generateSiteLayoutContent()).toContain(
      "import { ClientLayout } from '../ClientLayout';"
    );
    expect(single.generateNotFoundContent()).toContain(
      "import { ClientLayout } from './ClientLayout';"
    );
  });

  it('fails the build on an app-owned root layout / 404, a missing AppDocument, or one reading the request', async () => {
    const MARKER = '// Generated by @donotdev/config - DO NOT EDIT\n';
    const withFiles = (files: Record<string, string>) =>
      Object.assign(new NextRouteHandler({}), {
        pathResolver: {
          resolveAppPath: (p: string) => p,
          pathExists: (p: string) => p in files,
          read: async (p: string) => files[p],
        },
      });
    const shell = `export const metadata = {};
export function AppDocument({ lang, children }) {
  return <html lang={lang}><body>{children}</body></html>;
}`;

    await expect(
      withFiles({
        'src/app/layout.next.tsx': 'export default function RootLayout() {}',
        'src/app/not-found.next.tsx': 'export default function NotFound() {}',
        'src/app/AppDocument.tsx': shell,
      }).assertAppDocument()
    ).rejects.toThrow(
      /src\/app\/layout\.next\.tsx, src\/app\/not-found\.next\.tsx: the framework generates the root layout and the 404 pages.*Move the HTML shell into src\/app\/AppDocument\.tsx/
    );
    await expect(withFiles({}).assertAppDocument()).rejects.toThrow(
      /src\/app\/AppDocument\.tsx is missing: .*AppDocument\(\{ lang, children \}\)/
    );
    await expect(
      withFiles({
        'src/app/AppDocument.tsx': `import { headers } from 'next/headers';
export const dynamic = 'force-dynamic';
export function AppDocument({ lang, children }) {
  return <html lang={lang}><body><ClientLayout serverCookies="">{children}</ClientLayout></body></html>;
}`,
      }).assertAppDocument()
    ).rejects.toThrow(
      /renders <ClientLayout>, imports next\/headers, exports `dynamic`\. It must be the HTML shell/
    );
    await expect(
      withFiles({
        'src/app/layout.next.tsx': `${MARKER}export default function RootLayout() {}`,
        'src/app/[lang]/not-found.next.tsx': `${MARKER}export default function NotFound() {}`,
        'src/app/AppDocument.tsx': `// Providers: ClientLayout, rendered by the generated layouts\n${shell}`,
      }).assertAppDocument()
    ).resolves.toBeUndefined();
  });
});

/**
 * PageMeta `signedInRedirect`: a signed-in visitor of the page is redirected by the
 * proxy (no flash of the page), unless a return-to is pending or the session is unknown.
 */
describe('RouteHandler proxy.ts signedInRedirect', () => {
  const run = (content: string, session: unknown) =>
    loadProxy(content, session);
  const request = withCookie;
  const home = { path: '/', meta: { signedInRedirect: '/catalogue' } };
  const signedIn = { user: { role: 'user' } };

  describe('one language, no protected routes', () => {
    const content = new NextRouteHandler({}).generateMiddlewareContent(
      [],
      [home, { path: '/catalogue' }],
      [home]
    );

    it('parses, reads the Supabase cookie and needs no core import', () => {
      expect(transpile(content).diagnostics ?? []).toEqual([]);
      expect(content).toContain("from '@donotdev/supabase/server'");
      expect(content).not.toContain('@donotdev/core/server');
      expect(content).not.toContain('authRedirect');
    });

    it('redirects a signed-in visitor of the page to its target', async () => {
      expect(await run(content, signedIn).proxy(request('/'))).toEqual({
        type: 'redirect',
        url: '/catalogue',
      });
    });

    it('lets the page render when signed out, unknown, or a returnTo is pending', async () => {
      expect(await run(content, { user: null }).proxy(request('/'))).toEqual({
        type: 'next',
      });
      expect(await run(content, null).proxy(request('/'))).toEqual({
        type: 'rewrite',
        url: '/dndev-session',
      });
      expect(
        await run(content, signedIn).proxy(request('/?returnTo=%2Fcompte'))
      ).toEqual({ type: 'rewrite', url: '/dndev-session?returnTo=%2Fcompte' });
      expect(await run(content, signedIn).proxy(request('/catalogue'))).toEqual(
        { type: 'rewrite', url: '/dndev-session/catalogue' }
      );
      expect(await run(content, signedIn).proxy(makeRequest('/'))).toEqual({
        type: 'next',
      });
    });

    it('runs on every page request', () => {
      expect(run(content, null).config.matcher).toEqual([
        '/((?!api|_next|.*\\..*).*)',
      ]);
    });
  });

  it('chains after the auth redirect', async () => {
    const handler = new NextRouteHandler({ auth: { authRoute: '/' } });
    const compte = { path: '/compte', auth: { required: true } };
    const content = handler.generateMiddlewareContent(
      [compte],
      [home, compte],
      [home]
    );
    expect(transpile(content).diagnostics ?? []).toEqual([]);
    const { proxy, config } = run(content, signedIn);
    expect(config.matcher).toHaveLength(1);
    expect(await proxy(request('/'))).toEqual({
      type: 'redirect',
      url: '/catalogue',
    });
    expect(await proxy(request('/compte'))).toEqual({
      type: 'rewrite',
      url: '/dndev-session/compte',
    });
  });

  it('localizes the target with 2+ languages', async () => {
    const handler = new NextRouteHandler({});
    handler.useLanguages({ languages: ['fr', 'en'], defaultLanguage: 'fr' });
    const content = handler.generateMiddlewareContent(
      [],
      [home, { path: '/catalogue' }],
      [home]
    );
    expect(transpile(content).diagnostics ?? []).toEqual([]);
    const { proxy } = run(content, signedIn);
    expect(await proxy(request('/en'))).toEqual({
      type: 'redirect',
      url: '/en/catalogue',
    });
    expect(await proxy(request('/'))).toEqual({
      type: 'redirect',
      url: '/catalogue',
    });
  });
});

describe('RouteHandler generateMiddleware with signedInRedirect only', () => {
  const written: Array<{ path: string; content: string }> = [];
  const handler = new NextRouteHandler({ proxyPath: 'src/proxy.next.ts' });
  Object.assign(handler, {
    removeLegacyMiddleware: () => {},
    usesCookieSession: () => true,
    pathResolver: {
      resolveAppPath: (p: string) => `/app/${p}`,
      pathExists: () => false,
      remove: async () => {},
    },
    writeGeneratedFile: (path: string, content: string) =>
      written.push({ path, content }),
  });

  it('generates the proxy with one language and no protected routes', async () => {
    written.length = 0;
    await handler.generateMiddleware({
      routes: [
        { path: '/', auth: false, meta: { signedInRedirect: '/catalogue' } },
        { path: '/catalogue', auth: false, meta: {} },
      ],
    });
    expect(written).toHaveLength(1);
    expect(written[0]!.content).toContain(
      '{ pattern: new RegExp("^/$"), to: "/catalogue" },'
    );
  });

  it('generates a refresh-only proxy for a cookie session with no redirects at all', async () => {
    written.length = 0;
    await handler.generateMiddleware({
      routes: [{ path: '/catalogue', auth: false, meta: {} }],
    });
    expect(written).toHaveLength(1);
    expect(written[0]!.content).toContain('refreshSupabaseSession(request');
    expect(handler.rendersSessionTree).toBe(true);
  });

  it('generates no proxy with one language and no cookie session', async () => {
    written.length = 0;
    Object.assign(handler, { usesCookieSession: () => false });
    await handler.generateMiddleware({
      routes: [{ path: '/compte', auth: { required: true }, meta: {} }],
    });
    expect(written).toHaveLength(0);
    expect(handler.rendersSessionTree).toBe(false);
    Object.assign(handler, { usesCookieSession: () => true });
  });
});

describe('RouteHandler generated page signedInRedirect', () => {
  const handler = new NextRouteHandler({});
  const page = (auth: unknown) =>
    handler.generatePageFileContent({
      path: '/',
      filePath: '/app/src/pages/HomePage.tsx',
      relativePath: 'src/pages/HomePage.tsx',
      auth,
      meta: { signedInRedirect: '/catalogue' },
    });

  it('wraps the page in SignedInRedirect, inside AuthGuard when both apply', () => {
    const plain = page(false);
    expect(plain).toContain("import { SignedInRedirect } from '@donotdev/ui';");
    expect(plain).toContain('<SignedInRedirect to={"/catalogue"}>');
    expect(transpile(plain).diagnostics ?? []).toEqual([]);
    const both = page({ required: true });
    expect(both).toContain(
      "import { AuthGuard, SignedInRedirect } from '@donotdev/ui';"
    );
    expect(both).toMatch(/<AuthGuard [^>]*><SignedInRedirect /);
  });
});

describe('RouteHandler entity pages: server identity (generateMetadata, JSON-LD, 404)', () => {
  /** Handler of a Supabase app with an `entities` package, in `languages` (first = default). */
  const app = (languages: string[] = ['fr'], options: Record<string, unknown> = {}) => {
    const handler = Object.assign(
      new NextRouteHandler({ ssr: true, siteName: 'Shop', ...options }),
      {
        appDependsOn: (name: string) => ['@donotdev/supabase', 'entities'].includes(name),
        isClientComponent: () => true,
      }
    );
    handler.useLanguages({ languages, defaultLanguage: languages[0]! });
    return handler;
  };
  const productRoute = (route: Record<string, unknown> = {}) => ({
    filePath: '/app/src/pages/products/ProductPage.tsx',
    relativePath: 'src/pages/products/ProductPage.tsx',
    file: 'src/pages/products/ProductPage.tsx',
    path: '/produits/:slug',
    auth: false,
    meta: { namespace: 'product', entity: 'products', seo: { type: 'product' } },
    ...route,
  });

  it('reads the record once per request, sets generateMetadata, renders JSON-LD, 404s without a record', () => {
    const code = app().generatePageFileContent(productRoute(), 'site', [productRoute()]);
    expect(transpile(code).diagnostics ?? []).toEqual([]);
    expect(code).toContain("import { notFound } from 'next/navigation';");
    expect(code).toContain("import { cache } from 'react';");
    expect(code).toContain("import { useTranslation } from '@donotdev/core/rsc';");
    expect(code).toContain("import * as entities from 'entities';");
    // The server graph loads every translation (one language: app/(site)/produits/[slug])
    expect(code).toContain("import '../../../../config/dndev-config-i18n-server.js';");
    // Same public reader and read rules as generateStaticParams, imported once
    expect(code).toContain('const pageSeo = cache(async (language: string, value: string) => {');
    expect(code).toContain('readEntityPageRecord(ROUTE, value, CRUD, READ_RULES, READ_SCHEMAS)');
    expect(code.match(/import \{[^}]*readFilterOf/g)).toHaveLength(1);
    expect(code.match(/const READ_RULES = /g)).toHaveLength(1);
    // One `entities` import (read schemas and the identity), one READ_SCHEMAS
    expect(code.match(/from 'entities'/g)).toHaveLength(1);
    expect(code.match(/const READ_SCHEMAS = /g)).toHaveLength(1);
    expect(code).toContain('const ROUTE = {"path":"/produits/:slug","collection":"products"};');
    expect(code).toContain('type Params = Promise<{ slug: string }>;');
    expect(code).toContain('const seo = await pageSeo("fr", slug);\n  if (!seo) notFound();');
    expect(code).toContain(
      'export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {'
    );
    expect(code).toContain('siteName: "Shop",');
    expect(code).toContain('type: "product",');
    expect(code).toContain('translate: (namespaces) => useTranslation(namespaces, { language }).t,');
    expect(code).toContain('dangerouslySetInnerHTML={{ __html: jsonLdScript(seo.jsonLd) }}');
    expect(code).toContain('{seo.ogType && <meta property="og:type" content={seo.ogType} />}');
    expect(code).toContain(
      'export default async function ProductPageRoute(props: { params: Params }) {\n  const seo = await requireSeo(props.params);'
    );
    expect(code).toContain('      <ProductPageClient />\n');
    // The page is the fragment's first element: the layout's `main > :first-child` rule
    // (flex: 1 0 auto) must hit the page, not a JSON-LD script (page shrank under the footer)
    expect(code).toContain('    <>\n      <ProductPageClient />\n');
    expect(code.indexOf('<ProductPageClient />')).toBeLessThan(code.indexOf('application/ld+json'));
    // No build tooling in the server bundle, no URL in the source
    expect(code).not.toContain('getMetadataForPath');
    expect(code).toContain('appBaseUrl(process.env.NEXT_PUBLIC_APP_URL)');
    const firstStatement = code.search(/^(const|export|if|type|async) /m);
    expect(code.lastIndexOf('\nimport ')).toBeLessThan(firstStatement);
  });

  it("reads the URL's language with 2+ languages", () => {
    const code = app(['fr', 'en']).generatePageFileContent(productRoute(), 'site', [productRoute()]);
    expect(transpile(code).diagnostics ?? []).toEqual([]);
    expect(code).toContain('type Params = Promise<{ lang: string; slug: string }>;');
    expect(code).toContain('const { lang, slug } = await params;\n  const seo = await pageSeo(lang, slug);');
    expect(code).toContain(
      'const LANGUAGE_ROUTING: LanguageRouting = {"languages":["fr","en"],"defaultLanguage":"fr"};'
    );
    expect(code).toContain("import '../../../../../config/dndev-config-i18n-server.js';");
  });

  it("takes og:type from the PageMeta seo.type (default website), the app's trailingSlash", () => {
    const route = productRoute({ meta: { namespace: 'product', entity: 'products' } });
    const code = app(['fr'], { trailingSlash: true }).generatePageFileContent(route, 'site', [route]);
    expect(code).toContain('type: "website",');
    expect(code).toContain('const TRAILING_SLASH = true;');
  });

  it('wraps a server page module, guards included, and keeps its props', () => {
    const handler = Object.assign(app(), { isClientComponent: () => false });
    const route = productRoute({
      meta: { namespace: 'product', entity: 'products', signedInRedirect: '/compte' },
    });
    const code = handler.generatePageFileContent(route, 'site', [route]);
    expect(transpile(code).diagnostics ?? []).toEqual([]);
    expect(code).toContain("import ProductPage from '../../../../pages/products/ProductPage';");
    expect(code).toContain('<SignedInRedirect to={"/compte"}><ProductPage {...props} /></SignedInRedirect>');
  });

  // REGRESSION (BUGS #35): the BreadcrumbList named the URL prefix /produits (a 404)
  it("embeds the BreadcrumbList routes: the page's ancestors (PageMeta parent), then its route", () => {
    const page = productRoute({
      meta: { namespace: 'product', entity: 'products', parent: '/catalogue', icon: 'Box' },
    });
    const routes = [
      { path: '/', meta: { namespace: 'home' } },
      { path: '/catalogue', meta: { namespace: 'catalogue', seo: { title: 'Catalogue' } } },
      page,
    ];
    const code = app(['fr'], { defaultNamespace: 'accueil' }).generatePageFileContent(page, 'site', routes);
    expect(transpile(code).diagnostics ?? []).toEqual([]);
    expect(code).toContain(
      'const BREADCRUMB_ROUTES: BreadcrumbRoute[] = [{"path":"/catalogue","meta":{"namespace":"catalogue","seo":{"title":"Catalogue"}}},' +
        '{"path":"/produits/:slug","meta":{"namespace":"product","parent":"/catalogue"}}];'
    );
    expect(code).toContain('    routes: BREADCRUMB_ROUTES,\n    defaultNamespace: "accueil",\n');
    expect(code).toContain(
      "import type { BreadcrumbRoute, LanguageRouting } from '@donotdev/core/server';"
    );
    // Without the discovered routes the list cannot be built: fail loud
    expect(() => app().generatePageFileContent(page)).toThrow(/needs the discovered routes/);
  });

  it('re-exports the generated metadata in the per-request tree', () => {
    const handler = app();
    const written: Array<{ path: string; content: string }> = [];
    Object.assign(handler, {
      writeGeneratedFile: (path: string, content: string) => written.push({ path, content }),
    });
    handler.generateSessionPage(productRoute());
    expect(written[0]!.content).toContain(
      "export { default, generateMetadata } from '../../../(site)/produits/[slug]/page.next';"
    );
  });

  it('leaves non-entity dynamic pages and static pages to AutoMetaTags', () => {
    const handler = app();
    for (const route of [
      productRoute({ meta: { namespace: 'search' }, path: '/recherche/:q' }),
      productRoute({ meta: { namespace: 'product', entity: 'products', seo: { noindex: true } } }),
      productRoute({ path: '/docs/*' }),
      productRoute({ path: '/catalogue', meta: { namespace: 'catalogue' } }),
    ]) {
      const code = handler.generatePageFileContent(route);
      expect(transpile(code).diagnostics ?? []).toEqual([]);
      expect(code).not.toContain('generateMetadata');
      expect(code).not.toContain('notFound');
      expect(code).not.toContain('ld+json');
      expect(handler.serverMetadataSource(route)).toBeNull();
    }
  });

  it("re-exports a server page module's own generateMetadata, which wins over the entity one", () => {
    const handler = Object.assign(app(), { isClientComponent: () => false });
    const route = productRoute({ exportsGenerateMetadata: true });
    const code = handler.generatePageFileContent(route);
    expect(transpile(code).diagnostics ?? []).toEqual([]);
    expect(handler.serverMetadataSource(route)).toBe('page');
    expect(code).toContain(
      "export { generateMetadata } from '../../../../pages/products/ProductPage';"
    );
    expect(code).not.toContain('readEntityPageRecord');
    expect(code).not.toContain('notFound');
    // Still prerendered with the public reader
    expect(code).toContain('listStaticParams(');
    // Non-entity dynamic page too
    const search = handler.generatePageFileContent(
      productRoute({ path: '/recherche/:q', meta: {}, exportsGenerateMetadata: true })
    );
    expect(search).toContain("export { generateMetadata } from '../../../../pages/products/ProductPage';");
  });

  it('fails the build on metadata the generated pages cannot serve', () => {
    const client = app();
    expect(() => client.assertServerMetadata([productRoute({ exportsGenerateMetadata: true })])).toThrow(
      /src\/pages\/products\/ProductPage\.tsx exports `generateMetadata` but is a client module \('use client'\)/
    );
    const server = Object.assign(app(), { isClientComponent: () => false });
    expect(() =>
      server.assertServerMetadata([
        productRoute({ path: '/blog/:slug', metaExport: { namespace: 'blog' }, exportsGenerateMetadata: true }),
      ])
    ).toThrow(/blog post pages get theirs generated/);
    expect(() => server.assertServerMetadata([productRoute({ exportsGenerateMetadata: true })])).not.toThrow();

    const noEntities = Object.assign(app(), { appDependsOn: (name: string) => name === '@donotdev/supabase' });
    expect(() => noEntities.assertServerMetadata([productRoute()])).toThrow(
      /\/produits\/:slug is an entity page \("products" records\).*`entities` package/
    );
    const noReader = Object.assign(app(), { appDependsOn: (name: string) => name === 'entities' });
    expect(() => noReader.assertServerMetadata([productRoute()])).toThrow(/no server reader/);
    expect(() => app(['fr'], { siteName: null }).assertServerMetadata([productRoute()])).toThrow(
      /Set appConfig\.app\.name/
    );
    expect(() => app().assertServerMetadata([productRoute()])).not.toThrow();
  });
});

/**
 * Server frame (P3 layout split, D8): with src/app/AppFrame.tsx the generated layouts set
 * the request language and pass the app's `frame` (server-rendered header / footer) to
 * ClientLayout; without it every file is unchanged.
 */
describe('RouteHandler server frame (src/app/AppFrame.tsx)', () => {
  const CONTENTS = [
    'generateSiteLayoutContent',
    'generateSessionLayoutContent',
    'generateRootLayoutContent',
    'generateNotFoundContent',
    'generateGlobalNotFoundContent',
  ] as const;
  const handlerFor = (languages: string[], appFrame: boolean) => {
    const handler = new NextRouteHandler({ ssr: true });
    handler.useLanguages({ languages, defaultLanguage: 'fr' });
    handler.appFrame = appFrame;
    return handler;
  };

  it('without AppFrame: no frame, no request language; the root files still load every translation', () => {
    for (const languages of [['fr'], ['fr', 'en']]) {
      const handler = handlerFor(languages, false);
      for (const content of CONTENTS) {
        const code = handler[content]();
        expect(code).not.toMatch(/\bframe\b|AppFrame/);
        expect(code).not.toContain('setRequestLanguage');
        // The server render of the app's client components reads the server i18n config:
        // the root layout and the global 404 (no root layout above it) import it
        const root = content === 'generateRootLayoutContent' || content === 'generateGlobalNotFoundContent';
        if (root) expect(code).toContain('/config/dndev-config-i18n-server.js\';');
        else expect(code).not.toContain('dndev-config-i18n');
        // Never the browser config (ClientLayout's): its lazy namespaces are chunks
        expect(code).not.toContain('dndev-config-i18n.js');
      }
    }
  });

  it('2+ languages: both trees render the frame in the URL language, the 404s too', () => {
    const handler = handlerFor(['fr', 'en'], true);
    for (const content of CONTENTS) {
      expect(transpile(handler[content]()).diagnostics ?? []).toEqual([]);
    }
    const site = handler.generateSiteLayoutContent();
    const session = handler.generateSessionLayoutContent();
    for (const layout of [site, session]) {
      expect(layout).toContain("import { setRequestLanguage } from '@donotdev/core/rsc';");
      expect(layout).toContain("import '../../../config/dndev-config-i18n-server.js';");
      expect(layout).toContain("import { frame } from '../../AppFrame';");
      expect(layout).toContain('params: Promise<{ lang: string }>;');
      // The language is set before the frame renders (in the returned tree)
      expect(layout).toMatch(/setRequestLanguage\(\(await params\)\.lang\);[\s\S]*return \(/);
      expect(layout).not.toContain('Suspense');
    }
    expect(site).toContain('<ClientLayout serverCookies="" acceptLanguage={null} frame={frame}>');
    expect(site).toContain('export const revalidate = 3600;');
    expect(site).not.toContain('next/headers');
    // Same frame per request: no request data reaches it
    expect(session).toMatch(
      /acceptLanguage=\{requestHeaders\.get\('accept-language'\)\}\n\s+frame=\{frame\}\n\s+>/
    );

    // The root layout sets the language of its [lang]/not-found page (no params there)
    const root = handler.generateRootLayoutContent();
    expect(root).toContain("import '../../config/dndev-config-i18n-server.js';");
    expect(root).toMatch(/if \(!LANGUAGES\.includes\(lang\)\) notFound\(\);\n\s+setRequestLanguage\(lang\);/);
    expect(root).not.toContain('AppFrame');
    const notFound = handler.generateNotFoundContent();
    expect(notFound).toContain("import { frame } from '../AppFrame';");
    expect(notFound).toContain('<ClientLayout serverCookies="" acceptLanguage={null} frame={frame}>');
    expect(notFound).not.toContain('setRequestLanguage');
    // The global 404 has no root layout above it: it sets the proxy's language itself
    const global = handler.generateGlobalNotFoundContent();
    expect(global).toContain("import '../config/dndev-config-i18n-server.js';");
    expect(global).toContain("import { frame } from './AppFrame';");
    expect(global).toMatch(/requested : "fr";\n\s+setRequestLanguage\(lang\);/);
    expect(global).toContain('<ClientLayout serverCookies="" acceptLanguage={null} frame={frame}>');
  });

  it("one language: the app's language, imports from the app root", () => {
    const handler = handlerFor(['fr'], true);
    for (const content of CONTENTS) {
      expect(transpile(handler[content]()).diagnostics ?? []).toEqual([]);
    }
    const site = handler.generateSiteLayoutContent();
    expect(site).toContain("import '../../config/dndev-config-i18n-server.js';");
    expect(site).toContain("import { frame } from '../AppFrame';");
    expect(site).toContain('export default function SiteLayout({ children }: { children: ReactNode }) {\n  setRequestLanguage("fr");');
    expect(handler.generateSessionLayoutContent()).toContain(
      'export default async function SessionLayout({ children }: { children: ReactNode }) {\n  setRequestLanguage("fr");'
    );
    expect(handler.generateRootLayoutContent()).toContain("import '../config/dndev-config-i18n-server.js';");
    expect(handler.generateRootLayoutContent()).toMatch(/RootLayout\([^)]*\) \{\n\s+setRequestLanguage\(lang\);/);
    expect(handler.generateNotFoundContent()).toContain("import { frame } from './AppFrame';");
    expect(handler.generateGlobalNotFoundContent()).toMatch(
      /GlobalNotFound\(\) \{\n\s+setRequestLanguage\(lang\);/
    );
  });

  describe('detectAppFrame', () => {
    const FRAME = `// src/app/AppFrame.tsx: server components, no 'use client' here
import type { LayoutFrame } from '@donotdev/core';
export const frame: LayoutFrame = { header: <Header />, footer: <Footer /> };`;
    const CLIENT_LAYOUT_V2 = `'use client';
export function ClientLayout({ children, serverCookies, acceptLanguage, frame }) {
  return <NextJsAppProviders serverCookies={serverCookies} acceptLanguage={acceptLanguage} frame={frame}>{children}</NextJsAppProviders>;
}`;
    const detect = async (files: Record<string, string>) => {
      const handler = Object.assign(new NextRouteHandler({}), {
        pathResolver: {
          resolveAppPath: (p: string) => p,
          pathExists: (p: string) => p in files,
          read: async (p: string) => files[p],
        },
      });
      await handler.detectAppFrame();
      return handler.appFrame;
    };

    it('finds the frame of a ClientLayout v2 app, none without AppFrame.tsx', async () => {
      await expect(detect({})).resolves.toBe(false);
      await expect(
        detect({ 'src/app/AppFrame.tsx': FRAME, 'src/app/ClientLayout.tsx': CLIENT_LAYOUT_V2 })
      ).resolves.toBe(true);
    });

    it("fails the build on a 'use client' frame, a missing export or a ClientLayout that drops it", async () => {
      await expect(
        detect({
          'src/app/AppFrame.tsx': `/* frame */\n'use client';\n${FRAME}`,
          'src/app/ClientLayout.tsx': CLIENT_LAYOUT_V2,
        })
      ).rejects.toThrow(/src\/app\/AppFrame\.tsx starts with 'use client': the frame renders on the server/);
      await expect(
        detect({
          'src/app/AppFrame.tsx': 'export const header = null;',
          'src/app/ClientLayout.tsx': CLIENT_LAYOUT_V2,
        })
      ).rejects.toThrow(/src\/app\/AppFrame\.tsx exports no `frame`/);
      await expect(
        detect({
          'src/app/AppFrame.tsx': FRAME,
          'src/app/ClientLayout.tsx': `'use client';\nexport function ClientLayout({ children }) { return children; }`,
        })
      ).rejects.toThrow(/src\/app\/ClientLayout\.tsx does not forward `frame` \(ClientLayout v2\)/);
    });
  });
});
