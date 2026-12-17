'use client';
// packages/core/i18n/src/hooks/useTranslation.ts

/**
 * @fileoverview useTranslation hook
 * @description React hook for accessing translation functionality
 *
 * @version 0.2.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

import type { TFunction, TOptions } from 'i18next';
import { createContext, createElement, use, useContext } from 'react';
import type { ReactNode } from 'react';
import { useTranslation as useI18NextTranslation } from 'react-i18next';

import { useIsClient } from '@donotdev/hooks';

import { getI18nInstance } from '../instance.vite';
import { getEagerNamespaces } from '../utils/config';
import {
  ingestTranslationScripts,
  prepareServerRender,
  requireNamespaces,
} from '../utils/namespaceLoading';
import type { TranslationRecorder } from '../utils/namespaceLoading';

/** Language of the current request (server render + hydration pass). */
const RequestLanguageContext = createContext<string | null>(null);

/** The current request's recorder of the lazy namespaces its server render reads. */
const TranslationRecorderContext = createContext<TranslationRecorder | null>(
  null
);

/**
 * Provides the request language to `useTranslation` for the server render and the
 * client's hydration pass. Rendered by the Next providers with the URL's language
 * (prefix, else the default language); the server and the browser read the same
 * URL, so both passes translate identically.
 *
 * `recorder` (server render): records the lazy namespaces the render reads, which the
 * Next providers put in the page's HTML for the hydration pass.
 *
 * @version 0.3.0
 * @since 0.1.50
 * @author AMBROISE PARK Consulting
 */
export function RequestLanguageProvider({
  language,
  recorder,
  children,
}: {
  language: string;
  recorder?: TranslationRecorder;
  children: ReactNode;
}) {
  return createElement(
    RequestLanguageContext.Provider,
    { value: language },
    createElement(
      TranslationRecorderContext.Provider,
      { value: recorder ?? null },
      children
    )
  );
}

/** Namespace separator of keys (`'crud:price.columnTitle'`), i18next's default. */
const NS_SEPARATOR = ':';

/**
 * Namespaces a `t` call reads besides the hook's: `options.ns`, or a key's `ns:` prefix.
 *
 * @param key - Translation key
 * @param options - `t` options
 */
function keyNamespaces(key: string, options: TOptions | undefined): string[] {
  const explicit = options?.ns;
  if (typeof explicit === 'string') return [explicit];
  if (Array.isArray(explicit)) return explicit as string[];
  const separator = key.indexOf(NS_SEPARATOR);
  return separator > 0 ? [key.slice(0, separator)] : [];
}

/**
 * DoNotDev default namespace for core framework translations
 * @public
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export const DNDEV_DEFAULT_NAMESPACE = 'dndev';

/**
 * Translation hook result interface
 * @public
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface UseTranslationResult {
  /** Translation function with interpolation support */
  t: TFunction;
  /** i18next instance for advanced usage (null during the server render and hydration pass) */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- why: exported signature; narrowing it is a breaking change for importers (deferred to a major, any-audit 2026-11-11)
  i18n: any;
  /**
   * Current language, available during the server render too: the request language
   * on the server and the hydration pass, then the live i18next language. Use it for
   * locale-aware formatting (prices, dates) so the first paint is final.
   */
  language: string;
  /** Whether translations are ready for use */
  ready: boolean;
  /** Whether language switching is in progress */
  isLoading: boolean;
  /** Whether i18n system is initializing */
  isInitializing: boolean;
}

