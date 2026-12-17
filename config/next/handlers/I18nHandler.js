/**
 * @fileoverview Next.js I18n Handler - Platform Adapter
 * @description Transforms the i18n data from I18nDiscovery into the Next.js config files,
 * the same split as the Vite plugin's build:
 * - `src/config/dndev-config-i18n.js` (browser and server, imported by the app's
 *   ClientLayout): the eager namespaces inline, every other namespace as a static
 *   `import()` loader of its own chunk; populates `globalThis._DNDEV_CONFIG_.i18n`.
 * - `src/config/dndev-config-i18n.<namespace>.<language>.js`: one lazy namespace in one
 *   language (`export default {…}`), framework texts merged with the app's overrides.
 * - `src/config/dndev-config-i18n-server.js` (server graph only, imported by the
 *   generated layouts and entity pages): every translation, registered on
 *   `globalThis._DNDEV_CONFIG_.i18nServerContent` for the server render.
 * Dev and production generate the same files: real files on disk, so `import()` works
 * in `next dev` (unlike Vite's virtual modules, which Vite dev inlines).
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

import { BaseNextHandler } from './BaseNextHandler.js';
import { CONFIG_KEYS, GENERATED_PATHS } from '../../constants.js';
import { I18nDiscovery } from '../../discovery/I18nDiscovery.js';
import { DEFAULT_OPTIONS } from '../../next/options.js';

/** Directory of the generated i18n config files, relative to the app root. */
const CONFIG_DIR = 'src/config';

/** Lazy namespace chunk file names: `dndev-config-i18n.<namespace>.<language>.js`. */
const NAMESPACE_FILE = /^dndev-config-i18n\..+\.[^.]+\.js$/;

/**
 * File name of one lazy namespace in one language. Matches the apps' ignore rule for
 * generated config files (`src/config/dndev-config-*.js`).
 *
 * @param {string} namespace - Namespace
 * @param {string} language - Language code
 * @returns {string} File name inside `src/config`
 */
export function i18nNamespaceFileName(namespace, language) {
  return `dndev-config-i18n.${namespace}.${language}.js`;
}

/**
 * The lazy (namespace, language) pairs: every discovered translation outside the eager
 * namespaces, in discovery order.
 *
 * @param {{ content?: Record<string, Record<string, unknown>>, eagerNamespaces: string[] }} i18nData
 * @returns {Array<{ namespace: string, language: string, file: string }>}
 */
function lazyTranslations({ content = {}, eagerNamespaces }) {
  const eager = new Set(eagerNamespaces);
  const pairs = [];
  for (const [namespace, languages] of Object.entries(content)) {
    if (eager.has(namespace)) continue;
    for (const language of Object.keys(languages)) {
      pairs.push({
        namespace,
        language,
        file: i18nNamespaceFileName(namespace, language),
      });
    }
  }
  return pairs;
}

export class NextI18nHandler extends BaseNextHandler {
  constructor(options = {}) {
    super(I18nDiscovery, options);
  }

  // === HANDLER CONFIGURATION ===

  getHandlerDefaults() {
    return {
      // Remove provider generation - follow Vite pattern
      generateI18nProvider: false,
      generateTranslationHooks: false,
      manifestPath: 'public/i18n-manifest.json',
      fallbackLanguage: 'en',
    };
  }

  createDiscovery(discoveryClass) {
    // Merge discovery defaults with handler options
    const mergedDiscoveryOptions = {
      ...DEFAULT_OPTIONS.discovery, // Base discovery defaults from config
      ...this.options, // Handler options override discovery defaults
      fallbackLanguage: this.options.fallbackLanguage, // I18n-specific override
    };
    return new discoveryClass(this.pathResolver, mergedDiscoveryOptions);
  }

  getHandlerName() {
    return 'I18n';
  }

  // Enterprise-grade: Log discovery results (business metrics, not process)
  logDiscoveryResults(i18nData) {
    const languages = i18nData.supportedLanguages || [];
    const namespaces =
      Object.keys(i18nData.mapping || {}).filter((ns) => ns !== 'default')
        .length || 0;

    this.logger.verbose(
      `I18n: ${languages.length} languages, ${namespaces} namespaces`
    );
  }

