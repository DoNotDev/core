// packages/core/i18n/src/hooks/__tests__/useTranslation.fallback.test.tsx

/**
 * @fileoverview Namespace fallback of useTranslation
 * @description With `[appNamespace, 'dndev']` (a template's `namespace` prop), a key the
 * app namespace lacks reads the framework's text, in the browser and in the server
 * render; a key the app overrides reads the app's. Regression (S29c, 2026-12-01): /compte
 * showed "templates.profile.signOut" because react-i18next read the first namespace only.
 *
 * @version 0.1.0
 * @since 0.3.10
 * @author AMBROISE PARK Consulting
 */

import { cleanup, render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ isClient: true }));

const instance = createInstance();
await instance.init({
  lng: 'fr',
  fallbackLng: 'fr',
  ns: ['account', 'dndev'],
  defaultNS: 'dndev',
  interpolation: { escapeValue: false },
  resources: {
    fr: {
      account: { title: 'Mon compte', templates: { profile: { dangerZone: { title: 'Suppression du compte' } } } },
      dndev: { templates: { profile: { signOut: 'Se déconnecter', dangerZone: { title: 'Zone dangereuse' } } } },
    },
  },
});

vi.mock('@donotdev/hooks', () => ({ useIsClient: () => state.isClient }));
vi.mock('../../instance.vite', () => ({ getI18nInstance: () => instance }));

const { useTranslation } = await import('../useTranslation');

/** A template reading its keys with an app namespace that lacks most of them. */
function Probe() {
  const { t } = useTranslation(['account', 'dndev']);
  return (
    <p>
      {t('title')}|{t('templates.profile.signOut')}|{t('templates.profile.dangerZone.title')}|{t('missing.key')}
    </p>
  );
}

afterEach(cleanup);

describe('useTranslation namespace fallback', () => {
  it('reads a key the app namespace lacks from the next namespace, the app override first (browser)', () => {
    state.isClient = true;
    render(<Probe />);
    expect(screen.getByText('Mon compte|Se déconnecter|Suppression du compte|missing.key')).toBeTruthy();
  });

  it('gives the same text in the server render', () => {
    state.isClient = false;
    expect(renderToString(<Probe />).replaceAll('<!-- -->', '')).toContain('Mon compte|Se déconnecter|Suppression du compte|missing.key');
  });
});
