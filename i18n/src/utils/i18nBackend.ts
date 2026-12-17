// packages/core/i18n/src/utils/i18nBackend.ts

/**
 * @fileoverview Unified i18next backend
 * @description i18next's entry to the translation sources, for the loads i18next starts
 * itself (`loadNamespaces`, react-i18next): inline content (eager namespaces) at once,
 * lazy chunks through the shared loader (`fetchTranslations`, one request per namespace
 * and language however many callers). The framework's own loads (render, idle, language
 * switch, chunk failure recovery) live in `namespaceLoading.ts`.
 *
 * @version 0.2.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

import { getTranslationContent } from './config';
import { fetchTranslations } from './namespaceLoading';

interface ReadCallback {
  (error: Error | null, data: unknown): void;
}

/**
 * Unified i18next backend for pattern-based translation loading
 *
 * Used by both Vite and Next.js instance files. Registered via `instance.use(backend)`.
 * i18next calls `read(language, namespace, callback)` when it needs translations
 * that aren't in the initial `resources` bundle.
 */
export class I18nBackend {
  type: 'backend' = 'backend';

  /** Required by i18next backend protocol — called during instance.init() */
  init() {}

  /**
   * Load translations for a namespace+language pair
   *
   * Resolution order:
   * 1. Inline content — eager namespaces already in config.content
   * 2. Lazy chunk — the shared loader (joins a request in flight); a namespace
   *    without any chunk in that language reads as empty
   */
  read(language: string, namespace: string, callback: ReadCallback) {
    if (!language || !namespace) {
      return callback(
        new Error(`Invalid params: ${namespace}_${language}`),
        {}
      );
    }

    const inline = getTranslationContent()?.[namespace]?.[language];
    if (inline) return callback(null, inline);

    const request = fetchTranslations(namespace, language);
    if (!request) return callback(null, {});
    request.then(
      (translations) => callback(null, translations),
      (error: Error) => callback(error, {})
    );
  }
}
