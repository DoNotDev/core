// packages/core/i18n/src/utils/__tests__/namespaceLoading.test.tsx

/**
 * @fileoverview Lazy namespaces in the browser (decision 2026-12-13-bundle-next-steps D3 A)
 * @description A component whose namespace is not loaded waits (suspends), never shows
 * keys; the server render's translation blocks are read before any request; a language
 * switch loads only the namespaces in use; the rest of the language loads when idle; a
 * failed chunk reloads the page once, then reaches the error boundary.
 *
 * @version 0.1.0
 * @since 0.4.3
 * @author AMBROISE PARK Consulting
 */

import { act, cleanup, render, screen } from '@testing-library/react';
import { Component, startTransition, Suspense } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const idle = vi.hoisted(() => ({ preloads: [] as Array<() => unknown> }));

vi.mock('@donotdev/components', () => ({
  preloadWhenIdle: (preload: () => unknown) => idle.preloads.push(preload),
}));

type Loader = Mock<() => Promise<unknown>>;

/** A loader resolved by the test (`resolve()`), or at once with `immediate`. */
function chunk(texts: Record<string, unknown>, immediate = false) {
  let resolve: () => void = () => {};
  const loader: Loader = vi.fn((): Promise<unknown> =>
    immediate
      ? Promise.resolve({ default: texts })
      : new Promise((done) => {
          resolve = () => done({ default: texts });
        })
  );
  return { loader, resolve: () => resolve() };
}

/** Fresh modules and instance over a config: `dndev` eager, `shop` / `legal` lazy, fr + en. */
async function setup(lazy: Record<string, Record<string, Loader>>) {
  vi.resetModules();
  globalThis.__DNDEV_I18N_INSTANCE__ = undefined;
  globalThis._DNDEV_CONFIG_ = {
    platform: 'nextjs',
    mode: 'production',
    version: '1.0.0',
    context: 'client',
    timestamp: 0,
    i18n: {
      mapping: {},
      languages: ['fr', 'en'],
      eager: ['dndev'],
      fallback: 'fr',
      content: {
        dndev: { fr: { save: 'Enregistrer' }, en: { save: 'Save' } },
      },
      loaders: lazy,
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
  } as typeof globalThis._DNDEV_CONFIG_;
  const { useTranslation } = await import('../../hooks/useTranslation');
  const { getI18nInstance } = await import('../../instance.vite');
  return { useTranslation, instance: getI18nInstance() };
}

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    return this.state.error ? <p>failed</p> : this.props.children;
  }
}

beforeEach(() => {
  idle.preloads = [];
  window.sessionStorage.clear();
  document.head.innerHTML = '';
  // A French page: the root URL with the French choice recorded (the browser's own
  // languages would move a first visit to /en, Next's first-visit rule)
  window.history.replaceState(null, '', '/');
  document.cookie = 'dndev-lang=fr; path=/';
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.cookie = 'dndev-lang=; max-age=0; path=/';
});

