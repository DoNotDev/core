// packages/core/utils/src/common/__tests__/textTranslator.test.ts

/**
 * @fileoverview Unit tests for `createTextTranslator`: i18next on flat texts (dotted keys,
 * interpolation, plurals), the language chain, a missing key throws.
 */

import { describe, expect, it } from 'vitest';

import { createTextTranslator } from '../textTranslator';

const resources = {
  en: {
    'answer.role': 'You are the {{app}} assistant, {{tone}}.',
    'cart.items_one': '{{count}} item',
    'cart.items_other': '{{count}} items',
    'only.en': 'English',
  },
  fr: { 'answer.role': 'Assistant {{app}}, {{tone}}.' },
} as const;

describe('createTextTranslator', () => {
  it('flat dotted keys, interpolation, plurals', async () => {
    const { t } = await createTextTranslator('en', [], resources);
    expect(t('answer.role', { app: 'Shop', tone: 'warm' })).toBe('You are the Shop assistant, warm.');
    expect(t('cart.items', { count: 1 })).toBe('1 item');
    expect(t('cart.items', { count: 3 })).toBe('3 items');
  });

  it('the asked language first, then the fallbacks; a missing key throws', async () => {
    const { t, exists } = await createTextTranslator('fr-CA', ['fr', 'en'], resources);
    expect(t('answer.role', { app: 'Shop', tone: 'chaleureux' })).toBe('Assistant Shop, chaleureux.');
    expect(t('only.en')).toBe('English');
    expect(exists('gone')).toBe(false);
    expect(() => t('gone')).toThrow(/"gone" is missing in fr-CA, fr, en/);
  });
});
