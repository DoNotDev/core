import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({
  routing: { languages: ['fr', 'en'], defaultLanguage: 'fr' },
  setLanguage: vi.fn(async () => {}),
  vite: false,
  storeReady: true,
  loadNamespacesInUse: vi.fn(async () => {}),
}));

vi.mock('@donotdev/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@donotdev/utils')>()),
  isVite: () => env.vite,
}));

vi.mock('@donotdev/components', () => ({ isRTLLanguage: () => false }));
vi.mock('@donotdev/stores', () => {
  const state = {
    get isReady() {
      return env.storeReady;
    },
    currentLanguage: 'fr',
    availableLanguages: [],
    isLoading: false,
    setLanguage: env.setLanguage,
  };
  const useLanguageStore = (select: (s: typeof state) => unknown) =>
    select(state);
  useLanguageStore.getState = () => state;
  return { useLanguageStore };
});
vi.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({ language: 'fr' }),
}));
vi.mock('../../instance.vite', () => ({ getI18nInstance: vi.fn() }));
vi.mock('../languages', () => ({ getSupportedLanguages: () => [] }));
vi.mock('../namespaceLoading', () => ({
  loadNamespacesInUse: env.loadNamespacesInUse,
}));
vi.mock('../initialLanguage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../initialLanguage')>()),
  getLanguageRouting: () => env.routing,
}));

import { LanguageNavigationProvider } from '../languageNavigation';
import { useLanguageSelector } from '../languageSelector';

const navigate = vi.fn();
const prefetch = vi.fn();
const wrapper = ({ children }: { children: ReactNode }) => (
  <LanguageNavigationProvider navigate={navigate} prefetch={prefetch}>
    {children}
  </LanguageNavigationProvider>
);

beforeEach(() => {
  navigate.mockReset();
  prefetch.mockReset();
  env.loadNamespacesInUse.mockClear();
  env.setLanguage.mockClear();
  env.routing = { languages: ['fr', 'en'], defaultLanguage: 'fr' };
  env.vite = false;
  env.storeReady = true;
  document.cookie = 'dndev-lang=; max-age=0; path=/';
  window.history.replaceState(null, '', '/');
});

describe('useLanguageSelector().changeLanguage', () => {
  it('Next, 2+ languages: navigates client-side to the page in the other language', async () => {
    window.history.replaceState(null, '', '/produits/serum?page=2');
    const { result } = renderHook(() => useLanguageSelector(), { wrapper });

    await act(() => result.current.changeLanguage('en'));

    expect(navigate).toHaveBeenCalledWith('/en/produits/serum?page=2', 'en');
    expect(document.cookie).toContain('dndev-lang=en');
    expect(env.setLanguage).not.toHaveBeenCalled();
  });

  it('Next: back to the default language, the unprefixed URL', async () => {
    window.history.replaceState(null, '', '/en/produits');
    const { result } = renderHook(() => useLanguageSelector(), { wrapper });

    await act(() => result.current.changeLanguage('fr'));

    expect(navigate).toHaveBeenCalledWith('/produits', 'fr');
  });

  it('Vite, 2+ languages: changes in place through the store, same URL, no navigation', async () => {
    env.vite = true;
    window.history.replaceState(null, '', '/clients/42/atelier?tab=2');
    const { result } = renderHook(() => useLanguageSelector(), { wrapper });

    await act(() => result.current.changeLanguage('en'));

    expect(navigate).not.toHaveBeenCalled();
    expect(env.setLanguage).toHaveBeenCalledWith('en');
    expect(`${window.location.pathname}${window.location.search}`).toBe(
      '/clients/42/atelier?tab=2'
    );
  });

  it('one language: changes in place, no navigation', async () => {
    env.routing = { languages: ['fr'], defaultLanguage: 'fr' };
    const { result } = renderHook(() => useLanguageSelector(), { wrapper });

    await act(() => result.current.changeLanguage('fr'));

    expect(navigate).not.toHaveBeenCalled();
    expect(env.setLanguage).toHaveBeenCalledWith('fr');
  });
});

// Owner 2026-12-06: on a French page the server HTML offered "Français" (the selector fell back
// to 'en' before the store was ready), then the browser swapped it for "English".
describe('useLanguageSelector().currentLanguage', () => {
  it('before the store is ready: the request language from useTranslation, never a default', () => {
    env.storeReady = false;
    const { result } = renderHook(() => useLanguageSelector(), { wrapper });
    expect(result.current.currentLanguage).toBe('fr');
  });
});

// Decision 2026-12-13-bundle-next-steps D3 A: pointing at a language in a picker loads it ahead
describe('useLanguageSelector().preloadIntent', () => {
  it('Next, 2+ languages: loads the namespaces in use in that language and prefetches its page', () => {
    window.history.replaceState(null, '', '/produits/serum?page=2');
    const { result } = renderHook(() => useLanguageSelector(), { wrapper });
    const intent = result.current.preloadIntent('en');

    act(() => intent.onPointerEnter());

    expect(env.loadNamespacesInUse).toHaveBeenCalledWith(undefined, 'en');
    expect(prefetch).toHaveBeenCalledWith('/en/produits/serum?page=2', 'en');
    // Focus and touch-down start the same preload
    expect(intent.onFocus).toBe(intent.onPointerEnter);
    expect(intent.onTouchStart).toBe(intent.onPointerEnter);
  });

  it('Vite: loads the namespaces in use, no page to prefetch', () => {
    env.vite = true;
    const { result } = renderHook(() => useLanguageSelector(), { wrapper });

    act(() => result.current.preloadIntent('en').onPointerEnter());

    expect(env.loadNamespacesInUse).toHaveBeenCalledWith(undefined, 'en');
    expect(prefetch).not.toHaveBeenCalled();
  });

  it('the current language: nothing to load', () => {
    const { result } = renderHook(() => useLanguageSelector(), { wrapper });

    act(() => result.current.preloadIntent('fr').onPointerEnter());

    expect(env.loadNamespacesInUse).not.toHaveBeenCalled();
    expect(prefetch).not.toHaveBeenCalled();
  });
});
