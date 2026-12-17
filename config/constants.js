/**
 * @fileoverview DNDev Configuration Constants
 * @description Single source of truth for ALL patterns, paths, and configuration used throughout the DoNotDev framework.
 *
 * @version 0.0.1
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

// ===== ROUTE DISCOVERY CONSTANTS =====
export const ROUTE_DISCOVERY = {
  // DNDEV Convention: HomePage.tsx is always the root route
  HOMEPAGE_FILE: 'HomePage.tsx',
  HOMEPAGE_PATH: '/',
  HOMEPAGE_COMPONENT: 'HomePage',
};

// ===== FEATURE DISCOVERY CONSTANTS =====
export const FEATURE_DISCOVERY = {
  // Plugin configuration
  pluginName: 'dndev-vite-feature-discovery',
  icon: '🔧',

  // Source identifiers
  sources: {
    configArray: 'config-array',
    empty: 'empty',
  },

  // Default file paths
  defaultFeaturesFile: 'src/features.generated.ts',
  defaultManifestFile: 'public/feature-manifest.json',

  // Log messages
  messages: {
    loaded: 'Loaded {count} features ({enabled} enabled)',
    noFeatures: 'No features enabled - check your configuration',
    invalidFeature:
      "Invalid feature '{feature}'. Available features: {available}",
    validatedFeatures: 'Validated features: {features}',
    invalidFeatures: 'Invalid features: {features}',
  },
};

// ===== VIRTUAL MODULE IDS =====
export const VIRTUAL_MODULES = {
  routes: 'virtual:routes',
  themes: 'virtual:themes',
  i18n: 'virtual:i18n-mapping',
  assets: 'virtual:assets',
  env: 'virtual:env',
  blog: '@donotdev/blog-content',
};

// ===== CONFIG KEYS (for _DNDEV_CONFIG_ properties) =====
// Single source of truth for config keys used by both Vite and Next.js
export const CONFIG_KEYS = {
  routes: 'routes',
  themes: 'themes',
  i18n: 'i18n',
  // Every translation (all namespaces × languages), server graph only: the generated
  // dndev-config-i18n-server.js (Next) registers it; the server render reads it
  i18nServerContent: 'i18nServerContent',
  assets: 'assets',
  env: 'env',
};

// ===== NEXT RENDER TREES =====
/**
 * Next.js render trees of the generated app (RouteHandler). Both sit under the
 * generated root layout (`src/app/layout.next.tsx` with one language,
 * `src/app/[lang]/layout.next.tsx` with 2+), which renders the app's AppDocument with
 * the page's `<html lang>`; the trees are its children, so moving between them
 * (sign-in, sign-out) stays a client-side navigation.
 * - `siteGroup`: route group of every generated page. Its layout renders the providers
 *   without request data (no cookies, no headers): the pages are static and served
 *   from the cache, revalidated every `revalidateSeconds` (ISR). Guests, crawlers and
 *   every visitor of an app whose session the server cannot read get this render.
 * - `sessionSegment`: internal tree of the same pages rendered per request with the
 *   request cookies (personalized SSR). Generated only with a cookie session; the proxy
 *   rewrites requests carrying an auth cookie to it and answers 404 on a direct hit.
 *   Same value as SESSION_RENDER_SEGMENT in @donotdev/core (the Next routing hooks
 *   strip it from the server pathname). With 2+ languages it follows the language
 *   segment (`/fr/dndev-session/…`).
 * - `languageHeader`: request header the proxy sets (2+ languages) on requests that
 *   are not a page, so the 404 page (`src/app/global-not-found.next.tsx`) carries the
 *   URL's language.
 */
export const NEXT_RENDER = {
  siteGroup: '(site)',
  sessionSegment: 'dndev-session',
  languageHeader: 'x-dndev-language',
  /** Default cache lifetime of static pages and of the sitemap / llms.txt routes (seconds); apps override it with appConfig.revalidate */
  revalidateSeconds: 3600,
};

