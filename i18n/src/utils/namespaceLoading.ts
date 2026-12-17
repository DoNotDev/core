// packages/core/i18n/src/utils/namespaceLoading.ts

/**
 * @fileoverview Lazy namespace loading
 * @description The one place that decides when translations reach the i18next instance.
 * The browser keeps the eager namespaces inline (generated config); every other
 * namespace is a chunk per language (`config.loaders`, Vite and Next). Decision
 * 2026-12-13-bundle-next-steps D3 A:
 * - **Render** ({@link requireNamespaces}): a component whose namespace is not loaded
 *   waits (suspends) until it is, never shows keys. In a navigation (a transition) the
 *   current page stays meanwhile, progress bar on.
 * - **Server render → hydration** ({@link createTranslationRecorder},
 *   {@link ingestTranslationScripts}): the server renders from every translation
 *   ({@link prepareServerRender}), records the lazy namespaces it used, and the page's
 *   HTML carries them (`<script type="application/json" data-dndev-i18n>`, Next); the
 *   browser reads them before hydrating, so the first paint needs no request.
 * - **Idle** ({@link installNamespaceLoading}): the rest of the current language loads
 *   when the browser is idle.
 * - **Language switch** ({@link loadNamespacesInUse}): only the namespaces in use (asked
 *   for by a component since the page loaded) load before the switch; hovering a
 *   language picker starts it ahead.
 * - **Failed chunk** (a tab open across a deploy): the page reloads once, as Next does
 *   for a missing JS chunk; a second failure within a minute reaches the error boundary.
 *
 * @version 0.1.0
 * @since 0.4.3
 * @author AMBROISE PARK Consulting
 */

import type { Callback, i18n } from 'i18next';

import { preloadWhenIdle } from '@donotdev/components';
import { jsonScriptText } from '@donotdev/utils';

import {
  getEagerNamespaces,
  getFallbackLanguage,
  getServerTranslationContent,
  getTranslationContent,
  getTranslationLoaders,
  unwrapTranslationModule,
} from './config';

/** One namespace's texts in one language. */
type Translations = Record<string, unknown>;

/**
 * Attribute of the `<script type="application/json">` blocks carrying the translations a
 * server render used (`{ [language]: { [namespace]: texts } }`).
 *
 * @version 0.1.0
 * @since 0.4.3
 */
export const TRANSLATION_SCRIPT_ATTRIBUTE = 'data-dndev-i18n';

/** sessionStorage key: when the page last reloaded for a failed translation chunk. */
const RELOAD_KEY = 'dndev:i18n-chunk-reload';

/** A second failed chunk within this delay after a reload reaches the error boundary. */
const RELOAD_GUARD_MS = 60_000;

/** Namespaces a component asked for since the page loaded: the namespaces in use. */
const namespacesInUse = new Set<string>();

/** Chunk requests in flight, `language:namespace` → texts (settled ones leave). */
const fetches = new Map<string, Promise<Translations>>();

/** What a suspended render waits on, per bundle (same promise for every retry). */
const renderWaits = new Map<string, Promise<void>>();

/** Idle preloads, one function per language (preloadWhenIdle runs each once per page). */
const idlePreloads = new Map<string, () => Promise<void>>();

/** Server translation sets already copied into the shared instance. */
const installedServerContent = new WeakSet<object>();

/** Translation script blocks already read. */
const ingestedScripts = new WeakSet<Element>();
let seenScriptCount = 0;

const bundleKey = (language: string, namespace: string) =>
  `${language}:${namespace}`;

/** `language`, then the fallback language when it differs (fallback lookups read it). */
function languagesFor(language: string): string[] {
  const fallback = getFallbackLanguage();
  return language === fallback ? [language] : [language, fallback];
}

/** Adds one bundle without re-rendering every translated component (nobody reads it yet). */
function addBundle(
  instance: i18n,
  language: string,
  namespace: string,
  translations: unknown
): void {
  instance.addResourceBundle(language, namespace, translations, true, true, {
    silent: true,
  });
}