/**
 * Primary translation hook for DoNotDev framework
 *
 * **Architecture**: Uses singleton pattern for clean instance management.
 * The singleton handles all initialization, this hook just provides the translation function.
 *
 * **SSR Safety**: The server render and the client's hydration pass translate in the
 * request language (RequestLanguageProvider). The server reads every translation
 * (Next's server i18n config) and records the lazy namespaces it used; the page's HTML
 * carries them and the hydration pass reads them first. Both passes produce the same
 * text, so the first paint is translated and hydration matches. After hydration the
 * live instance takes over; it starts in the same language (the URL's, see
 * getInitialLanguage).
 *
 * **Lazy namespaces**: in the browser, a namespace not loaded yet makes the component
 * wait (suspend, React `use`) until its chunk is there: never raw keys. In a navigation
 * (a transition) the current page stays meanwhile; elsewhere the nearest Suspense
 * boundary shows its fallback (the framework's dialogs, sheets and popovers have one
 * inside). A namespace with no translation file does not wait.
 *
 * **Performance**: Stable references, minimal re-renders, efficient memoization.
 *
 * @param namespace - Translation namespace (defaults to 'dndev' for framework components).
 *   Several namespaces: a key is looked up in each, in order (the first that has it wins),
 *   e.g. `[appNamespace, 'dndev']` lets an app override a framework template's keys
 *   without copying the others.
 * @returns Translation function, i18next instance, and ready state
 *
 * @example
 * ```tsx
 * // Framework components - use default 'dndev' namespace
 * const { t } = useTranslation();
 * return <button>{t('actions.save')}</button>; // → 'Save'
 * ```
 *
 * @example
 * ```tsx
 * // Application components - specify namespace
 * const { t } = useTranslation('products');
 * return <h1>{t('catalog.title')}</h1>; // → 'Product Catalog'
 * ```
 *
 * @example
 * ```tsx
 * // Interpolation
 * const { t } = useTranslation('user');
 * return <span>{t('greeting', { name: 'John' })}</span>; // → 'Hello John'
 * ```
 *
 * @example
 * ```tsx
 * // Array translations - use indexed access
 * const { t } = useTranslation('features');
 * const benefits = [0, 1, 2]
 *   .map(i => t(`benefits.${i}`))
 *   .filter(text => text && !text.startsWith('['));
 * ```
 *
 * @example
 * ```tsx
 * // App namespace first, framework defaults after (templates' `namespace` prop)
 * const { t } = useTranslation(['account', 'dndev']);
 * t('templates.profile.signOut'); // account's override, else dndev's text
 * ```
 *
 * @public
 *
 * @version 0.3.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export function useTranslation(
  namespace: string | string[] = DNDEV_DEFAULT_NAMESPACE
): UseTranslationResult {
  // SSR-safe client detection (Next.js requires this, Vite doesn't care)
  const isClient = useIsClient();

  // Get the singleton instance directly
  const instance = getI18nInstance();

  // Server render and hydration pass: pinned to the request language (same value on
  // both sides, from the provider's props), never the shared instance's live language.
  const requestLanguage = useContext(RequestLanguageContext);
  const recorder = useContext(TranslationRecorderContext);
  const namespaces = typeof namespace === 'string' ? [namespace] : namespace;

  if (typeof window === 'undefined') {
    // Server: every translation; the lazy namespaces read go to the page's HTML
    prepareServerRender(instance, namespaces);
    const language = requestLanguage ?? instance.language;
    if (recorder) for (const ns of namespaces) recorder.record(ns, language);
  } else {
    // Hydration pass: the server render's translations first (blocks streamed in too)
    if (!isClient) ingestTranslationScripts(instance);
    // A namespace not loaded yet: wait for it (suspend), never render keys
    const language = isClient
      ? instance.language
      : (requestLanguage ?? instance.language);
    // A list that waited once is always handed to `use` (then fulfilled: no suspend), so
    // the render after a suspend calls it again, as React requires
    const wait = requireNamespaces(instance, namespaces, language);
    if (wait) use(wait);
  }

  // Use react-i18next with the singleton instance. `nsMode: 'fallback'`: with several
  // namespaces a key missing in the first is looked up in the next ones (an app
  // namespace overriding framework keys, then the framework's), as the server render's
  // getFixedT below does. react-i18next's default reads the first namespace only.
  const [tRaw, i18n, ready] = useI18NextTranslation(namespace, {
    i18n: instance,
    nsMode: 'fallback',
  });

  const tInitial = isClient
    ? null
    : instance.getFixedT(requestLanguage ?? instance.language, namespace);

  // Create SSR-safe translation function
  // Supports: t(key), t(key, options), t(key, defaultValue), t(key, defaultValue, options)
  const t = (
    key: string,
    defaultValueOrOptions?: string | TOptions,
    options?: TOptions
  ) => {
    // Normalize 3-arg signature to options object
    const opts =
      typeof defaultValueOrOptions === 'string'
        ? { ...options, defaultValue: defaultValueOrOptions }
        : defaultValueOrOptions;

    // Server: a namespace read through the key (`ns:key`, `{ ns }`) goes to the HTML too
    if (recorder && typeof window === 'undefined') {
      const language = requestLanguage ?? instance.language;
      for (const ns of keyNamespaces(key, opts)) recorder.record(ns, language);
    }

    const result = tInitial ? tInitial(key, opts) : tRaw(key, opts);

    // Check if translation was found (i18next returns key when missing)
    if (typeof result === 'string' && result !== key) {
      return result;
    }

    // Translation missing, use fallback or key
    return opts?.defaultValue ?? key;
  };

  return {
    t: t as unknown as TFunction, // Type assertion needed: our wrapper supports more signatures than TFunction
    i18n: isClient ? i18n : null,
    language: isClient ? i18n.language : (requestLanguage ?? instance.language),
    ready: isClient ? ready : false,
    isLoading: isClient ? !ready : false,
    isInitializing: isClient ? !ready : false,
  };
}

/**
 * Convenience hook for DoNotDev framework components
 * Explicitly uses 'dndev' namespace for framework UI elements
 *
 * @returns Translation result scoped to framework namespace
 *
 * @example
 * ```tsx
 * // In framework components
 * const { t } = useDndevTranslation();
 * return <button>{t('buttons.signIn')}</button>;
 * ```
 *
 * @public
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export function useDndevTranslation(): UseTranslationResult {
  return useTranslation(DNDEV_DEFAULT_NAMESPACE);
}

/**
 * Hook to check if i18n is ready for use
 * Useful for conditional rendering based on translation readiness
 *
 * @returns boolean indicating if translations are ready
 *
 * @example
 * ```tsx
 * function MyComponent() {
 *   const isReady = useI18nReady();
 *
 *   if (!isReady) {
 *     return <Skeleton />;
 *   }
 *
 *   return <TranslatedContent />;
 * }
 * ```
 *
 * @public
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export function useI18nReady(): boolean {
  try {
    const instance = getI18nInstance();
    if (!instance.isInitialized) return false;

    // Language must be set (LanguageDetector runs during init)
    if (!instance.language) return false;

    // Check if all eager namespaces are loaded for current language
    const eagerNamespaces = getEagerNamespaces();
    return eagerNamespaces.every((ns) => instance.hasLoadedNamespace(ns));
  } catch {
    return false;
  }
}

/**
 * Type export for external usage
 * @public
 */
// REMOVED: UseTranslationResult export conflicts with react-i18next
