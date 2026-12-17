/**
 * @fileoverview Next route handler: App document, root and render-tree layouts, 404 pages
 * @description The app's HTML document (`src/app/AppDocument.tsx`) checks and the framework-owned root files: the root layout (`<html lang>`), the render-tree layouts (`(site)` cached, `dndev-session` per request) and the 404 pages. Methods of {@link NextRouteHandler} (mixed into its prototype by
 * `../RouteHandler.js`); `this` is the route handler.
 *
 * @version 0.0.1
 * @since 0.3.2
 * @author AMBROISE PARK Consulting
 */

import { nextFileName } from '../../nextFiles.js';
import { GENERATED_PATHS, NEXT_RENDER } from '../../../constants.js';
import { AGENT_HINT } from '../../../utils/agentAccess.js';

/**
 * Whether a module's first statement is the `'use client'` directive (comments and
 * blank lines before it allowed).
 *
 * @param {string} source - Module source
 * @returns {boolean}
 */
function startsWithUseClient(source) {
  const code = source.replace(/^(?:\s+|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*/, '');
  return /^['"]use client['"]/.test(code);
}

export const appDocumentMethods = {
  /**
   * Request-reading parts of the app's document (src/app/AppDocument.tsx): the
   * providers (`<ClientLayout>`), `next/headers`, an exported `dynamic`.
   *
   * @param {string} content - AppDocument source
   * @returns {string[]} What it does, empty for an HTML shell
   * @since 0.2.3
   */
  requestDocumentParts(content) {
    return [
      [/<ClientLayout\b/, 'renders <ClientLayout>'],
      [/from\s+['"]next\/headers['"]/, 'imports next/headers'],
      [/export\s+const\s+dynamic\b/, 'exports `dynamic`'],
    ]
      .filter(([pattern]) => pattern.test(content))
      .map(([, label]) => label);
  },

  /**
   * Fail the build unless the app's HTML document is `src/app/AppDocument.tsx` and the
   * framework owns the root layout and the 404 pages.
   *
   * - An app-owned root layout (`src/app/layout.next.tsx`, `src/app/[lang]/layout.next.tsx`)
   *   or root 404 (`not-found.next.tsx`, `global-not-found.next.tsx`): the generated
   *   root layout renders AppDocument with the page's language (`<html lang>`), which
   *   a root layout above the `[lang]` segment cannot know.
   * - AppDocument missing, or reading the request / rendering the providers: it is the
   *   HTML shell of every cached page; the generated tree layouts render ClientLayout
   *   (cached pages for guests, per request for an auth cookie).
   *
   * @returns {Promise<void>}
   * @throws {Error} With the files to move or delete and the shape AppDocument takes
   * @since 0.2.3
   */
  async assertAppDocument() {
    const documentPath = GENERATED_PATHS.next.appDocument;
    const documentShape =
      `${documentPath} exports \`metadata\` (site-level: metadataBase) and ` +
      '`AppDocument({ lang, children })`, which renders <html lang={lang}>, the <head> ' +
      "links the app needs (the framework renders the favicon and font tags), imports the " +
      'global CSS and puts {children} in <body> (see the @donotdev/cli app-next template)';
    const appOwned = [];
    for (const rel of this.frameworkRootFiles()) {
      const fullPath = this.pathResolver.resolveAppPath(rel);
      if (
        this.pathResolver.pathExists(fullPath) &&
        !(await this.hasGenerationMarker(fullPath))
      ) {
        appOwned.push(rel);
      }
    }
    if (appOwned.length > 0) {
      throw new Error(
        `[dndev] ${appOwned.join(', ')}: the framework generates the root layout and the ` +
          "404 pages, so every page's HTML carries its language (<html lang>). Move the " +
          `HTML shell into ${documentPath}: ${documentShape}. Then delete ${appOwned.join(', ')}.`
      );
    }

    const fullPath = this.pathResolver.resolveAppPath(documentPath);
    if (!this.pathResolver.pathExists(fullPath)) {
      throw new Error(`[dndev] ${documentPath} is missing: ${documentShape}.`);
    }
    const parts = this.requestDocumentParts(
      await this.pathResolver.read(fullPath, { format: 'text' })
    );
    if (parts.length === 0) return;
    throw new Error(
      `[dndev] ${documentPath} ${parts.join(', ')}. It must be the HTML shell: ` +
        'render {children} in <body>, drop the ClientLayout / headers() wrapper and ' +
        '`export const dynamic`. The generated layouts render ClientLayout: cached pages ' +
        'for guests, per-request pages for visitors with an auth cookie.'
    );
  },

  /**
   * Whether the app has a server frame (`src/app/AppFrame.tsx`), checked before the
   * layouts are generated. The frame holds server components (the app's header and
   * footer content); the generated layouts pass its `frame` export to ClientLayout,
   * which forwards it to NextJsAppProviders (ClientLayout v2).
   *
   * @returns {Promise<void>} Sets `this.appFrame`
   * @throws {Error} When AppFrame starts with `'use client'`, exports no `frame`, or
   *   ClientLayout does not forward `frame`
   * @since 0.3.14
   */
  async detectAppFrame() {
    const framePath = GENERATED_PATHS.next.appFrame;
    const frameFile = this.pathResolver.resolveAppPath(framePath);
    this.appFrame = this.pathResolver.pathExists(frameFile);
    if (!this.appFrame) return;

    const frameSource = await this.pathResolver.read(frameFile, { format: 'text' });
    const problems = [];
    if (startsWithUseClient(frameSource)) {
      problems.push(
        `${framePath} starts with 'use client': the frame renders on the server. Keep ` +
          "the directive out of it and put each interactive part in its own 'use client' file (an island)"
      );
    }
    if (!/export\s+const\s+frame\b/.test(frameSource)) {
      problems.push(
        `${framePath} exports no \`frame\`: export const frame: LayoutFrame = { header: <AppHeader />, footer: <AppFooter /> }`
      );
    }
    const layoutPath = GENERATED_PATHS.next.clientLayout;
    const layoutFile = this.pathResolver.resolveAppPath(layoutPath);
    const layoutSource = this.pathResolver.pathExists(layoutFile)
      ? await this.pathResolver.read(layoutFile, { format: 'text' })
      : '';
    if (!/\bframe=\{/.test(layoutSource)) {
      problems.push(
        `${layoutPath} does not forward \`frame\` (ClientLayout v2): take \`frame?: LayoutFrame\` in ` +
          'its props and pass it to <NextJsAppProviders frame={frame}>, and drop layout.header / ' +
          'layout.footer for the zones the frame sets (see the @donotdev/cli app-next template)'
      );
    }
    if (problems.length > 0) {
      throw new Error(`[dndev] Server frame: ${problems.join('; ')}.`);
    }
  },

  /**
   * Generated-file lines that render the app's server frame from directory `dir`
   * (relative to `src/app`): the i18n config the server translation reads, the
   * request-language setter and the frame. Empty without `src/app/AppFrame.tsx`.
   *
   * @param {string} dir - Directory of the generated file, relative to `src/app`
   * @param {{ frame?: boolean, language?: boolean }} [parts] - Import the frame (default
   *   `true`); import the i18n config and `setRequestLanguage` (default `true`)
   * @returns {{ packages: string, app: string, prop: string }} Import blocks (package,
   *   app) and the ClientLayout prop (` frame={frame}`), all `''` without a frame
   * @since 0.3.14
   */
  frameImports(dir, { frame = true, language = true } = {}) {
    if (!this.appFrame) return { packages: '', app: '', prop: '' };
    return {
      packages: language ? "import { setRequestLanguage } from '@donotdev/core/rsc';\n" : '',
      app:
        (language ? this.i18nServerImport(dir) : '') +
        (frame ? `import { frame } from '${this.appImport(dir, 'AppFrame')}';\n` : ''),
      prop: frame ? ' frame={frame}' : '',
    };
  },

  /**
   * Import line of the server i18n config (`src/config/dndev-config-i18n-server.js`:
   * every translation, for the server render) from directory `dir`. The root layout and
   * the global 404 always import it (the SSR of the app's client components reads it);
   * frame layouts import it with `setRequestLanguage`.
   *
   * @param {string} dir - Directory of the generated file, relative to `src/app`
   * @returns {string} `import '…/config/dndev-config-i18n-server.js';` and a newline
   * @since 0.4.3
   */
  i18nServerImport(dir) {
    const depth = dir.split('/').filter(Boolean).length;
    return `import '${'../'.repeat(depth + 1)}${GENERATED_PATHS.next.configI18nServer.replace(/^src\//, '')}';\n`;
  },

  /**
   * Header comment line of a generated file that renders the server frame.
   *
   * @param {string} where - Language source (`the URL's language`)
   * @param {string} [note] - Extra comment line
   * @returns {string} `''` without a frame
   * @since 0.3.14
   */
  frameComment(where, note) {
    if (!this.appFrame) return '';
    return `\n// The app's server frame (src/app/AppFrame.tsx): header and footer rendered here, on the
// server, in ${where}; only their 'use client' parts (islands) hydrate.${note ? `\n// ${note}` : ''}`;
  },

  /**
   * Root files the framework generates (root layouts, 404 pages), in both language
   * modes: an app-owned one is refused (assertAppDocument), a generated one of the
   * other mode is removed by cleanGeneratedPageFiles.
   *
   * @returns {string[]} Paths relative to the app root
   * @since 0.2.3
   */
  frameworkRootFiles() {
    const layout = nextFileName('layout', 'tsx');
    const notFound = nextFileName('not-found', 'tsx');
    return [
      GENERATED_PATHS.next.appLayout,
      `src/app/[lang]/${layout}`,
      `src/app/${notFound}`,
      `src/app/[lang]/${notFound}`,
      `src/app/${nextFileName('global-not-found', 'tsx')}`,
    ];
  },

  /**
   * Layout of a render tree: `src/app/(site)/layout.next.tsx` or
   * `src/app/dndev-session/layout.next.tsx` (under `src/app/[lang]` with 2+ languages).
   * The per-request one is removed when the app has no cookie session.
   *
   * @param {'site'|'session'} tree
   * @returns {Promise<void>}
   * @since 0.2.3
   */
  async generateTreeLayout(tree) {
    const layoutPath = `src/app${this.treeDir(tree)}/${nextFileName('layout', 'tsx')}`;
    const fullPath = this.pathResolver.resolveAppPath(layoutPath);
    if (
      this.pathResolver.pathExists(fullPath) &&
      !(await this.hasGenerationMarker(fullPath))
    ) {
      this.logger.debug(`Skipping ${layoutPath} - user-created file detected`);
      return;
    }
    this.writeGeneratedFile(
      layoutPath,
      tree === 'session'
        ? this.generateSessionLayoutContent()
        : this.generateSiteLayoutContent(),
      `${tree} layout`
    );
  },

  /**
   * Content of `src/app/(site)/layout.next.tsx` (`src/app/[lang]/(site)` with 2+
   * languages): the app's ClientLayout without request
   * data. Signed-out snapshot (`serverCookies=""`: a cookie-session provider reads it
   * as signed out, the others as unknown), language from the URL only. No Suspense
   * boundary around the page: React outlines a large completed boundary out of the
   * layout and reveals it 300 ms after the first paint (empty main, footer moved).
   * A page reading the query string (useSearchParams / useLocation().search) wraps that
   * read in its own Suspense; Next fails the build otherwise.
   *
   * @returns {string}
   * @since 0.2.3
   */
  generateSiteLayoutContent() {
    const dir = this.treeDir('site');
    const frame = this.frameImports(dir);
    const signature = this.treeLayoutSignature('SiteLayout', false);
    return `// Generated by @donotdev/config - DO NOT EDIT
// Cached pages: rendered without request data (no cookies, no headers), served from the
// cache and ${this.revalidateLabel()} (appConfig.revalidate). One entry per URL (page and language).${this.frameComment(this.frameLanguageLabel())}

import type { ReactNode } from 'react';
${frame.packages ? `\n${frame.packages}` : ''}
${frame.app}import { ClientLayout } from '${this.appImport(dir, 'ClientLayout')}';

export const revalidate = ${this.revalidate()};

${signature}${this.frameLanguageStatement()}
  return (
    <ClientLayout serverCookies="" acceptLanguage={null}${frame.prop}>
      {children}
    </ClientLayout>
  );
}
`;
  },

  /**
   * Language source named in a frame comment.
   *
   * @returns {string}
   * @since 0.3.14
   */
  frameLanguageLabel() {
    return this.isMultilingual()
      ? "the URL's language"
      : `the app's language (${this.options.defaultLanguage})`;
  },

  /**
   * Signature of a render-tree layout. With a server frame and 2+ languages it reads the
   * URL language from `params` (async).
   *
   * @param {string} name - Component name
   * @param {boolean} isAsync - Already async (reads the request headers)
   * @returns {string}
   * @since 0.3.14
   */
  treeLayoutSignature(name, isAsync) {
    if (this.appFrame && this.isMultilingual()) {
      return `export default async function ${name}({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ lang: string }>;
}) {`;
    }
    return `export default ${isAsync ? 'async ' : ''}function ${name}({ children }: { children: ReactNode }) {`;
  },

  /**
   * Statement setting the request language before the frame renders (`''` without a
   * frame): the URL's with 2+ languages, the app's with one.
   *
   * @returns {string}
   * @since 0.3.14
   */
  frameLanguageStatement() {
    if (!this.appFrame) return '';
    return this.isMultilingual()
      ? '\n  setRequestLanguage((await params).lang);'
      : `\n  setRequestLanguage(${JSON.stringify(this.options.defaultLanguage)});`;
  },

  /**
   * Content of `src/app/dndev-session/layout.next.tsx` (`src/app/[lang]/dndev-session`
   * with 2+ languages): the app's ClientLayout with the
   * request's Cookie and Accept-Language headers (signed-in state on the first paint,
   * the visitor's data). Reading the headers renders these pages per request.
   *
   * @returns {string}
   * @since 0.2.3
   */
  generateSessionLayoutContent() {
    const dir = this.treeDir('session');
    const frame = this.frameImports(dir);
    return `// Generated by @donotdev/config - DO NOT EDIT
// Per-request pages for visitors with an auth cookie (the proxy rewrites them here; a
// direct hit is a 404): the providers read the request cookies, so the server render
// shows the visitor's signed-in state and data. Never cached.${this.frameComment(this.frameLanguageLabel(), 'Same frame as the cached pages: no request data in it.')}

import { headers } from 'next/headers';
import type { ReactNode } from 'react';
${frame.packages ? `\n${frame.packages}` : ''}
${frame.app}import { ClientLayout } from '${this.appImport(dir, 'ClientLayout')}';

${this.treeLayoutSignature('SessionLayout', true)}${this.frameLanguageStatement()}
  const requestHeaders = await headers();
  return (
    <ClientLayout
      serverCookies={requestHeaders.get('cookie') ?? ''}
      acceptLanguage={requestHeaders.get('accept-language')}${frame.prop ? `\n     ${frame.prop}` : ''}
    >
      {children}
    </ClientLayout>
  );
}
`;
  },

  /**
   * The root layout: `src/app/layout.next.tsx` with one language,
   * `src/app/[lang]/layout.next.tsx` with 2+ (the generated one of the other mode is
   * removed by cleanGeneratedPageFiles). It renders the app's AppDocument with the
   * page's language, so every page's HTML carries its `<html lang>`, cached pages
   * included. Both render trees are its children: moving between them (sign-in,
   * sign-out) and between languages is a client-side navigation. Writes the font plan
   * it renders (`GENERATED_PATHS.next.fonts`) first.
   *
   * @returns {void}
   * @since 0.2.3
   */
  generateRootLayout() {
    this.writeGeneratedFile(GENERATED_PATHS.next.fonts, this.generateFontsContent(), 'font plan');
    this.writeGeneratedFile(
      `src/app${this.rootDir()}/${nextFileName('layout', 'tsx')}`,
      this.generateRootLayoutContent(),
      'root layout'
    );
  },

  /**
   * Content of `src/app/fonts.generated.ts`: the font plan's inline `@font-face` CSS and
   * the font preloads of each language, the data `FontHead` (`@donotdev/ui/next`) renders
   * in the generated root layout and global 404.
   *
   * @returns {string}
   * @throws {Error} When the font plan was not set (useFonts)
   * @since 0.3.3
   */
  generateFontsContent() {
    if (!this.fonts) {
      throw new Error(
        '[dndev] NextRouteHandler: the font plan is not set (runDiscoveries calls useFonts before generating routes).'
      );
    }
    const data = { css: this.fonts.css, preloads: this.fonts.preloads };
    return `// Generated by @donotdev/config - DO NOT EDIT
// The app's font plan (@donotdev/core config fonts/buildFontPlan.js, from the theme font tokens
// and appConfig.fonts): inline @font-face rules and each language's font preloads, rendered
// by FontHead in the root layout and the global 404. Files: public/fonts/ (content-hashed).

import type { FontHeadData } from '@donotdev/ui/next';

export const FONTS: FontHeadData = ${JSON.stringify(data, null, 2)};
`;
  },

  /**
   * The agents' page hint of the root layout (`AGENT_HINT`, decision 2026-12-14-agent-access):
   * a `<link>` React hoists into every page's `<head>`, pointing to llms.txt, whose « For AI
   * agents » section names the MCP server. Empty unless `useAgentHint(true)`.
   *
   * @returns {{ comment: string, element: string }} Header comment line and JSX line (indented)
   * @since 0.5.0
   */
  agentHintParts() {
    if (!this.agentHint) return { comment: '', element: '' };
    const attributes = Object.entries(AGENT_HINT)
      .map(([name, value]) => `${name}=${JSON.stringify(value)}`)
      .join(' ');
    return {
      comment:
        "\n// The AI agents' hint (<link rel=\"service-doc\">, hoisted to <head>): the MCP server and how to\n// connect are in /llms.txt.",
      element: `\n      <link ${attributes} />`,
    };
  },

  /**
   * Content of the root layout. 2+ languages: lists the languages
   * (generateStaticParams, every language URL is prerendered) and 404s any other
   * first segment. One language: the default language.
   *
   * @returns {string}
   * @since 0.2.3
   */
  generateRootLayoutContent() {
    const documentImport = this.appImport(this.rootDir(), 'AppDocument');
    const fontsImport = this.appImport(this.rootDir(), 'fonts.generated');
    // With a server frame: the request language, for the 404 page (not-found.next.tsx
    // renders under this layout and gets no params); the tree layouts set it themselves.
    // Every translation for the server render (server i18n config), frame or not.
    const language = this.frameImports(this.rootDir(), { frame: false });
    const translations = language.app || this.i18nServerImport(this.rootDir());
    const notFoundLanguage = this.appFrame
      ? "\n// The request language is set here for the 404 page's server frame (not-found renders\n// under this layout, without params of its own)."
      : '';
    const hint = this.agentHintParts();
    if (!this.isMultilingual()) {
      return `// Generated by @donotdev/config - DO NOT EDIT
// Root layout: the app's AppDocument (src/app/AppDocument.tsx) in the app's language, with
// the framework's font tags (FontHead: font preloads + inline @font-face, hoisted to <head>).${notFoundLanguage}${hint.comment}

import type { ReactNode } from 'react';

${language.packages}import { FontHead } from '@donotdev/ui/next';

${translations}import { AppDocument } from '${documentImport}';
import { FONTS } from '${fontsImport}';

export { metadata } from '${documentImport}';

const lang = ${JSON.stringify(this.options.defaultLanguage)};

export default function RootLayout({ children }: { children: ReactNode }) {${this.appFrame ? '\n  setRequestLanguage(lang);' : ''}
  return (
    <AppDocument lang={lang}>
      <FontHead fonts={FONTS} lang={lang} />${hint.element}
      {children}
    </AppDocument>
  );
}
`;
    }
    return `// Generated by @donotdev/config - DO NOT EDIT
// Root layout: the app's AppDocument (src/app/AppDocument.tsx) in the URL's language, with
// the framework's font tags (FontHead: the language's font preloads + inline @font-face).
// One URL per language: the default language (${this.options.defaultLanguage}) at the root, served here by
// the proxy's rewrite; the others under their prefix. Any other first segment is a 404.${notFoundLanguage}${hint.comment}

import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

${language.packages}import { FontHead } from '@donotdev/ui/next';

${translations}import { AppDocument } from '${documentImport}';
import { FONTS } from '${fontsImport}';

export { metadata } from '${documentImport}';

const LANGUAGES: readonly string[] = ${JSON.stringify(this.options.languages)};

export function generateStaticParams() {
  return LANGUAGES.map((lang) => ({ lang }));
}

export default async function RootLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!LANGUAGES.includes(lang)) notFound();${this.appFrame ? '\n  setRequestLanguage(lang);' : ''}
  return (
    <AppDocument lang={lang}>
      <FontHead fonts={FONTS} lang={lang} />${hint.element}
      {children}
    </AppDocument>
  );
}
`;
  },

  /**
   * The 404 pages, rendered with the app's providers (ClientLayout) and the
   * framework's NotFoundPage, without request data, inside NotFoundDocument (the
   * static one is served for every unknown URL: no URL-derived output):
   *
   * - `not-found.next.tsx` next to the root layout: a page calling notFound().
   * - `src/app/global-not-found.next.tsx` (Next `experimental.globalNotFound`, set by
   *   the framework's Next config, which then serves every unknown URL from it): its
   *   own document, in the app's language with one language (static), in the URL's
   *   language with 2+ (the proxy's NEXT_RENDER.languageHeader, rendered per request),
   *   since no root layout sits above `[lang]`.
   *
   * @returns {void}
   * @since 0.2.3
   */
  generateNotFoundPages() {
    this.writeGeneratedFile(
      `src/app${this.rootDir()}/${nextFileName('not-found', 'tsx')}`,
      this.generateNotFoundContent(),
      '404 page'
    );
    this.writeGeneratedFile(
      `src/app/${nextFileName('global-not-found', 'tsx')}`,
      this.generateGlobalNotFoundContent(),
      'global 404 page'
    );
  },

  /**
   * Content of `not-found.next.tsx` (next to the root layout).
   *
   * @returns {string}
   * @since 0.2.3
   */
  generateNotFoundContent() {
    // The root layout above it sets the request language for the frame
    const frame = this.frameImports(this.rootDir(), { language: false });
    return `// Generated by @donotdev/config - DO NOT EDIT
// 404 page: the app's providers without request data (static, like every cached page).
// Shared fallback content must not expose the pathname captured during prerendering:
// NotFoundDocument drops URL-derived output (canonical, JSON-LD, breadcrumbs).
// The Suspense boundary keeps a query-string read (useSearchParams) to the 404 content.${this.frameComment('the language the root layout set')}

import { Suspense } from 'react';

import { NotFoundDocument, NotFoundPage } from '@donotdev/ui';

${frame.app}import { ClientLayout } from '${this.appImport(this.rootDir(), 'ClientLayout')}';

export default function NotFound() {
  return (
    <NotFoundDocument>
      <ClientLayout serverCookies="" acceptLanguage={null}${frame.prop}>
        <Suspense fallback={null}>
          <NotFoundPage showRequestedPath={false} />
        </Suspense>
      </ClientLayout>
    </NotFoundDocument>
  );
}
`;
  },

  /**
   * Content of `src/app/global-not-found.next.tsx`.
   *
   * @returns {string}
   * @since 0.2.3
   */
  generateGlobalNotFoundContent() {
    // No root layout above it: it sets the request language for the frame itself, and
    // imports every translation for the server render (server i18n config), frame or not
    const frame = this.frameImports('');
    const appImports = frame.app || this.i18nServerImport('');
    const content = `
    <AppDocument lang={lang}>
      <FontHead fonts={FONTS} lang={lang} />
      <NotFoundDocument>
        <ClientLayout serverCookies="" acceptLanguage={null}${frame.prop}>
          <Suspense fallback={null}>
            <NotFoundPage showRequestedPath={false} />
          </Suspense>
        </ClientLayout>
      </NotFoundDocument>
    </AppDocument>`;
    const setLanguage = this.appFrame ? '\n  setRequestLanguage(lang);' : '';
    if (!this.isMultilingual()) {
      return `// Generated by @donotdev/config - DO NOT EDIT
// 404 of an unknown URL: the app's AppDocument in the app's language (static).${this.frameComment(this.frameLanguageLabel())}

import { Suspense } from 'react';

${frame.packages}import { NotFoundDocument, NotFoundPage } from '@donotdev/ui';
import { FontHead } from '@donotdev/ui/next';

import { AppDocument } from './AppDocument';
${appImports}import { ClientLayout } from './ClientLayout';
import { FONTS } from './fonts.generated';

export { metadata } from './AppDocument';

const lang = ${JSON.stringify(this.options.defaultLanguage)};

export default function GlobalNotFound() {${setLanguage}
  return (${content}
  );
}
`;
    }
    return `// Generated by @donotdev/config - DO NOT EDIT
// 404 of an unknown URL (no root layout above [lang]): the app's AppDocument in the URL's
// language, which the proxy sets on the request (${NEXT_RENDER.languageHeader}); a request the proxy
// does not see (API route, file) gets the default language (${this.options.defaultLanguage}).${this.frameComment('that language')}

import { headers } from 'next/headers';
import { Suspense } from 'react';

${frame.packages}import { NotFoundDocument, NotFoundPage } from '@donotdev/ui';
import { FontHead } from '@donotdev/ui/next';

import { AppDocument } from './AppDocument';
${appImports}import { ClientLayout } from './ClientLayout';
import { FONTS } from './fonts.generated';

export { metadata } from './AppDocument';

const LANGUAGES: readonly string[] = ${JSON.stringify(this.options.languages)};

export default async function GlobalNotFound() {
  const requested = (await headers()).get(${JSON.stringify(NEXT_RENDER.languageHeader)});
  const lang =
    requested && LANGUAGES.includes(requested) ? requested : ${JSON.stringify(this.options.defaultLanguage)};${setLanguage}
  return (${content}
  );
}
`;
  },
};