// ===== GENERATED FILE PATHS =====
export const GENERATED_PATHS = {
  // Next.js generated files (app-specific only, no providers)
  next: {
    // Next 16 proxy (was middleware.ts): inside src/, next to src/app.
    // Next files carry the `.next.` marker (next/nextFiles.js).
    proxy: 'src/proxy.next.ts',
    // On-demand revalidation webhook (URL: REVALIDATE_ROUTE_PATH in next/revalidation.js)
    revalidateRoute: 'src/app/api/dndev/revalidate/route.next.ts',
    routeManifest: 'public/route-manifest.json',
    assetManifest: 'public/asset-manifest.json',
    utilities: 'src/styles/utilities.generated.css',
    // NEW: App directory generation paths for Site template
    appPages: 'src/app', // Base directory for generated app/** files
    // Root layout, generated with one language (2+: src/app/[lang]/layout.next.tsx)
    appLayout: 'src/app/layout.next.tsx',
    // The app's HTML document (user-owned): <html lang>, head links, global CSS, metadata
    appDocument: 'src/app/AppDocument.tsx',
    // The app's providers (user-owned, 'use client'), rendered by the generated layouts
    clientLayout: 'src/app/ClientLayout.tsx',
    // The app's server frame (user-owned, optional, server components): `frame` (header /
    // footer content) passed by the generated layouts to ClientLayout
    appFrame: 'src/app/AppFrame.tsx',
    // Config files (one per handler to avoid overwrites)
    configRoute: 'src/config/dndev-config-route.js',
    configTheme: 'src/config/dndev-config-theme.js',
    // Browser + server: eager translations inline, lazy ones as per-namespace chunks
    // (src/config/dndev-config-i18n.<namespace>.<language>.js)
    configI18n: 'src/config/dndev-config-i18n.js',
    // Server graph only (imported by the generated layouts): every translation
    configI18nServer: 'src/config/dndev-config-i18n-server.js',
    configPwa: 'src/config/dndev-config-pwa.js',
    configAsset: 'src/config/dndev-config-asset.js',
    configSeo: 'src/config/dndev-config-seo.js',
    configEnv: 'src/config/dndev-config-env.js',
    configServer: 'src/config/dndev-config-server.js',
    blogContent: 'src/content/blog/blog-content.generated.ts',
    // The app's font plan (fonts/buildFontPlan.js): inline @font-face CSS and the preloads
    // per language, rendered by the generated root layout and global 404 (FontHead)
    fonts: 'src/app/fonts.generated.ts',
  },

  // Manifests
  manifests: {
    route: 'route-manifest.json',
    theme: 'theme-manifest.json',
    i18n: 'i18n-manifest.json',
    asset: 'asset-manifest.json',
    feature: 'feature-manifest.json',
    env: 'env-manifest.json',
  },
};

// ===== FRAMEWORK CONFIGURATION =====
/** Site-wide link-preview image, generated from public/logo.svg unless the app provides it. */
export const DEFAULT_OG_IMAGE = '/og-image.png';

/**
 * The Vite SPA shell as Vite built it (`dist/_shell.html`): the hosting rewrite serves it
 * for every URL without a prerendered file. `dist/index.html` is the prerendered home
 * page, never the fallback (its tags would land on every other URL).
 */
export const SPA_SHELL_FILE = '_shell.html';

export const FRAMEWORK_CONFIG = {
  // Default framework package
  package: '@donotdev/ui',

  // Asset paths within framework package (relative to repoRoot)
  assetsPath: 'packages/ui/assets',

  // Browser support targets
  browserTargets: [
    '> 1%',
    'last 2 versions',
    'Firefox ESR',
    'not dead',
    'not op_mini all',
  ],
};

// ===== DIRECTORY PATHS =====
export const DIR_PATHS = {
  public: 'public',
  fonts: 'fonts',
  nodeModules: 'node_modules',
  packages: 'packages',
  core: 'core',
  ui: 'ui',
};