/**
 * Starts (or joins) the chunk request of one lazy bundle.
 *
 * @returns The texts, or `null` when the namespace has no chunk in that language
 */
export function fetchTranslations(
  namespace: string,
  language: string
): Promise<Translations> | null {
  const key = bundleKey(language, namespace);
  const pending = fetches.get(key);
  if (pending) return pending;
  const loader = getTranslationLoaders()[namespace]?.[language];
  if (!loader) return null;
  const request = loader()
    .then((mod) => unwrapTranslationModule(mod) as Translations)
    .finally(() => fetches.delete(key));
  fetches.set(key, request);
  return request;
}

/**
 * Puts one bundle in the instance: inline content at once, a chunk asynchronously.
 *
 * @returns The pending load, or `null` when the bundle is there (or does not exist)
 */
function loadBundle(
  instance: i18n,
  namespace: string,
  language: string
): Promise<void> | null {
  if (instance.hasResourceBundle(language, namespace)) return null;
  const inline = getTranslationContent()[namespace]?.[language];
  if (inline) {
    addBundle(instance, language, namespace, inline);
    return null;
  }
  return (
    fetchTranslations(namespace, language)?.then((translations) => {
      if (!instance.hasResourceBundle(language, namespace)) {
        addBundle(instance, language, namespace, translations);
      }
    }) ?? null
  );
}

/**
 * A translation chunk the render needs failed to load: almost always a tab open across
 * a deploy (the chunk's hashed name is gone). Reloads the page once, as Next does for a
 * missing JS chunk, and keeps the render waiting meanwhile (no keys, no error flash). A
 * second failure within {@link RELOAD_GUARD_MS} (offline, host down), or no
 * sessionStorage to guard the loop, rejects: the error boundary shows it.
 */
function recoverFromFailedChunk(error: unknown): Promise<never> {
  const now = Date.now();
  let reloading = false;
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (now - last > RELOAD_GUARD_MS) {
      window.sessionStorage.setItem(RELOAD_KEY, String(now));
      reloading = true;
    }
  } catch {
    // No sessionStorage (privacy mode): a reload could loop, the error boundary shows it
  }
  if (!reloading) return Promise.reject(error);
  window.location.reload();
  return new Promise<never>(() => {});
}

/** Reads every translation block of the page not read yet. */
function readTranslationScripts(instance: i18n): void {
  seenScriptCount = document.scripts.length;
  for (const script of document.querySelectorAll(
    `script[${TRANSLATION_SCRIPT_ATTRIBUTE}]`
  )) {
    if (ingestedScripts.has(script)) continue;
    ingestedScripts.add(script);
    const payload = JSON.parse(script.textContent ?? '') as Record<
      string,
      Record<string, Translations>
    >;
    for (const [language, namespaces] of Object.entries(payload)) {
      for (const [namespace, translations] of Object.entries(namespaces)) {
        if (!instance.hasResourceBundle(language, namespace)) {
          addBundle(instance, language, namespace, translations);
        }
      }
    }
  }
}

/**
 * Reads the translation blocks the server render put in the page (Next), the ones
 * streamed after the first paint included, before a hydration pass translates. Cheap
 * when no script arrived since the last call (one length check).
 *
 * @param instance - The i18next instance
 *
 * @version 0.1.0
 * @since 0.4.3
 */
export function ingestTranslationScripts(instance: i18n): void {
  if (typeof document === 'undefined') return;
  if (document.scripts.length === seenScriptCount) return;
  readTranslationScripts(instance);
}

/**
 * What renders waited for, per language and namespace list: the pending promise, kept once
 * fulfilled (marked `status: 'fulfilled'`, so React's `use` reads it synchronously). A list
 * that waited once is always returned: the render after a suspend calls `use` again, as React
 * requires; a list that never waited is never handed to `use` (no extra `use` in renders that
 * never suspend).
 */
const renderGroups = new Map<string, Promise<void> & { status?: string; value?: undefined }>();

