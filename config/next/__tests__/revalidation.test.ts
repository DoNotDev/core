// @vitest-environment node
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { decodePathParams } from 'next/dist/server/lib/router-utils/decode-path-params.js';

import { readDatabaseWebhook } from '../../../../providers/supabase/src/server/databaseWebhook';
import { languageUrl } from '../../../utils/src/common/languagePath';
import { GENERATED_PATHS } from '../../constants.js';
import { NextRouteHandler } from '../handlers/RouteHandler.js';
import {
  handleRevalidationWebhook,
  indexNowKey,
  indexNowUrls,
  isIndexNowKeyFile,
  revalidationPaths,
  INDEXNOW_ENDPOINT,
  REVALIDATE_ROUTE_PATH,
} from '../revalidation.js';

const ROUTES = [
  { path: '/' },
  { path: '/catalogue' },
  { path: '/produits/:slug', collection: 'products' },
  { path: '/marques/:slug', collection: 'brands' },
];
const FR_EN = { languages: ['fr', 'en'], defaultLanguage: 'fr' };
const FR = { languages: ['fr'], defaultLanguage: 'fr' };

describe('revalidationPaths', () => {
  it('2+ languages: the record page, static pages and feeds, internal /<lang>/ paths', () => {
    const paths = revalidationPaths(
      ROUTES,
      { schema: 'public', table: 'products', record: { slug: 'creme' }, oldRecord: { slug: 'creme' } },
      FR_EN
    );
    expect(paths).toEqual([
      '/en',
      '/en/catalogue',
      '/en/produits/creme',
      '/fr',
      '/fr/catalogue',
      '/fr/produits/creme',
      '/llms.txt',
      '/sitemap.xml',
    ]);
  });

  it('one language: unprefixed paths', () => {
    expect(
      revalidationPaths(ROUTES, { schema: 'public', table: 'brands', record: { slug: 'b' }, oldRecord: null }, FR)
    ).toEqual(['/', '/catalogue', '/llms.txt', '/marques/b', '/sitemap.xml']);
  });

  it('renamed slug and delete: the old URL too', () => {
    expect(
      revalidationPaths(
        ROUTES,
        { schema: 'public', table: 'products', record: { slug: 'new' }, oldRecord: { slug: 'old' } },
        FR
      )
    ).toEqual(expect.arrayContaining(['/produits/new', '/produits/old']));
    expect(
      revalidationPaths(ROUTES, { schema: 'public', table: 'products', record: null, oldRecord: { slug: 'gone' } }, FR)
    ).toContain('/produits/gone');
  });

  it("writes param values in Next's cache-tag form (the pathname Next tags a render with)", () => {
    // Next: param encodeURIComponent'd into the path (interpolateDynamicPath), then
    // decodePathParams for the cache key / implicit tag (route-module.js)
    const nextTag = (value: string) =>
      decodePathParams(`/produits/${encodeURIComponent(value)}`) as string;
    for (const value of ['a&b', 'x+y', 'p,q;r=s@t$', 'new name', 'crème', 'a/b', 'what?#', 'back\\slash', '50%', 'lit%2fral']) {
      const paths = revalidationPaths(
        [{ path: '/produits/:slug', collection: 'products' }],
        { schema: 'public', table: 'products', record: { slug: value }, oldRecord: null },
        FR
      );
      expect(paths.filter((path) => path.startsWith('/produits/'))).toEqual([nextTag(value)]);
    }
  });

  it('a table no entity route uses: static pages only, no feed', () => {
    expect(
      revalidationPaths(ROUTES, { schema: 'public', table: 'campaigns', record: { id: 'c1' }, oldRecord: null }, FR)
    ).toEqual(['/', '/catalogue']);
  });

  it('skips entity routes with several params (not revalidated per record)', () => {
    expect(
      revalidationPaths(
        [{ path: '/a/:x/:y', collection: 'products' }],
        { schema: 'public', table: 'products', record: { x: 1, y: 2 }, oldRecord: null },
        FR
      )
    ).toEqual([]);
  });
});