// ===== I18N PATHS (Single Source of Truth) =====
export const I18N_PATHS = {
  // Monorepo source structure (locales at root, not in src/)
  SOURCE_ROOT: 'packages/core/i18n',
  SOURCE_LOCALES: 'packages/core/i18n/locales',
  SOURCE_EAGER: 'packages/core/i18n/locales/eager',
  SOURCE_LAZY: 'packages/core/i18n/locales/lazy',
  // Published structure (same as source - no flattening needed)
  PUBLISHED_ROOT: 'i18n',
  PUBLISHED_LOCALES: 'i18n/locales',
  PUBLISHED_EAGER: 'i18n/locales/eager',
  PUBLISHED_LAZY: 'i18n/locales/lazy',
  // Flag artwork: one SVG per flag code (flagFileName), copied to public/flags/ (AssetDiscovery)
  PUBLISHED_FLAGS: 'i18n/flags',
};

// ===== SCAN PATTERNS =====
export const SCAN_PATTERNS = {
  routes: {
    consumer: ['src/**/*Page.tsx', 'src/pages/**/*Page.tsx'],
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/*.test.tsx',
      '**/*.stories.tsx',
    ],
    extensions: ['.tsx'],
  },

  css: {
    consumer: ['src/**/*.css'],
    themes: ['src/**/*.css'],
    extensions: ['.css', '.scss', '.sass'],
    framework: [
      'packages/ui/src/**/*.css',
      'packages/core/components/src/**/*.css',
      'packages/core/templates/src/**/*.css',
    ],
  },

  i18n: {
    eager: ['src/locales/*_*.json'],
    lazy: [
      'src/**/locales/*_*.json',
      '!src/locales/*_*.json',
      // Auto-detect shared entity translations in monorepos (if exists, use it; if not, no problem)
      '../../entities/locales/*_*.json',
    ],
    // Additional paths from workspace packages (e.g., shared entities)
    // Consumers can still configure via i18n.additionalPaths in dndev/vite config for custom paths
    // Example: ['../../packages/shared/locales/*_*.json']
    additional: [],
    framework: {
      eager: [`${I18N_PATHS.SOURCE_EAGER}/*_*.json`],
      lazy: [`${I18N_PATHS.SOURCE_LAZY}/*_*.json`],
    },
    extensions: ['.json'],
  },

  assets: {
    consumer: ['public/**/*'],
    fallback: ['manifest.json'],
    patterns: [
      'favicon.svg',
      'favicon.ico',
      'favicon-*.png',
      'logo.svg',
      'logo.png',
      'logo.webp',
      'logo.avif',
      'apple-touch-icon*.png',
      'android-chrome-*.png',
      // Generated from logo.svg (AssetDiscovery._generateMissingAssets) or the app's own
      'icon-*x*.png',
      DEFAULT_OG_IMAGE.slice(1),
      // Not manifest.json: the web app manifest is a build output on Next (the PWA step
      // rewrites it after this scan), so its scanned size would differ between a clean
      // build and a rebuild. The asset manifest's `manifest` reads it from disk instead.
    ],
    fonts: ['fonts/**/*.woff2', 'fonts/**/*.woff', 'fonts/**/*.ttf'],
    framework: ['packages/ui/assets/**/*'],
  },

  pwa: {
    consumer: [
      'public/manifest.json',
      'public/service-worker.js',
      'public/sw.js',
      'public/icon-192x192.png',
      'public/icon-512x512.png',
      'public/favicon.ico',
      'public/favicon.svg',
      'public/apple-touch-icon.png',
      'public/logo.svg',
    ],
    exclude: ['**/node_modules/**', '**/dist/**', '**/build/**'],
    extensions: ['.json', '.js', '.png', '.svg', '.ico'],
    framework: ['packages/ui/assets/**/*'],
  },

  globalIgnore: [
    '**/node_modules/**',
    '**/dist/**',
    '**/build/**',
    '**/.git/**',
    '**/coverage/**',
    '**/test/**',
  ],
};

