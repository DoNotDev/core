'use client';
// packages/core/i18n/src/utils/languageSelector.ts

/**
 * @fileoverview Language selector utility
 * @description Language selector utility hook for managing language selection.
 * Reads from the zustand language store when ready, falls back to i18next direct access otherwise.
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

import { isRTLLanguage } from '@donotdev/components';
import type { PreloadIntentProps } from '@donotdev/components';
import { useLanguageStore } from '@donotdev/stores';
import type { LanguageData } from '@donotdev/types';
import {
  LANGUAGE_COOKIE,
  localizePath,
  setCookie,
  splitLanguagePath,
} from '@donotdev/utils';

import { useTranslation } from '../hooks/useTranslation';
import { getI18nInstance } from '../instance.vite';
import { getLanguageRouting, hasLanguageUrls } from './initialLanguage';
import { useLanguageNavigate, useLanguagePrefetch } from './languageNavigation';
import type { LanguageNavigate } from './languageNavigation';
import { getSupportedLanguages } from './languages';
import { loadNamespacesInUse } from './namespaceLoading';

/** Next with 2+ languages: the current page's URL in `lng` (`/en/…`, the root for the default language). */
function languageUrl(lng: string): string {
  const routing = getLanguageRouting();
  const { path } = splitLanguagePath(window.location.pathname, routing);
  return `${localizePath(path, lng, routing)}${window.location.search}${window.location.hash}`;
}

/**
 * Next with 2+ languages: open the current page in another language, its URL. Records
 * the choice in the language cookie first, so the proxy does not send the visitor back.
 * Client-side through the Next router (LanguageNavigationProvider): the page re-renders
 * in that language, no document reload.
 */
function openInLanguage(lng: string, navigate: LanguageNavigate): void {
  setCookie(LANGUAGE_COOKIE, lng, { sameSite: 'lax' });
  navigate(languageUrl(lng), lng);
}

/**
 * Loads the translations a switch to `language` needs: the namespaces in use (asked for
 * by a component since the page loaded), in that language. A switch waits for them
 * (`changeLanguage` does it too); the language pickers start it on hover / focus.
 * Never rejects (a failed chunk is left to the render that needs it).
 *
 * @param language - Target language code
 *
 * @version 0.1.0
 * @since 0.4.3
 * @author AMBROISE PARK Consulting
 */
export function preloadLanguage(language: string): Promise<void> {
  return loadNamespacesInUse(getI18nInstance(), language);
}

/**
 * Language selector utility hook
 *
 * Provides shared logic for all language selector components including
 * language list, current language detection, language switching, and
 * loading state management.
 *
 * Uses the zustand language store when initialized, with transparent
 * fallback to direct i18next access for resilience.
 *
 * @returns Language selector state and actions
 *
 * @example
 * ```tsx
 * const { languages, currentLanguage, changeLanguage, isLoading } = useLanguageSelector();
 *
 * return (
 *   <select onChange={(e) => changeLanguage(e.target.value)}>
 *     {languages.map(lang => (
 *       <option key={lang.code} value={lang.code}>
 *         {lang.name}
 *       </option>
 *     ))}
 *   </select>
 * );
 * ```
 *
 * @public
 *
 * @version 0.4.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export function useLanguageSelector() {
  const storeReady = useLanguageStore((s) => s.isReady);
  const storeLanguage = useLanguageStore((s) => s.currentLanguage);
  const storeLanguages = useLanguageStore((s) => s.availableLanguages);
  const storeLoading = useLanguageStore((s) => s.isLoading);

  // Before the store is ready: useTranslation's language, the request language on the server
  // and in the hydration pass, i18next's after. It was 'en' there, so a French page's server
  // HTML offered "Français" and the browser then swapped it for "English" (owner 2026-12-06).
  const { language } = useTranslation('dndev');

  const currentLanguage = storeReady ? storeLanguage : language;

  // Use store languages if populated, otherwise fall back to config
  const languages: LanguageData[] =
    storeLanguages.length > 0 ? storeLanguages : getSupportedLanguages();

  const isLoading = storeReady ? storeLoading : false;
  const navigateToLanguage = useLanguageNavigate();
  const prefetchLanguagePage = useLanguagePrefetch();

  /**
   * Change the current language
   *
   * Next with 2+ languages, every language has its own URL: navigates (client-side) to
   * the current page's URL in `lng`. Vite (one URL per page) and one-language apps:
   * changes it in place through the language store (i18next sync, DOM attributes,
   * language cookie, persistence), or i18next directly while the store is not ready.
   * The URL does not change.
   *
   * @param lng - Language code to switch to
   * @returns Promise that resolves when language change is complete
   */
  const changeLanguage = async (lng: string): Promise<void> => {
    if (
      typeof window !== 'undefined' &&
      hasLanguageUrls(getLanguageRouting().languages)
    ) {
      openInLanguage(lng, navigateToLanguage);
      return;
    }

    const store = useLanguageStore.getState();

    if (store.isReady) {
      // Store is initialized — delegates to i18next + DOM + persist
      await store.setLanguage(lng);
    } else {
      // Fallback: direct i18next access (before store initializes)
      const instance = getI18nInstance();
      await instance.changeLanguage(lng);

      if (typeof document !== 'undefined') {
        document.documentElement.lang = lng;
        document.documentElement.dir = isRTLLanguage(lng) ? 'rtl' : 'ltr';
      }
    }
  };

  /**
   * The visitor points at `lng` in a picker (hover, focus, touch): its translations in
   * use start loading, and (Next, language URLs) the router prefetches its page, so the
   * click that usually follows switches at once.
   */
  const preloadIntent = (lng: string): PreloadIntentProps => {
    const run = () => {
      if (lng === currentLanguage) return;
      void preloadLanguage(lng);
      if (hasLanguageUrls(getLanguageRouting().languages)) {
        prefetchLanguagePage(languageUrl(lng), lng);
      }
    };
    return { onPointerEnter: run, onFocus: run, onTouchStart: run };
  };

  // Determine selector mode based on language count
  const mode =
    languages.length <= 1
      ? 'none'
      : languages.length === 2
        ? 'toggle'
        : 'dropdown';

  // For toggle mode: the language to switch to
  const otherLanguage =
    mode === 'toggle'
      ? (languages.find((l) => l.id !== currentLanguage) ?? null)
      : null;

  return {
    /** Array of supported languages with code, name, flag, and native name */
    languages,
    /** Current active language code */
    currentLanguage,
    /** Function to change the current language */
    changeLanguage,
    /** Props for a control leading to a language (spread them): load it ahead on intent */
    preloadIntent,
    /** Whether a language change is in progress */
    isLoading,
    /** Selector mode: 'none' (0-1 langs), 'toggle' (2 langs), 'dropdown' (3+ langs) */
    mode,
    /** For toggle mode: the inactive language to switch to */
    otherLanguage,
  };
}