describe('handleRevalidationWebhook', () => {
  const body = {
    type: 'UPDATE',
    table: 'products',
    schema: 'public',
    record: { id: 'p1', slug: 'creme', updated_at: '2026-11-19 10:00:00' },
    old_record: { id: 'p1', slug: 'creme', updated_at: '2026-11-18 10:00:00' },
  };
  const SECRET = 's3cret-s3cret-s3cret-s3cret-s3cret';
  const call = (init: { authorization?: string; body?: unknown; secret?: string }) => {
    const secret = 'secret' in init ? init.secret : SECRET;
    const revalidatePath = vi.fn();
    const request = new Request(`https://shop.example${REVALIDATE_ROUTE_PATH}`, {
      method: 'POST',
      headers: init.authorization ? { authorization: init.authorization } : {},
      body: JSON.stringify(init.body ?? body),
    });
    return {
      revalidatePath,
      response: handleRevalidationWebhook(request, {
        secret,
        routes: ROUTES,
        routing: FR_EN,
        readChange: readDatabaseWebhook,
        revalidatePath,
      }),
    };
  };

  it('revalidates every path of the change with the right secret', async () => {
    const { response, revalidatePath } = call({ authorization: `Bearer ${SECRET}` });
    const res = await response;
    expect(res.status).toBe(200);
    const { revalidated } = await res.json();
    expect(revalidated).toContain('/fr/produits/creme');
    expect(revalidatePath.mock.calls.map(([path]) => path)).toEqual(revalidated);
  });

  it('401 without or with a wrong secret, nothing revalidated', async () => {
    for (const authorization of [undefined, 'Bearer nope', SECRET]) {
      const { response, revalidatePath } = call({ authorization });
      expect((await response).status).toBe(401);
      expect(revalidatePath).not.toHaveBeenCalled();
    }
  });

  it('400 on a body that is not a row event', async () => {
    const { response, revalidatePath } = call({
      authorization: `Bearer ${SECRET}`,
      body: { type: 'TRUNCATE', table: 'products', schema: 'public', record: null, old_record: null },
    });
    const res = await response;
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Not a Supabase database webhook row event/);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('400 on a table outside the public schema', async () => {
    const { response, revalidatePath } = call({
      authorization: `Bearer ${SECRET}`,
      body: { ...body, schema: 'auth', table: 'users' },
    });
    const res = await response;
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/"auth\.users" is not in the "public" schema/);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('throws when the secret is unset or shorter than 32 characters: no default secret', async () => {
    for (const secret of [undefined, '', 'x'.repeat(31)]) {
      const { response } = call({ authorization: `Bearer ${secret}`, secret });
      await expect(response).rejects.toThrow(/DNDEV_REVALIDATE_SECRET.*at least 32 characters/);
    }
  });

  it('rethrows a reader failure that is not an Error', async () => {
    const request = new Request(`https://shop.example${REVALIDATE_ROUTE_PATH}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${SECRET}` },
      body: JSON.stringify(body),
    });
    await expect(
      handleRevalidationWebhook(request, {
        secret: SECRET,
        routes: ROUTES,
        routing: FR_EN,
        readChange: () => {
          throw 'not an error';
        },
        revalidatePath: vi.fn(),
      })
    ).rejects.toBe('not an error');
  });
});

