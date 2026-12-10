// packages/core/utils/src/common/textTranslator.ts

/**
 * @fileoverview Server text translator
 * @description {@link createTextTranslator}: i18next over flat texts per language, for texts
 * rendered on the server (the AI capabilities' layered texts, `@donotdev/functions`).
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */

/** A translate function: i18next's `t` (key, interpolation and plural options). */
export type TextTranslate = (key: string, options?: Record<string, unknown>) => string;

/** Flat texts of one language: dotted key (`capability.faq.title`) → text. */
export type FlatTexts = Readonly<Record<string, string>>;

/** A translator over flat texts (see {@link createTextTranslator}). */
export interface TextTranslator {
  /** The text of `key` (i18next interpolation and plurals); throws when no language has it. */
  t: TextTranslate;
  /** Whether a language of the chain has `key` (a plural key counts with `count`). */
  exists(key: string, options?: Record<string, unknown>): boolean;
}

/**
 * A translator for server texts: i18next over flat texts per language (`keySeparator: false`, no
 * namespace prefix, no HTML escaping), the asked language first, then each fallback in order. A
 * key no language has throws (fail loud: never a key shown to a person). i18next is imported when
 * called, not at module load: this module is in the shared barrel, and a static import would put
 * `npm:i18next` in every edge function bundle (tooling bundle test).
 *
 * @param language - The asked language (`fr-CA`)
 * @param fallbacks - Languages tried next, in order (`['fr', 'en']`)
 * @param resources - Flat texts per language
 * @returns The translator
 *
 * @example
 * ```typescript
 * const { t } = await createTextTranslator('fr', ['en'], { en: { 'cart.items_one': '{{count}} item' } });
 * t('cart.items', { count: 1 }); // '1 item'
 * ```
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export async function createTextTranslator(
  language: string,
  fallbacks: readonly string[],
  resources: Readonly<Record<string, FlatTexts>>
): Promise<TextTranslator> {
  const { default: i18next } = await import('i18next');
  const i18n = i18next.createInstance();
  i18n.init({
    lng: language,
    fallbackLng: [...fallbacks],
    keySeparator: false,
    nsSeparator: false,
    resources: Object.fromEntries(
      Object.entries(resources).map(([lng, texts]) => [lng, { translation: { ...texts } }])
    ),
    interpolation: { escapeValue: false },
    initAsync: false,
  });
  return {
    exists: (key, options) => i18n.exists(key, options),
    t: (key, options) => {
      if (!i18n.exists(key, options))
        throw new Error(`Text "${key}" is missing in ${[language, ...fallbacks].join(', ')}`);
      return i18n.t(key, options);
    },
  };
}