// ===== BUNDLING CONFIGURATION =====
// Single source of truth for all bundling-related lists
// ⚠️ SYNC REQUIRED: When adding/removing optional features, also update:
//    - packages/cli/dependencies-matrix.json (scaffolding source of truth)
//    - Both files must list the same feature packages
/**
 * npm packages every functions bundle inlines (Firebase / Vercel Node bundles and Supabase
 * Edge bundles), never left to the deployed function's own install:
 * - `valibot`: the bundled schemas and the parser must be the same version.
 * - `i18next`: `createTextTranslator` (`@donotdev/core`, used by server capabilities) imports it;
 *   the browser shares the app's copy, a function has no other copy to rely on.
 * SSOT for core/config/functions/functions.js and tooling's bundle-edge-function.ts.
 */
export const FUNCTIONS_INLINED_PACKAGES = Object.freeze(['valibot', 'i18next']);

export const BUNDLING = {
  // Mandatory third-party dependencies - required for framework to function
  // These are always included in optimizeDeps.include
  // NOTE: @donotdev/* packages are NOT listed here — they are dynamically
  // detected from node_modules/@donotdev/ at config time (resolveConfig.js).
  // This avoids noise when a package isn't installed (e.g. firebase in supabase apps).
  mandatoryIncludes: [
    // React ecosystem
    'react',
    'react-dom',
    'react-router-dom',
    // State management
    'zustand',
    'zustand/middleware',
    // Icons
    'lucide-react',
    // Validation
    'valibot',
    // i18n
    'i18next',
    'i18next-browser-languagedetector',
    'react-i18next',
    // Data fetching
    '@tanstack/react-query',
    // Head management
    'react-helmet-async',
  ],

  // @donotdev/* feature packages that consumers may or may not install.
  // Used for unused feature exclusion in webpack externals.
  // Third-party optional deps (shiki, @tiptap/*) are auto-detected from
  // installed @donotdev packages' peerDependenciesMeta — see detectOptionalDeps.js
  // Auto-detected from installed @donotdev/*/package.json peerDependenciesMeta.
  // No hardcoded list — dependencies-matrix.json + package.json is the source of truth.
  // See scanInstalledPackageOptionals() in detectOptionalDeps.js.
  optionalFeatures: [],

  // Dependencies bundled into @donotdev/core
  coreBundled: [
    '@donotdev/types',
    '@donotdev/utils',
    '@donotdev/stores',
    '@donotdev/schemas',
    '@donotdev/hooks',
    '@donotdev/i18n',
    '@donotdev/config',
  ],

  // Packages that locate their .wasm with `new URL('x.wasm', import.meta.url)`: excluded
  // from Vite's dev dependency optimizer, which moves their JS to .vite/deps/ without the
  // .wasm (the request then gets index.html). Production builds (Rollup, Turbopack,
  // webpack) emit the .wasm as an asset and need nothing.
  // @jsquash/webp: the WebP encoder of @donotdev/crud image uploads (imageProcessing.ts)
  wasmPackages: ['@jsquash/webp'],

  // Build tools - not runtime dependencies, shouldn't be optimized
  buildTools: [
    'esbuild',
    '@esbuild/win32-x64',
    '@esbuild/darwin-x64',
    '@esbuild/linux-x64',
    '@esbuild/darwin-arm64',
    '@esbuild/linux-arm64',
    'vite',
    'rollup',
    'rollup-plugin-visualizer',
    '@vitejs/plugin-react',
    'vite-tsconfig-paths',
    'vite-plugin-pwa',
    'vite-plugin-compression2',
    'vite-plugin-node-polyfills',
    'fsevents',
    'postcss',
    'postcss-import',
    'postcss-nesting',
    'autoprefixer',
  ],

  // Build-time only packages - used during build/config, not at runtime
  // These should be excluded from transpilePackages in Next.js
  // Note: @donotdev/config is a subpackage of @donotdev/core, so it shouldn't be transpiled separately
  // Apps import from @donotdev/core/next, not @donotdev/config directly
  buildTimePackages: [],

  // Large optional dependencies - load when needed
  largeOptional: [
    '@sentry/react',
    'framer-motion',
    'stripe',
    '@tanstack/react-query',
    'shiki',
    '@tiptap/react',
    '@tiptap/starter-kit',
    '@tiptap/extension-placeholder',
    'sharp',
    'semver',
    'file-type',
  ],
};