describe('lazy namespaces in the browser', () => {
  it('waits for a namespace that is not loaded: the fallback, then the text, never the key', async () => {
    const shop = chunk({ cart: 'Panier' });
    const { useTranslation } = await setup({ shop: { fr: shop.loader } });
    function Cart() {
      const { t } = useTranslation('shop');
      return <p>{t('cart')}</p>;
    }

    await act(async () => {
      render(
        <Suspense fallback={<p>waiting</p>}>
          <Cart />
        </Suspense>
      );
    });
    expect(screen.getByText('waiting')).toBeTruthy();
    expect(screen.queryByText('cart')).toBeNull();

    await act(async () => shop.resolve());
    expect(screen.getByText('Panier')).toBeTruthy();
    expect(shop.loader).toHaveBeenCalledTimes(1);
  });

  it('a chunk that arrives at once: the replay renders the text, React reports no misuse of use()', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const loader = vi.fn(() => Promise.resolve({ default: { cart: 'Panier' } }));
    const { useTranslation } = await setup({ shop: { fr: loader } });
    function Cart() {
      const { t } = useTranslation('shop');
      return <p>{t('cart')}</p>;
    }

    // A transition (hydration, navigation) replays a suspended render in place
    await act(async () => {
      startTransition(() => {
        render(
          <Suspense fallback={<p>waiting</p>}>
            <Cart />
          </Suspense>
        );
      });
    });
    expect(screen.getByText('Panier')).toBeTruthy();
    expect(
      errors.mock.calls.filter((call) => String(call[0]).includes('use()'))
    ).toEqual([]);
    errors.mockRestore();
  });

  it('a namespace without any translation file does not wait', async () => {
    const { useTranslation } = await setup({});
    function Probe() {
      const { t } = useTranslation('entity-unknown');
      return <p>{t('name', 'Nom')}</p>;
    }
    await act(async () => {
      render(
        <Suspense fallback={<p>waiting</p>}>
          <Probe />
        </Suspense>
      );
    });
    expect(screen.getByText('Nom')).toBeTruthy();
  });

  it("reads the server render's translation blocks first, streamed ones included: no request", async () => {
    const shop = chunk({ cart: 'never fetched' });
    const legal = chunk({ title: 'never fetched' });
    const { useTranslation } = await setup({
      shop: { fr: shop.loader },
      legal: { fr: legal.loader },
    });
    const block = (payload: unknown) => {
      const script = document.createElement('script');
      script.type = 'application/json';
      script.setAttribute('data-dndev-i18n', '');
      script.textContent = JSON.stringify(payload);
      document.head.append(script);
    };
    block({ fr: { shop: { cart: 'Panier' } } });
    function Probe({ ns, k }: { ns: string; k: string }) {
      const { t } = useTranslation(ns);
      return <p>{t(k)}</p>;
    }

    await act(async () => {
      render(<Probe ns="shop" k="cart" />);
    });
    expect(screen.getByText('Panier')).toBeTruthy();

    // A boundary streamed after the first paint brings its own block
    block({ fr: { legal: { title: 'Mentions légales' } } });
    await act(async () => {
      render(<Probe ns="legal" k="title" />);
    });
    expect(screen.getByText('Mentions légales')).toBeTruthy();
    expect(shop.loader).not.toHaveBeenCalled();
    expect(legal.loader).not.toHaveBeenCalled();
  });

  it('a language switch loads only the namespaces in use', async () => {
    const shopFr = chunk({ cart: 'Panier' }, true);
    const shopEn = chunk({ cart: 'Cart' }, true);
    const legalEn = chunk({ title: 'Legal notice' }, true);
    const { useTranslation, instance } = await setup({
      shop: { fr: shopFr.loader, en: shopEn.loader },
      legal: { en: legalEn.loader },
    });
    function Cart() {
      const { t } = useTranslation('shop');
      return <p>{t('cart')}</p>;
    }
    await act(async () => {
      render(
        <Suspense fallback={null}>
          <Cart />
        </Suspense>
      );
    });
    expect(screen.getByText('Panier')).toBeTruthy();

    await act(async () => {
      await instance.changeLanguage('en');
    });
    expect(shopEn.loader).toHaveBeenCalledTimes(1);
    expect(legalEn.loader).not.toHaveBeenCalled();
    expect(screen.getByText('Cart')).toBeTruthy();
  });

  it('loads the rest of the current language when the browser is idle, once', async () => {
    const shopFr = chunk({ cart: 'Panier' }, true);
    const legalFr = chunk({ title: 'Mentions' }, true);
    const legalEn = chunk({ title: 'Legal' }, true);
    const { instance } = await setup({
      shop: { fr: shopFr.loader },
      legal: { fr: legalFr.loader, en: legalEn.loader },
    });
    expect(idle.preloads).toHaveLength(1);
    await idle.preloads[0]();
    expect(shopFr.loader).toHaveBeenCalledTimes(1);
    expect(legalFr.loader).toHaveBeenCalledTimes(1);
    expect(legalEn.loader).not.toHaveBeenCalled();
    expect(instance.hasResourceBundle('fr', 'legal')).toBe(true);
  });

  it('a failed chunk reloads the page once (no keys meanwhile), then reaches the error boundary', async () => {
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
    const failing = (): Loader =>
      vi.fn(
        (): Promise<unknown> =>
          Promise.reject(new Error('Failed to fetch dynamically imported module'))
      );
    let { useTranslation } = await setup({ shop: { fr: failing() } });
    function Cart() {
      const { t } = useTranslation('shop');
      return <p>{t('cart')}</p>;
    }
    const tree = () => (
      <Boundary>
        <Suspense fallback={<p>waiting</p>}>
          <Cart />
        </Suspense>
      </Boundary>
    );

    await act(async () => {
      render(tree());
    });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.getByText('waiting')).toBeTruthy();
    expect(screen.queryByText('cart')).toBeNull();
    cleanup();

    // After the reload, the chunk still fails within a minute: no loop, the boundary shows it
    ({ useTranslation } = await setup({ shop: { fr: failing() } }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => {
      render(tree());
    });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.getByText('failed')).toBeTruthy();
  });
});