  // === DISCOVERY INTEGRATION ===

  async getDiscoveryData() {
    return await this.discovery.discoverTranslations();
  }

  getAPIRewrites() {
    // Translations ship as generated modules (config + per-namespace chunks): no API route
    return { beforeFiles: [], afterFiles: [], fallback: [] };
  }

  createManifestContent(i18nData) {
    return {
      languages: i18nData.supportedLanguages,
      namespaces: i18nData.allNamespaces,
      eagerNamespaces: i18nData.eagerNamespaces,
      fallbackLanguage: i18nData.fallbackLanguage,
      stats: i18nData.stats,
      generatedAt: new Date().toISOString(),
    };
  }

  getGenerationSummary(i18nData) {
    const stats = i18nData.stats || {};
    const totalNamespaces = stats.totalNamespaces || 0;
    const totalLanguages = stats.totalLanguages || 0;
    return `${totalNamespaces} namespaces, ${totalLanguages} languages`;
  }

  // === FILE GENERATION ===

  async generateSpecificFiles() {
    // Nothing beyond the config files (generateConfigFile) and the manifest (BaseNextHandler.generateFiles)
  }

  // === DIRECT CONFIG GENERATION ===

  async generateI18n() {
    const i18nData = await this.getDiscoveryData();
    await this.generateConfigFile(i18nData);
  }

  /**
   * Writes the browser config, one module per lazy namespace and language, and the
   * server module; removes the namespace modules of a previous run that no longer exist.
   *
   * @param {Object} i18nData - I18nDiscovery results
   */
  async generateConfigFile(i18nData) {
    await super.generateConfigFile(i18nData);

    const lazy = lazyTranslations(i18nData);
    const written = new Set();
    for (const { namespace, language, file } of lazy) {
      this.writeGeneratedFile(
        `${CONFIG_DIR}/${file}`,
        this.generateNamespaceContent(
          namespace,
          language,
          i18nData.content[namespace][language]
        ),
        `i18n ${namespace} (${language})`
      );
      written.add(file);
    }
    this.writeGeneratedFile(
      GENERATED_PATHS.next.configI18nServer,
      this.generateServerContent(i18nData),
      'DnDev i18n server config'
    );

    const dir = this.pathResolver.resolveAppPath(CONFIG_DIR);
    for (const file of this.pathResolver.readdirSync(dir)) {
      if (NAMESPACE_FILE.test(file) && !written.has(file)) {
        this.pathResolver.removeSync(`${dir}/${file}`);
      }
    }
  }

