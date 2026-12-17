// packages/core/i18n/src/index.ts

/**
 * @fileoverview i18n package
 * @description Internationalization utilities and components
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

// External API - what framework consumers import
export {
  RequestLanguageProvider,
  useTranslation,
  useI18nReady,
} from './hooks/useTranslation';
export { getI18nInstance } from './instance.vite';

// Components (language selectors, translation components, etc.)
export * from './components';

// Utils
export { preloadLanguage, useLanguageSelector } from './utils/languageSelector';
export {
  LanguageNavigationProvider,
  useLanguageNavigate,
  useLanguagePrefetch,
} from './utils/languageNavigation';
export type {
  LanguageNavigate,
  LanguagePrefetch,
} from './utils/languageNavigation';
// Server render → hydration: the lazy namespaces a server render read, in the page's HTML
export {
  createTranslationRecorder,
  TRANSLATION_SCRIPT_ATTRIBUTE,
} from './utils/namespaceLoading';
export type { TranslationRecorder } from './utils/namespaceLoading';
export { getSupportedLanguages } from './utils/languages';
export {
  getLanguageRouting,
  getRequestLanguage,
  hasLanguageUrls,
} from './utils/initialLanguage';

// Flag component and utilities (bundled from assets)
export { Flag, getFlagCodes, hasFlag } from './flags';

// Country data (derived from languages with country codes)
export { COUNTRIES, getCountries, type CountryData } from './utils/constants';

// Language constants (for testing/debugging)
export { LANGUAGES, type LanguageData } from './utils/constants';
