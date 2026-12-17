'use client';
// packages/core/i18n/src/instance.vite.ts

/**
 * @fileoverview i18n instance management
 * @description Creates and manages the i18next instance with configuration.
 *
 * Lazy namespaces (utils/namespaceLoading): `changeLanguage` first loads the namespaces
 * in use in the target language (react-i18next does not reliably re-render when a backend
 * load completes after `languageChanged`); the rest of the current language loads when
 * the browser is idle; a component whose namespace is missing waits (useTranslation).
 *
 * @version 0.2.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

import i18next from 'i18next';
import type { i18n, Resource } from 'i18next';
import { initReactI18next } from 'react-i18next';

import { createSingleton } from '@donotdev/utils';

import { getI18nConfig } from './utils/config';
import {
  applyFirstVisitLanguage,
  getInitialLanguage,
} from './utils/initialLanguage';
import { I18nBackend } from './utils/i18nBackend';
import { installNamespaceLoading } from './utils/namespaceLoading';

// Global declaration moved to global.d.ts to avoid duplicate declaration errors

/**
 * Creates the i18next instance with all configuration and initialization
 * Uses the framework's singleton pattern for clean instance management
 *
 * HMR-safe: Store instance globally to survive module reloads
 */
const getI18nInstance = createSingleton((): i18n => {
  // Check if instance already exists globally (HMR safety)
  if (typeof globalThis !== 'undefined') {
    const existing = globalThis.__DNDEV_I18N_INSTANCE__;
    if (existing) {
      return existing;
    }
  }
  const instance = i18next.createInstance();

  // Get configuration
  const config = getI18nConfig();

  // Single backend — replaces PatternBackend + PatternBasedLoader + TranslationCache
  const backend = new I18nBackend();

  // Prepare resources
  const resources: Resource = {};
  config.languages.forEach((lang: string) => {
    resources[lang] = {};
  });

  // Add inline content (eager namespaces — all namespaces in Vite dev)
  const translationContent = config.content;
  if (translationContent) {
    Object.entries(translationContent).forEach(([namespace, langs]) => {
      Object.entries(langs).forEach(([lang, content]) => {
        if (!resources[lang]) resources[lang] = {};
        resources[lang][namespace] = content;
      });
    });
  }

  // Configure plugins — Backend MUST be registered via .use() before init
  instance.use(backend);
  instance.use(initReactI18next);

  // Next, first visit to an unprefixed URL: move to the visitor's language (cookie,
  // then browser languages) before anything reads the URL (no-op on Vite).
  applyFirstVisitLanguage(config.languages, config.fallback);

  // Initialize with all resources synchronously, in the page's language from the first
  // frame: Vite, the visitor's (one URL per page); Next, the URL's (fallback on the server).
  instance.init({
    lng: getInitialLanguage(config.languages, config.fallback),
    fallbackLng: config.fallback,
    supportedLngs: config.languages,
    // A copy: i18next adds every loaded namespace to `ns` in place, which grew the
    // config's eager list (a lazy namespace then read as eager)
    ns: [...config.eager],
    defaultNS: 'dndev',
    resources,
    partialBundledLanguages: true, // Backend loads lazy namespaces not in resources
    interpolation: { escapeValue: false },
    react: {
      useSuspense: false,
      bindI18n: 'languageChanged loaded',
      bindI18nStore: 'added removed',
    },
    debug: config.debug,
  });

  // Lazy namespaces: a language switch first loads the namespaces in use in the target
  // language; the browser loads the rest of the current language when idle
  installNamespaceLoading(instance);

  // Language preference restoration is handled by the language zustand store
  // (dndev-language-store persist + initialize sync)

  if (config.debug) {
    console.log('[i18n] Initialized:', {
      language: instance.language,
      namespaces: config.eager,
      languages: config.languages,
    });
  }

  // Store globally for HMR safety
  if (typeof globalThis !== 'undefined') {
    globalThis.__DNDEV_I18N_INSTANCE__ = instance;
  }

  return instance;
});

/**
 * Get the i18next instance
 * First call initializes the instance automatically
 * Subsequent calls return the same initialized instance
 */
export { getI18nInstance };
