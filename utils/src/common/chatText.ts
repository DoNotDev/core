// packages/core/utils/src/common/chatText.ts

/**
 * @fileoverview Chat text rendering
 * @description The one renderer of a bot's texts, browser and server: {@link translateChatText}
 * over a translate function. The widget passes the app's i18next `t` (the release's texts are
 * registered there, next to the app namespaces a tree may quote); the generate function passes
 * {@link chatReleaseTranslator}, i18next over one release's texts.
 *
 * @version 0.1.0
 * @since 0.3.3
 * @author AMBROISE PARK Consulting
 */

import type { ChatOutputText, ChatRelease, ChatTextParam } from '@donotdev/types';

/** A translate function: i18next's `t` (key, interpolation and plural options). */
export type ChatTranslate = (key: string, options?: Record<string, unknown>) => string;

/**
 * Renders a bot text: a stored text verbatim (`rendered`, as the visitor saw it); a live one
 * translated, its interpolation values the live `params` overlaid by the text's own `params` (the
 * tree wins on a shared name). Plurals and list formats are the translate function's (i18next).
 *
 * @param t - Translate function of the bot's namespace
 * @param text - Text
 * @param params - Live values (`{{app}}`, the host's)
 * @returns Rendered text
 */
export function translateChatText(
  t: ChatTranslate,
  text: ChatOutputText,
  params?: Readonly<Record<string, ChatTextParam>>
): string {
  return text.rendered ?? t(text.key, { ...params, ...text.params });
}

/**
 * The translate function of one release: i18next over its texts, in its language, flat keys
 * (`keySeparator: false`), no namespace prefix. A key the release lacks throws (fail loud).
 * i18next is imported when called, not at module load: this module is in the shared barrel, and a
 * static import would put `npm:i18next` in every edge function bundle (tooling bundle test).
 *
 * @param release - A release (its `language`, `namespace`, `messages`)
 * @returns Translate function for {@link translateChatText}
 */
export async function chatReleaseTranslator(
  release: Pick<ChatRelease, 'version' | 'audience' | 'language' | 'namespace' | 'messages'>
): Promise<ChatTranslate> {
  const { default: i18next } = await import('i18next');
  const i18n = i18next.createInstance();
  i18n.init({
    lng: release.language,
    fallbackLng: false,
    ns: [release.namespace],
    defaultNS: release.namespace,
    keySeparator: false,
    nsSeparator: false,
    resources: { [release.language]: { [release.namespace]: { ...release.messages } } },
    interpolation: { escapeValue: false },
    initAsync: false,
  });
  return (key, options) => {
    if (!i18n.exists(key, options)) {
      throw new Error(
        `Chat release v${release.version} (${release.audience}, ${release.language}) has no text "${key}"`
      );
    }
    return i18n.t(key, options);
  };
}
