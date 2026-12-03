// packages/core/i18n/src/utils/initialLanguage.ts

/**
 * @fileoverview Language of a render
 * @description Next with 2+ languages: the URL carries the language, the default
 * language at the root, every other language under its prefix (`/en/…`, see languagePath
 * in @donotdev/utils). The browser instance starts in the URL's language and server
 * renders take it from the URL too (RequestLanguageProvider in NextJsAppProviders); the
 * language cookie and the browser languages pick the visitor's language on a first visit
 * to an unprefixed URL (generated proxy.ts). Vite: one URL per page, the language is
 * the visitor's, client-side (language cookie > earlier persisted choice > browser
 * languages > fallback), and a switch changes it in place (language store).
 *
 * @version 0.3.0
 * @since 0.1.50
 * @author AMBROISE PARK Consulting
 */

import {
  getCookie,
  isMultilingual,
  isVite,
  LANGUAGE_COOKIE,
  parseAcceptLanguage,
  readCookieValue,
  resolveLanguage,
  resolveLanguageRoute,
  splitLanguagePath,
} from '@donotdev/utils';
import type { LanguageRouting } from '@donotdev/utils';

import { getI18nConfig } from './config';

/** zustand persist key of the language store (stores/templates/languageStore). */
const PERSISTED_LANGUAGE_KEY = 'dndev-language-store';

function persistedLanguage(): string | null {
  try {
    const raw = localStorage.getItem(PERSISTED_LANGUAGE_KEY);
    if (!raw) return null;
    const lng = JSON.parse(raw)?.state?.currentLanguage;
    return typeof lng === 'string' ? lng : null;
  } catch {
    return null;
  }
}

/**
 * The app's languages and the one served at the root (the i18n fallback language).
 *
 * @version 0.1.0
 * @since 0.2.3
 * @author AMBROISE PARK Consulting
 */
export function getLanguageRouting(): LanguageRouting {
  const config = getI18nConfig();
  return { languages: config.languages, defaultLanguage: config.fallback };
}

/**
 * Whether the app has one URL per language: Next with 2+ languages. Vite apps are one
 * URL per page whatever their languages: the language lives in the language store
 * (client-side), never in the URL.
 *
 * @param languages - Language codes the app ships
 *
 * @version 0.1.0
 * @since 0.3.14
 * @author AMBROISE PARK Consulting
 */
export function hasLanguageUrls(languages: readonly string[]): boolean {
  return !isVite() && isMultilingual(languages);
}

/** The visitor's stored choice (language cookie, else an earlier persisted one) and
 * browser languages. */
function visitorPreference(): {
  stored: string | null;
  preferred: readonly string[];
} {
  return {
    stored: getCookie(LANGUAGE_COOKIE) ?? persistedLanguage(),
    preferred: navigator.languages ?? [navigator.language],
  };
}

/**
 * Language the i18n instance is initialised with, the fallback on the server (server
 * renders use RequestLanguageProvider). In the browser: Vite, the visitor's (language
 * cookie > earlier persisted choice > browser languages > fallback); Next, the URL's.
 *
 * @param languages - Supported language codes
 * @param fallback - App fallback language (served at the root)
 *
 * @version 0.3.0
 * @since 0.1.50
 * @author AMBROISE PARK Consulting
 */
export function getInitialLanguage(
  languages: readonly string[],
  fallback: string
): string {
  if (typeof window === 'undefined') return fallback;
  if (isVite()) {
    return resolveLanguage({
      supported: languages,
      fallback,
      ...visitorPreference(),
    });
  }
  return splitLanguagePath(window.location.pathname, {
    languages,
    defaultLanguage: fallback,
  }).language;
}

/**
 * Next, in the browser: on a first visit to an unprefixed URL, move to the visitor's
 * language before the i18n instance reads the URL. Same rule as the generated proxy
 * (language cookie, then browser languages); `/<default>/…` drops its prefix. Replaces
 * the history entry, no reload. No-op on the server, on Vite (one URL per page) and in
 * one-language apps.
 *
 * @param languages - Supported language codes
 * @param fallback - App fallback language (served at the root)
 *
 * @version 0.2.0
 * @since 0.2.3
 * @author AMBROISE PARK Consulting
 */
export function applyFirstVisitLanguage(
  languages: readonly string[],
  fallback: string
): void {
  if (typeof window === 'undefined' || isVite()) return;
  const decision = resolveLanguageRoute(
    window.location.pathname,
    visitorPreference(),
    { languages, defaultLanguage: fallback }
  );
  if (decision.type !== 'redirect') return;
  window.history.replaceState(
    window.history.state,
    '',
    `${decision.location}${window.location.search}${window.location.hash}`
  );
}

/**
 * Visitor language of a request, from its `Cookie` and `Accept-Language` headers:
 * language cookie > Accept-Language > fallback. Picks the language of a first visit
 * only (where to redirect an unprefixed URL); renders take the language from the URL.
 *
 * @param cookieHeader - The request's `Cookie` header
 * @param acceptLanguage - The request's `Accept-Language` header
 *
 * @version 0.2.0
 * @since 0.1.50
 * @author AMBROISE PARK Consulting
 */
export function getRequestLanguage(
  cookieHeader: string | null | undefined,
  acceptLanguage: string | null | undefined
): string {
  const config = getI18nConfig();
  return resolveLanguage({
    supported: config.languages,
    fallback: config.fallback,
    stored: readCookieValue(cookieHeader, LANGUAGE_COOKIE),
    preferred: parseAcceptLanguage(acceptLanguage),
  });
}
