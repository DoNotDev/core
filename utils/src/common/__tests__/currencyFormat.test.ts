import { describe, it, expect } from 'vitest';

import {
  CURRENCY_MAP,
  getCurrencyLocale,
  getCurrencySymbol,
  formatCurrency,
} from '../currencyFormat';

describe('CURRENCY_MAP', () => {
  it('contains major currencies', () => {
    expect(CURRENCY_MAP.USD).toBeDefined();
    expect(CURRENCY_MAP.EUR).toBeDefined();
    expect(CURRENCY_MAP.GBP).toBeDefined();
    expect(CURRENCY_MAP.JPY).toBeDefined();
  });

  it('has locale and symbol for each entry', () => {
    for (const [code, entry] of Object.entries(CURRENCY_MAP)) {
      expect(entry.locale).toBeTruthy();
      expect(entry.symbol).toBeTruthy();
    }
  });
});

describe('getCurrencyLocale', () => {
  it('returns locale for known currency', () => {
    expect(getCurrencyLocale('USD')).toBe('en-US');
    expect(getCurrencyLocale('EUR')).toBe('fr-FR');
    expect(getCurrencyLocale('JPY')).toBe('ja-JP');
  });

  it('returns en-US for unknown currency', () => {
    expect(getCurrencyLocale('XYZ')).toBe('en-US');
  });
});

describe('getCurrencySymbol', () => {
  it('returns symbol for known currency', () => {
    expect(getCurrencySymbol('USD')).toBe('$');
    expect(getCurrencySymbol('EUR')).toBe('€');
    expect(getCurrencySymbol('GBP')).toBe('£');
    expect(getCurrencySymbol('JPY')).toBe('¥');
  });

  it('returns code as-is for unknown currency', () => {
    expect(getCurrencySymbol('XYZ')).toBe('XYZ');
  });

  it('returns empty string for empty input', () => {
    expect(getCurrencySymbol('')).toBe('');
  });
});

describe('formatCurrency', () => {
  it('formats USD amount', () => {
    const result = formatCurrency(12345, 'USD');
    expect(result).toContain('12');
    expect(result).toContain('345');
  });

  it('formats EUR amount', () => {
    const result = formatCurrency(12345, 'EUR');
    expect(result).toBeTruthy();
  });

  it('returns empty string for null value', () => {
    expect(formatCurrency(null, 'USD')).toBe('');
  });

  it('returns empty string for undefined value', () => {
    expect(formatCurrency(undefined, 'USD')).toBe('');
  });

  it('returns empty string for NaN value', () => {
    expect(formatCurrency(NaN, 'USD')).toBe('');
  });

  it('formats zero correctly', () => {
    const result = formatCurrency(0, 'USD');
    expect(result).toContain('0');
  });

  it('accepts custom Intl options', () => {
    const result = formatCurrency(99.99, 'USD', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    expect(result).toContain('99');
  });
});

// Money reads in the UI language with the currency's standard fraction digits
// (Intl spacing: U+00A0 / U+202F, normalized to plain spaces here)
describe('formatCurrency in the UI locale', () => {
  const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

  it('formats EUR with 2 fraction digits in the reader\'s language', () => {
    expect(plain(formatCurrency(15.5, 'EUR', {}, 'fr'))).toBe('15,50 €');
    expect(plain(formatCurrency(15.5, 'EUR', {}, 'en'))).toBe('€15.50');
    expect(plain(formatCurrency(15.5, 'EUR', {}, 'de'))).toBe('15,50 €');
  });

  it('formats KRW with no fraction digits', () => {
    expect(plain(formatCurrency(15000, 'KRW', {}, 'en'))).toBe('₩15,000');
    expect(plain(formatCurrency(15000, 'KRW', {}, 'fr'))).toBe('15 000 ₩');
    expect(plain(formatCurrency(15000.4, 'KRW', {}, 'de'))).toBe('15.000 ₩');
  });

  it('keeps the currency locale without a UI locale, with standard digits', () => {
    expect(plain(formatCurrency(15.5, 'EUR'))).toBe('15,50 €');
    expect(formatCurrency(12345, 'USD')).toBe('$12,345.00');
  });

  it('lets options override the fraction digits', () => {
    expect(
      plain(formatCurrency(15.5, 'EUR', { maximumFractionDigits: 0 }, 'fr'))
    ).toBe('16 €');
  });
});

// The app's money format (build option i18n.moneyFormat on _DNDEV_CONFIG_.i18n), owner
// decision 2026-12-06 C3: a language with a template reads in the app's order, every
// other language and a runtime with no app config read the standard format
describe('formatCurrency with the app money format', () => {
  const plain = (text: string) => text.replace(/[  ]/g, ' ');
  const withMoneyFormat = (moneyFormat: Record<string, string> | undefined, run: () => void) => {
    const previous = globalThis._DNDEV_CONFIG_;
    globalThis._DNDEV_CONFIG_ = { ...previous, i18n: { ...previous?.i18n, moneyFormat } } as typeof previous;
    try {
      run();
    } finally {
      globalThis._DNDEV_CONFIG_ = previous;
    }
  };

  it('reads the standard Korean order without a template', () => {
    expect(formatCurrency(1000, 'EUR', { maximumFractionDigits: 0 }, 'ko')).toBe('€1,000');
  });

  it("places the amount and the symbol as the language's template says", () => {
    withMoneyFormat({ ko: '{{amount}}{{symbol}}' }, () => {
      expect(formatCurrency(1000, 'EUR', { maximumFractionDigits: 0 }, 'ko')).toBe('1,000€');
      expect(formatCurrency(1150.5, 'EUR', {}, 'ko-KR')).toBe('1,150.50€');
      expect(formatCurrency(15000, 'KRW', {}, 'ko')).toBe('15,000₩');
      expect(formatCurrency(-20, 'EUR', {}, 'ko')).toBe('-20.00€');
    });
  });

  it('drops the cents with {{amount_no_decimals}} (rents), rounding', () => {
    withMoneyFormat({ ko: '{{amount_no_decimals}}{{symbol}}' }, () => {
      expect(formatCurrency(1300, 'EUR', {}, 'ko')).toBe('1,300€');
      expect(formatCurrency(1150.5, 'EUR', { minimumFractionDigits: 2 }, 'ko')).toBe('1,151€');
      expect(plain(formatCurrency(1300, 'EUR', {}, 'fr'))).toBe('1 300,00 €');
    });
  });

  it('keeps the standard format in a language with no template', () => {
    withMoneyFormat({ ko: '{{amount}}{{symbol}}' }, () => {
      expect(plain(formatCurrency(1000, 'EUR', { maximumFractionDigits: 0 }, 'fr'))).toBe('1 000 €');
      expect(formatCurrency(15.5, 'EUR', {}, 'en')).toBe('€15.50');
      expect(plain(formatCurrency(15.5, 'EUR'))).toBe('15,50 €');
    });
  });

  it('drops the standard space next to the symbol, keeps the separators', () => {
    withMoneyFormat({ fr: '{{symbol}}{{amount}}' }, () => {
      expect(plain(formatCurrency(1000, 'EUR', {}, 'fr'))).toBe('€1 000,00');
    });
  });

  it('reads the standard format when no app config is loaded (edge functions, Expo)', () => {
    withMoneyFormat(undefined, () => {
      expect(formatCurrency(1000, 'EUR', { maximumFractionDigits: 0 }, 'ko')).toBe('€1,000');
    });
  });
});
