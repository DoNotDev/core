// @vitest-environment node
// packages/core/i18n/src/hooks/__tests__/useTranslation.server.test.tsx

/**
 * @fileoverview useTranslation in the server render (SSR of client components)
 * @description The server renders from every translation (the generated server i18n
 * config), records the lazy namespaces the render read (declared, `ns:key`, `{ ns }`)
 * and hands them to the page's HTML once each; eager namespaces ride in the browser
 * config already. Decision 2026-12-13-bundle-next-steps D3 A.
 *
 * @version 0.1.0
 * @since 0.4.3
 * @author AMBROISE PARK Consulting
 */

import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@donotdev/components', () => ({ preloadWhenIdle: () => {} }));

const CONTENT = {
  dndev: { fr: { save: 'Enregistrer' }, en: { save: 'Save' } },
  shop: { fr: { cart: 'Panier </script>' }, en: { cart: 'Cart' } },
  legal: { fr: { title: 'Mentions légales' }, en: { title: 'Legal notice' } },
  account: { fr: { title: 'Compte' }, en: { title: 'Account' } },
};

const neverLoaded = () => {
  throw new Error('the server render never loads a chunk');
};

/** Fresh modules over the browser config (`dndev` eager) and, unless `serverContent` is false, the server one. */
async function setup({ serverContent = true } = {}) {
  vi.resetModules();
  globalThis.__DNDEV_I18N_INSTANCE__ = undefined;
  globalThis._DNDEV_CONFIG_ = {
    platform: 'nextjs',
    mode: 'production',
    version: '1.0.0',
    context: 'server',
    timestamp: 0,
    i18n: {
      mapping: {},
      languages: ['fr', 'en'],
      eager: ['dndev'],
      fallback: 'fr',
      content: { dndev: CONTENT.dndev },
      loaders: {
        shop: { fr: neverLoaded, en: neverLoaded },
        legal: { fr: neverLoaded, en: neverLoaded },
        account: { fr: neverLoaded, en: neverLoaded },
      },
      storage: { type: 'localStorage', prefix: '', ttl: 0, encryption: false, maxSize: 0 },
      performance: { cacheSize: 0, errorCacheTTL: 0 },
      manifest: {
        totalFiles: 0,
        totalNamespaces: 0,
        totalLanguages: 2,
        eagerNamespaces: 1,
        generatedAt: '',
      },
      debug: false,
    },
    ...(serverContent && { i18nServerContent: CONTENT }),
  } as typeof globalThis._DNDEV_CONFIG_;
  const hook = await import('../useTranslation');
  const loading = await import('../../utils/namespaceLoading');
  return { ...hook, ...loading };
}

beforeEach(() => {
  globalThis._DNDEV_CONFIG_ = undefined;
});

describe('useTranslation, server render', () => {
  it('renders lazy namespaces from the server translations and records what the page read', async () => {
    const { useTranslation, RequestLanguageProvider, createTranslationRecorder } =
      await setup();
    function Page() {
      const { t } = useTranslation(['shop', 'dndev']);
      const { t: tDefault } = useTranslation();
      return createElement(
        'p',
        null,
        `${t('cart')}|${tDefault('save')}|${t('legal:title')}|${t('title', { ns: 'account' })}`
      );
    }
    const recorder = createTranslationRecorder();
    const html = renderToString(
      createElement(RequestLanguageProvider, { language: 'en', recorder }, createElement(Page))
    );
    expect(html).toContain('Cart|Save|Legal notice|Account');

    const json = recorder.takeScriptText();
    // Script-safe: a text cannot close the <script> block
    expect(json).not.toContain('</script>');
    // The request language and the fallback language; never the eager namespaces
    expect(JSON.parse(json ?? '')).toEqual({
      en: { shop: CONTENT.shop.en, legal: CONTENT.legal.en, account: CONTENT.account.en },
      fr: { shop: CONTENT.shop.fr, legal: CONTENT.legal.fr, account: CONTENT.account.fr },
    });
    // Each bundle once per request: the next flush carries only what is new
    expect(recorder.takeScriptText()).toBeNull();
    renderToString(
      createElement(RequestLanguageProvider, { language: 'en', recorder }, createElement(Page))
    );
    expect(recorder.takeScriptText()).toBeNull();
  });

  it('records nothing without a recorder (no request) and translates the same', async () => {
    const { useTranslation, RequestLanguageProvider } = await setup();
    function Page() {
      const { t } = useTranslation('legal');
      return createElement('p', null, t('title'));
    }
    expect(
      renderToString(createElement(RequestLanguageProvider, { language: 'fr' }, createElement(Page)))
    ).toContain('Mentions légales');
  });

  it('fails loud on a lazy namespace without the server translations (never keys)', async () => {
    const { useTranslation, RequestLanguageProvider } = await setup({ serverContent: false });
    function Page() {
      const { t } = useTranslation('legal');
      return createElement('p', null, t('title'));
    }
    expect(() =>
      renderToString(
        createElement(RequestLanguageProvider, { language: 'fr' }, createElement(Page))
      )
    ).toThrow(/dndev-config-i18n-server\.js/);
  });
});