describe('IndexNow', () => {
  const KEY = 'a1b2c3d4-e5f6';
  const change = (record: Record<string, unknown> | null, oldRecord: Record<string, unknown> | null) => ({
    schema: 'public',
    table: 'products',
    record,
    oldRecord,
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('indexNowKey: unset or empty is off, a valid key passes, a malformed one throws naming the variable', () => {
    expect(indexNowKey(undefined)).toBeNull();
    expect(indexNowKey('')).toBeNull();
    expect(indexNowKey(KEY)).toBe(KEY);
    expect(indexNowKey('x'.repeat(128))).toBe('x'.repeat(128));
    for (const bad of ['short7c', 'x'.repeat(129), 'has space1', 'under_score', 'clé-accentuée']) {
      expect(() => indexNowKey(bad)).toThrow(/DNDEV_INDEXNOW_KEY must be 8 to 128 characters, only a-z, A-Z, 0-9 and "-"/);
    }
  });

  it('isIndexNowKeyFile: <key>.txt holding exactly its name', () => {
    expect(isIndexNowKeyFile(`${KEY}.txt`, KEY)).toBe(true);
    expect(isIndexNowKeyFile(`${KEY}.txt`, `${KEY}\n`)).toBe(false);
    expect(isIndexNowKeyFile('robots.txt', 'User-agent: *')).toBe(false);
    expect(isIndexNowKeyFile('notes.txt', 'notes')).toBe(false);
    expect(isIndexNowKeyFile(`${KEY}.html`, KEY)).toBe(false);
  });

  it('indexNowUrls: public entity page URLs of the new and old row, every language, no static page or feed', () => {
    const context = { baseUrl: 'https://shop.example', routing: FR_EN, trailingSlash: false, languageUrl };
    expect(indexNowUrls(ROUTES, change({ slug: 'new' }, { slug: 'old' }), context)).toEqual([
      'https://shop.example/en/produits/new',
      'https://shop.example/en/produits/old',
      'https://shop.example/produits/new',
      'https://shop.example/produits/old',
    ]);
    // Deleted row: its URL is submitted (IndexNow accepts removed URLs); sitemap encoding; trailingSlash
    expect(
      indexNowUrls(ROUTES, change(null, { slug: 'crème a&b' }), { ...context, routing: FR, trailingSlash: true })
    ).toEqual(['https://shop.example/produits/cr%C3%A8me%20a%26b/']);
    // A table no entity route uses: nothing to submit
    expect(indexNowUrls(ROUTES, { ...change({ id: 'c1' }, null), table: 'campaigns' }, context)).toEqual([]);
  });

  const body = {
    type: 'UPDATE',
    table: 'products',
    schema: 'public',
    record: { id: 'p1', slug: 'creme' },
    old_record: { id: 'p1', slug: 'creme' },
  };
  const SECRET = 's3cret-s3cret-s3cret-s3cret-s3cret';
  const post = (key: string | undefined, init: { body?: unknown; appUrl?: string } = {}) =>
    handleRevalidationWebhook(
      new Request(`https://shop.example${REVALIDATE_ROUTE_PATH}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${SECRET}` },
        body: JSON.stringify(init.body ?? body),
      }),
      {
        secret: SECRET,
        routes: ROUTES,
        routing: FR_EN,
        readChange: readDatabaseWebhook,
        revalidatePath: vi.fn(),
        indexNow: {
          key,
          appUrl: 'appUrl' in init ? init.appUrl : 'shop.example/',
          trailingSlash: false,
          languageUrl,
        },
      }
    );

  it('submits the URLs after the revalidation (body per the protocol) and reports the answer', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 202 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await post(KEY);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.revalidated).toContain('/fr/produits/creme');
    expect(json.indexNow).toEqual({ status: 202, urls: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(INDEXNOW_ENDPOINT);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json; charset=utf-8' });
    expect(JSON.parse(init.body as string)).toEqual({
      host: 'shop.example',
      key: KEY,
      keyLocation: `https://shop.example/${KEY}.txt`,
      urlList: ['https://shop.example/en/produits/creme', 'https://shop.example/produits/creme'],
    });
  });

  it('key unset: no fetch, no indexNow field', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    for (const key of [undefined, '']) {
      const json = await (await post(key)).json();
      expect(json.indexNow).toBeUndefined();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a table no entity route uses: no fetch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const json = await (await post(KEY, { body: { ...body, table: 'campaigns' } })).json();
    expect(json.indexNow).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('malformed key or key without app URL: every call throws (500), nothing submitted', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(post('bad key!')).rejects.toThrow(/DNDEV_INDEXNOW_KEY must be/);
    await expect(post(KEY, { appUrl: undefined })).rejects.toThrow(/NEXT_PUBLIC_APP_URL/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('an IndexNow refusal or network error is logged and reported, the call still answers 200', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Key not valid', { status: 403 })));
    let res = await post(KEY);
    expect(res.status).toBe(200);
    expect((await res.json()).indexNow).toEqual({ status: 403, urls: 2, error: 'IndexNow answered 403: Key not valid' });

    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    res = await post(KEY);
    expect(res.status).toBe(200);
    expect((await res.json()).indexNow).toEqual({ error: 'IndexNow request failed: fetch failed', urls: 2 });
    expect(log).toHaveBeenCalledTimes(2);
  });
});

describe('RouteHandler revalidation route', () => {
  const app = (deps: string[], options: Record<string, unknown> = {}) =>
    Object.assign(new NextRouteHandler({ ssr: true, ...options }), {
      appDependsOn: (name: string) => deps.includes(name),
    });
  const routes = [
    { path: '/', auth: false, meta: {} },
    { path: '/produits/:slug', auth: false, meta: { entity: 'products' } },
    { path: '/brouillons/:slug', auth: false, meta: { entity: 'drafts', seo: { noindex: true } } },
    { path: '/recherche/:q', auth: false, meta: {} },
    { path: '/a/:x/:y', auth: false, meta: { entity: 'products' } },
    { path: '/docs/*', auth: false, meta: {} },
  ];

  it('maps cached pages: static ones, single-param entity ones (noindex included)', () => {
    const handler = app(['@donotdev/supabase']);
    expect(routes.map((route) => handler.revalidationRoute(route)).filter(Boolean)).toEqual([
      { path: '/' },
      { path: '/produits/:slug', collection: 'products' },
      { path: '/brouillons/:slug', collection: 'drafts' },
    ]);
  });

  it('skips per-request-only pages (auth, cookie session): they have no cached copy', () => {
    const handler = Object.assign(app(['@donotdev/supabase']), { rendersSessionTree: true });
    expect(handler.revalidationRoute({ path: '/compte', auth: { required: true }, meta: {} })).toBeNull();
  });

  it('emits a POST route that parses, reads the secret env and the Supabase webhook reader', () => {
    const handler = app(['@donotdev/supabase']);
    handler.useLanguages(FR_EN);
    const code = handler.generateRevalidationContent({ routes });
    const { diagnostics } = ts.transpileModule(code, {
      reportDiagnostics: true,
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    expect(diagnostics ?? []).toEqual([]);
    expect(code).toContain("import { revalidatePath } from 'next/cache';");
    expect(code).toContain("import { readDatabaseWebhook } from '@donotdev/supabase/server';");
    expect(code).toContain('secret: process.env.DNDEV_REVALIDATE_SECRET,');
    expect(code).toContain("import { languageUrl } from '@donotdev/core/server';");
    expect(code).toContain('const TRAILING_SLASH = false;');
    expect(code).toContain('key: process.env.DNDEV_INDEXNOW_KEY,');
    expect(code).toContain('appUrl: process.env.NEXT_PUBLIC_APP_URL,');
    expect(code).toContain('"collection": "products"');
    expect(code).toContain('"languages":["fr","en"]');
    expect(code).not.toMatch(/SERVICE_ROLE|SECRET_KEY|service_role/i);
  });

  it('writes the route only for a Supabase app in app routing mode', () => {
    for (const [deps, mode, written] of [
      [['@donotdev/supabase'], 'app', true],
      [['@donotdev/firebase'], 'app', false],
      [['@donotdev/supabase'], 'pages', false],
    ] as const) {
      const handler = app([...deps], { routingMode: mode });
      const write = vi.fn();
      Object.assign(handler, { writeGeneratedFile: write });
      handler.generateRevalidationRoute({ routes });
      expect(write.mock.calls.map(([file]) => file)).toEqual(
        written ? [GENERATED_PATHS.next.revalidateRoute] : []
      );
    }
  });

  describe('IndexNow key file', () => {
    const previous = process.env.DNDEV_INDEXNOW_KEY;
    afterEach(() => {
      if (previous === undefined) delete process.env.DNDEV_INDEXNOW_KEY;
      else process.env.DNDEV_INDEXNOW_KEY = previous;
    });
    const generate = () => {
      const handler = app(['@donotdev/supabase'], { routingMode: 'app' });
      const write = vi.fn();
      Object.assign(handler, { writeGeneratedFile: write });
      handler.generateRevalidationRoute({ routes });
      return write.mock.calls.filter(([file]) => file !== GENERATED_PATHS.next.revalidateRoute);
    };

    it('key set: public/<key>.txt holding exactly the key', () => {
      process.env.DNDEV_INDEXNOW_KEY = 'a1b2c3d4-e5f6';
      expect(generate()).toEqual([['public/a1b2c3d4-e5f6.txt', 'a1b2c3d4-e5f6', 'IndexNow key file']]);
    });

    it('key unset: no key file', () => {
      delete process.env.DNDEV_INDEXNOW_KEY;
      expect(generate()).toEqual([]);
    });

    it('key malformed: the build fails naming the variable', () => {
      process.env.DNDEV_INDEXNOW_KEY = 'nope';
      expect(generate).toThrow(/DNDEV_INDEXNOW_KEY must be 8 to 128 characters/);
    });
  });
});
