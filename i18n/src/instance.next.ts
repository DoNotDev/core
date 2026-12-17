'use client';
// packages/core/i18n/src/instance.next.ts

/**
 * @fileoverview i18n instance management - Next.js SSR-safe version
 * @description Creates and manages the i18next instance without browser-only LanguageDetector.
 *
 * This version avoids top-level imports of browser-only modules that break SSR.
 * Language detection is done manually on client-side only.
 *
 * Lazy namespaces: same loading as the Vite version (utils/namespaceLoading).
 *
 * @version 0.2.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

import i18next from 'i18next';
// NO LanguageDetector import - causes SSR issues
import type { i18n, Resource } from 'i18next';
import { initReactI18next } from 'react-i18next';

import { createSingleton } from '@donotdev/utils';

import { getI18nConfig } from './utils/config';
import { I18nBackend } from './utils/i18nBackend';
import { getInitialLanguage } from './utils/initialLanguage';
import { installNamespaceLoading } from './utils/namespaceLoading';

// Global declaration moved to global.d.ts to avoid duplicate declaration errors

/**
 * Creates the i18next instance with all configuration and initialization
 * Uses the framework's singleton pattern for clean instance management
 *
 * SSR-safe: No browser-only module imports at top level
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

  // Add inline content (eager namespaces)
  const translationContent = config.content;
  if (translationContent) {
    Object.entries(translationContent).forEach(([namespace, langs]) => {
      Object.entries(langs).forEach(([lang, content]) => {
        if (!resources[lang]) resources[lang] = {};
        resources[lang][namespace] = content;
      });
    });
  }

  // Initial language: the URL's (fallback on the server; the proxy already moved a
  // first visit to the visitor's language)
  const detectedLanguage = getInitialLanguage(
    config.languages,
    config.fallback
  );

  // Configure - NO LanguageDetector plugin (SSR-unsafe)
  instance.use(backend);
  instance.use(initReactI18next);

  // Initialize with detected/fallback language
  instance.init({
    lng: detectedLanguage, // Set explicitly instead of relying on LanguageDetector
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

  if (config.debug) {
    console.log('[i18n] Initialized (Next.js SSR-safe):', {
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