/**
 * Browser render: records `namespaces` as in use and returns what the render passes to
 * React's `use`, or `null` when it waits for nothing. Translation blocks of the server
 * render are read first. A missing bundle: a promise of the missing bundles (the component
 * suspends, never shows keys). A list that waited once keeps returning its promise, then
 * fulfilled, so the render after the suspend calls `use` again (React refuses a replay that
 * stops calling it). A namespace without any translation file waits for nothing.
 *
 * @param instance - The i18next instance
 * @param namespaces - Namespaces the component reads
 * @param language - Language of this render (the request's during hydration)
 * @returns The thenable to pass to `use`, or `null` (nothing to wait for, never waited)
 *
 * @version 0.1.0
 * @since 0.4.3
 */
export function requireNamespaces(
  instance: i18n,
  namespaces: readonly string[],
  language: string
): Promise<void> | null {
  for (const namespace of namespaces) namespacesInUse.add(namespace);
  const key = `${language}|${namespaces.join(',')}`;
  const waited = renderGroups.get(key);
  if (waited) return waited;
  const languages = languagesFor(language);
  const loaders = getTranslationLoaders();
  const inline = getTranslationContent();
  // Missing: not in the instance while a source exists (a namespace without any
  // translation file in that language is never missing, and costs one lookup)
  const missing = (namespace: string) =>
    languages.some(
      (lng) =>
        !instance.hasResourceBundle(lng, namespace) &&
        Boolean(loaders[namespace]?.[lng] ?? inline[namespace]?.[lng])
    );
  if (!namespaces.some(missing)) return null;

  if (typeof document !== 'undefined') readTranslationScripts(instance);
  const waits: Promise<void>[] = [];
  for (const namespace of namespaces) {
    for (const lng of languages) {
      const key = bundleKey(lng, namespace);
      let wait = renderWaits.get(key);
      if (!wait) {
        const load = loadBundle(instance, namespace, lng);
        if (!load) continue;
        wait = load
          .catch(recoverFromFailedChunk)
          .finally(() => renderWaits.delete(key));
        renderWaits.set(key, wait);
      }
      waits.push(wait);
    }
  }
  if (waits.length === 0) return null;
  const combined: Promise<void> & { status?: string; value?: undefined } =
    Promise.all(waits).then(() => undefined);
  renderGroups.set(key, combined);
  // The rejection reaches the render through `use` (error boundary); not unhandled here
  void combined.then(
    () => {
      combined.status = 'fulfilled';
      combined.value = undefined;
    },
    () => undefined
  );
  return combined;
}

/**
 * Loads the namespaces in use (asked for by a component since the page loaded) in
 * `language` and its fallback: what a switch to `language` needs, before it happens.
 * Never rejects: a failed chunk is left to the render that needs it.
 *
 * @param instance - The i18next instance
 * @param language - Target language
 *
 * @version 0.1.0
 * @since 0.4.3
 */
export async function loadNamespacesInUse(
  instance: i18n,
  language: string
): Promise<void> {
  const loads: Promise<void>[] = [];
  for (const namespace of namespacesInUse) {
    for (const lng of languagesFor(language)) {
      const load = loadBundle(instance, namespace, lng);
      if (load) loads.push(load.catch(() => undefined));
    }
  }
  await Promise.all(loads);
}

/** Every lazy namespace of `language`, failures left to the render that needs them. */
async function loadLanguage(instance: i18n, language: string): Promise<void> {
  const loads: Promise<void>[] = [];
  for (const namespace of Object.keys(getTranslationLoaders())) {
    const load = loadBundle(instance, namespace, language);
    if (load) loads.push(load.catch(() => undefined));
  }
  await Promise.all(loads);
}

/**
 * Browser instance setup, called once after `init`:
 * - a language switch first loads the namespaces in use in the target language, so the
 *   page re-renders in it at once (react-i18next does not re-render reliably when a
 *   backend load completes after `languageChanged`);
 * - the rest of the current language loads when the browser is idle (each language
 *   once per page), so a drawer or dialog opened later rarely waits.
 *
 * @param instance - The i18next instance (initialised)
 *
 * @version 0.1.0
 * @since 0.4.3
 */
