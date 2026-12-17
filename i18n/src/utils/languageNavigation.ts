'use client';
// packages/core/i18n/src/utils/languageNavigation.ts

/**
 * @fileoverview How a language switch opens the other language's URL
 * @description Next with 2+ languages: every language has its own URL (default
 * language at the root, others under their prefix). The language switchers live in
 * core, which cannot reach the app's router: NextJsAppProviders (@donotdev/ui) provides
 * a client-side navigation here, and a prefetch of the other language's page that the
 * switchers start on hover / focus. Without a provider (a tree outside the framework
 * providers) the switch is a document navigation and nothing is prefetched. Vite has no
 * language URLs: its switch changes the language in place (useLanguageSelector) and
 * never navigates.
 *
 * @version 0.3.0
 * @since 0.2.3
 * @author AMBROISE PARK Consulting
 */

import { createContext, createElement, useContext } from 'react';
import type { ReactNode } from 'react';

/**
 * Opens `url` (the current page in `language`) without reloading the document.
 *
 * @param url - Path + query + hash of the page in the target language
 * @param language - Target language code
 *
 * @version 0.1.0
 * @since 0.2.3
 */
export type LanguageNavigate = (url: string, language: string) => void;

/**
 * Prefetches `url` (the current page in `language`): the visitor points at that
 * language in a switcher, the click usually follows.
 *
 * @param url - Path + query + hash of the page in the target language
 * @param language - Target language code
 *
 * @version 0.1.0
 * @since 0.4.3
 */
export type LanguagePrefetch = (url: string, language: string) => void;

interface LanguageNavigation {
  navigate: LanguageNavigate;
  prefetch: LanguagePrefetch;
}

/** Outside the framework providers: a document navigation, nothing to prefetch. */
const documentNavigation: LanguageNavigation = {
  navigate: (url) => {
    window.location.assign(url);
  },
  prefetch: () => {},
};

const LanguageNavigationContext =
  createContext<LanguageNavigation>(documentNavigation);

/**
 * Provides the router navigation and prefetch the language switchers use (rendered by
 * NextJsAppProviders in @donotdev/ui; apps never render it).
 *
 * @version 0.2.0
 * @since 0.2.3
 * @author AMBROISE PARK Consulting
 */
export function LanguageNavigationProvider({
  navigate,
  prefetch,
  children,
}: {
  navigate: LanguageNavigate;
  prefetch: LanguagePrefetch;
  children: ReactNode;
}) {
  return createElement(
    LanguageNavigationContext.Provider,
    { value: { navigate, prefetch } },
    children
  );
}

/**
 * The navigation a language switch uses (router navigation under the framework
 * providers).
 *
 * @version 0.1.0
 * @since 0.2.3
 * @author AMBROISE PARK Consulting
 */
export function useLanguageNavigate(): LanguageNavigate {
  return useContext(LanguageNavigationContext).navigate;
}

/**
 * The prefetch a language switcher starts on hover / focus (router prefetch under the
 * framework providers, nothing outside them).
 *
 * @version 0.1.0
 * @since 0.4.3
 * @author AMBROISE PARK Consulting
 */
export function useLanguagePrefetch(): LanguagePrefetch {
  return useContext(LanguageNavigationContext).prefetch;
}
