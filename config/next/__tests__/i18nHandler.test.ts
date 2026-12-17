// packages/core/config/next/__tests__/i18nHandler.test.ts

/**
 * @fileoverview Next i18n config files: browser vs server content
 * @description The browser config (imported by the app's ClientLayout) carries the eager
 * namespaces inline and loads every other namespace from its own chunk; the server config
 * (generated layouts only) registers every translation for the server render. Decision
 * 2026-12-13-bundle-next-steps D3 A: shopkb's JS carried 180 KB of JSON, every namespace
 * of every language, on every page.
 *
 * @version 0.1.0
 * @since 0.4.3
 * @author AMBROISE PARK Consulting
 */

import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PathResolver } from '../../utils/PathResolver.js';
import {
  i18nNamespaceFileName,
  NextI18nHandler,
} from '../handlers/I18nHandler.js';

/** Discovery result: `dndev` eager, `home` and `entity-brand` lazy, two languages. */
const I18N_DATA = {
  mapping: {
    dndev: { fr: './dndev_fr.json', en: './dndev_en.json' },
    home: { fr: './src/locales/home_fr.json', en: './src/locales/home_en.json' },
    'entity-brand': { fr: './entities/locales/entity-brand_fr.json' },
  },
  supportedLanguages: ['fr', 'en'],
  eagerNamespaces: ['dndev'],
  fallbackLanguage: 'fr',
  timeZone: 'Europe/Paris',
  moneyFormat: {},
  content: {
    dndev: { fr: { save: 'Enregistrer' }, en: { save: 'Save' } },
    home: { fr: { title: 'Accueil </script>' }, en: { title: 'Home' } },
    'entity-brand': { fr: { name: 'Marque' } },
  },
  stats: {},
};

let appRoot: string;
let previousRoot: string | undefined;

beforeEach(() => {
  appRoot = mkdtempSync(join(tmpdir(), 'dndev-i18n-handler-'));
  // The generated modules are ESM
  writeFileSync(join(appRoot, 'package.json'), '{ "type": "module" }');
  mkdirSync(join(appRoot, 'src/config'), { recursive: true });
  const resolver = PathResolver.getInstance();
  previousRoot = resolver.getAppRoot();
  resolver.setAppRoot(appRoot);
  globalThis._DNDEV_CONFIG_ = undefined;
});

afterEach(() => {
  if (previousRoot) PathResolver.getInstance().setAppRoot(previousRoot);
  rmSync(appRoot, { recursive: true, force: true });
  globalThis._DNDEV_CONFIG_ = undefined;
});

/** Absolute path of a generated file. */
const configFile = (name: string) => join(appRoot, 'src/config', name);

/**
 * Evaluates the generated modules in plain Node, as Next's server does (the test runner
 * does not import files outside the repo), and returns what `script` writes as JSON.
 */
function runInNode(script: string): any {
  const url = (name: string) => JSON.stringify(pathToFileURL(configFile(name)).href);
  const code = script.replace(/IMPORT\(([^)]+)\)/g, (_, name) => `await import(${url(name)})`);
  return JSON.parse(
    execFileSync('node', ['--input-type=module', '-e', code]).toString()
  );
}

describe('Next i18n config files', () => {
  it('browser config: eager namespaces inline, the others as one import() per namespace and language', async () => {
    const handler = new NextI18nHandler({ debug: false });
    await handler.generateConfigFile(I18N_DATA);

    const browser = readFileSync(configFile('dndev-config-i18n.js'), 'utf8');
    expect(browser).toContain('"save": "Enregistrer"');
    // No lazy text in the browser config: only its loaders
    expect(browser).not.toContain('Accueil');
    expect(browser).not.toContain('Marque');
    expect(browser).toContain(`"fr": () => import('./${i18nNamespaceFileName('home', 'fr')}')`);
    expect(browser).toContain(
      `"fr": () => import('./${i18nNamespaceFileName('entity-brand', 'fr')}')`
    );
    // One file per lazy namespace and language, matching the apps' ignore rule
    for (const [namespace, language] of [
      ['home', 'fr'],
      ['home', 'en'],
      ['entity-brand', 'fr'],
    ]) {
      expect(i18nNamespaceFileName(namespace, language)).toMatch(/^dndev-config-.*\.js$/);
      expect(existsSync(configFile(i18nNamespaceFileName(namespace, language)))).toBe(true);
    }
    expect(existsSync(configFile(i18nNamespaceFileName('dndev', 'fr')))).toBe(false);

    const result = runInNode(`
      IMPORT(dndev-config-i18n.js);
      const i18n = globalThis._DNDEV_CONFIG_.i18n;
      const home = await i18n.loaders.home.fr();
      process.stdout.write(JSON.stringify({
        content: Object.keys(i18n.content),
        loaders: Object.keys(i18n.loaders),
        home: home.default,
        server: globalThis._DNDEV_CONFIG_.i18nServerContent ?? null,
      }));`);
    expect(result.content).toEqual(['dndev']);
    expect(result.loaders).toEqual(['home', 'entity-brand']);
    expect(result.home).toEqual(I18N_DATA.content.home.fr);
    expect(result.server).toBeNull();
  });

  it('server config: every translation on its own key, kept when the browser config runs again', async () => {
    const handler = new NextI18nHandler({ debug: false });
    await handler.generateConfigFile(I18N_DATA);

    // The SSR of client components evaluates the browser config in the same process
    // after the server config (another module instance: a copy, same directory)
    copyFileSync(configFile('dndev-config-i18n.js'), configFile('dndev-config-i18n-ssr.js'));
    const result = runInNode(`
      IMPORT(dndev-config-i18n-server.js);
      const before = globalThis._DNDEV_CONFIG_.i18nServerContent;
      IMPORT(dndev-config-i18n-ssr.js);
      process.stdout.write(JSON.stringify({
        before,
        after: globalThis._DNDEV_CONFIG_.i18nServerContent,
        browser: Object.keys(globalThis._DNDEV_CONFIG_.i18n.content),
      }));`);
    expect(result.before).toEqual(I18N_DATA.content);
    expect(result.after).toEqual(I18N_DATA.content);
    expect(result.browser).toEqual(['dndev']);
  });

  it('removes the namespace files of a previous run, keeps the other config files', async () => {
    writeFileSync(configFile(i18nNamespaceFileName('gone', 'fr')), 'export default {};');
    writeFileSync(configFile('dndev-config-route.js'), 'export default {};');
    await new NextI18nHandler({ debug: false }).generateConfigFile(I18N_DATA);
    expect(existsSync(configFile(i18nNamespaceFileName('gone', 'fr')))).toBe(false);
    expect(existsSync(configFile('dndev-config-route.js'))).toBe(true);
    expect(existsSync(configFile('dndev-config-i18n-server.js'))).toBe(true);
  });

  it('serves no API route (translations ship as modules)', () => {
    expect(new NextI18nHandler({ debug: false }).getAPIRewrites()).toEqual({
      beforeFiles: [],
      afterFiles: [],
      fallback: [],
    });
  });
});