export function installNamespaceLoading(instance: i18n): void {
  const switchLanguage = instance.changeLanguage.bind(instance);
  instance.changeLanguage = async (lng?: string, callback?: Callback) => {
    if (lng) await loadNamespacesInUse(instance, lng);
    return switchLanguage(lng, callback);
  };

  if (typeof window === 'undefined') return;
  const preloadWhenIdleIn = (language: string | undefined) => {
    if (!language) return;
    let preload = idlePreloads.get(language);
    if (!preload) {
      preload = () => loadLanguage(instance, language);
      idlePreloads.set(language, preload);
    }
    preloadWhenIdle(preload);
  };
  preloadWhenIdleIn(instance.language);
  instance.on('languageChanged', preloadWhenIdleIn);
}

/**
 * Server render (SSR of client components): copies every translation into the shared
 * instance, once per translation set (a regenerated set in `next dev` is copied again).
 * Without the server translations (`dndev-config-i18n-server.js` not loaded) a lazy
 * namespace cannot render: throws rather than ship keys.
 *
 * @param instance - The i18next instance
 * @param namespaces - Namespaces the component reads
 * @throws When a lazy namespace is read and the server translations are not registered
 *
 * @version 0.1.0
 * @since 0.4.3
 */
export function prepareServerRender(
  instance: i18n,
  namespaces: readonly string[]
): void {
  const content = getServerTranslationContent();
  if (!content) {
    const loaders = getTranslationLoaders();
    const lazy = namespaces.find((namespace) => loaders[namespace]);
    if (lazy) {
      throw new Error(
        `[i18n] Server render: "${lazy}" is a lazy namespace and the server translations are not loaded. Import the generated src/config/dndev-config-i18n-server.js in the root layout (the generated layouts do).`
      );
    }
    return;
  }
  if (installedServerContent.has(content)) return;
  installedServerContent.add(content);
  for (const [namespace, languages] of Object.entries(content)) {
    for (const [language, translations] of Object.entries(languages)) {
      addBundle(instance, language, namespace, translations);
    }
  }
}

/**
 * Records the lazy namespaces one server render reads, so the page's HTML carries their
 * texts for the hydration pass (Next: NextJsAppProviders emits them with
 * `useServerInsertedHTML`). One recorder per request.
 *
 * @version 0.1.0
 * @since 0.4.3
 */
export interface TranslationRecorder {
  /**
   * Records `namespace` as read in `language` (and its fallback). Eager namespaces (in
   * the browser config already) and unknown ones are skipped.
   */
  record(namespace: string, language: string): void;
  /**
   * JSON text (`{ [language]: { [namespace]: texts } }`, script-safe) of the bundles
   * recorded since the last call, `null` when there is none.
   */
  takeScriptText(): string | null;
}

/**
 * New {@link TranslationRecorder} (one per server request).
 *
 * @version 0.1.0
 * @since 0.4.3
 */
export function createTranslationRecorder(): TranslationRecorder {
  const seen = new Set<string>();
  let pending: Array<[language: string, namespace: string]> = [];
  return {
    record(namespace, language) {
      for (const lng of languagesFor(language)) {
        const key = bundleKey(lng, namespace);
        if (seen.has(key)) continue;
        seen.add(key);
        if (getEagerNamespaces().includes(namespace)) continue;
        if (!getServerTranslationContent()?.[namespace]?.[lng]) continue;
        pending.push([lng, namespace]);
      }
    },
    takeScriptText() {
      const content = getServerTranslationContent();
      if (pending.length === 0 || !content) return null;
      const payload: Record<string, Record<string, unknown>> = {};
      for (const [language, namespace] of pending) {
        payload[language] ??= {};
        payload[language][namespace] = content[namespace]?.[language];
      }
      pending = [];
      return jsonScriptText(payload);
    },
  };
}
