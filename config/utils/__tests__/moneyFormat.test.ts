// @vitest-environment node
// packages/core/config/utils/__tests__/moneyFormat.test.ts

/**
 * @fileoverview Build option i18n.moneyFormat (owner decision 2026-12-06 C3,
 * docs/decisions/2026-12-06-currency-symbol-order.html): a template per base language,
 * default {} (standard format); an invalid value fails, naming the field.
 */

import { describe, expect, it } from 'vitest';

import { I18nDiscovery } from '../../discovery/I18nDiscovery.js';
import { resolveAppMoneyFormat } from '../moneyFormat.js';

describe('resolveAppMoneyFormat', () => {
  it('accepts templates per base language', () => {
    expect(resolveAppMoneyFormat({ ko: '{{amount}}{{symbol}}' })).toEqual({ ko: '{{amount}}{{symbol}}' });
    expect(resolveAppMoneyFormat({ ko: '{{amount_no_decimals}}{{symbol}}' })).toEqual({ ko: '{{amount_no_decimals}}{{symbol}}' });
    expect(resolveAppMoneyFormat({ ja: '{{symbol}} {{amount}}', zh: '{{amount}} {{symbol}}' })).toEqual({
      ja: '{{symbol}} {{amount}}',
      zh: '{{amount}} {{symbol}}',
    });
  });

  it.each([undefined, null])('gives {} when not set (%s)', (value) => {
    expect(resolveAppMoneyFormat(value)).toEqual({});
  });

  it.each(['{{amount}}{{symbol}}', ['ko'], 42])('fails on a value that is not an object (%s)', (value) => {
    expect(() => resolveAppMoneyFormat(value)).toThrow(/\[dndev-i18n\] i18n\.moneyFormat must be an object/);
  });

  it.each(['ko-KR', 'KO', ''])('fails on a key that is not a base language code (%s)', (key) => {
    expect(() => resolveAppMoneyFormat({ [key]: '{{amount}}{{symbol}}' })).toThrow(/i18n\.moneyFormat key "[^"]*" must be a base language code/);
  });

  it.each(['{{amount}}', '{{amount}}{{amount}}{{symbol}}', '{{amount}}{{amount_no_decimals}}{{symbol}}', '{{amount}}{{currency}}', 42])(
    'fails on a template without {{symbol}} and one amount placeholder once each (%s)',
    (template) => {
      expect(() => resolveAppMoneyFormat({ ko: template })).toThrow(/i18n\.moneyFormat\.ko must hold \{\{symbol\}\} and one of \{\{amount\}\} \/ \{\{amount_no_decimals\}\}/);
    }
  );
});

describe('i18n discovery carries the money formats to the generated config', () => {
  it('returns moneyFormat with the languages (Vite virtual:i18n, Next dndev-config-i18n.js, prerender)', () => {
    const discovery = new I18nDiscovery(
      { resolveAppPath: (p: string) => p },
      { timeZone: 'Europe/Paris', moneyFormat: { ko: '{{amount}}{{symbol}}' }, fallbackLanguage: 'ko' }
    );
    expect(discovery._getEmptyResult()).toMatchObject({
      fallbackLanguage: 'ko',
      moneyFormat: { ko: '{{amount}}{{symbol}}' },
    });
  });
});