  /**
   * Browser + server config: eager namespaces inline, the others as `import()` loaders
   * (one chunk per namespace and language, fetched when a page needs it).
   *
   * @param {Object} i18nData - I18nDiscovery results
   * @returns {string} Module source
   */
  generateConfigContent(i18nData) {
    const {
      mapping,
      supportedLanguages,
      eagerNamespaces,
      fallbackLanguage,
      timeZone,
      moneyFormat,
      content = {},
    } = i18nData;

    const eagerContent = {};
    for (const namespace of eagerNamespaces) {
      if (content[namespace]) eagerContent[namespace] = content[namespace];
    }
    const loaders = {};
    for (const { namespace, language, file } of lazyTranslations(i18nData)) {
      loaders[namespace] ??= [];
      loaders[namespace].push(
        `    ${JSON.stringify(language)}: () => import('./${file}')`
      );
    }
    const loadersCode = Object.entries(loaders)
      .map(
        ([namespace, entries]) =>
          `  ${JSON.stringify(namespace)}: {\n${entries.join(',\n')}\n  }`
      )
      .join(',\n');

    return `// Auto-generated DnDev config by @donotdev/config
// Generated at: ${new Date().toISOString()}
// Populates _DNDEV_CONFIG_ with discovery results. Browser and server (the app's
// ClientLayout imports it): the eager namespaces inline, every other namespace loaded
// on demand from its own chunk. The server render reads every translation from
// dndev-config-i18n-server.js (generated layouts).

const i18nConfig = {
  mapping: ${JSON.stringify(mapping, null, 2)},
  languages: ${JSON.stringify(supportedLanguages, null, 2)},
  eager: ${JSON.stringify(eagerNamespaces, null, 2)},
  fallback: '${fallbackLanguage}',
  // The app's time zone (i18n.timeZone): getAppTimeZone() reads it, server and browser
  timeZone: ${JSON.stringify(timeZone)},
  // The app's money formats (i18n.moneyFormat): formatCurrency() reads them, server and browser
  moneyFormat: ${JSON.stringify(moneyFormat)},
  // Eager namespaces only (every language)
  content: ${JSON.stringify(eagerContent, null, 2)},
  storage: {
    type: 'localStorage',
    prefix: 'dndev_i18n_',
    ttl: 24 * 60 * 60 * 1000,
    encryption: false,
    maxSize: 5 * 1024 * 1024,
  },
  performance: {
    cacheSize: 100,
    errorCacheTTL: 30000,
  },
  manifest: {
    totalFiles: ${Object.keys(mapping).length},
    totalNamespaces: ${Object.keys(mapping).length},
    totalLanguages: ${supportedLanguages.length},
    eagerNamespaces: ${eagerNamespaces.length},
    generatedAt: new Date().toISOString(),
  },
  debug: ${this.options.debug},
};

// Lazy namespaces: one chunk per namespace and language (static import() calls)
const loaders = {
${loadersCode}
};

// Populate unified DnDev config for runtime access (universal CSR/SSR)
if (typeof globalThis !== 'undefined') {
  if (!globalThis._DNDEV_CONFIG_) {
    globalThis._DNDEV_CONFIG_ = {
      platform: 'nextjs',
      mode: typeof process !== 'undefined' && process.env.NODE_ENV === 'production' ? 'production' : 'development',
      version: '1.0.0',
      context: typeof window !== 'undefined' ? 'client' : 'server',
      timestamp: Date.now(),
    };
  }
  globalThis._DNDEV_CONFIG_.${CONFIG_KEYS.i18n} = { ...i18nConfig, loaders };
}

// Eager content and settings (dndev-config-i18n-server.js reads them)
export default i18nConfig;
`;
  }

  /**
   * One lazy namespace in one language (framework texts merged with the app's).
   *
   * @param {string} namespace - Namespace
   * @param {string} language - Language code
   * @param {unknown} translations - Texts
   * @returns {string} Module source
   */
  generateNamespaceContent(namespace, language, translations) {
    return `// Auto-generated by @donotdev/config - DO NOT EDIT
// Translations of "${namespace}" (${language}): a chunk dndev-config-i18n.js loads when a page needs it

export default ${JSON.stringify(translations ?? {})};
`;
  }

  /**
   * Server graph module: every translation (eager from the browser config, lazy from the
   * namespace modules), registered for the server render. Imported by the generated
   * layouts only, never by client code: the browser never downloads it.
   *
   * @param {Object} i18nData - I18nDiscovery results
   * @returns {string} Module source
   */
  generateServerContent(i18nData) {
    const lazy = lazyTranslations(i18nData);
    const imports = lazy
      .map(({ file }, index) => `import t${index} from './${file}';`)
      .join('\n');
    const byNamespace = {};
    lazy.forEach(({ namespace, language }, index) => {
      byNamespace[namespace] ??= [];
      byNamespace[namespace].push(`${JSON.stringify(language)}: t${index}`);
    });
    const entries = Object.entries(byNamespace)
      .map(
        ([namespace, languages]) =>
          `  ${JSON.stringify(namespace)}: { ${languages.join(', ')} },`
      )
      .join('\n');

    return `// Auto-generated by @donotdev/config - DO NOT EDIT
// Server graph only (generated layouts, entity pages): every translation, read
// synchronously by the server render (server components and the SSR of client
// components). Its own key, ${CONFIG_KEYS.i18nServerContent}: dndev-config-i18n.js, evaluated again
// for the SSR of client components in the same process, rewrites ${CONFIG_KEYS.i18n}.

import i18nConfig from './dndev-config-i18n.js';
${imports}

globalThis._DNDEV_CONFIG_.${CONFIG_KEYS.i18nServerContent} = {
  ...i18nConfig.content,
${entries}
};
`;
  }
}

export function createNextI18nHandler(options = {}) {
  return new NextI18nHandler(options);
}