// ===== SERVER-ONLY PACKAGES (for shimming/externalizing) =====
export const SERVER_ONLY_PACKAGES = [
  'firebase-admin',
  'gcp-metadata',
  'google-logging-utils',
  'payload',
  'undici',
  '@fastify/busboy',
  'image-size',
  '@donotdev/tooling',
  'fs',
  'path',
  'crypto',
  'net',
  'tls',
  'http',
  'https',
  'child_process',
  'os',
  'util',
  'stream',
  'buffer',
  'events',
  'querystring',
  'url',
  'zlib',
  'assert',
  'constants',
  'domain',
  'punycode',
  'string_decoder',
  'timers',
  'tty',
  'vm',
  'worker_threads',
  'cluster',
  'dgram',
  'dns',
  'http2',
  'inspector',
  'module',
  'perf_hooks',
  'process',
  'readline',
  'repl',
  'trace_events',
  'v8',
  'wasi',
];

// ===== SERVER-ONLY SUBPATH EXPORTS (for blocking in client code) =====
// These are @donotdev/core subpath exports that should never be bundled into client code
export const SERVER_ONLY_SUBPATHS = [
  '@donotdev/core/functions',
  '@donotdev/core/server',
];

// ===== CSS EXTRACTION PATTERNS =====
export const CSS_PATTERNS = {
  selectors: {
    class: /\.([a-zA-Z0-9-]+)/g,
    variable: /--[a-zA-Z0-9-]+/g,
    keyframe: /@keyframes\s+([a-zA-Z0-9-]+)/g,
  },

  themes: {
    themeClass: /(?::root\.|\.)([a-z][a-z0-9-]+)\s*\{([\s\S]*?)\}/gim,
    themeLabel: /--theme-label\s*:\s*['"]([^'"]+)['"]/,
    themeIcon: /--theme-icon\s*:\s*['"]([^'"]+)['"]/,
    themeIsDark: /--theme-is-dark\s*:\s*(0|1)/,
  },
};

/**
 * Font families every visitor's system provides: a font stack may name them without a
 * source (no package, no `appConfig.fonts` entry). The font plan
 * (fonts/buildFontPlan.js) fails the build on any other family it cannot source. CSS
 * generic families (`sans-serif`, `system-ui`, `ui-monospace`, …) are always allowed.
 * Compared case-insensitively.
 */
export const SYSTEM_FONT_FAMILIES = [
  // Apple
  '-apple-system',
  'BlinkMacSystemFont',
  'SF Pro',
  'SF Pro Text',
  'SF Pro Display',
  'SF Mono',
  'Helvetica Neue',
  'Helvetica',
  'Menlo',
  'Monaco',
  'Apple SD Gothic Neo',
  'Hiragino Sans',
  'Hiragino Kaku Gothic ProN',
  'PingFang SC',
  'PingFang TC',
  'Apple Color Emoji',
  // Windows
  'Segoe UI',
  'Segoe UI Emoji',
  'Segoe UI Symbol',
  'Cascadia Code',
  'Cascadia Mono',
  'Consolas',
  'Arial',
  'Georgia',
  'Times New Roman',
  'Times',
  'Courier New',
  'Courier',
  'Verdana',
  'Tahoma',
  'Trebuchet MS',
  'Malgun Gothic',
  'Yu Gothic',
  'Meiryo',
  'Microsoft YaHei',
  'Microsoft JhengHei',
  // Linux / Android
  'Liberation Sans',
  'Liberation Serif',
  'Liberation Mono',
  'DejaVu Sans',
  'DejaVu Serif',
  'DejaVu Sans Mono',
  'Ubuntu',
  'Cantarell',
  'Noto Sans',
  'Noto Serif',
  'Noto Color Emoji',
  'Droid Sans',
  'Droid Sans Mono',
];

/**
 * Locale code → fontsource unicode-range subset names.
 * Used to filter font files at build time to only include needed subsets.
 * 'latin' covers U+0000-00FF (+ a few typographic marks): enough for en, fr, de,
 * es, it, pt, nl and the Nordic languages. Letters such as Polish ł ą ś ż, Czech
 * ř ě, Hungarian ő ű, Romanian ș ț, Turkish ğ ş live in 'latin-ext' (U+0100-02BA…).
 * Empty array = system fonts (CJK/RTL), no fontsource subsets needed.
 */
export const LOCALE_TO_FONT_SUBSETS = {
  // Latin-script languages
  en: ['latin'],
  fr: ['latin'],
  es: ['latin'],
  de: ['latin'],
  it: ['latin'],
  pt: ['latin'],
  nl: ['latin'],
  da: ['latin'],
  sv: ['latin'],
  nb: ['latin'],
  fi: ['latin'],
  pl: ['latin', 'latin-ext'],
  cs: ['latin', 'latin-ext'],
  sk: ['latin', 'latin-ext'],
  hr: ['latin', 'latin-ext'],
  sl: ['latin', 'latin-ext'],
  hu: ['latin', 'latin-ext'],
  ro: ['latin', 'latin-ext'],
  et: ['latin', 'latin-ext'],
  lv: ['latin', 'latin-ext'],
  lt: ['latin', 'latin-ext'],
  mt: ['latin', 'latin-ext'],
  ga: ['latin'],
  ca: ['latin'],
  eu: ['latin'],
  gl: ['latin'],
  af: ['latin'],
  sw: ['latin'],
  tr: ['latin', 'latin-ext'],
  id: ['latin'],
  ms: ['latin'],
  tl: ['latin'],
  // Vietnamese (own subset)
  vi: ['latin', 'vietnamese'],
  // Cyrillic-script languages
  ru: ['latin', 'cyrillic'],
  bg: ['latin', 'cyrillic'],
  uk: ['latin', 'cyrillic'],
  sr: ['latin', 'latin-ext', 'cyrillic'],
  mk: ['latin', 'cyrillic'],
  be: ['latin', 'cyrillic'],
  // Greek
  el: ['latin', 'greek'],
  // CJK / RTL → system fonts, no fontsource subsets
  zh: [],
  ja: [],
  ko: [],
  ar: [],
  he: [],
  th: [],
  hi: [],
  bn: [],
  ta: [],
};

// ===== ESSENTIAL DEFAULTS =====
export const ESSENTIAL_THEMES = [
  {
    name: 'light',
    displayName: 'Light',
    icon: 'Sun',
    isDark: false,
  },
];

// ===== FAST-GLOB OPTIONS =====
export const GLOB_OPTIONS = {
  base: {
    absolute: true,
    onlyFiles: true,
    ignore: SCAN_PATTERNS.globalIgnore,
  },

  css: {
    absolute: true,
    onlyFiles: true,
    ignore: [...SCAN_PATTERNS.globalIgnore, '**/*.test.css'],
  },

  routes: {
    absolute: true,
    onlyFiles: true,
    ignore: [
      ...SCAN_PATTERNS.globalIgnore,
      '**/*.test.tsx',
      '**/*.stories.tsx',
    ],
  },

  i18n: {
    absolute: true,
    onlyFiles: true,
    ignore: SCAN_PATTERNS.globalIgnore,
  },

  assets: {
    absolute: true,
    onlyFiles: true,
    ignore: SCAN_PATTERNS.globalIgnore,
  },
};

// ===== HELPER FUNCTIONS =====

/**
 * Get scan patterns for a specific plugin type
 */
export function getPatternsFor(type, repoRoot = null) {
  const patterns = SCAN_PATTERNS[type];
  if (!patterns) {
    throw new Error(`Unknown pattern type: ${type}`);
  }

  if (repoRoot && patterns.framework) {
    return {
      ...patterns,
      framework: patterns.framework.map((pattern) => `${repoRoot}/${pattern}`),
    };
  }

  return patterns;
}

/**
 * Get fast-glob options for a specific plugin type
 */
export function getGlobOptionsFor(type) {
  return GLOB_OPTIONS[type] || GLOB_OPTIONS.base;
}
